import crypto from 'node:crypto';
import {Router} from 'express';
import type {
  AiAnalyzeResponse,
  InsightsPeriod,
  PriorityLevel,
  Problem,
  ProblemEvent,
  ProblemReport,
  UserActivityItem,
  UserContributionStats,
  UserProfileResponse,
} from '../../src/shared/types.ts';
import {
  analyzePriority,
  analyzeReportImage,
  analyzeSmartReport,
  findPotentialDuplicates,
  generateCampusInsights,
  prepareAiAutoReportFields,
  suggestCategory,
  synthesizeProblemTitle,
} from '../ai.ts';
import {computeCampusInsights} from '../analytics.ts';
import {serverConfig} from '../config.ts';
import {getDb, runInTransaction} from '../db.ts';
import {ensureDemoSeeded, isDemoRequest} from '../demoSeed.ts';
import {createRateLimiter} from '../rateLimit.ts';
import {deleteUploadedPhoto, saveValidatedPhoto, uploadPhotoMiddleware} from '../upload.ts';
import {
  getOrCreateUserSession,
  isSameOriginOrCustomHeader,
  resolveOptionalUserId,
} from '../userAuth.ts';
import {
  detectImageTypeFromBuffer,
  haversineDistanceMeters,
  isValidCategory,
  isValidStatus,
  sanitizePlainText,
  validateCreateProblemInput,
} from '../validation.ts';

export interface ProblemRow {
  id: string;
  title: string;
  description: string;
  category: Problem['category'];
  latitude: number;
  longitude: number;
  status: Problem['status'];
  photo_url: string | null;
  report_count: number;
  merged_into_id: string | null;
  is_hidden: number;
  creator_user_id?: string | null;
  ai_summary?: string | null;
  priority_level?: PriorityLevel;
  priority_reasons?: string | null;
  resolved_at?: string | null;
  is_demo?: number;
  created_at: string;
  updated_at: string;
}

function parsePriorityReasons(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

export function mapProblemRow(row: ProblemRow): Problem {
  const priorityLevel: PriorityLevel =
    row.priority_level === 'high' ||
    row.priority_level === 'medium' ||
    row.priority_level === 'low'
      ? row.priority_level
      : 'medium';

  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    latitude: row.latitude,
    longitude: row.longitude,
    status: row.status,
    photo_url: row.photo_url,
    report_count: row.report_count,
    merged_into_id: row.merged_into_id,
    is_hidden: Boolean(row.is_hidden),
    creator_user_id: row.creator_user_id ?? null,
    ai_summary: row.ai_summary ?? null,
    priority_level: priorityLevel,
    priority_reasons: parsePriorityReasons(row.priority_reasons),
    resolved_at: row.resolved_at ?? null,
    is_demo: Boolean(row.is_demo),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

const PROBLEM_SELECT_COLUMNS = `
  id, title, description, category, latitude, longitude, status,
  photo_url, report_count, merged_into_id, is_hidden,
  creator_user_id, ai_summary, priority_level, priority_reasons, resolved_at,
  is_demo, created_at, updated_at
`;

const createProblemLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 25,
  message: 'Слишком много обращений с одного адреса. Повторите позже.',
});

const aiAnalyzeLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 120,
  message: 'Превышен лимит запросов AI-подсказок. Повторите позже.',
});

function parsePeriod(raw: unknown): InsightsPeriod {
  if (raw === '7d' || raw === '30d' || raw === 'all') {
    return raw;
  }
  return '30d';
}

