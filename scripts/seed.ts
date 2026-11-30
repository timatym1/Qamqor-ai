import crypto from 'node:crypto';
import {DEMO_PROBLEMS} from '../src/data/demoProblems.ts';
import {closeDb, initDb, runInTransaction} from '../server/db.ts';

function seedDatabase() {
  const shouldReset = process.argv.includes('--reset');
  const db = initDb();
  const existing = db.prepare('SELECT COUNT(*) AS count FROM problems').get() as {
    count: number;
  };

  if (existing.count > 0 && !shouldReset) {
    console.log(
      `Seed skipped: database already contains ${existing.count} problems. Use "npm run seed -- --reset" to reload DEMO DATA.`,
    );
    closeDb();
    return;
  }

  runInTransaction(db, () => {
    if (shouldReset) {
      db.exec('DELETE FROM duplicate_dismissals;');
      db.exec('DELETE FROM reports;');
      db.exec('DELETE FROM problems;');
    }

    const insertProblem = db.prepare(
      `INSERT INTO problems (
        id, title, description, category, latitude, longitude, status,
        photo_url, report_count, merged_into_id, is_hidden, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    const insertReport = db.prepare(
      `INSERT INTO reports (
        id, problem_id, original_problem_id, description, category, latitude, longitude,
        user_reference, photo_url, moderation_status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const item of DEMO_PROBLEMS) {
      const problemId = crypto.randomUUID();
      insertProblem.run(
        problemId,
        item.title,
        item.description,
        item.category,
        item.latitude,
        item.longitude,
        item.status,
        item.photo_url,
        item.report_count,
        null,
        0,
        item.created_at,
        item.updated_at,
      );

      for (let i = 0; i < item.report_count; i++) {
        insertReport.run(
          crypto.randomUUID(),
          problemId,
          problemId,
          i === 0
            ? item.description
            : `[DEMO DATA] Повторное подтверждение #${i + 1}: ${item.title}`,
          item.category,
          item.latitude,
          item.longitude,
          'DEMO DATA',
          null,
          item.status === 'Новое' || item.status === 'На проверке' ? 'pending' : 'approved',
          item.created_at,
        );
      }
    }
  });

  console.log(`Seeded ${DEMO_PROBLEMS.length} [DEMO DATA] campus problems into SQLite.`);
  closeDb();
}

seedDatabase();
