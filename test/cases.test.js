import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { test } from 'node:test';
import { openDatabase, initializePeople } from '../db.js';
import { initializeClientRecords, clientRecord, saveClientItem } from '../client-records.js';
import { addPerson } from '../identity.js';
import { myPending, actionsFor, saveAction, updateCase, createCase, createClient, getCase, initializeCases, listCases } from '../cases.js';

test('base de casos vacía y alta mínima con clasificación del cliente', t => {
  const dir = mkdtempSync('/tmp/aercom-cases-');
  const db = openDatabase(dir + '/test.sqlite');
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  initializePeople(db);
  initializeCases(db);
  initializeClientRecords(db);
  assert.deepEqual(listCases(db), []);
  addPerson(db, 'Ana');
  assert.throws(() => createCase(db, { subject: 'Visita' }), { status: 400 });
  for (const kind of ['Abonado', 'Tercero']) {
    const client = createClient(db, { name: kind + ' de prueba', kind });
    const { id } = createCase(db, { client_id: client.id, subject: 'Visita' }, 1);
    const row = getCase(db, id);
    assert.equal(row.kind, kind);
    assert.equal(row.owner_id, null);
    assert.equal(row.equipment, '');
  }
  assert.throws(() => createClient(db, { name: 'abonado de prueba', kind: 'Tercero' }), { status: 409 });
});


test('acciones independientes, asignación posterior, factura y cierre', t => {
  const dir = mkdtempSync('/tmp/aercom-actions-');
  const db = openDatabase(dir + '/test.sqlite');
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  initializePeople(db);
  initializeCases(db);
  initializeClientRecords(db);
  addPerson(db, 'Ana');
  const client = createClient(db, { name: 'Cliente', kind: 'Tercero' });
  const data = { client_id: client.id, subject: 'Servicio' };
  const { id } = createCase(db, data, 1);
  updateCase(db, id, { ...data, owner_id: 1, equipment: 'Bomba', version: 1 }, 1);
  assert.equal(getCase(db, id).equipment, 'Bomba');
  const base = { owner_id: 1, status: 'Pendiente', due_date: '2026-12-01' };
  const visit = saveAction(db, id, { ...base, kind: 'Visita' }, 1);
  const analysis = saveAction(db, id, { ...base, kind: 'Análisis' }, 1);
  const completed = { ...base, status: 'Completada', version: 1 };
  saveAction(db, id, completed, 1, analysis.id);
  assert.equal(actionsFor(db, id).find(action => action.id === visit.id).status, 'Pendiente');
  assert.equal(listCases(db)[0].next.kind, 'Visita');
  assert.throws(() => saveAction(db, id, { ...completed, kind: 'Cierre' }, 1), { status: 409 });
  assert.equal(actionsFor(db, id).length, 2);
  saveAction(db, id, completed, 1, visit.id);
  assert.throws(() => saveAction(db, id, { ...completed, kind: 'Factura' }, 1), { status: 400 });
  saveAction(db, id, { ...completed, kind: 'Factura', note: 'FC A-100' }, 1);
  saveAction(db, id, { ...completed, kind: 'Cierre' }, 1);
  assert.ok(getCase(db, id).closed_at);
  assert.throws(() => saveAction(db, id, { ...base, kind: 'Pedido' }, 1), { status: 409 });
});

test('ficha de abonado, equipo del cliente y pendientes por responsable', t => {
  const dir = mkdtempSync('/tmp/aercom-client-record-');
  const db = openDatabase(dir + '/test.sqlite');
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  initializePeople(db);
  initializeCases(db);
  initializeClientRecords(db);
  const ana = addPerson(db, 'Ana');
  const luis = addPerson(db, 'Luis');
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
  const action = saveAction(db, id, { kind: 'Visita', owner_id: luis.id, status: 'Pendiente', due_date: '2026-12-01' }, ana.id);
  saveAction(db, id, { kind: 'Análisis', owner_id: luis.id, status: 'En curso' }, ana.id);
  assert.deepEqual(myPending(db, ana.id).map(row => row.kind), ['Responsable del caso']);
  assert.equal(myPending(db, luis.id).length, 2);
  assert.ok(myPending(db, luis.id).every(row => row.case_id === id && Date.parse(row.pending_since)));
  saveAction(db, id, { version: 1, owner_id: luis.id, status: 'Completada' }, luis.id, action.id);
  assert.deepEqual(myPending(db, luis.id).map(row => row.kind), ['Análisis']);
  assert.equal(clientRecord(db, client.id).cases[0].id, id);
});
