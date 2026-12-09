import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { createApp } from '../server.js';
import { openDatabase } from '../db.js';
import { addPerson } from '../identity.js';
import { credentials, enableTestAccounts } from '../test-support/accounts.js';

test('API compartida, conflictos, reinicio y restauración de un respaldo', async t => {
  const dir = mkdtempSync('/tmp/aercom-http-');
  const path = dir + '/test.sqlite';
  let server;
  let base;
  async function start(database = path) {
    server = createApp(database);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = 'http://127.0.0.1:' + server.address().port;
  }
  async function stop() {
    if (server?.listening) await new Promise(resolve => server.close(resolve));
  }
  t.after(async () => { await stop(); rmSync(dir, { recursive: true, force: true }); });
  await start();
  const db = openDatabase(path);
  await enableTestAccounts(db, [addPerson(db, 'Ana'), addPerson(db, 'Luis')]);
  db.close();

  const selection = new Map();
  async function request(route, { cookie, person, method = 'GET', data } = {}) {
    const response = await fetch(base + '/api/' + route, {
      method, headers: { ...(cookie ? { Cookie: cookie, 'X-Aercom-Person': String(person ?? selection.get(cookie)) } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) },
      body: data ? JSON.stringify(data) : undefined,
    });
    const issued = response.headers.get('set-cookie')?.split(';')[0];
    if (issued && route === 'login') selection.set(issued, Number(data.username.split('-').at(-1)));
    return { status: response.status, body: await response.json(), cookie: issued };
  }

  assert.equal((await request('cases')).status, 401);
  const ana = (await request('login', { method: 'POST', data: credentials({id:1}) })).cookie;
  const luis = (await request('login', { method: 'POST', data: credentials({id:2}) })).cookie;
  assert.equal((await request('login', { method: 'POST', data: credentials({id:999}) })).status, 401);
  assert.equal((await request('selection', {method:'POST', data:{person_id:1}})).status, 401);
  assert.equal((await request('clients', { method: 'POST', cookie: ana, person: 2, data: { name: 'Otra pestaña', kind: 'Tercero' } })).status, 409);
  const client = (await request('clients', { cookie: ana, method: 'POST', data: { name: 'Planta Norte', kind: 'Abonado' } })).body;
  const data = { client_id: client.id, subject: 'Bomba', owner_id: 2, author_id: 2 };
  const created = await request('cases', { cookie: ana, method: 'POST', data });
  assert.equal(created.status, 201);
  assert.equal((await request('cases/' + created.body.id, {cookie:ana})).body.owner_id, 1);
  const route = 'cases/' + created.body.id;
  const saved = await request(route, { cookie: luis, method: 'PUT', data: { ...data, equipment: 'B-12', version: 1 } });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.owner_id, 2);
  assert.equal((await request(route, { cookie: ana, method: 'PUT', data: { ...data, equipment: 'Obsoleto', version: 1 } })).status, 409);
  const actionData = { kind: 'Pedir servicio', owner_id: 2, status: 'Pendiente', note: 'Coordinar servicio' };
  const action = await request(route + '/actions', { cookie: ana, method: 'POST', data: actionData });
  assert.equal(action.status, 201);
  const actionRoute = route + '/actions/' + action.body.id;
  const complete = { ...actionData, version: 1, status: 'Completada', note: 'Verificado' };
  assert.equal((await request(actionRoute, { cookie: luis, method: 'PUT', data: complete })).status, 200);
  assert.equal((await request(actionRoute, { cookie: ana, method: 'PUT', data: { ...complete, note: 'Obsoleto' } })).status, 409);

  await stop();
  await start();
  const detail = (await request(route, { cookie: ana })).body;
  assert.equal(detail.equipment, 'B-12');
  assert.equal(detail.actions[0].note, 'Verificado');
  assert.deepEqual(detail.history.map(row => row.author), ['Luis', 'Ana', 'Luis', 'Ana']);
  assert.ok(detail.history.every(row => Number.isFinite(Date.parse(row.timestamp))));

  const backupPath = dir + '/backup.sqlite';
  const backup = () => spawnSync(process.execPath, ['backup.js', backupPath], {
    env: { ...process.env, AERCOM_DB: path }, encoding: 'utf8',
  });
  const copy = backup();
  assert.equal(copy.status, 0, copy.stderr);
  assert.notEqual(backup().status, 0);
  const restored = dir + '/restored.sqlite';
  copyFileSync(backupPath, restored);
  await stop();
  await start(restored);
  const restoredLogin = await request('login', { method: 'POST', data: credentials({id:1}) });
  assert.equal(restoredLogin.status, 200);
  assert.deepEqual((await request(route, { cookie: restoredLogin.cookie })).body, detail);
});

