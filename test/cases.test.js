import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { test } from 'node:test';
import { openDatabase, initializePeople } from '../db.js';
import { initializeClientRecords, clientRecord, saveClientItem } from '../client-records.js';
import { addPerson } from '../identity.js';
import { detail, actionQueue, myPending, saveAction, updateCase, createCase, createClient, getCase, initializeCases, listCases } from '../cases.js';

function addActivePerson(db, name, role) {
  const person = addPerson(db, name, role);
  db.prepare('UPDATE users SET enabled = 1 WHERE id = ?').run(person.id);
  return person;
}

test('base de casos vacía y alta mínima con clasificación del cliente', t => {
  const dir = mkdtempSync('/tmp/aercom-cases-');
  const db = openDatabase(dir + '/test.sqlite');
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  initializePeople(db);
  initializeCases(db);
  initializeClientRecords(db);
  assert.deepEqual(listCases(db), []);
  addActivePerson(db, 'Ana');
  assert.throws(() => createCase(db, { subject: 'Visita' }), { status: 400 });
  for (const kind of ['Abonado', 'Tercero']) {
    const client = createClient(db, { name: kind + ' de prueba', kind });
    const { id } = createCase(db, { client_id: client.id, subject: 'Visita' }, 1);
    const row = getCase(db, id);
    assert.equal(row.kind, kind);
    assert.equal(row.owner_id, 1);
    assert.equal(row.equipment, '');
  }
  assert.throws(() => createClient(db, { name: 'abonado de prueba', kind: 'Tercero' }), { status: 409 });
});


test('abono directo a agenda y tercero con cotización, visita y facturación', t => {
  const dir = mkdtempSync('/tmp/aercom-actions-');
  const db = openDatabase(dir + '/test.sqlite');
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  initializePeople(db);
  initializeCases(db);
  initializeClientRecords(db);
  const ana = addActivePerson(db, 'Ana');
  const luis = addActivePerson(db, 'Luis', 'technician');
  const subscriber = createClient(db, { name: 'Abonado de prueba', kind: 'Abonado' });
  const third = createClient(db, { name: 'Tercero de prueba', kind: 'Tercero' });
  const first = createCase(db, { client_id: subscriber.id, subject: 'Servicio de abono' }, ana.id).id;
  const second = createCase(db, { client_id: third.id, subject: 'Servicio de tercero' }, ana.id).id;
  const pending = { owner_id: luis.id, status: 'Pendiente' };
  const visit = { ...pending, due_date: '2026-12-01', kind: 'Agendar visita' };
  assert.throws(() => saveAction(db, first, { ...visit, due_date: '' }, ana.id), { status: 400 });
  const direct = saveAction(db, first, visit, ana.id);
  const finish = { version: 1, complete: true };
  assert.throws(() => saveAction(db, first, finish, luis.id, direct.id), { status: 403 });
  const completed = saveAction(db, first, { ...finish, observation: 'Revisar filtro' }, ana.id, direct.id);
  assert.equal(completed.completed_by, 'Ana');
  assert.equal(completed.owner_id, luis.id);
  assert.ok(Date.parse(completed.completed_at));
  assert.equal(completed.observation, 'Revisar filtro');
  assert.equal(getCase(db, first).closed_at, null);
  assert.equal(listCases(db).find(row => row.id === first).next, null);

  const quote = saveAction(db, second, { ...pending, kind: 'Solicitar cotización', note: 'Cotizar mano de obra' }, ana.id);
  const scheduled = saveAction(db, second, visit, ana.id);
  const service = saveAction(db, second, { ...pending, kind: 'Pedir servicio', note: 'Coordinar el acceso' }, ana.id);
  saveAction(db, second, finish, luis.id, quote.id);
  assert.deepEqual(actionQueue(db, 'Agendar visita', luis.id).map(row => row.action_id), [scheduled.id]);
  assert.deepEqual(actionQueue(db, 'Agendar visita', ana.id), []);
  assert.equal(actionQueue(db, 'Pedir servicio')[0].action_id, service.id);
  assert.equal(detail(db, second).actions.find(action => action.id === scheduled.id).status, 'Pendiente');
  saveAction(db, second, finish, ana.id, scheduled.id);

  const billing = saveAction(db, second, { ...pending, kind: 'Solicitar facturación', note: 'Facturar la reparación' }, ana.id);
  saveAction(db, second, finish, luis.id, billing.id);
  assert.deepEqual(actionQueue(db, 'Solicitar facturación'), []);
  assert.throws(() => saveAction(db, second, { ...pending, kind: 'Cierre' }, ana.id), { status: 400 });
  const result = detail(db, second);
  assert.equal(result.closed_at, null);
  assert.equal(result.history[0].author, 'Luis');
  assert.equal(result.actions.filter(action => action.status === 'Completada').length, 3);
  assert.equal(result.actions.find(action => action.id === service.id).status, 'Pendiente');
});

