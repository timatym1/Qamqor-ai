import {closeDb, initDb} from '../server/db.ts';
import {ensureDemoSeeded, resetDemoDataset} from '../server/demoSeed.ts';

function seedDatabase() {
  const shouldReset = process.argv.includes('--reset');
  const db = initDb();

  // Clean up legacy unscoped [DEMO DATA] rows if any exist in real table from earlier setup
  db.exec(`
    DELETE FROM problem_events
    WHERE problem_id IN (
      SELECT id FROM problems WHERE is_demo = 0 AND id LIKE 'demo-problem-%'
    );
    DELETE FROM reports WHERE is_demo = 0 AND user_reference = 'DEMO DATA';
    DELETE FROM problems WHERE is_demo = 0 AND id LIKE 'demo-problem-%';
  `);

  if (shouldReset) {
    const result = resetDemoDataset(db);
    console.log(
      `Reset isolated DEMO dataset: ${result.seededProblems} problems, ${result.seededReports} reports (is_demo = 1).`,
    );
  } else {
    ensureDemoSeeded(db);
    const countRow = db
      .prepare('SELECT COUNT(*) AS count FROM problems WHERE is_demo = 1')
      .get() as {count: number};
    console.log(`Demo dataset ready (${countRow.count} isolated demo problems).`);
  }

  closeDb();
}

seedDatabase();
