import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { openApplicationDatabase } from './db.js';
import { authenticate, updatePassword, saveAccount, accountAudit } from './accounts.js';
import { allows, canUseOrigin, canSeeInWorklist, requireAccess, canManageCases, canManageAction, caseForAccount, authorizeAction, authorizeNewAction, canReadWorkAction, hasCaseContext } from './access.js';
import { actionViews, quickActions, actionStatuses } from './action-types.js';
import { sessionCookie, sessionUser, clearSelection, profiles, profileFor } from './identity.js';

import { HttpError, options, createClient, listCases, myPending, getCase, detail, createCase, updateCase, saveAction, actionQueue, agendaVisits, actionsFor, quoteAttachment, openServiceOrders, actionNotices, readActionNotice, caseSearchCandidates } from './cases.js';
import { caseSearchEntries } from './public/workflow-model.js';
import { quoteFileLimits } from './quote-data.js';
import { computationsFor, saveComputation } from './computations.js';

import { listClients, clientRecord, saveClientItem, internalEquipment, createInternalEquipment, contractDeadlines, updateContractExpiry } from './client-records.js';

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/inicio', ['index.html', 'text/html']],
  ['/buscar', ['index.html', 'text/html']],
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
  ['/workflow-model.js', ['workflow-model.js', 'text/javascript']],
  ['/workbook-exports.js', ['workbook-exports.js', 'text/javascript']],
  ['/workflow-forms.js', ['workflow-forms.js', 'text/javascript']],
  ['/case-pdf.js', ['case-pdf.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
  ['/ingreso-industrial.webp', ['ingreso-industrial.webp', 'image/webp']],
  ['/aercom-logo.png', ['aercom-logo.png', 'image/png']],
  ['/icons.svg', ['icons.svg', 'image/svg+xml']],
  ['/fonts/inter-latin.woff2', ['fonts/inter-latin.woff2', 'font/woff2']],
].map(([path, [file, type]]) => [path, [readFileSync(new URL('./public/' + file, import.meta.url)), type]]));

const quoteBodyLimit = 4 * Math.ceil(quoteFileLimits.totalBytes / 3) + 32_768;