test('ficha de abonado, equipo del cliente y pendientes por responsable', t => {
  const dir = mkdtempSync('/tmp/aercom-client-record-');
  const db = openDatabase(dir + '/test.sqlite');
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  initializePeople(db);
  initializeCases(db);
  initializeClientRecords(db);
  const ana = addActivePerson(db, 'Ana');
  const luis = addActivePerson(db, 'Luis');
  const client = createClient(db, { name: 'Abonado de prueba', kind: 'Abonado' });
  const third = createClient(db, { name: 'Tercero de prueba', kind: 'Tercero' });
  const plant = saveClientItem(db, client.id, 'plants', { name: 'Planta' });
  const equipment = saveClientItem(db, client.id, 'equipment', { plant_id: plant.id, name: 'Bomba', reference: 'B-1' });
  saveClientItem(db, client.id, 'contracts', { reference: 'C-1' });
  saveClientItem(db, client.id, 'billing', { period: '2026-11', reference: 'FC-1' });
  const record = clientRecord(db, client.id);
  assert.equal(record.equipment[0].plant, 'Planta');
  assert.equal(record.contracts[0].reference, 'C-1');
  assert.equal(record.billing[0].period, '2026-11');
  assert.throws(() => saveClientItem(db, third.id, 'plants', { name: 'Planta' }), { status: 400 });
  assert.throws(() => saveClientItem(db, client.id, 'billing', { period: '2026-13', reference: 'FC-2' }), { status: 400 });

  const input = { client_id: client.id, subject: 'Visita', owner_id: ana.id, equipment_id: equipment.id };
  assert.throws(() => createCase(db, { ...input, client_id: third.id }, ana.id), { status: 400 });
  const { id } = createCase(db, input, ana.id);
  assert.equal(getCase(db, id).kind, 'Abonado');
  assert.equal(getCase(db, id).equipment_reference, 'B-1');
  const action = saveAction(db, id, { kind: 'Pedir servicio', owner_id: luis.id, status: 'Pendiente', note: 'Revisión' }, ana.id);
  saveAction(db, id, { kind: 'Solicitar cotización', owner_id: luis.id, status: 'En curso', note: 'Revisión' }, ana.id);
  assert.deepEqual(myPending(db, ana.id).map(row => row.kind), ['Responsable del caso']);
  assert.equal(myPending(db, luis.id).length, 2);
  assert.ok(myPending(db, luis.id).every(row => row.case_id === id && Date.parse(row.pending_since)));
  saveAction(db, id, { version: 1, complete: true }, luis.id, action.id);
  assert.deepEqual(myPending(db, luis.id).map(row => row.kind), ['Solicitar cotización']);
  assert.equal(clientRecord(db, client.id).cases[0].id, id);
});

test('el seguimiento diario cambia con la última acción y se reactiva con una nueva', t => {
  const dir = mkdtempSync('/tmp/aercom-daily-');
  const db = openDatabase(dir + '/test.sqlite');
  t.after(() => { db.close(); rmSync(dir, { recursive:true, force:true }); });
  initializePeople(db);
  initializeCases(db);
  initializeClientRecords(db);
  const office = addActivePerson(db, 'Persona de Oficina ficticia');
  const client = createClient(db, {name:'Abonado ficticio', kind:'Abonado'});
  const {id} = createCase(db, {client_id:client.id, subject:'Revisión ficticia'}, office.id);
  const pendingInput = {status:'Pendiente', owner_id:office.id, note:'Seguimiento de prueba'};
  const progress = () => listCases(db).find(row => row.id === id);
  assert.equal(progress().without_pending, false);
  assert.equal(myPending(db, office.id).length, 1);
  const order = saveAction(db, id, {...pendingInput,kind:'Pedir servicio'}, office.id);
  const bill = saveAction(db, id, {...pendingInput,kind:'Solicitar facturación'}, office.id);
  const finish = {complete:true,version:1};
  saveAction(db, id, finish, office.id, order.id);
  assert.equal(progress().without_pending, false);
  assert.equal(detail(db, id).next.id, bill.id);
  saveAction(db, id, finish, office.id, bill.id);
  assert.equal(progress().without_pending, true);
  assert.equal(detail(db, id).without_pending, true);
  assert.equal(getCase(db, id).closed_at, null);
  assert.deepEqual(myPending(db, office.id), []);
  saveAction(db, id, {...pendingInput,kind:'Solicitar cotización'}, office.id);
  assert.equal(progress().without_pending, false);
  assert.equal(myPending(db, office.id).length, 2);
});

test('la migración conserva las visitas anteriores sin inferir vínculos por el detalle', t => {
  const dir = mkdtempSync('/tmp/aercom-order-migration-');
  const db = openDatabase(dir + '/test.sqlite');
  t.after(() => { db.close(); rmSync(dir, { recursive:true, force:true }); });
  initializePeople(db);
  initializeCases(db);
  initializeClientRecords(db);
  const office = addActivePerson(db, 'Oficina ficticia');
  const tech = addActivePerson(db, 'Técnico ficticio', 'technician');
  const client = createClient(db, {name:'Abonado ficticio',kind:'Abonado'});
  const {id} = createCase(db,{client_id:client.id,subject:'Revisión ficticia'},office.id);
  const note = 'Mismo texto en el pedido y la visita';
  const order = saveAction(db,id,{kind:'Pedir servicio',status:'Pendiente',owner_id:office.id,note},office.id);
  const visit = saveAction(db,id,{kind:'Agendar visita',status:'Pendiente',owner_id:tech.id,due_date:'2026-12-02',note},office.id);
  const done = saveAction(db,id,{complete:true,version:visit.version,observation:'Resultado ficticio'},office.id,visit.id);
  db.exec('DROP INDEX visit_service_order; ALTER TABLE actions DROP COLUMN service_order_id');
  initializeCases(db);
  initializeCases(db);
  const migrated = detail(db,id).actions.find(action => action.id === visit.id);
  assert.equal(migrated.service_order_id, null);
  assert.equal(migrated.completed_at, done.completed_at);
  assert.equal(migrated.observation, done.observation);
  assert.deepEqual(actionQueue(db,'Pedir servicio').find(row => row.action_id === order.id).linked_visits, []);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});
