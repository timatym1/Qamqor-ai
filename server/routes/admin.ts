import {Router} from 'express';
import type {
  AdminProblemDetail,
  AdminStats,
  ProblemReport,
} from '../../src/shared/types.ts';
import {findPotentialDuplicates} from '../ai.ts';
import {
  authenticateAdmin,
  bootstrapFirstAdmin,
  getAuthStatus,
  requireAdmin,
  type AuthenticatedAdminRequest,
} from '../auth.ts';
import {getDb, runInTransaction} from '../db.ts';
import {createRateLimiter} from '../rateLimit.ts';
import {
  isValidCategory,
  isValidStatus,
  sanitizePlainText,
  validateAdminPatchInput,
} from '../validation.ts';
import {mapProblemRow} from './public.ts';

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  message: 'Слишком много попыток входа. Повторите позже.',
});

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

  router.use(requireAdmin);

  router.get('/stats', (_req, res) => {
    const db = getDb();
    const row = db
      .prepare(
        `SELECT
          COUNT(CASE WHEN merged_into_id IS NULL THEN 1 END) AS total,
          COUNT(CASE WHEN merged_into_id IS NULL AND status = 'Новое' THEN 1 END) AS fresh,
          COUNT(CASE WHEN merged_into_id IS NULL AND status = 'На проверке' THEN 1 END) AS underReview,
          COUNT(CASE WHEN merged_into_id IS NULL AND status = 'Подтверждено' THEN 1 END) AS confirmed,
          COUNT(CASE WHEN merged_into_id IS NULL AND status = 'Передано' THEN 1 END) AS transferred,
          COUNT(CASE WHEN merged_into_id IS NULL AND status = 'Решено' THEN 1 END) AS resolved,
          COUNT(CASE WHEN merged_into_id IS NULL AND status = 'Отклонено' THEN 1 END) AS rejected,
          COUNT(CASE WHEN merged_into_id IS NULL AND is_hidden = 1 THEN 1 END) AS hidden
         FROM problems`,
      )
      .get() as unknown as AdminStats;

    res.json(row);
  });

  router.get('/problems', (req, res) => {
    const db = getDb();
    const conditions: string[] = [];
    const params: string[] = [];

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
      if (!isValidStatus(status)) {
        res.status(400).json({error: 'Некорректный статус.'});
        return;
      }
      conditions.push('status = ?');
      params.push(status);
    }

    if (req.query.includeHidden === 'false') {
      conditions.push('is_hidden = 0');
    }

    const sortField = req.query.sort === 'status' ? 'status' : 'created_at';
    const sortDir = req.query.order === 'asc' ? 'ASC' : 'DESC';

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const sql = `
      SELECT id, title, description, category, latitude, longitude, status,
             photo_url, report_count, merged_into_id, is_hidden, created_at, updated_at
      FROM problems
      ${whereClause}
      ORDER BY ${sortField} ${sortDir}, created_at DESC
      LIMIT 500
    `;

    const rows = db.prepare(sql).all(...params) as unknown as Parameters<
      typeof mapProblemRow
    >[0][];
    res.json(rows.map(mapProblemRow));
  });

  router.get('/problems/:id', async (req, res) => {
    const db = getDb();
    const row = db
      .prepare(
        `SELECT id, title, description, category, latitude, longitude, status,
                photo_url, report_count, merged_into_id, is_hidden, created_at, updated_at
         FROM problems WHERE id = ?`,
      )
      .get(req.params.id) as unknown as Parameters<typeof mapProblemRow>[0] | undefined;

    if (!row) {
      res.status(404).json({error: 'Обращение не найдено.'});
      return;
    }

    const problem = mapProblemRow(row);

    const reports = db
      .prepare(
        `SELECT id, problem_id, original_problem_id, description, category, latitude, longitude,
                user_reference, photo_url, moderation_status, created_at
         FROM reports
         WHERE problem_id = ?
         ORDER BY created_at DESC`,
      )
      .all(row.id) as unknown as ProblemReport[];

    const mergedChildRows = db
      .prepare(
        `SELECT id, title, description, category, latitude, longitude, status,
                photo_url, report_count, merged_into_id, is_hidden, created_at, updated_at
         FROM problems
         WHERE merged_into_id = ?
         ORDER BY updated_at DESC`,
      )
      .all(row.id) as unknown as Parameters<typeof mapProblemRow>[0][];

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
          `SELECT id, title, description, category, latitude, longitude, status,
                  photo_url, report_count, merged_into_id, is_hidden, created_at, updated_at
           FROM problems
           WHERE id != ? AND is_hidden = 0 AND merged_into_id IS NULL AND status != 'Отклонено'
           LIMIT 500`,
        )
        .all(row.id) as unknown as Parameters<typeof mapProblemRow>[0][];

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

    const detail: AdminProblemDetail = {
      problem,
      reports,
      mergedChildren: mergedChildRows.map(mapProblemRow),
      potentialDuplicates,
    };

    res.json(detail);
  });

  router.patch('/problems/:id', (req: AuthenticatedAdminRequest, res) => {
    const db = getDb();
    const existing = db
      .prepare(
        `SELECT id, title, description, category, latitude, longitude, status,
                photo_url, report_count, merged_into_id, is_hidden, created_at, updated_at
         FROM problems WHERE id = ?`,
      )
      .get(req.params.id) as unknown as Parameters<typeof mapProblemRow>[0] | undefined;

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

    const updated = runInTransaction(db, () => {
      const nextTitle = patch.title ?? existing.title;
      const nextDescription = patch.description ?? existing.description;
      const nextCategory = patch.category ?? existing.category;
      const nextStatus = patch.status ?? existing.status;
      const nextHidden =
        patch.is_hidden !== undefined ? (patch.is_hidden ? 1 : 0) : existing.is_hidden;

      db.prepare(
        `UPDATE problems
         SET title = ?, description = ?, category = ?, status = ?, is_hidden = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        nextTitle,
        nextDescription,
        nextCategory,
        nextStatus,
        nextHidden,
        now,
        existing.id,
      );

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
        .prepare(
          `SELECT id, title, description, category, latitude, longitude, status,
                  photo_url, report_count, merged_into_id, is_hidden, created_at, updated_at
           FROM problems WHERE id = ?`,
        )
        .get(existing.id) as unknown as Parameters<typeof mapProblemRow>[0];

      return mapProblemRow(row);
    });

    res.json(updated);
  });

  router.post('/problems/:id/merge', (req, res) => {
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

    try {
      const result = runInTransaction(db, () => {
        const source = db
          .prepare('SELECT id, merged_into_id FROM problems WHERE id = ?')
          .get(sourceId) as {id: string; merged_into_id: string | null} | undefined;
        const target = db
          .prepare('SELECT id, merged_into_id FROM problems WHERE id = ?')
          .get(targetProblemId) as {id: string; merged_into_id: string | null} | undefined;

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

        db.prepare(
          `UPDATE problems SET report_count = ?, updated_at = ? WHERE id = ?`,
        ).run(Math.max(1, countRow.cnt), now, targetProblemId);

        const updatedTarget = db
          .prepare(
            `SELECT id, title, description, category, latitude, longitude, status,
                    photo_url, report_count, merged_into_id, is_hidden, created_at, updated_at
             FROM problems WHERE id = ?`,
          )
          .get(targetProblemId) as unknown as Parameters<typeof mapProblemRow>[0];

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
  router.post('/problems/:id/unmerge', (req, res) => {
    const childId = req.params.id;
    const db = getDb();

    try {
      const result = runInTransaction(db, () => {
        const child = db
          .prepare('SELECT id, merged_into_id FROM problems WHERE id = ?')
          .get(childId) as {id: string; merged_into_id: string | null} | undefined;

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

        const restoredChild = db
          .prepare(
            `SELECT id, title, description, category, latitude, longitude, status,
                    photo_url, report_count, merged_into_id, is_hidden, created_at, updated_at
             FROM problems WHERE id = ?`,
          )
          .get(childId) as unknown as Parameters<typeof mapProblemRow>[0];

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
  router.post('/duplicates/dismiss', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const problemAId = sanitizePlainText(body.problemAId);
    const problemBId = sanitizePlainText(body.problemBId);

    if (!problemAId || !problemBId || problemAId === problemBId) {
      res.status(400).json({error: 'Укажите две разные проблемы для отклонения дубля.'});
      return;
    }

    const [a, b] = canonicalPair(problemAId, problemBId);
    const db = getDb();
    const now = new Date().toISOString();

    db.prepare(
      `INSERT OR IGNORE INTO duplicate_dismissals (problem_a_id, problem_b_id, created_at)
       VALUES (?, ?, ?)`,
    ).run(a, b, now);

    res.json({dismissed: true, problemAId: a, problemBId: b});
  });

  return router;
}
