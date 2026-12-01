import {Router} from 'express';
import type {DemoResetResponse, DemoSessionResponse} from '../../src/shared/types.ts';
import {createDemoAdminToken} from '../auth.ts';
import {serverConfig} from '../config.ts';
import {getDb} from '../db.ts';
import {ensureDemoSeeded, resetDemoDataset} from '../demoSeed.ts';
import {getDemoUserSession, isSameOriginOrCustomHeader} from '../userAuth.ts';

export function createDemoRouter(): Router {
  const router = Router();

  // Strictly block all demo session/reset routes unless demoModeEnabled is active
  router.use((_req, res, next) => {
    if (!serverConfig.demoModeEnabled) {
      res.status(403).json({
        error: 'Демонстрационный режим отключён в текущей конфигурации среды.',
      });
      return;
    }
    next();
  });

  router.post('/session', (req, res) => {
    if (!isSameOriginOrCustomHeader(req)) {
      res.status(403).json({error: 'Запрос отклонён проверкой источника.'});
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const role = body.role;
    if (role !== 'user' && role !== 'admin') {
      res.status(400).json({error: 'Укажите корректную роль: user или admin.'});
      return;
    }

    const db = getDb();
    ensureDemoSeeded(db);

    if (role === 'user') {
      const {user, userToken} = getDemoUserSession();
      const payload: DemoSessionResponse = {
        role: 'user',
        demoMode: true,
        user,
        userToken,
      };
      res.json(payload);
      return;
    }

    const adminAuth = createDemoAdminToken();
    const payload: DemoSessionResponse = {
      role: 'admin',
      demoMode: true,
      adminToken: adminAuth.token,
      admin: adminAuth.admin,
    };
    res.json(payload);
  });

  router.post('/reset', (req, res) => {
    if (!isSameOriginOrCustomHeader(req)) {
      res.status(403).json({error: 'Запрос отклонён проверкой источника.'});
      return;
    }

    const db = getDb();
    const seeded = resetDemoDataset(db);
    const payload: DemoResetResponse = {
      reset: true,
      seededProblems: seeded.seededProblems,
      seededReports: seeded.seededReports,
    };
    res.json(payload);
  });

  return router;
}
