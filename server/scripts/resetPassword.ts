// `npm run reset-password -- <email> [newPassword]`
// There is no email on an offline LAN, so an administrator resets passwords here.
// Without a new password, a random one is generated and printed. All of the
// user's sessions are revoked, so any device still signed in is signed out.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { config } from '../config.ts';
import { openDatabase, runInImmediateTransaction } from '../db/connection.ts';
import { deleteUserSessions, hashPassword } from '../services/auth.ts';

const [emailArg, passwordArg] = process.argv.slice(2).filter((a) => !a.startsWith('--'));

if (!emailArg) {
  console.error('Usage: npm run reset-password -- <email> [newPassword]');
  process.exit(1);
}
if (passwordArg !== undefined && (passwordArg.length < 8 || passwordArg.length > 72)) {
  console.error('The new password must be 8–72 characters.');
  process.exit(1);
}
if (!fs.existsSync(config.dbPath)) {
  console.error(`No database at ${config.dbPath}.`);
  process.exit(1);
}

const email = emailArg.trim().toLowerCase();
// 12 chars from an unambiguous alphabet (no 0/O, 1/l/I).
const ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newPassword = passwordArg ?? Array.from(crypto.randomBytes(12), (b) => ALPHABET[b % ALPHABET.length]).join('');
const hash = await hashPassword(newPassword);

const db = openDatabase(config.dbPath);
try {
  const result = runInImmediateTransaction(db, () => {
    const user = db.prepare('SELECT id, email FROM users WHERE email = ?').get(email) as { id: string; email: string } | undefined;
    if (!user) return null;
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.id);
    return { email: user.email, revoked: deleteUserSessions(db, user.id) };
  });
  if (!result) {
    console.error(`No account with email ${email}.`);
    process.exitCode = 1;
  } else {
    console.log(`Password reset for ${result.email}; ${result.revoked} session(s) signed out.`);
    if (!passwordArg) console.log(`New password: ${newPassword}`);
  }
} finally {
  db.close();
}
