import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { initializePeople, openDatabase } from './db.js';
import { authenticate, updatePassword, saveAccount, accountAudit } from './accounts.js';
import { allows, canUseOrigin, canSeeInWorklist, requireAccess, canManageCases, canManageAction, actionViews, caseForAccount, authorizeAction } from './access.js';
import { sessionCookie, sessionUser, clearSelection, profiles, profileFor } from './identity.js';

import { HttpError, initializeCases, options, createClient, listCases, myPending, getCase, detail, createCase, updateCase, saveAction, quickActions, actionStatuses, actionQueue, agendaVisits, actionsFor } from './cases.js';

import { initializeClientRecords, listClients, clientRecord, saveClientItem, internalEquipment, createInternalEquipment, contractDeadlines, updateContractExpiry } from './client-records.js';

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/abonados', ['index.html', 'text/html']],
  ['/terceros', ['index.html', 'text/html']],
  ['/equipos-internos', ['index.html', 'text/html']],
  ['/mi-cuenta', ['index.html', 'text/html']],
  ['/ajustes', ['index.html', 'text/html']],
  ['/pantalla-oficina', ['index.html', 'text/html']],
  ['/agenda', ['index.html', 'text/html']],
  ['/pedidos', ['index.html', 'text/html']],
  ['/cotizaciones', ['index.html', 'text/html']],
  ['/facturacion', ['index.html', 'text/html']],
  ['/puestos', ['index.html', 'text/html']],
  ['/mis-visitas', ['index.html', 'text/html']],
  ['/mis-pendientes', ['index.html', 'text/html']],
  ['/nuevo', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
  ['/ingreso-industrial.webp', ['ingreso-industrial.webp', 'image/webp']],
].map(([path, [file, type]]) => [path, [readFileSync(new URL('./public/' + file, import.meta.url)), type]]));