async function readJson(req, limit = 32_768) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new HttpError(415, 'Formato de solicitud incorrecto.');
  }
  if (Number(req.headers['content-length']) > limit) throw new HttpError(413, 'La solicitud es demasiado grande.');
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'La solicitud es demasiado grande.');
    chunks.push(chunk);
  }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks)); }
  catch { throw new HttpError(400, 'Solicitud inválida.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new HttpError(400, 'Solicitud inválida.');
  return data;
}

export function createApp(path) {
  const db = openApplicationDatabase(path);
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
      if (!user?.enabled || !user.username || user.role !== 'office') {
        throw new HttpError(401, 'Ingresá con tu usuario y contraseña.');
      }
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
      async function readMutation(limit) {
        const data = await readJson(req, limit);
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
        const users = data.users.map(person => ({...person, can_coordinate:person.role === 'office' &&
          canManageAction(profileFor(db, person.id), 'Pedir servicio')}));
        return json(200, { ...data, users, clients, equipment:data.equipment.filter(row => clientIds.has(row.client_id)),
          quickActions:quickActions.filter(kind => canManageAction(user, kind)), actionStatuses, quoteFileLimits });
      }
      if (req.method === 'GET' && pathname === '/api/office-summary') {
        requireAccess(allows(user, '/pantalla-oficina'));
        const date = searchParams.get('date');
        const visits = agendaVisits(db, date).filter(row => canSeeInWorklist(user, row.origin));
        const kinds = ['Solicitar cotización','Pedir servicio','Solicitar facturación'];
        const queueForOffice = kind => actionQueue(db, kind).filter(row => canSeeInWorklist(user, row.origin));
        const queues = kinds.map(queueForOffice);
        const overdueVisits = queueForOffice('Agendar visita').filter(row => row.due_date && row.due_date < date);
        return json(200, {
          visits:visits.map(({note, observation, ...row}) => row),
          contracts:canSeeInWorklist(user, 'Abonado') ? contractDeadlines(db) : [],
          queues:queues.map(rows => rows.map(({kind, client, due_date}) => ({kind, client, due_date}))),
          overdue_visits:overdueVisits.length,
          orders_awaiting_review:queues[1].filter(row => row.awaiting_review).length,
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
          ? rows.map(({linked_visits, awaiting_review, ...row}) => ({...row, has_schedule:linked_visits.length > 0})) : rows);
      }
      if (req.method === 'GET' && pathname === '/api/my-pending') {
        requireAccess(allows(user, '/mis-pendientes'));
        const rows = myPending(db, user.id).filter(row => row.action_id === null
          ? canSeeInWorklist(user, row.origin)
          : canReadWorkAction(user, row, row.origin));
        return json(200, rows);
      }
      if (req.method === 'GET' && pathname === '/api/notices') {
        return json(200, actionNotices(db, user.id).filter(row => canReadWorkAction(user, row, row.origin)));
      }
      const noticeId = /^\/api\/notices\/(\d+)$/.exec(pathname)?.[1];
      if (req.method === 'PUT' && noticeId) {
        await readMutation();
        readActionNotice(db, user.id, Number(noticeId));
        return json(200, {});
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
      if (req.method === 'GET' && pathname === '/api/case-search') {
        const managed = searchParams.get('scope') === 'cases';
        if (managed) requireAccess(canManageCases(user));
        const {cases,budgets} = caseSearchCandidates(db);
        const results = cases.filter(row => managed ? canUseOrigin(user, row.kind) : hasCaseContext(user, row))
          .map(row => {
            const {actions,next,history,...header} = caseForAccount({...row,history:[]}, user);
            const scoped = next ? {id:next.id,kind:next.kind,owner:next.owner,pending_since:next.pending_since} : null;
            return {...header,next:scoped,search_entries:caseSearchEntries({...header,actions},budgets.get(row.id))};
          });
        return json(200, results);
      }
      if (pathname === '/api/cases') {
        if (req.method === 'GET') {
          requireAccess(canManageCases(user) || allows(user, '/agenda'));
          return json(200, listCases(db).filter(row => canManageCases(user)
            ? canUseOrigin(user, row.kind) : canSeeInWorklist(user, row.kind)).map(row => ({
            ...row, next:row.next?.kind && !canReadWorkAction(user, row.next, row.kind) ? null : row.next,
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
      const computation = /^\/api\/cases\/(\d+)\/computations(?:\/(\d+))?$/.exec(pathname);
      if (computation) {
        const id = Number(computation[1]);
        const info = detail(db, id);
        const scoped = caseForAccount(info, user);
        const quotes = new Set(scoped.actions.filter(row => row.kind === 'Solicitar cotización').map(row => row.id));
        if (req.method === 'GET') {
          const order = searchParams.get('purpose') === 'order';
          if (order) requireAccess(canManageAction(user, 'Pedir servicio'));
          let list = computationsFor(db, id);
          if (!order) return json(200, list.filter(row => quotes.has(row.quote_id)));
          if (searchParams.has('order_id')) {
            const draft = info.actions.find(item => item.id === Number(searchParams.get('order_id')) && item.kind === 'Pedir servicio');
            if (!draft) throw new HttpError(404, 'Pedido no encontrado.');
            if (draft.source_action_id) list = list.filter(item => item.quote_id === draft.source_action_id);
          }
          return json(200, list.map(({body, ...row}) => ({...row, body:{budget_number:body.budget_number,
            blocks:body.blocks.map(({label,equipment,lines}) => ({label,equipment,lines:lines.map(
              ({type,description,quantity,sap_code,original_code}) => ({type,description,quantity,sap_code,original_code}))}))}})));
        }
        if (req.method === 'POST' && !computation[2] || req.method === 'PUT' && computation[2]) {
          requireAccess(canManageAction(user, 'Solicitar cotización'));
          const data = await readMutation(768 * 1024);
          requireAccess(quotes.has(Number(data.quote_id)));
          return json(computation[2] ? 200 : 201, saveComputation(db, id, Number(data.quote_id), data, user.id,
            computation[2] ? Number(computation[2]) : undefined));
        }
      }
      const scheduleCaseId = /^\/api\/cases\/(\d+)\/open-orders$/.exec(pathname)?.[1];
      if (scheduleCaseId && req.method === 'GET') {
        const row = getCase(db, Number(scheduleCaseId));
        requireAccess(allows(user, '/agenda') && canSeeInWorklist(user, row.kind));
        return json(200, !row.closed_at && allows(user, '/pedidos') ? openServiceOrders(db, row.id) : []);
      }
      if (caseId && req.method === 'GET') return json(200, caseForAccount(detail(db, Number(caseId)), user));
      if (caseId && req.method === 'PUT') {
        requireAccess(canManageCases(user));
        const data = await readMutation();
        requireCaseOrigin(data, user, getCase(db, Number(caseId)));
        return json(200, updateCase(db, Number(caseId), data, user.id));
      }
      const attachment = /^\/api\/cases\/(\d+)\/actions\/(\d+)\/attachments\/(\d+)$/.exec(pathname);
      if (attachment && req.method === 'GET') {
        const [, id, actionId, fileId] = attachment.map(Number);
        const row = getCase(db, id);
        const quote = actionsFor(db, id).find(item => item.id === actionId && ['Solicitar cotización','Solicitar facturación'].includes(item.kind));
        if (!quote) throw new HttpError(404, 'Adjunto no encontrado.');
        requireAccess(canReadWorkAction(user, quote, row.kind));
        const file = quoteAttachment(db, actionId, fileId);
        const inline = file.mime.startsWith('image/') && !searchParams.has('download');
        const name = encodeURIComponent(file.name).replace(/['()*]/g, ch => '%' + ch.charCodeAt(0).toString(16));
        res.writeHead(200, {
          'Content-Type':inline ? file.mime : 'application/octet-stream',
          'Content-Disposition':(inline ? 'inline' : 'attachment') + "; filename*=UTF-8''" + name,
          'Content-Length':file.content.byteLength,
        });
        return res.end(file.content);
      }
      const action = /^\/api\/cases\/(\d+)\/actions(?:\/(\d+))?$/.exec(pathname);
      if (action && (req.method === 'POST' && !action[2] || req.method === 'PUT' && action[2])) {
        const id = Number(action[1]);
        const mayAttach = ['Solicitar cotización','Solicitar facturación'].some(kind => canManageAction(user, kind));
        const data = await readMutation(mayAttach ? quoteBodyLimit : canManageAction(user, 'Pedir servicio') ? 256 * 1024 : undefined);
        const actionId = action[2] ? Number(action[2]) : undefined;
        const existing = actionId && actionsFor(db, id).find(row => row.id === actionId);
        if (actionId && !existing) throw new HttpError(404, 'Acción no encontrada.');
        if (data.service_order_id != null && data.service_order_id !== '') {
          requireAccess(canManageAction(user, 'Pedir servicio'));
        }
        const complete = data.complete === true;
        const reopen = data.reopen === true;
        if (Object.hasOwn(data,'order_materials') && (reopen || complete || !existing)) {
          throw new HttpError(400, 'Guardá el registro de Almacén por separado.');
        }
        if (reopen && (complete || !existing)) throw new HttpError(400, 'Reabrí una acción existente y completada.');
        if (existing) {
          authorizeAction(user, existing, complete, getCase(db, id).kind);
        } else {
          const row = {...getCase(db, id), actions:actionsFor(db, id)};
          const fromQuote = data.kind === 'Pedir servicio' && row.actions.find(item => item.id === Number(data.source_action_id) &&
            item.kind === 'Solicitar cotización' && item.workflow.quote_stage === 'Aprobada');
          const handoff = fromQuote && canManageAction(user, 'Solicitar cotización') && canReadWorkAction(user, fromQuote, row.kind);
          if (!handoff || canManageAction(user, 'Pedir servicio')) authorizeNewAction(user, data.kind, row);
          if (handoff && !canManageAction(user, 'Pedir servicio')) {
            const owner = profileFor(db, Number(data.owner_id));
            requireAccess(owner?.enabled && canManageAction(owner, 'Pedir servicio') && canSeeInWorklist(owner, row.kind));
            data.status = 'Pendiente';
            if (data.order_from) throw new HttpError(403, 'Coordinación selecciona los renglones del cómputo.');
          }
        }
        const values = reopen ? {reopen:true, version:data.version, status:data.status, overlap_confirmation:data.overlap_confirmation} :
          complete ? {complete:true, version:data.version, observation:data.observation, follow_up:data.follow_up,
            billing_invoice:data.billing_invoice} : data;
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
