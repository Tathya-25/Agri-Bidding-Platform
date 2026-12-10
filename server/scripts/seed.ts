// `npm run seed [-- --force]`: wipe the database and load the demo dataset.
// Refuses to run when real (non-demo) accounts exist unless --force is given.
// Safe while the server is running (WAL + busy_timeout); everyone gets signed out.
import { config } from '../config.ts';
import { openDatabase } from '../db/connection.ts';
import { DEMO_PASSWORD } from '../db/demo.ts';
import { migrate } from '../db/migrate.ts';
import { hasNonDemoUsers, seedDemoData } from '../db/seed.ts';
import { hashPassword } from '../services/auth.ts';

const force = process.argv.includes('--force');

const db = openDatabase(config.dbPath);
try {
  migrate(db);
  if (hasNonDemoUsers(db) && !force) {
    console.error(
      `Refusing to seed: ${config.dbPath} contains real (non-demo) accounts, and seeding WIPES ALL DATA.\n` +
        'Run `npm run backup` first, then `npm run seed -- --force` if you really want to reset.',
    );
    process.exitCode = 1;
  } else {
    const summary = seedDemoData(db, { uploadsDir: config.uploadsDir, passwordHash: await hashPassword(DEMO_PASSWORD) });
    console.log(`Seeded ${config.dbPath}`);
    console.log(JSON.stringify(summary, null, 2));
    console.log(`\nDemo logins (password "${DEMO_PASSWORD}"):`);
    for (const u of db.prepare('SELECT email, role, display_name FROM users ORDER BY role DESC, email').all() as {
      email: string;
      role: string;
      display_name: string;
    }[]) {
      console.log(`  ${u.role.padEnd(8)} ${u.email.padEnd(26)} ${u.display_name}`);
    }
    if (!config.demoMode) console.log('\nTip: set DEMO_MODE=true to show one-click demo logins on the sign-in page.');
  }
} finally {
  db.close();
}