async function readJson(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new HttpError(415, 'Formato de solicitud incorrecto.');
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 32_768) throw new HttpError(413, 'La solicitud es demasiado grande.');
    chunks.push(chunk);
  }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks)); }
  catch { throw new HttpError(400, 'Solicitud inválida.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new HttpError(400, 'Solicitud inválida.');
  return data;
}

export function createApp(path) {
  const db = openDatabase(path);
  initializePeople(db);
  initializeCases(db);
  initializeClientRecords(db);
  const attempts = new Map();
  function requireCaseOrigin(data, actor, existing) {
    if (existing) requireAccess(canUseOrigin(actor, existing.kind));
    if (data.client_id) {
      const target = db.prepare('SELECT kind FROM clients WHERE id = ?').get(Number(data.client_id));
      if (target) requireAccess(canUseOrigin(actor, target.kind));
    }
    if (data.internal_equipment_id) requireAccess(allows(actor, '/equipos-internos'));
  }
  let authInProgress = 0;
  async function protectedAuthentication(key, operation) {
    const now = Date.now();
    for (const [address, entry] of attempts) if (entry.expires <= now) attempts.delete(address);
    const entry = attempts.get(key) ?? {count:0, expires:now + 60_000};
    if (entry.count >= 12 || attempts.size >= 2048 && !attempts.has(key) || authInProgress >= 4) {
      throw new HttpError(429, 'Demasiados intentos. Probá nuevamente en un minuto.');
    }
    entry.count++;
    attempts.set(key, entry);
    authInProgress++;
    try { return await operation(); }
    finally { authInProgress--; }
  }
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    const json = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    };
    let user;
    try {
      const { pathname, searchParams } = new URL(req.url, 'http://localhost');
      const asset = assets.get(pathname) ?? (/^\/(casos|clientes)\/\d+$/.test(pathname) ? assets.get('/') : null);
      if (req.method === 'GET' && asset) {
        res.writeHead(200, { 'Content-Type': asset[1].startsWith('text/') ? asset[1] + '; charset=utf-8' : asset[1] });
        return res.end(asset[0]);
      }
      if (!pathname.startsWith('/api/')) throw new HttpError(404, 'Página no encontrada.');
      if (req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, 'Solicitud externa.');
      const token = req.headers.cookie?.match(/(?:^|;\s*)aercom_session=([a-f0-9]{64})(?:;|$)/)?.[1];
      const identity = token && sessionUser(db, token);
      user = identity && profileFor(db, identity.id);
      const address = req.socket.remoteAddress;
      if (req.method === 'POST' && pathname === '/api/login') {
        const data = await readJson(req);
        const signed = await protectedAuthentication('login:' + address, () => authenticate(db, data, token));
        res.setHeader('Set-Cookie', sessionCookie(signed.token));
        return json(200, profileFor(db, signed.person.id));
      }
      if (!user?.enabled || !user.username) throw new HttpError(401, 'Ingresá con tu usuario y contraseña.');
      if (req.method === 'GET' && pathname === '/api/me') return json(200, user);
      if (req.method !== 'GET' && req.headers['x-aercom-person'] !== String(user.id)) {
        throw new HttpError(409, 'La cuenta activa cambió en otra pestaña. Volvé a cargar antes de guardar.');
      }
      if (req.method === 'POST' && pathname === '/api/logout') {
        clearSelection(db, token);
        res.setHeader('Set-Cookie', sessionCookie(''));
        return json(200, {});
      }
      if (req.method === 'POST' && pathname === '/api/password') {
        const data = await readJson(req);
        const signed = await protectedAuthentication('password:' + user.id, () => updatePassword(db, user, data, token));
        res.setHeader('Set-Cookie', sessionCookie(signed.token));
        return json(200, profileFor(db, user.id));
      }
      requireAccess(!user.must_change);
      async function readMutation() {
        const data = await readJson(req);
        const current = sessionUser(db, token) && profileFor(db, user.id);
        if (!current?.enabled || current.must_change || JSON.stringify(current) !== JSON.stringify(user)) {
          throw new HttpError(409, 'La cuenta o sus permisos cambiaron. Volvé a cargar la página.');
        }
        return data;
      }
      if (req.method === 'GET' && pathname === '/api/account-audit') {
        requireAccess(user.is_admin);
        return json(200, accountAudit(db, searchParams.get('before')));
      }
      if (pathname === '/api/profiles' || /^\/api\/profiles\/\d+$/.test(pathname)) {
        requireAccess(user.is_admin);
        if (req.method === 'GET' && pathname === '/api/profiles') return json(200, profiles(db));
        const id = /^\/api\/profiles\/(\d+)$/.exec(pathname)?.[1];
        if ((req.method === 'POST' && !id) || (req.method === 'PUT' && id)) {
          const data = await readMutation();
          const profile = await protectedAuthentication('accounts:' + user.id, () => saveAccount(db, data, id ? Number(id) : undefined, false, user.id));
          return json(id ? 200 : 201, profile);
        }
      }
      if (pathname === '/api/internal-equipment') {
        requireAccess(allows(user, '/equipos-internos'));
        if (req.method === 'GET') return json(200, internalEquipment(db));
        if (req.method === 'POST') return json(201, createInternalEquipment(db, await readMutation()));
      }
      if (req.method === 'GET' && pathname === '/api/options') {
        const data = options(db);
        const clients = data.clients.filter(row => canUseOrigin(user, row.kind));
        const clientIds = new Set(clients.map(row => row.id));
        const users = user.role === 'technician' ? data.users.filter(row => row.id === user.id) : data.users;
        return json(200, { ...data, clients, users, equipment:data.equipment.filter(row => clientIds.has(row.client_id)),
          quickActions:quickActions.filter(kind => canManageAction(user, kind)), actionStatuses });
      }
      if (req.method === 'GET' && pathname === '/api/office-summary') {
        requireAccess(allows(user, '/pantalla-oficina'));
        const date = searchParams.get('date');
        const kinds = ['Solicitar cotización','Pedir servicio','Solicitar facturación'];
        return json(200, {
          visits:agendaVisits(db, date).filter(row => canSeeInWorklist(user, row.origin)).map(({note, observation, ...row}) => row),
          contracts:canSeeInWorklist(user, 'Abonado') ? contractDeadlines(db) : [],
          queues:kinds.map(kind => actionQueue(db, kind).filter(row => canSeeInWorklist(user, row.origin)).map(({kind, client, due_date}) => ({kind, client, due_date}))),
        });
      }
      if (req.method === 'GET' && pathname === '/api/contract-deadlines') {
        requireAccess(allows(user, '/abonados'));
        return json(200, contractDeadlines(db));
      }
      if (req.method === 'GET' && pathname === '/api/agenda') {
        requireAccess(allows(user, '/agenda'));
        return json(200, agendaVisits(db, searchParams.get('week')).filter(row => canSeeInWorklist(user, row.origin)));
      }
      if (req.method === 'GET' && pathname === '/api/queue') {
        const kind = searchParams.get('kind');
        requireAccess(Object.hasOwn(actionViews, kind) && allows(user, actionViews[kind]));
        const rows = actionQueue(db, kind).filter(row => canSeeInWorklist(user, row.origin));
        return json(200, kind === 'Pedir servicio' && !allows(user, '/agenda')
          ? rows.map(({linked_visits, ...row}) => ({...row, has_schedule:linked_visits.length > 0})) : rows);
      }
      if (req.method === 'GET' && pathname === '/api/my-visits') {
        requireAccess(allows(user, '/mis-visitas'));
        return json(200, actionQueue(db, 'Agendar visita', user.id, searchParams.get('realizadas') === '1').filter(row => canSeeInWorklist(user, row.origin)));
      }
      if (req.method === 'GET' && pathname === '/api/my-pending') {
        requireAccess(allows(user, '/mis-pendientes'));
        const rows = myPending(db, user.id).filter(row => canSeeInWorklist(user, row.origin));
        return json(200, user.role === 'technician' ? rows.filter(row => row.kind === 'Agendar visita') : rows);
      }
      if (pathname === '/api/clients') {
        if (req.method === 'GET') return json(200, listClients(db).filter(row =>
          allows(user, row.kind === 'Abonado' ? '/abonados' : '/terceros')));
        if (req.method === 'POST') {
          const data = await readMutation();
          requireAccess(allows(user, data.kind === 'Abonado' ? '/abonados' : '/terceros'));
          return json(201, createClient(db, data));
        }
      }
      const contract = /^\/api\/clients\/(\d+)\/contracts\/(\d+)$/.exec(pathname);
      if (contract && req.method === 'PUT') {
        requireAccess(allows(user, '/abonados'));
        const data = await readMutation();
        return json(200, updateContractExpiry(db, Number(contract[1]), Number(contract[2]), data, user.id));
      }
      const client = /^\/api\/clients\/(\d+)(?:\/(plants|equipment|contracts|billing))?$/.exec(pathname);
      if (client) {
        const row = clientRecord(db, Number(client[1]));
        requireAccess(allows(user, row.kind === 'Abonado' ? '/abonados' : '/terceros'));
        if (!client[2] && req.method === 'GET') {
          if (!allows(user, '/facturacion') && row.billing) row.billing = [];
          return json(200, row);
        }
        if (client[2] && req.method === 'POST') {
          if (client[2] === 'billing') requireAccess(allows(user, '/facturacion'));
          return json(201, saveClientItem(db, row.id, client[2], await readMutation()));
        }
      }
      if (pathname === '/api/cases') {
        if (req.method === 'GET') {
          requireAccess(canManageCases(user) || allows(user, '/agenda'));
          return json(200, listCases(db).filter(row => canManageCases(user)
            ? canUseOrigin(user, row.kind) : canSeeInWorklist(user, row.kind)).map(row => ({
            ...row, next:row.next?.kind && !canManageAction(user, row.next.kind) ? null : row.next,
          })));
        }
        if (req.method === 'POST') {
          requireAccess(canManageCases(user));
          const data = await readMutation();
          requireCaseOrigin(data, user);
          return json(201, createCase(db, data, user.id));
        }
      }
      const caseId = /^\/api\/cases\/(\d+)$/.exec(pathname)?.[1];
      if (caseId && req.method === 'GET') return json(200, caseForAccount(detail(db, Number(caseId)), user));
      if (caseId && req.method === 'PUT') {
        requireAccess(canManageCases(user));
        const data = await readMutation();
        requireCaseOrigin(data, user, getCase(db, Number(caseId)));
        return json(200, updateCase(db, Number(caseId), data, user.id));
      }
      const action = /^\/api\/cases\/(\d+)\/actions(?:\/(\d+))?$/.exec(pathname);
      if (action && (req.method === 'POST' && !action[2] || req.method === 'PUT' && action[2])) {
        const id = Number(action[1]);
        const data = await readMutation();
        const actionId = action[2] ? Number(action[2]) : undefined;
        const existing = actionId && actionsFor(db, id).find(row => row.id === actionId);
        if (actionId && !existing) throw new HttpError(404, 'Acción no encontrada.');
        if (data.service_order_id != null && data.service_order_id !== '') {
          requireAccess(canManageAction(user, 'Pedir servicio'));
        }
        const complete = data.complete === true;
        authorizeAction(user, existing?.kind ?? data.kind, existing, complete, getCase(db, id).kind);
        const values = complete ? {complete:true, version:data.version, observation:data.observation} : data;
        return json(actionId ? 200 : 201, saveAction(db, id, values, user.id, actionId));
      }
      throw new HttpError(404, 'Recurso no encontrado.');
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      if (res.headersSent) return;
      if (error.details?.code === 'visit-overlap') {
        const { code, confirmation, technician, conflicts } = error.details;
        return json(409, {error:error.message, code, confirmation, technician,
          conflicts:conflicts.map(({subject, origin, due_date, start_time, end_time}) => ({
            subject:canSeeInWorklist(user, origin) ? subject : 'Visita con acceso restringido',
            due_date, start_time, end_time,
          }))});
      }
      json(error.status || 500, { error: error.status ? error.message : 'Ocurrió un error interno.' });
    }
  });
  server.once('close', () => db.close());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.env.AERCOM_HOST || '127.0.0.1';
  const port = Number(process.env.AERCOM_PORT || 3100);
  const server = createApp();
  server.listen(port, host, () => console.log(`Aercom Servicios en http://${host}:${server.address().port}`));
  function shutdown() {
    server.close();
    // A browser can keep a preconnected socket open without sending a request.
    setTimeout(() => server.closeAllConnections(), 2000).unref();
  }
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, shutdown);
}
