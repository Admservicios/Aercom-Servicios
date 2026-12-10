import { createHash, randomBytes } from 'node:crypto';
import { HttpError } from './cases.js';
import { workProfiles, workEmails } from './public/workflow-model.js';

const hashToken = token => createHash('sha256').update(token).digest('hex');
const duration = 12 * 60 * 60;

export function people(db) {
  return db.prepare('SELECT id, name FROM users ORDER BY name COLLATE NOCASE, id').all();
}

export const menuViews = new Set(['/', '/mis-pendientes', '/cotizaciones', '/pedidos', '/agenda',
  '/facturacion', '/pantalla-oficina', '/abonados', '/terceros', '/equipos-internos']);

function readProfile({menu_views, ...person}) {
  return {...person, views:menu_views ? JSON.parse(menu_views) : null};
}

const profileColumns = 'id, name, role, menu_views, username, enabled, is_admin, must_change, home_view, work_profile, office_email';

export function profiles(db) {
  return db.prepare('SELECT ' + profileColumns + ' FROM users ORDER BY name COLLATE NOCASE, id').all().map(readProfile);
}

export function profileFor(db, id) {
  const row = db.prepare('SELECT ' + profileColumns + ' FROM users WHERE id = ?').get(id);
  return row && readProfile(row);
}

function profileName(name) {
  name = typeof name === 'string' ? name.trim().normalize('NFC') : '';
  if (!name || name.length > 120 || /[\p{Cc}]/u.test(name)) throw new HttpError(400, 'Ingresá un nombre de hasta 120 caracteres.');
  return name;
}

function profileRole(role) {
  if (!['office', 'technician'].includes(role)) throw new HttpError(400, 'Elegí Oficina o Técnico.');
  return role;
}

export function addPerson(db, name, role = 'office', views = null) {
  name = profileName(name);
  role = profileRole(role);
  const row = db.prepare(`
    INSERT INTO users (name, role, menu_views) SELECT ?, ?, ? WHERE NOT EXISTS (
      SELECT 1 FROM users WHERE name = ? COLLATE NOCASE
    ) RETURNING id, name
  `).get(name, role, views, name);
  if (!row) throw new HttpError(400, 'Ese nombre ya figura en la lista. Usá un nombre distintivo.');
  return row;
}

export function saveProfile(db, data, id) {
  const name = profileName(data.name);
  const role = profileRole(data.role);
  let views = null;
  if (data.views != null) {
    if (!Array.isArray(data.views) || !data.views.length || data.views.length > menuViews.size ||
        data.views.some(view => !menuViews.has(view))) throw new HttpError(400, 'Elegí al menos una pantalla válida.');
    views = JSON.stringify([...new Set(data.views)]);
  }
  const before = id === undefined ? null : profileFor(db, id);
  if (id !== undefined && !before) throw new HttpError(404, 'Perfil no encontrado.');
  const allowed = Array.isArray(data.views) ? data.views : Object.hasOwn(data, 'views') ? [...menuViews] : before?.views ?? [...menuViews];
  const workProfile = role === 'office' ? data.work_profile ?? before?.work_profile ?? '' : '';
  let home = role === 'office' ? data.home_view ?? before?.home_view ?? '' : '';
  let email;
  try {
    email = role === 'office' ? workEmails(data.office_email ?? before?.office_email) : '';
    if (email.includes(';')) throw new Error('Ingresá un único correo interno.');
  } catch (error) { throw new HttpError(400, error.message); }
  if (workProfile && !Object.hasOwn(workProfiles, workProfile)) throw new HttpError(400, 'Elegí un perfil operativo válido.');
  if (home && !allowed.includes(home) && !(home === '/ajustes' && before?.is_admin)) {
    if (Object.hasOwn(data, 'home_view')) throw new HttpError(400, 'Elegí una pantalla de inicio habilitada.');
    home = '';
  }
  if (id === undefined) {
    const person = addPerson(db, name, role, views);
    db.prepare('UPDATE users SET home_view = ?, work_profile = ?, office_email = ? WHERE id = ?').run(home, workProfile, email, person.id);
    return profileFor(db, person.id);
  }
  const row = db.prepare(`
    UPDATE users SET name = ?, role = ?, menu_views = CASE WHEN ? THEN ? ELSE menu_views END, home_view = ?, work_profile = ?, office_email = ?
    WHERE id = ? AND NOT EXISTS (SELECT 1 FROM users WHERE name = ? COLLATE NOCASE AND id != ?)
      AND (? = 'technician' OR NOT EXISTS (
        SELECT 1 FROM actions WHERE owner_id = ? AND kind = 'Agendar visita' AND status != 'Completada'
      ))
    RETURNING id, name, role, menu_views, home_view, work_profile, office_email
  `).get(name, role, Object.hasOwn(data, 'views') ? 1 : 0, views, home, workProfile, email, id, name, id, role, id);
  if (!row) throw new HttpError(400, 'Revisá el nombre. Si el perfil tiene visitas pendientes, reasignalas antes de pasarlo a Oficina.');
  return readProfile(row);
}

export function selectPerson(db, id, previousToken) {
  if (!Number.isSafeInteger(id)) return null;
  const person = db.prepare('SELECT id, name FROM users WHERE id = ?').get(id);
  if (!person) return null;
  const token = randomBytes(32).toString('hex');
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now());
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(hashToken(token), person.id, Date.now() + duration * 1000);
    if (previousToken) clearSelection(db, previousToken);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return { token, person };
}

export function sessionUser(db, token) {
  return db.prepare(`
    SELECT users.id, users.name FROM sessions
    JOIN users ON users.id = sessions.user_id WHERE token = ? AND expires > ?
  `).get(hashToken(token), Date.now());
}

export function clearSelection(db, token) {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(hashToken(token));
}

export function sessionCookie(token) {
  const secure = process.env.AERCOM_SECURE_COOKIE === '1' ? '; Secure' : '';
  return `aercom_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token ? duration : 0}${secure}`;
}
