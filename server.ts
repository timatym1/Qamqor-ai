import express, {type NextFunction, type Request, type Response} from 'express';
import fs from 'node:fs';
import multer from 'multer';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {serverConfig} from './server/config.ts';
import {getDb, initDb} from './server/db.ts';
import {createAdminRouter} from './server/routes/admin.ts';
import {createDemoRouter} from './server/routes/demo.ts';
import {createPublicRouter} from './server/routes/public.ts';
import type {PublicCampusConfig} from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp(dbPath?: string) {
  initDb(dbPath);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({limit: '1mb'}));

  app.get('/api/health', (_req, res) => {
    const db = getDb();
    const row = db
      .prepare('SELECT COUNT(*) AS problemCount FROM problems WHERE is_demo = 0')
      .get() as {problemCount: number};

    res.json({
      status: 'ok',
      service: 'qamqor-ai',
      database: 'sqlite',
      problemCount: row.problemCount,
      problemsApiReady: true,
      aiConfigured: Boolean(serverConfig.geminiApiKey),
      demoModeEnabled: serverConfig.demoModeEnabled,
    });
  });

  app.get('/api/config', (_req, res) => {
    const payload: PublicCampusConfig = {
      campusName: serverConfig.campus.campusName,
      centerLat: serverConfig.campus.centerLat,
      centerLng: serverConfig.campus.centerLng,
      defaultZoom: serverConfig.campus.defaultZoom,
      radiusMeters: serverConfig.campus.radiusMeters,
      tileUrl: serverConfig.campus.tileUrl,
      maxUploadMb: serverConfig.maxUploadMb,
      demoModeEnabled: serverConfig.demoModeEnabled,
    };
    res.json(payload);
  });

  app.use('/api/demo', createDemoRouter());
  app.use('/api', createPublicRouter());
  app.use('/api/admin', createAdminRouter());

  // Secure uploaded image serving with path confinement & nosniff header
  app.get('/uploads/:filename', (req, res) => {
    const safeName = path.basename(req.params.filename);
    if (!/^[a-f0-9-]+\.(jpg|png|webp)$/i.test(safeName)) {
      res.status(400).json({error: 'Некорректное имя файла.'});
      return;
    }

    const baseDir = path.resolve(serverConfig.uploadDir);
    const resolved = path.resolve(baseDir, safeName);
    if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({error: 'Файл не найден.'});
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(resolved);
  });

  // Return structured JSON for /api/* errors and Multer upload failures
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({
          error: `Размер файла превышает допустимый лимит ${serverConfig.maxUploadMb} МБ.`,
        });
        return;
      }
      res.status(400).json({error: 'Ошибка загрузки изображения.'});
      return;
    }

    if (req.path.startsWith('/api')) {
      console.error('Unhandled API error:', err);
      res.status(500).json({error: 'Внутренняя ошибка сервера.'});
      return;
    }

    next(err);
  });

  return app;
}

async function startServer() {
  const app = createApp();

  if (serverConfig.nodeEnv !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('/{*splat}', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(serverConfig.port, '0.0.0.0', () => {
    console.log(`QAMQOR AI running on http://0.0.0.0:${serverConfig.port}`);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  startServer().catch((err) => {
    console.error('Failed to start QAMQOR AI server:', err);
    process.exit(1);
  });
}
