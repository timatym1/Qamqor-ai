import crypto from 'node:crypto';
import {Router} from 'express';
import type {
  AiAnalyzeResponse,
  Problem,
  ProblemReport,
} from '../../src/shared/types.ts';
import {findPotentialDuplicates, suggestCategory} from '../ai.ts';
import {serverConfig} from '../config.ts';
import {getDb, runInTransaction} from '../db.ts';
import {createRateLimiter} from '../rateLimit.ts';
import {deleteUploadedPhoto, saveValidatedPhoto, uploadPhotoMiddleware} from '../upload.ts';
import {
  haversineDistanceMeters,
  isValidCategory,
  isValidStatus,
  sanitizePlainText,
  validateCreateProblemInput,
} from '../validation.ts';

interface ProblemRow {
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
  created_at: string;
  updated_at: string;
}

export function mapProblemRow(row: ProblemRow): Problem {
  return {
    ...row,
    is_hidden: Boolean(row.is_hidden),
  };
}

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

export function createPublicRouter(): Router {
  const router = Router();

  router.get('/problems', (req, res) => {
    const db = getDb();
    const conditions: string[] = [
      'is_hidden = 0',
      'merged_into_id IS NULL',
      "status != 'Отклонено'",
    ];
    const params: (string | number)[] = [];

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

    const search = sanitizePlainText(req.query.search);
    if (search.length > 0) {
      conditions.push('(lower(title) LIKE ? OR lower(description) LIKE ?)');
      const pattern = `%${search.toLowerCase()}%`;
      params.push(pattern, pattern);
    }

    const sql = `
      SELECT id, title, description, category, latitude, longitude, status,
             photo_url, report_count, merged_into_id, is_hidden, created_at, updated_at
      FROM problems
      WHERE ${conditions.join(' AND ')}
      ORDER BY created_at DESC
      LIMIT 500
    `;

    const rows = db.prepare(sql).all(...params) as unknown as ProblemRow[];
    res.json(rows.map(mapProblemRow));
  });

  router.get('/problems/:id', (req, res) => {
    const db = getDb();
    const row = db
      .prepare(
        `SELECT id, title, description, category, latitude, longitude, status,
                photo_url, report_count, merged_into_id, is_hidden, created_at, updated_at
         FROM problems
         WHERE id = ? AND is_hidden = 0 AND merged_into_id IS NULL AND status != 'Отклонено'`,
      )
      .get(req.params.id) as unknown as ProblemRow | undefined;

    if (!row) {
      res.status(404).json({error: 'Обращение не найдено.'});
      return;
    }

    const reports = db
      .prepare(
        `SELECT id, problem_id, original_problem_id, description, category, latitude, longitude,
                user_reference, photo_url, moderation_status, created_at
         FROM reports
         WHERE problem_id = ? AND moderation_status != 'hidden'
         ORDER BY created_at DESC`,
      )
      .all(row.id) as unknown as ProblemReport[];

    res.json({
      problem: mapProblemRow(row),
      reports,
    });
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

    let similarProblems: AiAnalyzeResponse['similarProblems'] = [];
    if (hasCoords) {
      const db = getDb();
      const rows = db
        .prepare(
          `SELECT id, title, description, category, latitude, longitude, status,
                  photo_url, report_count, merged_into_id, is_hidden, created_at, updated_at
           FROM problems
           WHERE is_hidden = 0 AND merged_into_id IS NULL AND status != 'Отклонено'
           ORDER BY created_at DESC
           LIMIT 500`,
        )
        .all() as unknown as ProblemRow[];

      const categoryForSearch = isValidCategory(rawCategory)
        ? rawCategory
        : categorization.suggestedCategory;

      similarProblems = await findPotentialDuplicates(
        {
          title,
          description,
          category: categoryForSearch,
          latitude,
          longitude,
        },
        rows.map(mapProblemRow),
      );
    }

    const payload: AiAnalyzeResponse = {
      categorization,
      similarProblems,
    };

    res.json(payload);
  });

  router.post(
    '/problems',
    createProblemLimiter,
    uploadPhotoMiddleware.single('photo'),
    (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const validation = validateCreateProblemInput(body);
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
      const problemId = crypto.randomUUID();
      const reportId = crypto.randomUUID();
      const now = new Date().toISOString();
      const {title, description, category, latitude, longitude, userReference} =
        validation.data;
      const photoUrl = photoSave.photoUrl ?? null;

      try {
        const created = runInTransaction(db, () => {
          db.prepare(
            `INSERT INTO problems (
              id, title, description, category, latitude, longitude, status,
              photo_url, report_count, merged_into_id, is_hidden, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
            now,
            now,
          );

          db.prepare(
            `INSERT INTO reports (
              id, problem_id, original_problem_id, description, category, latitude, longitude,
              user_reference, photo_url, moderation_status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            reportId,
            problemId,
            problemId,
            description,
            category,
            latitude,
            longitude,
            userReference,
            photoUrl,
            'pending',
            now,
          );

          const row = db
            .prepare(
              `SELECT id, title, description, category, latitude, longitude, status,
                      photo_url, report_count, merged_into_id, is_hidden, created_at, updated_at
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
      const rawCategory = body.category;
      const latitude = Number(body.latitude);
      const longitude = Number(body.longitude);
      const rawUserRef = sanitizePlainText(body.user_reference);

      if (description.length < 10 || description.length > 1000) {
        res.status(400).json({error: 'Описание должно содержать от 10 до 1000 символов.'});
        return;
      }
      if (!isValidCategory(rawCategory)) {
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
      const reportId = crypto.randomUUID();
      const now = new Date().toISOString();
      const photoUrl = photoSave.photoUrl ?? null;

      try {
        const result = runInTransaction(db, () => {
          const target = db
            .prepare(
              `SELECT id, is_hidden, merged_into_id, status FROM problems WHERE id = ?`,
            )
            .get(targetProblemId) as
            | {id: string; is_hidden: number; merged_into_id: string | null; status: string}
            | undefined;

          if (
            !target ||
            target.is_hidden === 1 ||
            target.merged_into_id !== null ||
            target.status === 'Отклонено'
          ) {
            return null;
          }

          db.prepare(
            `INSERT INTO reports (
              id, problem_id, original_problem_id, description, category, latitude, longitude,
              user_reference, photo_url, moderation_status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            reportId,
            targetProblemId,
            targetProblemId,
            description,
            rawCategory,
            latitude,
            longitude,
            rawUserRef.length > 0 ? rawUserRef.slice(0, 80) : null,
            photoUrl,
            'pending',
            now,
          );

          const countRow = db
            .prepare(
              `SELECT COUNT(*) AS cnt FROM reports WHERE problem_id = ? AND moderation_status != 'hidden'`,
            )
            .get(targetProblemId) as {cnt: number};

          db.prepare(
            `UPDATE problems SET report_count = ?, updated_at = ? WHERE id = ?`,
          ).run(Math.max(1, countRow.cnt), now, targetProblemId);

          const updatedProblem = db
            .prepare(
              `SELECT id, title, description, category, latitude, longitude, status,
                      photo_url, report_count, merged_into_id, is_hidden, created_at, updated_at
               FROM problems WHERE id = ?`,
            )
            .get(targetProblemId) as unknown as ProblemRow;

          const createdReport = db
            .prepare(
              `SELECT id, problem_id, original_problem_id, description, category, latitude, longitude,
                      user_reference, photo_url, moderation_status, created_at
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