export function createPublicRouter(): Router {
  const router = Router();

  router.get('/problems', (req, res) => {
    const db = getDb();
    const demo = isDemoRequest(req);
    if (demo) {
      ensureDemoSeeded(db);
    }

    const conditions: string[] = [
      'is_hidden = 0',
      'merged_into_id IS NULL',
      "status != 'Отклонено'",
      'is_demo = ?',
    ];
    const params: (string | number)[] = [demo ? 1 : 0];

    const category = req.query.category;
    if (typeof category === 'string' && category !== 'all') {
      if (!isValidCategory(category)) {
        res.status(400).json({error: 'Некорректная категория фильтра.'});
        return;
      }
      conditions.push('category = ?');
      params.push(category);
    }

    const status = req.query.status;
    if (typeof status === 'string' && status !== 'all') {
      if (!isValidStatus(status)) {
        res.status(400).json({error: 'Некорректный статус фильтра.'});
        return;
      }
      conditions.push('status = ?');
      params.push(status);
    }

    const period = req.query.period;
    if (period === '7d' || period === '30d') {
      const days = period === '7d' ? 7 : 30;
      const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
      conditions.push('created_at >= ?');
      params.push(cutoff);
    }

    const search = sanitizePlainText(req.query.search);
    if (search.length > 0) {
      conditions.push('(lower(title) LIKE ? OR lower(description) LIKE ?)');
      const pattern = `%${search.toLowerCase()}%`;
      params.push(pattern, pattern);
    }

    let orderBy = 'created_at DESC';
    if (req.query.sort === 'reports') {
      orderBy = 'report_count DESC, created_at DESC';
    } else if (req.query.sort === 'priority') {
      orderBy =
        "CASE priority_level WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC, report_count DESC, created_at DESC";
    } else if (req.query.sort === 'status') {
      orderBy = 'status ASC, created_at DESC';
    }

    const sql = `
      SELECT ${PROBLEM_SELECT_COLUMNS}
      FROM problems
      WHERE ${conditions.join(' AND ')}
      ORDER BY ${orderBy}
      LIMIT 500
    `;

    const rows = db.prepare(sql).all(...params) as unknown as ProblemRow[];
    res.json(rows.map(mapProblemRow));
  });

  router.get('/problems/:id', (req, res) => {
    const db = getDb();
    const demo = isDemoRequest(req);
    if (demo) {
      ensureDemoSeeded(db);
    }
    const row = db
      .prepare(
        `SELECT ${PROBLEM_SELECT_COLUMNS}
         FROM problems
         WHERE id = ? AND is_hidden = 0 AND merged_into_id IS NULL AND status != 'Отклонено' AND is_demo = ?`,
      )
      .get(req.params.id, demo ? 1 : 0) as unknown as ProblemRow | undefined;

    if (!row) {
      res.status(404).json({error: 'Обращение не найдено.'});
      return;
    }

    const reports = db
      .prepare(
        `SELECT id, problem_id, original_problem_id, description, category, latitude, longitude,
                user_reference, user_id, photo_url, moderation_status, created_at
         FROM reports
         WHERE problem_id = ? AND moderation_status != 'hidden' AND is_demo = ?
         ORDER BY created_at DESC`,
      )
      .all(row.id, demo ? 1 : 0) as unknown as ProblemReport[];

    const events = db
      .prepare(
        `SELECT id, problem_id, event_type, actor_role, old_status, new_status, note, created_at
         FROM problem_events
         WHERE problem_id = ?
         ORDER BY created_at ASC`,
      )
      .all(row.id) as unknown as ProblemEvent[];

    res.json({
      problem: mapProblemRow(row),
      reports,
      events,
    });
  });

  router.get('/insights', (req, res) => {
    const db = getDb();
    const demo = isDemoRequest(req);
    if (demo) {
      ensureDemoSeeded(db);
    }
    const period = parsePeriod(req.query.period);
    const {data} = computeCampusInsights(period, {isDemo: demo});
    res.json(data);
  });

  router.post('/ai/insights', aiAnalyzeLimiter, async (req, res) => {
    const db = getDb();
    const demo = isDemoRequest(req);
    if (demo) {
      ensureDemoSeeded(db);
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const period = parsePeriod(body.period);
    const {data, oldActiveCount} = computeCampusInsights(period, {isDemo: demo});

    const aiResponse = await generateCampusInsights({
      period,
      overview: data.overview,
      categoryDistribution: data.categoryDistribution,
      statusDistribution: data.statusDistribution,
      hotspots: data.hotspots,
      oldActiveCount,
    });

    res.json(aiResponse);
  });

  router.post('/ai/analyze', aiAnalyzeLimiter, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = sanitizePlainText(body.title);
    const description = sanitizePlainText(body.description);
    const rawCategory = body.category;

    if (title.length < 3 && description.length < 5) {
      res.status(400).json({error: 'Введите текст обращения для анализа.'});
      return;
    }

    let hasCoords = false;
    let latitude = 0;
    let longitude = 0;

    if (body.latitude !== undefined && body.longitude !== undefined) {
      latitude = Number(body.latitude);
      longitude = Number(body.longitude);
      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180
      ) {
        res.status(400).json({error: 'Указаны некорректные координаты.'});
        return;
      }

      const distanceFromCampus = haversineDistanceMeters(
        latitude,
        longitude,
        serverConfig.campus.centerLat,
        serverConfig.campus.centerLng,
      );
      if (distanceFromCampus > serverConfig.campus.radiusMeters) {
        res.status(400).json({
          error: `Координаты выходят за пределы кампуса (${serverConfig.campus.radiusMeters} м).`,
        });
        return;
      }
      hasCoords = true;
    }

    const categorization = await suggestCategory(title, description);
    const effectiveTitleForSearch =
      title.length >= 3
        ? title
        : synthesizeProblemTitle(description, categorization.suggestedCategory);

    let similarProblems: AiAnalyzeResponse['similarProblems'] = [];
    if (hasCoords) {
      const db = getDb();
      const demo = isDemoRequest(req);
      if (demo) {
        ensureDemoSeeded(db);
      }
      const rows = db
        .prepare(
          `SELECT ${PROBLEM_SELECT_COLUMNS}
           FROM problems
           WHERE is_hidden = 0 AND merged_into_id IS NULL AND status != 'Отклонено' AND is_demo = ?
           ORDER BY created_at DESC
           LIMIT 500`,
        )
        .all(demo ? 1 : 0) as unknown as ProblemRow[];

      const categoryForSearch = isValidCategory(rawCategory)
        ? rawCategory
        : categorization.suggestedCategory;

      similarProblems = await findPotentialDuplicates(
        {
          title: effectiveTitleForSearch,
          description,
          category: categoryForSearch,
          latitude,
          longitude,
        },
        rows.map(mapProblemRow),
      );
    }

    const assistant = await analyzeSmartReport(
      {
        title,
        description,
        category: isValidCategory(rawCategory) ? rawCategory : undefined,
        hasCoords,
      },
      categorization,
      similarProblems,
    );

    const payload: AiAnalyzeResponse = {
      categorization,
      similarProblems,
      assistant,
    };

    res.json(payload);
  });

  router.post(
    '/ai/analyze-image',
    aiAnalyzeLimiter,
    uploadPhotoMiddleware.single('photo'),
    async (req, res) => {
      if (!req.file) {
        res.status(400).json({error: 'Прикрепите изображение для анализа.'});
        return;
      }

      const detected = detectImageTypeFromBuffer(req.file.buffer);
      if (!detected) {
        res.status(400).json({
          error: 'Недопустимый формат изображения. Разрешены только JPG, PNG или WebP.',
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const title = sanitizePlainText(body.title);
      const description = sanitizePlainText(body.description);

      const analysis = await analyzeReportImage(
        req.file.buffer,
        detected.mime,
        title,
        description,
      );
      res.json(analysis);
    },
  );

  // --- User Profile, My Reports & Real Activity History ---

  router.get('/profile/me', (req, res) => {
    const db = getDb();
    const demo = isDemoRequest(req);
    const demoInt = demo ? 1 : 0;
    const {user, userToken} = getOrCreateUserSession(req, res);

    // Find all problems created by this user OR having reports submitted by this user
    const problemRows = db
      .prepare(
        `SELECT DISTINCT p.id, p.title, p.description, p.category, p.latitude, p.longitude, p.status,
                p.photo_url, p.report_count, p.merged_into_id, p.is_hidden,
                p.creator_user_id, p.ai_summary, p.priority_level, p.priority_reasons, p.resolved_at,
                p.is_demo, p.created_at, p.updated_at
         FROM problems p
         LEFT JOIN reports r ON r.problem_id = p.id
         WHERE p.is_hidden = 0
           AND p.merged_into_id IS NULL
           AND p.is_demo = ?
           AND (p.creator_user_id = ? OR r.user_id = ?)
         ORDER BY p.updated_at DESC
         LIMIT 200`,
      )
      .all(demoInt, user.id, user.id) as unknown as ProblemRow[];

    const myProblems = problemRows.map(mapProblemRow);

    const myReportsRow = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM reports WHERE user_id = ? AND is_demo = ? AND moderation_status != 'hidden'`,
      )
      .get(user.id, demoInt) as {cnt: number};

    const discoveredCount = myProblems.filter((p) => p.creator_user_id === user.id).length;
    const confirmedProblems = myProblems.filter(
      (p) => p.status === 'Подтверждено' || p.status === 'Передано' || p.status === 'Решено',
    ).length;
    const inProgressProblems = myProblems.filter(
      (p) => p.status === 'Новое' || p.status === 'На проверке' || p.status === 'Подтверждено' || p.status === 'Передано',
    ).length;
    const resolvedProblems = myProblems.filter((p) => p.status === 'Решено').length;
    const rejectedProblems = myProblems.filter((p) => p.status === 'Отклонено').length;

    const stats: UserContributionStats = {
      submittedReports: myReportsRow.cnt,
      discoveredProblems: discoveredCount,
      confirmedProblems,
      inProgressProblems,
      resolvedProblems,
      rejectedProblems,
      confirmationsAdded: Math.max(0, myReportsRow.cnt - discoveredCount),
    };

    const activityRows = db
      .prepare(
        `SELECT e.id, e.problem_id, p.title AS problem_title, p.status AS problem_status,
                e.event_type, e.old_status, e.new_status, e.note, e.created_at
         FROM problem_events e
         INNER JOIN problems p ON p.id = e.problem_id
         WHERE p.is_hidden = 0
           AND (
             p.creator_user_id = ?
             OR EXISTS (SELECT 1 FROM reports r WHERE r.problem_id = p.id AND r.user_id = ?)
           )
         ORDER BY e.created_at DESC
         LIMIT 50`,
      )
      .all(user.id, user.id) as unknown as UserActivityItem[];

    const notifications = activityRows.filter(
      (item) =>
        item.event_type === 'status_changed' ||
        item.event_type === 'merged' ||
        item.event_type === 'created',
    );

    const payload: UserProfileResponse & {userToken: string} = {
      user,
      stats,
      myProblems,
      myReportsCount: myReportsRow.cnt,
      activity: activityRows,
      notifications: notifications.slice(0, 15),
      userToken,
    };

    res.json(payload);
  });

  router.patch('/profile/me', (req, res) => {
    if (!isSameOriginOrCustomHeader(req)) {
      res.status(403).json({error: 'Запрос отклонён проверкой источника.'});
      return;
    }

    const db = getDb();
    const {user} = getOrCreateUserSession(req, res);
    const body = (req.body ?? {}) as Record<string, unknown>;

    let nextDisplayName = user.display_name;
    let nextAnonymousMode = user.anonymous_mode;
    let nextLanguage = user.preferred_language;

    if (body.anonymous_mode !== undefined) {
      if (typeof body.anonymous_mode !== 'boolean') {
        res.status(400).json({error: 'Поле anonymous_mode должно быть логическим.'});
        return;
      }
      nextAnonymousMode = body.anonymous_mode;
      if (nextAnonymousMode && body.display_name === undefined) {
        nextDisplayName = `Студент #${user.id.slice(0, 4).toUpperCase()}`;
      }
    }

    if (body.display_name !== undefined) {
      const cleaned = sanitizePlainText(body.display_name);
      if (cleaned.length < 2 || cleaned.length > 40) {
        res.status(400).json({error: 'Имя профиля должно содержать от 2 до 40 символов.'});
        return;
      }
      nextDisplayName = cleaned;
    }

    if (body.preferred_language !== undefined) {
      if (body.preferred_language !== 'ru' && body.preferred_language !== 'en') {
        res.status(400).json({error: 'Поддерживаются только языки ru и en.'});
        return;
      }
      nextLanguage = body.preferred_language;
    }

    db.prepare(
      `UPDATE users
       SET display_name = ?, anonymous_mode = ?, preferred_language = ?
       WHERE id = ?`,
    ).run(nextDisplayName, nextAnonymousMode ? 1 : 0, nextLanguage, user.id);

    res.json({
      id: user.id,
      display_name: nextDisplayName,
      anonymous_mode: nextAnonymousMode,
      preferred_language: nextLanguage,
      created_at: user.created_at,
    });
  });

  router.post(
    '/problems',
    createProblemLimiter,
    uploadPhotoMiddleware.single('photo'),
    (req, res) => {
      const rawBody = (req.body ?? {}) as Record<string, unknown>;
      const rawTitle = sanitizePlainText(rawBody.title);
      const rawDescription = sanitizePlainText(rawBody.description);
      const rawCategory =
        typeof rawBody.category === 'string' && rawBody.category.trim().length > 0
          ? rawBody.category.trim()
          : undefined;

      // Auto-derive title/category only when omitted/empty; preserve explicit invalid inputs for 400 validation
      const prepared = prepareAiAutoReportFields({
        title: rawTitle || undefined,
        description: rawDescription,
        category: rawCategory as Problem['category'] | undefined,
      });

      const normalizedBody: Record<string, unknown> = {
        ...rawBody,
        title: rawTitle || prepared.title,
        description: rawDescription,
        category: rawCategory ?? prepared.category,
      };

      const validation = validateCreateProblemInput(normalizedBody);
      if (validation.error || !validation.data) {
        res.status(400).json({error: validation.error ?? 'Некорректные данные обращения.'});
        return;
      }

      const photoSave = saveValidatedPhoto(req.file);
      if (photoSave.error) {
        res.status(400).json({error: photoSave.error});
        return;
      }

      const db = getDb();
      const demo = isDemoRequest(req);
      const demoInt = demo ? 1 : 0;
      const userId = resolveOptionalUserId(req, res);
      const problemId = crypto.randomUUID();
      const reportId = crypto.randomUUID();
      const eventId = crypto.randomUUID();
      const now = new Date().toISOString();
      const {title, description, category, latitude, longitude, userReference} =
        validation.data;
      const photoUrl = photoSave.photoUrl ?? null;

      const priority = analyzePriority({
        title,
        description,
        category,
        reportCount: 1,
      });
      const aiSummary =
        description.length > 130 ? `${description.slice(0, 127).trim()}...` : description;

      try {
        const created = runInTransaction(db, () => {
          db.prepare(
            `INSERT INTO problems (
              id, title, description, category, latitude, longitude, status,
              photo_url, report_count, merged_into_id, is_hidden,
              creator_user_id, ai_summary, priority_level, priority_reasons, resolved_at,
              is_demo, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            problemId,
            title,
            description,
            category,
            latitude,
            longitude,
            'Новое',
            photoUrl,
            1,
            null,
            0,
            userId,
            aiSummary,
            priority.level,
            JSON.stringify(priority.reasons),
            null,
            demoInt,
            now,
            now,
          );

          db.prepare(
            `INSERT INTO reports (
              id, problem_id, original_problem_id, description, category, latitude, longitude,
              user_reference, user_id, photo_url, moderation_status, is_demo, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            reportId,
            problemId,
            problemId,
            description,
            category,
            latitude,
            longitude,
            userReference,
            userId,
            photoUrl,
            'pending',
            demoInt,
            now,
          );

          db.prepare(
            `INSERT INTO problem_events (
              id, problem_id, event_type, actor_role, actor_id, old_status, new_status, note, created_at
            ) VALUES (?, ?, 'created', 'user', ?, NULL, 'Новое', ?, ?)`,
          ).run(eventId, problemId, userId, 'Обращение зарегистрировано пользователем', now);

          const row = db
            .prepare(
              `SELECT ${PROBLEM_SELECT_COLUMNS}
               FROM problems WHERE id = ?`,
            )
            .get(problemId) as unknown as ProblemRow;

          return mapProblemRow(row);
        });

        res.status(201).json(created);
      } catch (err) {
        deleteUploadedPhoto(photoUrl);
        console.error('Failed to persist problem:', err);
        res.status(500).json({error: 'Не удалось сохранить обращение в базе данных.'});
      }
    },
  );

  // Attach a confirming Report to an existing Problem instead of creating a duplicate marker
  router.post(
    '/problems/:id/reports',
    createProblemLimiter,
    uploadPhotoMiddleware.single('photo'),
    (req, res) => {
      const targetProblemId = req.params.id;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const description = sanitizePlainText(body.description);
      const rawCategory =
        typeof body.category === 'string' && body.category.trim().length > 0
          ? body.category.trim()
          : undefined;
      const latitude = Number(body.latitude);
      const longitude = Number(body.longitude);
      const rawUserRef = sanitizePlainText(body.user_reference);

      if (description.length < 10 || description.length > 1000) {
        res.status(400).json({error: 'Описание должно содержать от 10 до 1000 символов.'});
        return;
      }
      if (rawCategory !== undefined && !isValidCategory(rawCategory)) {
        res.status(400).json({error: 'Указана недопустимая категория.'});
        return;
      }
      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180
      ) {
        res.status(400).json({error: 'Указаны некорректные координаты.'});
        return;
      }

      const distanceFromCampus = haversineDistanceMeters(
        latitude,
        longitude,
        serverConfig.campus.centerLat,
        serverConfig.campus.centerLng,
      );
      if (distanceFromCampus > serverConfig.campus.radiusMeters) {
        res.status(400).json({
          error: `Координаты находятся за пределами территории кампуса (${serverConfig.campus.radiusMeters} м).`,
        });
        return;
      }

      const photoSave = saveValidatedPhoto(req.file);
      if (photoSave.error) {
        res.status(400).json({error: photoSave.error});
        return;
      }

      const db = getDb();
      const demo = isDemoRequest(req);
      const demoInt = demo ? 1 : 0;
      const userId = resolveOptionalUserId(req, res);
      const reportId = crypto.randomUUID();
      const eventId = crypto.randomUUID();
      const now = new Date().toISOString();
      const photoUrl = photoSave.photoUrl ?? null;

      try {
        const result = runInTransaction(db, () => {
          const target = db
            .prepare(
              `SELECT id, title, description, category, is_hidden, merged_into_id, status
               FROM problems WHERE id = ? AND is_demo = ?`,
            )
            .get(targetProblemId, demoInt) as
            | {
                id: string;
                title: string;
                description: string;
                category: Problem['category'];
                is_hidden: number;
                merged_into_id: string | null;
                status: string;
              }
            | undefined;

          if (
            !target ||
            target.is_hidden === 1 ||
            target.merged_into_id !== null ||
            target.status === 'Отклонено'
          ) {
            return null;
          }

          const reportCategory = isValidCategory(rawCategory)
            ? rawCategory
            : target.category;

          db.prepare(
            `INSERT INTO reports (
              id, problem_id, original_problem_id, description, category, latitude, longitude,
              user_reference, user_id, photo_url, moderation_status, is_demo, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            reportId,
            targetProblemId,
            targetProblemId,
            description,
            reportCategory,
            latitude,
            longitude,
            rawUserRef.length > 0 ? rawUserRef.slice(0, 80) : null,
            userId,
            photoUrl,
            'pending',
            demoInt,
            now,
          );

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
            ) VALUES (?, ?, 'report_attached', 'user', ?, ?, ?, ?, ?)`,
          ).run(
            eventId,
            targetProblemId,
            userId,
            target.status,
            target.status,
            `Добавлено подтверждение (всего обращений: ${nextCount})`,
            now,
          );

          const updatedProblem = db
            .prepare(
              `SELECT ${PROBLEM_SELECT_COLUMNS}
               FROM problems WHERE id = ?`,
            )
            .get(targetProblemId) as unknown as ProblemRow;

          const createdReport = db
            .prepare(
              `SELECT id, problem_id, original_problem_id, description, category, latitude, longitude,
                      user_reference, user_id, photo_url, moderation_status, created_at
               FROM reports WHERE id = ?`,
            )
            .get(reportId) as unknown as ProblemReport;

          return {
            problem: mapProblemRow(updatedProblem),
            report: createdReport,
          };
        });

        if (!result) {
          deleteUploadedPhoto(photoUrl);
          res.status(404).json({error: 'Целевая проблема не найдена или недоступна.'});
          return;
        }

        res.status(201).json(result);
      } catch (err) {
        deleteUploadedPhoto(photoUrl);
        console.error('Failed to attach report:', err);
        res.status(500).json({error: 'Не удалось прикрепить подтверждение.'});
      }
    },
  );

  return router;
}
