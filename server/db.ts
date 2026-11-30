import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {serverConfig} from './config.ts';

let dbInstance: DatabaseSync | null = null;
let currentDbPath: string | null = null;

function applySchema(db: DatabaseSync): void {
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS admins (
      id TEXT PRIMARY KEY,
      login TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('admin')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS problems (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 5 AND 100),
      description TEXT NOT NULL CHECK (length(trim(description)) BETWEEN 10 AND 1000),
      category TEXT NOT NULL CHECK (category IN (
        'Инфраструктура',
        'Освещение',
        'Чистота / мусор',
        'Безопасность общественной среды',
        'Другое'
      )),
      latitude REAL NOT NULL CHECK (latitude BETWEEN -90 AND 90),
      longitude REAL NOT NULL CHECK (longitude BETWEEN -180 AND 180),
      status TEXT NOT NULL DEFAULT 'Новое' CHECK (status IN (
        'Новое',
        'На проверке',
        'Подтверждено',
        'Передано',
        'Решено',
        'Отклонено'
      )),
      photo_url TEXT,
      report_count INTEGER NOT NULL DEFAULT 1 CHECK (report_count >= 1),
      merged_into_id TEXT REFERENCES problems(id) ON DELETE SET NULL,
      is_hidden INTEGER NOT NULL DEFAULT 0 CHECK (is_hidden IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      problem_id TEXT NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
      original_problem_id TEXT,
      description TEXT NOT NULL CHECK (length(trim(description)) BETWEEN 10 AND 1000),
      category TEXT NOT NULL DEFAULT 'Другое' CHECK (category IN (
        'Инфраструктура',
        'Освещение',
        'Чистота / мусор',
        'Безопасность общественной среды',
        'Другое'
      )),
      latitude REAL NOT NULL DEFAULT 0 CHECK (latitude BETWEEN -90 AND 90),
      longitude REAL NOT NULL DEFAULT 0 CHECK (longitude BETWEEN -180 AND 180),
      user_reference TEXT,
      photo_url TEXT,
      moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (
        moderation_status IN ('pending', 'approved', 'hidden', 'merged')
      ),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS duplicate_dismissals (
      problem_a_id TEXT NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
      problem_b_id TEXT NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (problem_a_id, problem_b_id)
    );
  `);

  const reportColumns = db.prepare('PRAGMA table_info(reports)').all() as Array<{name: string}>;
  const columnNames = new Set(reportColumns.map((col) => col.name));

  if (!columnNames.has('category')) {
    db.exec(`ALTER TABLE reports ADD COLUMN category TEXT NOT NULL DEFAULT 'Другое';`);
  }
  if (!columnNames.has('latitude')) {
    db.exec(`ALTER TABLE reports ADD COLUMN latitude REAL NOT NULL DEFAULT 0;`);
  }
  if (!columnNames.has('longitude')) {
    db.exec(`ALTER TABLE reports ADD COLUMN longitude REAL NOT NULL DEFAULT 0;`);
  }
  if (!columnNames.has('original_problem_id')) {
    db.exec(`ALTER TABLE reports ADD COLUMN original_problem_id TEXT;`);
    db.exec(`UPDATE reports SET original_problem_id = problem_id WHERE original_problem_id IS NULL;`);
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_problems_status ON problems(status);
    CREATE INDEX IF NOT EXISTS idx_problems_category ON problems(category);
    CREATE INDEX IF NOT EXISTS idx_problems_hidden ON problems(is_hidden);
    CREATE INDEX IF NOT EXISTS idx_problems_created_at ON problems(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_problems_merged_into ON problems(merged_into_id);
    CREATE INDEX IF NOT EXISTS idx_reports_problem_id ON reports(problem_id);
    CREATE INDEX IF NOT EXISTS idx_reports_original_problem_id ON reports(original_problem_id);
  `);
}

export function initDb(customPath?: string): DatabaseSync {
  const targetPath = customPath ?? serverConfig.databasePath;

  if (dbInstance && currentDbPath === targetPath) {
    return dbInstance;
  }

  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }

  if (targetPath !== ':memory:') {
    const dbDir = path.dirname(targetPath);
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, {recursive: true});
    }
  }

  if (!fs.existsSync(serverConfig.uploadDir)) {
    fs.mkdirSync(serverConfig.uploadDir, {recursive: true});
  }

  const db = new DatabaseSync(targetPath);
  applySchema(db);
  dbInstance = db;
  currentDbPath = targetPath;
  return db;
}

export function getDb(): DatabaseSync {
  if (dbInstance) {
    return dbInstance;
  }
  return initDb();
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
    currentDbPath = null;
  }
}

export function runInTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback failure if transaction was already aborted
    }
    throw err;
  }
}
