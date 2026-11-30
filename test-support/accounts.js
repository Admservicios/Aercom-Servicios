import { randomBytes } from 'node:crypto';
import { passwordHash } from '../accounts.js';

const password = randomBytes(18).toString('base64url');
export const credentials = person => ({username:'prueba-' + person.id, password});
export async function enableTestAccounts(db, people, adminId) {
  const hash = await passwordHash(password);
  const update = db.prepare('UPDATE users SET username = ?, password_hash = ?, enabled = 1, is_admin = ? WHERE id = ?');
  for (const person of people) update.run(credentials(person).username, hash, Number(person.id === adminId), person.id);
}