test('contratos, detalle de cotización y auditoría exclusiva de Sistemas', async t => {
  const dir = mkdtempSync('/tmp/aercom-officina-');
  const path = dir + '/test.sqlite';
  const server = createApp(path);
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive:true, force:true });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/';
  const db = openDatabase(path);
  const systems = addPerson(db, 'Sistemas ficticio');
  const office = addPerson(db, 'Oficina ficticia');
  const limited = addPerson(db, 'Solo terceros ficticio', 'office', JSON.stringify(['/terceros', '/cotizaciones']));
  await enableTestAccounts(db, [systems, office, limited], systems.id);
  db.close();

  async function request(route, session, method = 'GET', data) {
    const response = await fetch(base + route, {
      method, headers: {
        ...(session && {Cookie:session.cookie,'X-Aercom-Person':String(session.id)}),
        ...(data && {'Content-Type':'application/json'}),
      },
      body:data && JSON.stringify(data),
    });
    return {status:response.status, body:await response.json(), cookie:response.headers.get('set-cookie')?.split(';')[0]};
  }
  async function login(person) {
    const result = await request('login', null, 'POST', credentials(person));
    assert.equal(result.status, 200);
    return {id:person.id,cookie:result.cookie};
  }
  const [admin, operator, thirdOnly] = await Promise.all([login(systems), login(office), login(limited)]);

  const client = await request('clients', operator, 'POST', {kind:'Abonado',name:'Planta ficticia'});
  const pathClient = 'clients/' + client.body.id;
  const undated = await request(pathClient + '/contracts', operator, 'POST', {reference:'Sin fecha ficticio'});
  const contract = await request(pathClient + '/contracts', operator, 'POST', {reference:'Contrato ficticio',expires_on:'2026-11-20'});
  const expiry = pathClient + '/contracts/' + contract.body.id;
  const change = {expires_on:'2026-11-24',version:1};
  assert.equal((await request(expiry, thirdOnly, 'PUT', change)).status, 403);
  assert.equal((await request(expiry, operator, 'PUT', {...change, expires_on:'2026-11-31'})).status, 400);
  assert.equal((await request(expiry, operator, 'PUT', change)).status, 200);
  assert.equal((await request(expiry, operator, 'PUT', change)).status, 409);
  assert.equal((await request(expiry, operator, 'PUT', {...change, version:2})).status, 200);
  const {contracts} = (await request(pathClient, operator)).body;
  assert.equal(contracts.find(row => row.id === undated.body.id).expires_on, '');
  const [entry] = contracts.find(row => row.id === contract.body.id).expiry_history;
  assert.equal(contracts.find(row => row.id === contract.body.id).expiry_history.length, 1);
  assert.equal(entry.actor_name, office.name);
  assert.equal(entry.previous_date, '2026-11-20');
  assert.equal(entry.expires_on, '2026-11-24');
  assert.ok(Date.parse(entry.changed_at));
  assert.deepEqual((await request('office-summary?date=2026-12-01', operator)).body.contracts,
    [{client:'Planta ficticia',due_date:'2026-11-24'}]);

  const created = await request('cases', operator, 'POST', {subject:'Trabajo ficticio',client_id:client.body.id});
  const route = 'cases/' + created.body.id + '/actions';
  const source = {kind:'Solicitar cotización',owner_id:office.id,status:'Pendiente',note:'Descripción ficticia'};
  const legacy = await request(route, operator, 'POST', source);
  assert.equal(legacy.body.quote_hours, null);
  const quote = await request(route, operator, 'POST',
    {...source, quote_hours:'1,5',quote_parts:'Sello ficticio',quote_extras:'Banco de pruebas ficticio'});
  assert.equal(quote.status, 201);
  assert.equal(quote.body.quote_hours, 1.5);
  assert.equal((await request(route, operator, 'POST', {...source,quote_hours:-1})).status, 400);
  assert.equal((await request(route + '/' + quote.body.id, operator, 'PUT', {...source,version:1})).body.quote_parts, 'Sello ficticio');
  const detail = (await request('cases/' + created.body.id, operator)).body;
  assert.equal(detail.actions.find(action => action.id === legacy.body.id).note, source.note);
  assert.equal(detail.actions.find(action => action.id === quote.body.id).quote_extras, 'Banco de pruebas ficticio');

  const quoteRoute = route + '/' + quote.body.id;
  const draft = detail.actions.find(action => action.id === quote.body.id);
  const preserved = await request(quoteRoute, operator, 'PUT', {...source, version:draft.version,
    quote_technicians:'', quote_hours_per_technician:''});
  assert.equal(preserved.body.quote_hours, 1.5);
  assert.equal(preserved.body.quote_technicians, null);
  assert.equal((await request(quoteRoute, operator, 'PUT', {
    ...source, version:preserved.body.version, quote_technicians:3,
  })).status, 400);

  const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/VtUAAAAASUVORK5CYII=';
  const document = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(36_000, 32)]);
  const savedQuote = await request(quoteRoute, operator, 'PUT', {
    ...source, version:preserved.body.version, quote_technicians:3, quote_hours_per_technician:'2,5', quote_hours:99,
    quote_files:[
      {category:'parts',name:'Captura.png',data:image},
      {category:'attachment',name:'Plano técnico.pdf',data:document.toString('base64')},
    ],
  });
  assert.equal(savedQuote.status, 200);
  assert.equal(savedQuote.body.quote_hours, 7.5);
  assert.equal(savedQuote.body.quote_technicians, 3);
  assert.equal(savedQuote.body.quote_hours_per_technician, 2.5);
  assert.equal(savedQuote.body.attachments.length, 2);
  const [photo, attachment] = savedQuote.body.attachments;
  assert.equal(photo.mime, 'image/png');
  assert.equal(attachment.size, document.length);
  assert.equal(attachment.content, undefined);

  const photoRoute = quoteRoute + '/attachments/' + photo.id;
  const photoResponse = await fetch(base + photoRoute, {headers:{Cookie:operator.cookie}});
  assert.equal(photoResponse.status, 200);
  assert.equal(photoResponse.headers.get('content-type'), 'image/png');
  assert.match(photoResponse.headers.get('content-disposition'), /^inline/);
  assert.equal(Buffer.from(await photoResponse.arrayBuffer()).toString('base64'), image);
  const download = await fetch(base + quoteRoute + '/attachments/' + attachment.id, {headers:{Cookie:operator.cookie}});
  assert.match(download.headers.get('content-disposition'), /^attachment;.*Plano%20t%C3%A9cnico.pdf/);
  assert.equal(download.headers.get('content-type'), 'application/octet-stream');
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), document);
  assert.equal((await request(photoRoute, null)).status, 401);
  assert.equal((await request(photoRoute, thirdOnly)).status, 403);
  assert.equal((await request(route + '/' + legacy.body.id + '/attachments/' + photo.id, operator)).status, 404);

  const invalidImage = await request(quoteRoute, operator, 'PUT', {
    ...source, version:savedQuote.body.version, note:'Esta edición se rechaza',
    quote_files:[{category:'parts',name:'Imagen.svg',data:Buffer.from('<svg/>').toString('base64')}],
  });
  assert.equal(invalidImage.status, 400);
  const refreshed = (await request('cases/' + created.body.id, operator)).body;
  const savedAction = refreshed.actions.find(action => action.id === quote.body.id);
  assert.equal(savedAction.note, draft.note);
  assert.equal(savedAction.version, savedQuote.body.version);
  assert.deepEqual(savedAction.attachments, savedQuote.body.attachments);
  assert.match(refreshed.history[0].description, /Captura.png.*Plano técnico.pdf/);

  assert.equal((await request('account-audit', null)).status, 401);
  assert.equal((await request('account-audit', operator)).status, 403);
  const profile = {name:'Operador de prueba',username:'operador-ficticio',role:'office',reset:true};
  const createdAccount = await request('profiles', admin, 'POST', profile);
  assert.equal(createdAccount.status, 201);
  const profileRoute = 'profiles/' + createdAccount.body.id;
  const saved = await request(profileRoute, admin, 'PUT', {...profile,reset:false,views:['/']});
  assert.equal(saved.status, 200);
  const reset = await request(profileRoute, admin, 'PUT', {...profile,views:['/']});
  assert.equal(reset.status, 200);
  assert.equal((await request(profileRoute, admin, 'PUT', {...profile,reset:false,enabled:false})).status, 200);
  const audit = (await request('account-audit', admin)).body;
  assert.deepEqual(audit.entries.map(row => row.event), ['disabled','password_reset','permissions','created']);
  assert.ok(audit.entries.every(row => row.actor_name === systems.name && row.account_name === profile.name && Date.parse(row.timestamp)));
  assert.ok(audit.entries.every(row => Object.keys(row).length === 5));
  assert.ok(!JSON.stringify(audit).includes(createdAccount.body.temporary));
  assert.ok(!JSON.stringify(audit).includes(reset.body.temporary));
  assert.equal((await request('account-audit?before=' + audit.entries[0].id, admin)).body.entries.length, 3);
});
