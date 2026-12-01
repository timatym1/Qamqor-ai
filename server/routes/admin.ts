import crypto from 'node:crypto';
import {Router} from 'express';
import type {
  AdminProblemDetail,
  AdminStats,
  ProblemEvent,
  ProblemReport,
  StaffMember,
} from '../../src/shared/types.ts';
import {
  analyzePriority,
  findPotentialDuplicates,
  generateModeratorAssist,
} from '../ai.ts';
import {
  authenticateAdmin,
  bootstrapFirstAdmin,
  createStaffAccount,
  getAuthStatus,
  requireAdmin,
  requireAdminOnly,
  type AuthenticatedAdminRequest,
} from '../auth.ts';
import {getDb, runInTransaction} from '../db.ts';
import {ensureDemoSeeded} from '../demoSeed.ts';
import {createRateLimiter} from '../rateLimit.ts';
import {
  isValidCategory,
  isValidStatus,
  sanitizePlainText,
  validateAdminPatchInput,
} from '../validation.ts';
import {mapProblemRow, type ProblemRow} from './public.ts';

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  message: 'Слишком много попыток входа. Повторите позже.',
});

const PROBLEM_SELECT_COLUMNS = `
  id, title, description, category, latitude, longitude, status,
  photo_url, report_count, merged_into_id, is_hidden,
  creator_user_id, ai_summary, priority_level, priority_reasons, resolved_at,
  is_demo, created_at, updated_at
`;

function canonicalPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

