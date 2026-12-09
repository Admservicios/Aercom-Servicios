import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { test } from 'node:test';
import { createApp } from '../server.js';
import { openDatabase } from '../db.js';
import { addPerson } from '../identity.js';
import { credentials, enableTestAccounts } from '../test-support/accounts.js';

async function setup(t) {
  const dir = mkdtempSync('/tmp/aercom-integrity-');
  const path = dir + '/test.sqlite';
  const server = createApp(path);
  const db = openDatabase(path);
  t.after(async () => {
    db.close();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    rmSync(dir, {recursive:true, force:true});
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/';
  const admin = addPerson(db, 'Sistemas de prueba');
  const office = addPerson(db, 'Oficina de prueba', 'office', JSON.stringify(['/']));
  const coordinator = addPerson(db, 'Coordinación de prueba', 'office', JSON.stringify(['/agenda', '/pedidos', '/cotizaciones', '/facturacion']));
  const scoped = addPerson(db, 'Oficina Terceros de prueba', 'office', JSON.stringify(['/', '/terceros', '/agenda']));
  const tech = addPerson(db, 'Técnico de prueba', 'technician');
  const other = addPerson(db, 'Otro técnico de prueba', 'technician');
  await enableTestAccounts(db, [admin, office, coordinator, scoped, tech, other], admin.id);

  async function request(route, person, method = 'GET', data, cookie) {
    const response = await fetch(base + route, {
      method, headers:{
        ...(cookie && {Cookie:cookie, 'X-Aercom-Person':String(person.id)}),
        ...(data && {'Content-Type':'application/json'}),
      },
      body:data && JSON.stringify(data),
    });
    return {status:response.status, body:await response.json(), cookie:response.headers.get('set-cookie')?.split(';')[0]};
  }
  async function session(person) {
    const login = await request('login', person, 'POST', credentials(person));
    assert.equal(login.status, 200);
    return (route, method, data) => request(route, person, method, data, login.cookie);
  }
  const systems = await session(admin);
  const client = await systems('clients', 'POST', {name:'Cliente ficticio', kind:'Abonado'});
  assert.equal(client.status, 201);
  const caseData = {client_id:client.body.id, subject:'Caso ficticio'};
  const created = await systems('cases', 'POST', {...caseData, owner_id:office.id});
  assert.equal(created.status, 201);
  const route = 'cases/' + created.body.id;
  const actions = route + '/actions';
  return {db, admin, office, coordinator, scoped, tech, other, session, systems, route, actions, caseData, id:created.body.id};
}

const actionKinds = ['Solicitar cotización', 'Pedir servicio', 'Solicitar facturación', 'Agendar visita'];
function pending(kind, owner) {
  return {kind, owner_id:owner.id, status:'Pendiente', note:'Detalle ficticio', due_date:'2026-12-01'};
}

test('la autorización conserva el alcance de los casos, las bandejas y las acciones históricas', async t => {
  const {db, admin, office, coordinator, scoped, tech, session, systems, route, actions, id} = await setup(t);
  const casesOnly = await session(office);
  const worklist = await session(coordinator);
  const otherOrigin = await session(scoped);
  const snapshot = async () => (await systems(route)).body;
  const initial = await snapshot();
  assert.equal(initial.owner_id, admin.id);
  assert.equal((await casesOnly(route)).status, 403);
  assert.equal((await casesOnly(actions, 'POST', pending('Análisis', office))).status, 403);
  assert.equal((await systems(actions, 'POST', pending('Análisis', admin))).status, 403);
  assert.equal((await casesOnly(route)).status, 403);
  assert.deepEqual(await snapshot(), initial);

  db.prepare(`INSERT INTO actions (case_id, kind, owner_id, status, due_date, note, pending_since)
    VALUES (?, 'Análisis', ?, 'Pendiente', '', 'Registro anterior', ?)`).run(id, office.id, '2026-01-01T00:00:00.000Z');
  const [historical] = (await snapshot()).actions;
  assert.equal(historical.kind, 'Análisis');
  assert.equal(historical.canEdit, false);
  assert.equal((await casesOnly(route)).status, 403);
  assert.equal((await systems(actions + '/' + historical.id, 'PUT', {...pending('Análisis', admin), version:1})).status, 403);

  assert.equal((await worklist(route)).status, 403);
  assert.equal((await worklist(actions, 'POST', pending('Pedir servicio', admin))).status, 403);
  assert.equal((await otherOrigin(actions, 'POST', pending('Agendar visita', tech))).status, 403);
  for (const kind of actionKinds) {
    const data = pending(kind, kind === 'Agendar visita' ? tech : admin);
    assert.equal((await casesOnly(actions, 'POST', data)).status, 403);
    assert.equal((await systems(actions, 'POST', data)).status, 201);
    assert.equal((await worklist(actions, 'POST', data)).status, 201);
  }
  assert.equal((await worklist(route)).status, 200);
  assert.equal((await worklist(route)).body.actions.some(action => action.id === historical.id), false);
  assert.equal((await otherOrigin(route)).status, 403);
  assert.deepEqual((await snapshot()).actions.find(action => action.id === historical.id), historical);
});

test('las asignaciones nuevas requieren responsables activos y conservan las asignaciones previas', async t => {
  const {db, admin, office, tech, other, systems, actions, route, caseData} = await setup(t);
  const setEnabled = db.prepare('UPDATE users SET enabled = ? WHERE id = ?');
  setEnabled.run(0, office.id);
  const assignCase = (owner, version, subject = caseData.subject) =>
    systems(route, 'PUT', {...caseData, owner_id:owner.id, version, subject});
  assert.equal((await assignCase(office, 1)).status, 400);
  setEnabled.run(1, office.id);
  const caseAssigned = await assignCase(office, 1);
  assert.equal(caseAssigned.status, 200);
  const records = [];
  for (const kind of actionKinds) {
    const owner = kind === 'Agendar visita' ? tech : office;
    const created = await systems(actions, 'POST', pending(kind, owner));
    assert.equal(created.status, 201);
    records.push({kind, owner, action:created.body});
  }
  setEnabled.run(0, office.id);
  setEnabled.run(0, tech.id);
  const corrected = await assignCase(office, caseAssigned.body.version, 'Asunto corregido');
  assert.equal(corrected.status, 200);
  assert.equal(corrected.body.owner_id, office.id);
  assert.equal(corrected.body.assigned_at, caseAssigned.body.assigned_at);
  assert.equal((await assignCase(admin, corrected.body.version)).body.owner_id, admin.id);
  for (const {kind, owner, action} of records) {
    const active = kind === 'Agendar visita' ? other : admin;
    const actionRoute = actions + '/' + action.id;
    assert.equal((await systems(actions, 'POST', pending(kind, owner))).status, 400);
    const saved = await systems(actionRoute, 'PUT', {...pending(kind, owner), version:action.version, note:'Corrección'});
    assert.equal(saved.status, 200);
    assert.equal(saved.body.owner_id, owner.id);
    assert.equal(saved.body.pending_since, action.pending_since);
    const reassigned = await systems(actionRoute, 'PUT', {...pending(kind, active), version:saved.body.version});
    assert.equal(reassigned.status, 200);
    assert.equal(reassigned.body.owner_id, active.id);
    const before = (await systems(route)).body;
    assert.equal((await systems(actionRoute, 'PUT', {...pending(kind, owner), version:reassigned.body.version})).status, 400);
    assert.deepEqual((await systems(route)).body, before);
  }
});

test('solo Oficina con Agenda registra el resultado y una realización queda protegida', async t => {
  const {db, admin, coordinator, tech, office, session, systems, route, actions} = await setup(t);
  const casesOnly = await session(office);
  const schedule = await session(coordinator);
  const input = pending('Agendar visita', tech);
  const scheduled = await schedule(actions, 'POST', input);
  assert.equal(scheduled.status, 201);
  const visitRoute = actions + '/' + scheduled.body.id;
  const finish = {complete:true, version:scheduled.body.version, observation:'Observación original'};
  assert.equal((await casesOnly(visitRoute, 'PUT', finish)).status, 403);
  const done = await schedule(visitRoute, 'PUT', finish);
  assert.equal(done.status, 200);
  assert.equal(done.body.completed_by, coordinator.name);
  assert.equal(done.body.owner_id, tech.id);
  assert.equal(done.body.observation, finish.observation);
  assert.ok(Date.parse(done.body.completed_at));
  const before = (await systems(route)).body;
  for (const fields of [{observation:'Cambió'}, {due_date:'2026-12-02'}, {status:'Pendiente'}]) {
    assert.equal((await schedule(visitRoute, 'PUT', {
      ...input, status:'Completada', version:done.body.version, ...fields,
    })).status, 409);
  }
  const retry = await schedule(visitRoute, 'PUT', finish);
  assert.equal(retry.status, 200);
  for (const key of ['version', 'completed_by', 'completed_at', 'observation', 'due_date']) {
    assert.equal(retry.body[key], done.body[key]);
  }
  assert.equal((await schedule(visitRoute, 'PUT', {...finish, observation:'Otra observación'})).status, 409);
  assert.deepEqual((await systems(route)).body, before);
  const order = await systems(actions, 'POST', pending('Pedir servicio', admin));
  assert.equal(order.status, 201);
  assert.equal((await systems(actions + '/' + order.body.id, 'PUT', {complete:true, version:1})).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS total FROM history WHERE case_id = ?').get(done.body.case_id).total, before.history.length + 2);
});
