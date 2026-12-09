import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { HttpError } from './cases.js';
import { selectPerson, saveProfile, profileFor, menuViews } from './identity.js';

import { allows } from './access.js';

const derive = promisify(scrypt);
const parameters = {N: 2 ** 17, r: 8, p: 1, maxmem: 160 * 1024 * 1024};
const dummySalt = randomBytes(16);
const usernamePattern = /^[a-z0-9][a-z0-9._-]{2,39}$/;
const normalizedUser = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const validPassword = value => typeof value === 'string' && value.length >= 15 && value.length <= 128;
const denied = () => new HttpError(401, 'Usuario o contraseña incorrectos.');

export async function passwordHash(password) {
  const salt = randomBytes(16);
  const digest = await derive(password, salt, 32, parameters);
  return salt.toString('hex') + ':' + digest.toString('hex');
}

async function checkPassword(password, stored) {
  const [salt, digest] = stored?.split(':') ?? [];
  const derived = await derive(password, salt ? Buffer.from(salt, 'hex') : dummySalt, 32, parameters);
  return Boolean(digest) && timingSafeEqual(Buffer.from(digest, 'hex'), derived);
}

export async function authenticate(db, data, previousToken) {
  const username = normalizedUser(data.username);
  if (!usernamePattern.test(username) || !validPassword(data.password)) throw denied();
  const user = db.prepare("SELECT id, password_hash, enabled FROM users WHERE username = ? AND role = 'office'").get(username);
  const valid = await checkPassword(data.password, user?.password_hash);
  if (!valid || !user.enabled) throw denied();
  const current = db.prepare("SELECT password_hash, enabled FROM users WHERE id = ? AND role = 'office'").get(user.id);
  if (!current?.enabled || current.password_hash !== user.password_hash) throw denied();
  return selectPerson(db, user.id, previousToken);
}

export async function updatePassword(db, user, data, token) {
  if (!validPassword(data.password)) throw new HttpError(400, 'Elegí una contraseña de 15 a 128 caracteres.');
  const row = db.prepare("SELECT password_hash FROM users WHERE id = ? AND enabled = 1 AND role = 'office'").get(user.id);
  if (!row || !validPassword(data.current) || !await checkPassword(data.current, row.password_hash)) {
    throw new HttpError(400, 'La contraseña actual no coincide.');
  }
  if (data.current === data.password) throw new HttpError(400, 'Elegí una contraseña distinta a la actual.');
  const hash = await passwordHash(data.password);
  db.exec('BEGIN IMMEDIATE');
  try {
    const updated = db.prepare("UPDATE users SET password_hash = ?, must_change = 0 WHERE id = ? AND enabled = 1 AND role = 'office' AND password_hash = ?")
      .run(hash, user.id, row.password_hash);
    if (!updated.changes) throw new HttpError(409, 'La cuenta cambió. Volvé a ingresar.');
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return selectPerson(db, user.id, token);
}

function permissionsChanged(previous, current) {
  return previous.role !== current.role || [...menuViews].some(view => allows(previous, view) !== allows(current, view));
}

function auditAccount(db, actor, previous, profile, reset) {
  const events = [];
  if (!previous || (previous.role === 'office' && profile.role === 'office' && !previous.username)) events.push('created');
  else {
    if (previous.enabled && !profile.enabled) events.push('disabled');
    if (permissionsChanged(previous, profile)) events.push('permissions');
    if (reset) events.push('password_reset');
  }
  const timestamp = new Date().toISOString();
  const record = db.prepare(`
    INSERT INTO account_audit (actor_id, actor_name, account_id, account_name, event, timestamp)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const event of events) {
    record.run(actor?.id ?? null, actor?.name ?? 'Consola del servidor', profile.id, profile.name, event, timestamp);
  }
}

export function accountAudit(db, cursor) {
  const before = cursor == null ? null : Number(cursor);
  if (before !== null && (!/^\d+$/.test(cursor) || !Number.isSafeInteger(before) || before <= 0)) {
    throw new HttpError(400, 'La página de auditoría no es válida.');
  }
  const rows = db.prepare(`
    SELECT id, actor_name, account_name, event, timestamp
    FROM account_audit WHERE (? IS NULL OR id < ?) ORDER BY id DESC LIMIT 51
  `).all(before, before);
  const entries = rows.slice(0, 50);
  return {entries, next:rows.length > 50 ? entries.at(-1).id : null};
}

export async function saveAccount(db, data, id, bootstrap = false, actorId) {
  const agendaOnly = !bootstrap && data.role === 'technician';
  const username = normalizedUser(data.username);
  if (!agendaOnly && !usernamePattern.test(username)) throw new HttpError(400, 'Usá entre 3 y 40 letras sin acento, números, puntos, guiones o guiones bajos.');
  const reset = !agendaOnly && data.reset === true;
  const temporary = reset ? randomBytes(18).toString('base64url') : null;
  const hash = temporary ? await passwordHash(temporary) : null;
  db.exec('BEGIN IMMEDIATE');
  try {
    const actor = actorId === undefined ? null : profileFor(db, actorId);
    if (!bootstrap && (!actor?.enabled || actor.role !== 'office' || !actor.is_admin || actor.must_change)) {
      throw new HttpError(403, 'Solo Sistemas puede administrar cuentas.');
    }
    const previous = id === undefined ? null : profileFor(db, id);
    if (id !== undefined && !previous) throw new HttpError(404, 'Perfil no encontrado.');
    if (previous?.is_admin && !bootstrap) throw new HttpError(403, 'Las cuentas de Sistemas se administran desde el servidor.');
    if (!agendaOnly && db.prepare('SELECT id FROM users WHERE username = ? AND id != ?').get(username, id ?? 0)) {
      throw new HttpError(409, 'Ese usuario ya está en uso.');
    }
    if (!agendaOnly && (!previous?.username || !previous.enabled || previous.role !== 'office') && data.enabled !== false && !reset) {
      throw new HttpError(400, 'Generá una contraseña temporal para habilitar la cuenta.');
    }
    const profile = saveProfile(db, agendaOnly ? {...data, views:null} : data, id);
    const enabled = data.enabled !== false;
    db.prepare(`
      UPDATE users SET username = CASE WHEN ? THEN username ELSE ? END, enabled = ?, is_admin = ?,
        password_hash = COALESCE(?, password_hash), must_change = CASE WHEN ? THEN 1 ELSE must_change END
      WHERE id = ?
    `).run(Number(agendaOnly), username, Number(enabled), Number(bootstrap), hash, Number(reset), profile.id);
    if (agendaOnly || reset || !enabled || previous?.username !== username) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(profile.id);
    }
    const saved = profileFor(db, profile.id);
    auditAccount(db, actor, previous, saved, reset);
    db.exec('COMMIT');
    return {...saved, ...(temporary && {temporary})};
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