export function createAdminRouter(): Router {
  const router = Router();

  router.get('/auth/status', (_req, res) => {
    res.json(getAuthStatus());
  });

  router.post('/auth/bootstrap', authLimiter, (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = bootstrapFirstAdmin(body.login, body.password);
    if (result.error || !result.data) {
      res.status(result.statusCode ?? 400).json({error: result.error});
      return;
    }
    res.status(201).json(result.data);
  });

  router.post('/auth/login', authLimiter, (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = authenticateAdmin(body.login, body.password);
    if (result.error || !result.data) {
      res.status(result.statusCode ?? 401).json({error: result.error});
      return;
    }
    res.json(result.data);
  });

  // Protected moderation & staff routes (moderator or admin)
  router.use(requireAdmin);

  router.get('/auth/me', (req: AuthenticatedAdminRequest, res) => {
    res.json({admin: req.admin});
  });

  // Admin-only staff management (blocked in demo mode to protect real staff table)
  router.get('/staff', requireAdminOnly, (req: AuthenticatedAdminRequest, res) => {
    if (req.admin?.isDemo) {
      res.status(403).json({
        error: 'Управление реальными учётными записями сотрудников отключено в демо-режиме.',
      });
      return;
    }
    const db = getDb();
    const rows = db
      .prepare('SELECT id, login, role, created_at FROM admins ORDER BY created_at ASC')
      .all() as unknown as StaffMember[];
    res.json(rows);
  });

  router.post('/staff', requireAdminOnly, (req: AuthenticatedAdminRequest, res) => {
    if (req.admin?.isDemo) {
      res.status(403).json({
        error: 'Управление реальными учётными записями сотрудников отключено в демо-режиме.',
      });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = createStaffAccount(body.login, body.password, body.role);
    if (result.error || !result.data) {
      res.status(result.statusCode ?? 400).json({error: result.error});
      return;
    }
    res.status(201).json(result.data);
  });

  router.delete('/staff/:id', requireAdminOnly, (req: AuthenticatedAdminRequest, res) => {
    if (req.admin?.isDemo) {
      res.status(403).json({
        error: 'Управление реальными учётными записями сотрудников отключено в демо-режиме.',
      });
      return;
    }
    const targetId = req.params.id;
    if (req.admin?.id === targetId) {
      res.status(400).json({error: 'Нельзя удалить текущую учётную запись.'});
      return;
    }

    const db = getDb();
    const target = db
      .prepare('SELECT id, role FROM admins WHERE id = ?')
      .get(targetId) as {id: string; role: string} | undefined;
    if (!target) {
      res.status(404).json({error: 'Сотрудник не найден.'});
      return;
    }

    if (target.role === 'admin') {
      const adminCount = db
        .prepare("SELECT COUNT(*) AS cnt FROM admins WHERE role = 'admin'")
        .get() as {cnt: number};
      if (adminCount.cnt <= 1) {
        res.status(400).json({error: 'Нельзя удалить единственного администратора.'});
        return;
      }
    }

    db.prepare('DELETE FROM admins WHERE id = ?').run(targetId);
    res.json({deleted: true, id: targetId});
  });

  router.get('/stats', (req: AuthenticatedAdminRequest, res) => {
    const db = getDb();
    const isDemoInt = req.admin?.isDemo ? 1 : 0;
    if (isDemoInt === 1) {
      ensureDemoSeeded(db);
    }

    const row = db
      .prepare(
        `SELECT
          COUNT(CASE WHEN merged_into_id IS NULL THEN 1 END) AS total,
          COUNT(CASE WHEN merged_into_id IS NULL AND status = 'Новое' THEN 1 END) AS fresh,
          COUNT(CASE WHEN merged_into_id IS NULL AND status = 'На проверке' THEN 1 END) AS underReview,
          COUNT(CASE WHEN merged_into_id IS NULL AND status IN ('Новое', 'На проверке') THEN 1 END) AS pendingModeration,
          COUNT(CASE WHEN merged_into_id IS NULL AND status = 'Подтверждено' THEN 1 END) AS confirmed,
          COUNT(CASE WHEN merged_into_id IS NULL AND status = 'Передано' THEN 1 END) AS transferred,
          COUNT(CASE WHEN merged_into_id IS NULL AND status = 'Решено' THEN 1 END) AS resolved,
          COUNT(CASE WHEN merged_into_id IS NULL AND status = 'Отклонено' THEN 1 END) AS rejected,
          COUNT(CASE WHEN merged_into_id IS NULL AND is_hidden = 1 THEN 1 END) AS hidden
         FROM problems
         WHERE is_demo = ?`,
      )
      .get(isDemoInt) as unknown as AdminStats;

    res.json(row);
  });

  router.get('/problems', (req: AuthenticatedAdminRequest, res) => {
    const db = getDb();
    const isDemoInt = req.admin?.isDemo ? 1 : 0;
    if (isDemoInt === 1) {
      ensureDemoSeeded(db);
    }

    const conditions: string[] = ['is_demo = ?'];
    const params: (string | number)[] = [isDemoInt];

    const category = req.query.category;
    if (typeof category === 'string' && category !== 'all') {
      if (!isValidCategory(category)) {
        res.status(400).json({error: 'Некорректная категория.'});
        return;
      }
      conditions.push('category = ?');
      params.push(category);
    }

    const status = req.query.status;
    if (typeof status === 'string' && status !== 'all') {
      if (status === 'pending_queue') {
        conditions.push("status IN ('Новое', 'На проверке')");
      } else {
        if (!isValidStatus(status)) {
          res.status(400).json({error: 'Некорректный статус.'});
          return;
        }
        conditions.push('status = ?');
        params.push(status);
      }
    }

    const search = sanitizePlainText(req.query.search);
    if (search.length > 0) {
      conditions.push('(lower(title) LIKE ? OR lower(description) LIKE ?)');
      const pattern = `%${search.toLowerCase()}%`;
      params.push(pattern, pattern);
    }

    if (req.query.includeHidden === 'false') {
      conditions.push('is_hidden = 0');
    }

    const sortField = req.query.sort === 'status' ? 'status' : 'created_at';
    const sortDir = req.query.order === 'asc' ? 'ASC' : 'DESC';

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const sql = `
      SELECT ${PROBLEM_SELECT_COLUMNS}
      FROM problems
      ${whereClause}
      ORDER BY ${sortField} ${sortDir}, created_at DESC
      LIMIT 500
    `;

    const rows = db.prepare(sql).all(...params) as unknown as ProblemRow[];
    res.json(rows.map(mapProblemRow));
  });

  router.get('/problems/:id', async (req: AuthenticatedAdminRequest, res) => {
    const db = getDb();
    const isDemoInt = req.admin?.isDemo ? 1 : 0;
    const row = db
      .prepare(`SELECT ${PROBLEM_SELECT_COLUMNS} FROM problems WHERE id = ? AND is_demo = ?`)
      .get(req.params.id, isDemoInt) as unknown as ProblemRow | undefined;

    if (!row) {
      res.status(404).json({error: 'Обращение не найдено.'});
      return;
    }

    const problem = mapProblemRow(row);

    const reports = db
      .prepare(
        `SELECT id, problem_id, original_problem_id, description, category, latitude, longitude,
                user_reference, user_id, photo_url, moderation_status, created_at
         FROM reports
         WHERE problem_id = ? AND is_demo = ?
         ORDER BY created_at DESC`,
      )
      .all(row.id, isDemoInt) as unknown as ProblemReport[];

    const events = db
      .prepare(
        `SELECT id, problem_id, event_type, actor_role, old_status, new_status, note, created_at
         FROM problem_events
         WHERE problem_id = ?
         ORDER BY created_at ASC`,
      )
      .all(row.id) as unknown as ProblemEvent[];

    const mergedChildRows = db
      .prepare(
        `SELECT ${PROBLEM_SELECT_COLUMNS}
         FROM problems
         WHERE merged_into_id = ? AND is_demo = ?
         ORDER BY updated_at DESC`,
      )
      .all(row.id, isDemoInt) as unknown as ProblemRow[];

    const dismissalRows = db
      .prepare(
        `SELECT problem_a_id, problem_b_id FROM duplicate_dismissals
         WHERE problem_a_id = ? OR problem_b_id = ?`,
      )
      .all(row.id, row.id) as Array<{problem_a_id: string; problem_b_id: string}>;

    const dismissedIds = new Set<string>();
    for (const d of dismissalRows) {
      dismissedIds.add(d.problem_a_id === row.id ? d.problem_b_id : d.problem_a_id);
    }

    let potentialDuplicates: AdminProblemDetail['potentialDuplicates'] = [];
    if (!problem.merged_into_id && !problem.is_hidden) {
      const candidateRows = db
        .prepare(
          `SELECT ${PROBLEM_SELECT_COLUMNS}
           FROM problems
           WHERE id != ? AND is_hidden = 0 AND merged_into_id IS NULL AND status != 'Отклонено' AND is_demo = ?
           LIMIT 500`,
        )
        .all(row.id, isDemoInt) as unknown as ProblemRow[];

      potentialDuplicates = await findPotentialDuplicates(
        {
          title: problem.title,
          description: problem.description,
          category: problem.category,
          latitude: problem.latitude,
          longitude: problem.longitude,
          excludeProblemId: problem.id,
          dismissedIds,
        },
        candidateRows.map(mapProblemRow),
        {disableRemoteAi: true, maxResults: 5},
      );
    }

    const aiAssist = await generateModeratorAssist(
      problem,
      reports,
      potentialDuplicates,
      {disableRemoteAi: true},
    );

    const detail: AdminProblemDetail = {
      problem,
      reports,
      events,
      mergedChildren: mergedChildRows.map(mapProblemRow),
      potentialDuplicates,
      aiAssist,
    };

    res.json(detail);
  });

  // On-demand Gemini-enhanced Moderator AI Assistant for a specific problem
  router.post('/problems/:id/ai-assist', async (req: AuthenticatedAdminRequest, res) => {
    const db = getDb();
    const isDemoInt = req.admin?.isDemo ? 1 : 0;
    const row = db
      .prepare(`SELECT ${PROBLEM_SELECT_COLUMNS} FROM problems WHERE id = ? AND is_demo = ?`)
      .get(req.params.id, isDemoInt) as unknown as ProblemRow | undefined;

    if (!row) {
      res.status(404).json({error: 'Обращение не найдено.'});
      return;
    }

    const problem = mapProblemRow(row);
    const reports = db
      .prepare(
        `SELECT id, problem_id, original_problem_id, description, category, latitude, longitude,
                user_reference, user_id, photo_url, moderation_status, created_at
         FROM reports WHERE problem_id = ? AND is_demo = ? ORDER BY created_at DESC`,
      )
      .all(row.id, isDemoInt) as unknown as ProblemReport[];

    const candidateRows = db
      .prepare(
        `SELECT ${PROBLEM_SELECT_COLUMNS}
         FROM problems
         WHERE id != ? AND is_hidden = 0 AND merged_into_id IS NULL AND status != 'Отклонено' AND is_demo = ?
         LIMIT 500`,
      )
      .all(row.id, isDemoInt) as unknown as ProblemRow[];

    const potentialDuplicates = await findPotentialDuplicates(
      {
        title: problem.title,
        description: problem.description,
        category: problem.category,
        latitude: problem.latitude,
        longitude: problem.longitude,
        excludeProblemId: problem.id,
      },
      candidateRows.map(mapProblemRow),
      {maxResults: 5},
    );

    const assist = await generateModeratorAssist(problem, reports, potentialDuplicates);
    res.json(assist);
  });

  router.patch('/problems/:id', (req: AuthenticatedAdminRequest, res) => {
    const db = getDb();
    const isDemoInt = req.admin?.isDemo ? 1 : 0;
    const existing = db
      .prepare(`SELECT ${PROBLEM_SELECT_COLUMNS} FROM problems WHERE id = ? AND is_demo = ?`)
      .get(req.params.id, isDemoInt) as unknown as ProblemRow | undefined;

    if (!existing) {
      res.status(404).json({error: 'Обращение не найдено.'});
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const validation = validateAdminPatchInput(body, existing.status);
    if (validation.error || !validation.data) {
      res.status(400).json({error: validation.error ?? 'Некорректные данные обновления.'});
      return;
    }

    const patch = validation.data;
    const now = new Date().toISOString();
    const actorRole = req.admin?.role ?? 'admin';
    const actorId = req.admin?.id ?? null;

    const updated = runInTransaction(db, () => {
      const nextTitle = patch.title ?? existing.title;
      const nextDescription = patch.description ?? existing.description;
      const nextCategory = patch.category ?? existing.category;
      const nextStatus = patch.status ?? existing.status;
      const nextHidden =
        patch.is_hidden !== undefined ? (patch.is_hidden ? 1 : 0) : existing.is_hidden;

      let nextResolvedAt = existing.resolved_at ?? null;
      if (patch.status === 'Решено' && existing.status !== 'Решено') {
        nextResolvedAt = now;
      } else if (patch.status && patch.status !== 'Решено') {
        nextResolvedAt = null;
      }

      const priority = analyzePriority({
        title: nextTitle,
        description: nextDescription,
        category: nextCategory,
        reportCount: existing.report_count,
      });

      db.prepare(
        `UPDATE problems
         SET title = ?, description = ?, category = ?, status = ?, is_hidden = ?,
             priority_level = ?, priority_reasons = ?, resolved_at = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        nextTitle,
        nextDescription,
        nextCategory,
        nextStatus,
        nextHidden,
        priority.level,
        JSON.stringify(priority.reasons),
        nextResolvedAt,
        now,
        existing.id,
      );

      if (patch.status && patch.status !== existing.status) {
        db.prepare(
          `INSERT INTO problem_events (
            id, problem_id, event_type, actor_role, actor_id, old_status, new_status, note, created_at
          ) VALUES (?, ?, 'status_changed', ?, ?, ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          existing.id,
          actorRole,
          actorId,
          existing.status,
          patch.status,
          `Статус изменён: «${existing.status}» → «${patch.status}»`,
          now,
        );
      }

      if (patch.category && patch.category !== existing.category) {
        db.prepare(
          `INSERT INTO problem_events (
            id, problem_id, event_type, actor_role, actor_id, old_status, new_status, note, created_at
          ) VALUES (?, ?, 'category_changed', ?, ?, ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          existing.id,
          actorRole,
          actorId,
          existing.status,
          nextStatus,
          `Категория изменена на «${patch.category}»`,
          now,
        );
      }

      if (patch.is_hidden !== undefined && (patch.is_hidden ? 1 : 0) !== existing.is_hidden) {
        db.prepare(
          `INSERT INTO problem_events (
            id, problem_id, event_type, actor_role, actor_id, old_status, new_status, note, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          existing.id,
          patch.is_hidden ? 'hidden' : 'restored',
          actorRole,
          actorId,
          existing.status,
          nextStatus,
          patch.is_hidden ? 'Обращение скрыто модератором' : 'Обращение возвращено на карту',
          now,
        );
      }

      if (patch.is_hidden !== undefined) {
        db.prepare(
          `UPDATE reports SET moderation_status = ? WHERE problem_id = ? AND moderation_status != 'merged'`,
        ).run(patch.is_hidden ? 'hidden' : 'approved', existing.id);
      } else if (
        patch.status === 'Подтверждено' ||
        patch.status === 'Передано' ||
        patch.status === 'Решено'
      ) {
        db.prepare(
          `UPDATE reports SET moderation_status = 'approved' WHERE problem_id = ? AND moderation_status = 'pending'`,
        ).run(existing.id);
      } else if (patch.status === 'Отклонено') {
        db.prepare(
          `UPDATE reports SET moderation_status = 'hidden' WHERE problem_id = ? AND moderation_status != 'merged'`,
        ).run(existing.id);
      }

      const row = db
        .prepare(`SELECT ${PROBLEM_SELECT_COLUMNS} FROM problems WHERE id = ?`)
        .get(existing.id) as unknown as ProblemRow;

      return mapProblemRow(row);
    });

    res.json(updated);
  });

  router.post('/problems/:id/merge', (req: AuthenticatedAdminRequest, res) => {
    const sourceId = req.params.id;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const targetProblemId = sanitizePlainText(body.targetProblemId);

    if (!targetProblemId) {
      res.status(400).json({error: 'Укажите целевую проблему (targetProblemId).'});
      return;
    }

    if (sourceId === targetProblemId) {
      res.status(400).json({error: 'Нельзя объединить проблему с самой собой.'});
      return;
    }

    const db = getDb();
    const isDemoInt = req.admin?.isDemo ? 1 : 0;
    const actorRole = req.admin?.role ?? 'admin';
    const actorId = req.admin?.id ?? null;

    try {
      const result = runInTransaction(db, () => {
        const source = db
          .prepare('SELECT id, title, merged_into_id, status FROM problems WHERE id = ? AND is_demo = ?')
          .get(sourceId, isDemoInt) as
          | {id: string; title: string; merged_into_id: string | null; status: string}
          | undefined;
        const target = db
          .prepare('SELECT id, title, description, category, merged_into_id, status FROM problems WHERE id = ? AND is_demo = ?')
          .get(targetProblemId, isDemoInt) as
          | {
              id: string;
              title: string;
              description: string;
              category: ProblemRow['category'];
              merged_into_id: string | null;
              status: string;
            }
          | undefined;

        if (!source || !target) {
          return {status: 404, error: 'Одна из указанных проблем не найдена.'};
        }
        if (source.merged_into_id) {
          return {status: 400, error: 'Исходная проблема уже объединена с другой.'};
        }
        if (target.merged_into_id) {
          return {
            status: 400,
            error: 'Целевая проблема уже является дублем другой проблемы.',
          };
        }

        const now = new Date().toISOString();

        db.prepare(
          `UPDATE reports
           SET problem_id = ?, moderation_status = 'merged'
           WHERE problem_id = ?`,
        ).run(targetProblemId, sourceId);

        db.prepare(
          `UPDATE problems
           SET merged_into_id = ?, updated_at = ?
           WHERE merged_into_id = ?`,
        ).run(targetProblemId, now, sourceId);

        db.prepare(
          `UPDATE problems
           SET merged_into_id = ?, is_hidden = 1, updated_at = ?
           WHERE id = ?`,
        ).run(targetProblemId, now, sourceId);

        const countRow = db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM reports WHERE problem_id = ? AND moderation_status != 'hidden'`,
          )
          .get(targetProblemId) as {cnt: number};

        const nextCount = Math.max(1, countRow.cnt);
        const nextPriority = analyzePriority({
          title: target.title,
          description: target.description,
          category: target.category,
          reportCount: nextCount,
        });

        db.prepare(
          `UPDATE problems
           SET report_count = ?, priority_level = ?, priority_reasons = ?, updated_at = ?
           WHERE id = ?`,
        ).run(
          nextCount,
          nextPriority.level,
          JSON.stringify(nextPriority.reasons),
          now,
          targetProblemId,
        );

        db.prepare(
          `INSERT INTO problem_events (
            id, problem_id, event_type, actor_role, actor_id, old_status, new_status, note, created_at
          ) VALUES (?, ?, 'merged', ?, ?, ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          targetProblemId,
          actorRole,
          actorId,
          target.status,
          target.status,
          `Объединено с дублем «${source.title}»`,
          now,
        );

        const updatedTarget = db
          .prepare(`SELECT ${PROBLEM_SELECT_COLUMNS} FROM problems WHERE id = ?`)
          .get(targetProblemId) as unknown as ProblemRow;

        return {
          status: 200,
          data: {
            mergedSourceId: sourceId,
            targetProblem: mapProblemRow(updatedTarget),
          },
        };
      });

      if (result.error || !result.data) {
        res.status(result.status).json({error: result.error});
        return;
      }

      res.json(result.data);
    } catch (err) {
      console.error('Failed to merge duplicate problems:', err);
      res.status(500).json({error: 'Не удалось объединить дубли.'});
    }
  });

  // Undo a mistaken merge and restore the problem marker onto the map
  router.post('/problems/:id/unmerge', (req: AuthenticatedAdminRequest, res) => {
    const childId = req.params.id;
    const db = getDb();
    const isDemoInt = req.admin?.isDemo ? 1 : 0;
    const actorRole = req.admin?.role ?? 'admin';
    const actorId = req.admin?.id ?? null;

    try {
      const result = runInTransaction(db, () => {
        const child = db
          .prepare('SELECT id, title, merged_into_id, status FROM problems WHERE id = ? AND is_demo = ?')
          .get(childId, isDemoInt) as
          | {id: string; title: string; merged_into_id: string | null; status: string}
          | undefined;

        if (!child) {
          return {status: 404, error: 'Обращение не найдено.'};
        }
        if (!child.merged_into_id) {
          return {status: 400, error: 'Это обращение не является объединённым дублем.'};
        }

        const parentId = child.merged_into_id;
        const now = new Date().toISOString();

        db.prepare(
          `UPDATE reports
           SET problem_id = ?, moderation_status = 'pending'
           WHERE problem_id = ? AND original_problem_id = ?`,
        ).run(childId, parentId, childId);

        const childCount = db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM reports WHERE problem_id = ? AND moderation_status != 'hidden'`,
          )
          .get(childId) as {cnt: number};

        const parentCount = db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM reports WHERE problem_id = ? AND moderation_status != 'hidden'`,
          )
          .get(parentId) as {cnt: number};

        db.prepare(
          `UPDATE problems
           SET merged_into_id = NULL, is_hidden = 0, report_count = ?, updated_at = ?
           WHERE id = ?`,
        ).run(Math.max(1, childCount.cnt), now, childId);

        db.prepare(
          `UPDATE problems SET report_count = ?, updated_at = ? WHERE id = ?`,
        ).run(Math.max(1, parentCount.cnt), now, parentId);

        db.prepare(
          `INSERT INTO problem_events (
            id, problem_id, event_type, actor_role, actor_id, old_status, new_status, note, created_at
          ) VALUES (?, ?, 'unmerged', ?, ?, ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          childId,
          actorRole,
          actorId,
          child.status,
          child.status,
          'Обращение разъединено и возвращено на карту',
          now,
        );

        const restoredChild = db
          .prepare(`SELECT ${PROBLEM_SELECT_COLUMNS} FROM problems WHERE id = ?`)
          .get(childId) as unknown as ProblemRow;

        return {
          status: 200,
          data: {
            restoredProblem: mapProblemRow(restoredChild),
            parentId,
          },
        };
      });

      if (result.error || !result.data) {
        res.status(result.status).json({error: result.error});
        return;
      }

      res.json(result.data);
    } catch (err) {
      console.error('Failed to unmerge problem:', err);
      res.status(500).json({error: 'Не удалось разъединить обращение.'});
    }
  });

  // Dismiss a false-positive duplicate suggestion so it stops appearing for this pair
  router.post('/duplicates/dismiss', (req: AuthenticatedAdminRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const problemAId = sanitizePlainText(body.problemAId);
    const problemBId = sanitizePlainText(body.problemBId);

    if (!problemAId || !problemBId || problemAId === problemBId) {
      res.status(400).json({error: 'Укажите две разные проблемы для отклонения дубля.'});
      return;
    }

    const [a, b] = canonicalPair(problemAId, problemBId);
    const db = getDb();
    const isDemoInt = req.admin?.isDemo ? 1 : 0;
    const countRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM problems WHERE id IN (?, ?) AND is_demo = ?')
      .get(a, b, isDemoInt) as {cnt: number};
    if (countRow.cnt !== 2) {
      res.status(404).json({error: 'Указанные обращения не найдены в текущем контуре.'});
      return;
    }

    const now = new Date().toISOString();

    db.prepare(
      `INSERT OR IGNORE INTO duplicate_dismissals (problem_a_id, problem_b_id, created_at)
       VALUES (?, ?, ?)`,
    ).run(a, b, now);

    res.json({dismissed: true, problemAId: a, problemBId: b});
  });

  return router;
}
