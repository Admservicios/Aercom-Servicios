import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { createApp } from '../server.js';
import { openDatabase } from '../db.js';
import { addPerson } from '../identity.js';
import { credentials, enableTestAccounts } from '../test-support/accounts.js';

test('Agenda comparte la visita con Mis visitas y conserva el realizado y los horarios', async t => {
  const directory = mkdtempSync('/tmp/aercom-agenda-');
  const database = directory + '/test.sqlite';
  const server = createApp(database);
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    rmSync(directory, { recursive: true, force: true });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const db = openDatabase(database);
  const ana = addPerson(db, 'Ana Coordinación');
  const luis = addPerson(db, 'Luis Técnico', 'technician');
  await enableTestAccounts(db, [ana,luis], ana.id);
  db.close();

  async function request(url, { method = 'GET', data, session } = {}) {
    const result = await fetch(base + '/api/' + url, {
      method,
      headers: {
        ...(session && { Cookie: session.cookie, 'X-Aercom-Person': String(session.id) }),
        ...(data && { 'Content-Type': 'application/json' }),
      },
      body: data ? JSON.stringify(data) : undefined,
    });
    return { status: result.status, body: await result.json(), cookie: result.headers.get('set-cookie')?.split(';')[0] };
  }
  async function select(person) {
    const result = await request('login', { method: 'POST', data: credentials(person) });
    assert.equal(result.status, 200);
    return { id: person.id, cookie: result.cookie };
  }
  const office = await select(ana);
  const technician = await select(luis);
  assert.equal((await fetch(base + '/agenda')).status, 200);
  assert.equal((await fetch(base + '/ajustes')).status, 200);
  assert.equal((await request('profiles')).status, 401);
  const newProfile = await request('profiles', { method: 'POST', session: office, data: { name: 'Eva', role: 'office', username:'eva', reset:true } });
  assert.equal(newProfile.status, 201);
  const update = await request('profiles/' + newProfile.body.id, { method: 'PUT', session: office, data: { name: 'Eva Técnica', role: 'technician', username:'eva' } });
  assert.equal(update.body.role, 'technician');
  const viewData = {name:'Eva Técnica', role:'technician', username:'eva', views:['/mis-visitas','/agenda']};
  assert.equal((await request('profiles/' + update.body.id, {method:'PUT', session:office, data:{...viewData, views:['/inventado']}})).status, 400);
  const configured = await request('profiles/' + update.body.id, {method:'PUT', session:office, data:viewData});
  assert.equal(configured.status, 200);
  const evaLogin = await request('login', {method:'POST', data:{username:'eva',password:newProfile.body.temporary}});
  assert.equal(evaLogin.status, 200);
  const eva = {id:update.body.id, cookie:evaLogin.cookie};
  assert.equal((await request('my-visits', {session:eva})).status, 403);
  const permanent = randomBytes(18).toString('base64url');
  const changed = await request('password', {method:'POST', session:eva, data:{current:newProfile.body.temporary,password:permanent}});
  assert.equal(changed.status, 200);
  assert.equal(changed.body.must_change, 0);
  assert.equal((await request('me', {session:eva})).status, 401);
  const activeEva = {id:eva.id, cookie:changed.cookie};
  assert.equal((await request('my-visits', {session:activeEva})).status, 200);
  assert.equal((await request('login', {method:'POST', data:{username:'eva',password:newProfile.body.temporary}})).status, 401);
  assert.deepEqual((await request('me', {session:activeEva})).body.views, viewData.views);
  assert.equal((await request('me', {session:technician})).body.views, null);
  assert.equal((await request('options', { session: office })).body.users.find(user => user.id === update.body.id).name, 'Eva Técnica');
  assert.equal((await request('agenda?week=2026-11-30')).status, 401);
  assert.equal((await request('agenda?week=2026-11-31', { session: office })).status, 400);
  const client = await request('clients', { method: 'POST', session: office, data: { name: 'Planta ficticia', kind: 'Abonado' } });
  assert.equal((await fetch(base + '/pantalla-oficina')).status, 200);
  const contractsRoute = 'clients/' + client.body.id + '/contracts';
  const contract = await request(contractsRoute, {method:'POST', session:office, data:{reference:'Contrato de prueba', expires_on:'2026-12-02'}});
  assert.equal(contract.status, 201);
  assert.equal((await request('contract-deadlines', {session:office})).body[0].due_date, '2026-12-02');
  const serviceCase = await request('cases', { method: 'POST', session: office, data: { client_id: client.body.id, subject: 'Visita de prueba' } });
  const route = 'cases/' + serviceCase.body.id + '/actions';
  const data = {
    kind: 'Agendar visita', owner_id: luis.id, status: 'Pendiente',
    due_date: '2026-12-02', start_time: '13:00', end_time: '15:30',
    service: 'Control periódico', visit_location: 'Planta de prueba', shift: 'B',
  };
  assert.equal((await request(route, { method: 'POST', session: office, data: { ...data, end_time: '12:00' } })).status, 400);
  assert.equal((await request(route, { method: 'POST', session: office, data: { ...data, owner_id: ana.id } })).status, 400);
  assert.equal((await request('queue?kind=' + encodeURIComponent('Solicitar facturación'), {session:technician})).status, 403);
  assert.equal((await request('profiles', {session:technician})).status, 403);
  assert.equal((await request('cases/' + serviceCase.body.id, {session:technician})).status, 403);
  const scheduled = await request(route, { method: 'POST', session: office, data });
  assert.equal(scheduled.status, 201);
  const assigned = await request('cases/' + serviceCase.body.id, {session:technician});
  assert.equal(assigned.status, 200);
  assert.equal(assigned.body.canEdit, false);
  assert.equal(assigned.body.actions[0].canEdit, false);
  const demotion = await request('profiles/' + luis.id, { method: 'PUT', session: office, data: { name: luis.name, role: 'office', username:credentials(luis).username } });
  assert.equal(demotion.status, 400);
  const noHours = await request(route, { method: 'POST', session: office, data: { ...data, start_time: '', end_time: '' } });
  assert.equal(noHours.status, 201);
  const agenda = () => request('agenda?week=2026-11-30', { session: office });
  assert.deepEqual((await agenda()).body.map(row => row.id), [scheduled.body.id, noHours.body.id]);
  assert.deepEqual((await request('agenda?week=2026-12-07', { session: office })).body, []);
  const pending = (await request('my-visits', { session: technician })).body;
  assert.equal(pending.length, 2);
  const mutation = { method: 'PUT', data: { version: scheduled.body.version, complete: true, observation: 'Equipo revisado' } };
  assert.equal((await request(route + '/' + scheduled.body.id, { ...mutation, session: office })).status, 403);
  assert.equal((await request(route + '/' + scheduled.body.id, { ...mutation, session: technician })).status, 200);
  const [done] = (await agenda()).body;
  assert.equal(done.status, 'Completada');
  assert.equal(done.completed_by, luis.name);
  assert.equal(done.end_time, data.end_time);
  assert.equal(done.visit_location, data.visit_location);
  assert.equal(done.origin, 'Abonado');
  assert.equal((await request('my-visits', { session: technician })).body.length, 1);
  for (const [category, reference] of [['Flota de alquiler', 'FL-01'], ['Stock para venta', 'ST-01']]) {
    const unit = await request('internal-equipment', {method:'POST', session:office, data:{
      name:'Equipo ' + reference, category, reference, location:'Galpón de prueba',
    }});
    assert.equal(unit.status, 201);
    const internal = await request('cases', {method:'POST', session:office, data:{
      internal_equipment_id:unit.body.id, subject:'Preparar el equipo', owner_id:ana.id,
    }});
    assert.equal(internal.status, 201);
    const record = await request('cases/' + internal.body.id, {session:office});
    assert.equal(record.body.kind, category);
    assert.equal(record.body.client_id, null);
    assert.equal(record.body.equipment_reference, reference);
    const visit = await request('cases/' + internal.body.id + '/actions', {
      method:'POST', session:office, data:{...data,due_date:category === 'Flota de alquiler' ? '2026-12-03' : '2026-12-04'},
    });
    assert.equal(visit.status, 201);
    const agendaRow = (await agenda()).body.find(row => row.id === visit.body.id);
    assert.equal(agendaRow.internal_equipment_id, unit.body.id);
    assert.equal(agendaRow.origin, category);
    assert.equal(agendaRow.equipment_plant, 'Galpón de prueba');
    assert((await request('my-visits', {session:technician})).body.some(row => row.case_id === internal.body.id));
  }
  assert.equal((await request('clients', {session:office})).body.length, 1);
  const setup = openDatabase(database);
  const subscriberOnly = addPerson(setup, 'Oficina Abonados', 'office', JSON.stringify(['/', '/abonados', '/agenda']));
  const coordinator = addPerson(setup, 'Coordinación', 'office', JSON.stringify(['/agenda','/pedidos']));
  await enableTestAccounts(setup, [subscriberOnly, coordinator]);
  setup.close();
  const scoped = await select(subscriberOnly);
  const coord = await select(coordinator);
  const third = await request('clients', {method:'POST',session:office,data:{name:'Tercero ficticio',kind:'Tercero'}});
  const restricted = await request('cases', {method:'POST',session:office,data:{client_id:third.body.id,subject:'Trabajo restringido de prueba'}});
  const plant = await request('clients/' + client.body.id + '/plants', {method:'POST',session:office,data:{name:'Planta ficticia'}});
  await request('clients/' + client.body.id + '/equipment', {method:'POST',session:office,data:{plant_id:plant.body.id,name:'Equipo ficticio'}});
  const scopedOptions = (await request('options', {session:scoped})).body;
  assert.deepEqual(scopedOptions.clients.map(row => row.id), [client.body.id]);
  assert.deepEqual(scopedOptions.equipment.map(row => row.client_id), [client.body.id]);
  assert.equal((await request('clients/' + third.body.id, {session:scoped})).status, 403);
  assert.equal((await request('cases/' + restricted.body.id, {session:scoped})).status, 403);
  assert.deepEqual((await request('cases', {session:scoped})).body.map(row => row.id), [serviceCase.body.id]);
  assert.equal((await request('cases', {method:'POST',session:scoped,data:{client_id:third.body.id,subject:'No autorizado'}})).status, 403);
  assert.equal((await request('cases/' + serviceCase.body.id, {method:'PUT',session:scoped,data:{client_id:third.body.id,subject:'No autorizado',version:1}})).status, 403);
  assert.equal((await request('cases/' + restricted.body.id + '/actions', {method:'POST',session:scoped,data})).status, 403);
  assert.equal((await request('options', {session:coord})).body.clients.length, 0);
  assert.equal((await request('agenda?week=2026-11-30', {session:coord})).status, 200);
  assert.equal((await request('clients/' + client.body.id, {session:coord})).status, 403);
  assert.equal((await request('cases', {method:'POST',session:coord,data:{client_id:client.body.id,subject:'No autorizado'}})).status, 403);

  // Even a stored Oficina view may never grant a Técnico access to that API.
  assert.equal((await request('agenda?week=2026-11-30', {session:activeEva})).status, 403);
  const combined = {...viewData, views:['/mis-visitas','/agenda','/abonados','/equipos-internos','/']};
  assert.equal((await request('profiles/' + eva.id, {method:'PUT',session:office,data:combined})).status, 200);
  assert.equal((await request('options', {session:activeEva})).body.clients.length, 0);
  assert.equal((await request('clients/' + client.body.id, {session:activeEva})).status, 403);
  assert.equal((await request('internal-equipment', {method:'POST',session:activeEva,data:{}})).status, 403);

  const conflictDay = '2026-12-01';
  const block = {...data, due_date:conflictDay, start_time:'09:00', end_time:'10:00'};
  const otherRoute = 'cases/' + restricted.body.id + '/actions';
  const occupied = await request(otherRoute, {method:'POST',session:office,data:block});
  assert.equal(occupied.status, 201);
  const across = {...block,start_time:'09:30',end_time:'10:30'};
  const warning = await request(route, {method:'POST', session:scoped, data:across});
  assert.equal(warning.status, 409);
  assert.equal(warning.body.code, 'visit-overlap');
  assert.equal(warning.body.technician, luis.name);
  assert.deepEqual(warning.body.conflicts, [{
    subject:'Visita con acceso restringido',due_date:conflictDay,start_time:'09:00',end_time:'10:00',
  }]);
  assert(!(await agenda()).body.some(row => row.case_id === serviceCase.body.id && row.due_date === conflictDay));
  const adjacent = await request(route, {method:'POST',session:office,data:{...block,start_time:'10:00',end_time:'11:00'}});
  assert.equal(adjacent.status, 201);
  const fresh = await request(route, {method:'POST',session:scoped,data:{...across,overlap_confirmation:warning.body.confirmation}});
  assert.equal(fresh.status, 409);
  assert.equal(fresh.body.conflicts.length, 2);
  assert.notEqual(fresh.body.confirmation, warning.body.confirmation);
  const accepted = await request(route, {method:'POST',session:scoped,data:{...across,overlap_confirmation:fresh.body.confirmation}});
  assert.equal(accepted.status, 201);
  const move = {...block,start_time:'08:30',end_time:'09:30',version:adjacent.body.version};
  const reschedule = await request(route + '/' + adjacent.body.id, {method:'PUT',session:office,data:move});
  assert.equal(reschedule.status, 409);
  assert.deepEqual(reschedule.body.conflicts.map(row => row.subject), ['Trabajo restringido de prueba']);
  assert.equal((await request(route + '/' + adjacent.body.id, {method:'PUT',session:office,
    data:{...move,overlap_confirmation:reschedule.body.confirmation}})).status, 200);

  const order = await request(route, {method:'POST', session:office, data:{
    kind:'Pedir servicio',owner_id:ana.id,status:'Pendiente',note:'Visitas sucesivas de prueba',
  }});
  assert.equal(order.status, 201);
  const orderKind = 'queue?kind=' + encodeURIComponent('Pedir servicio');
  const orderRow = async session => (await request(orderKind, {session})).body.find(row => row.action_id === order.body.id);
  assert.deepEqual((await orderRow(office)).linked_visits, []);
  const linkedInput = {...data, due_date:'2026-12-06', service_order_id:order.body.id};
  assert.equal((await request(otherRoute, {method:'POST',session:office,data:linkedInput})).status, 400);
  assert.equal((await request(route, {method:'POST',session:office,data:{
    ...linkedInput, service_order_id:occupied.body.id,
  }})).status, 400);
  const linked = await request(route, {method:'POST',session:office,data:linkedInput});
  assert.equal(linked.status, 201);
  assert.equal(linked.body.service_order_id, order.body.id);
  const secondVisit = await request(route, {method:'POST',session:office,
    data:{...linkedInput,start_time:'16:00',end_time:'17:00'}});
  assert.equal(secondVisit.status, 201);
  const moved = await request(route + '/' + linked.body.id, {method:'PUT',session:office,
    data:{...data,due_date:'2026-12-06',start_time:'11:00',end_time:'12:00',version:linked.body.version}});
  assert.equal(moved.body.service_order_id, order.body.id);
  assert.equal((await request(route + '/' + scheduled.body.id, {method:'PUT',session:office,
    data:{...linkedInput,version:done.version}})).status, 400);
  assert.deepEqual((await orderRow(office)).linked_visits.map(visit => visit.id), [linked.body.id, secondVisit.body.id]);

  const recorded = await request(route + '/' + linked.body.id, {method:'PUT',session:technician,
    data:{complete:true,version:moved.body.version,observation:'Observación ficticia guardada'}});
  assert.equal(recorded.status, 200);
  const visitHistory = (await request('my-visits?realizadas=1', {session:technician})).body;
  const myCompleted = visitHistory.find(visit => visit.action_id === linked.body.id);
  assert.equal(myCompleted.observation, 'Observación ficticia guardada');
  assert.equal(myCompleted.completed_by, luis.name);
  assert.ok(Date.parse(myCompleted.completed_at));
  assert.equal((await orderRow(office)).linked_visits[0].status, 'Completada');
  assert(!(await request('my-visits', {session:technician})).body.some(row => row.action_id === linked.body.id));
  assert(!(await request('my-visits?realizadas=1', {session:activeEva})).body.some(row => row.action_id === linked.body.id));

  const historic = await request(route, {method:'POST',session:office,data:{...block,owner_id:eva.id}});
  assert.equal(historic.status, 201);
  const disabled = await request('profiles/' + eva.id, {method:'PUT', session:office, data:{...viewData, enabled:false}});
  assert.equal(disabled.body.enabled, 0);
  assert.equal((await request('me', {session:activeEva})).status, 401);
  assert.equal((await request('login', {method:'POST', data:{username:'eva',password:permanent}})).status, 401);
  assert(!(await request('options', {session:office})).body.users.some(row => row.id === eva.id));
  assert((await agenda()).body.some(row => row.id === historic.body.id && row.owner_id === eva.id));
  assert.equal((await request(route, {method:'POST',session:office,data:{...block,owner_id:eva.id}})).status, 400);
  assert.equal((await request(route + '/' + historic.body.id, {method:'PUT',session:office,
    data:{...block,owner_id:eva.id,due_date:'2026-12-05',version:historic.body.version}})).status, 400);
  assert.equal((await request(route + '/' + historic.body.id, {method:'PUT',session:office,
    data:{...block,owner_id:eva.id,note:'Nota histórica',version:historic.body.version}})).status, 200);
});
