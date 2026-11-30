import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { test } from 'node:test';
import { createApp } from '../server.js';
import { openDatabase } from '../db.js';
import { addPerson } from '../identity.js';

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
  const luis = addPerson(db, 'Luis Técnico');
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
    const result = await request('selection', { method: 'POST', data: { person_id: person.id } });
    assert.equal(result.status, 200);
    return { id: person.id, cookie: result.cookie };
  }
  const office = await select(ana);
  const technician = await select(luis);
  assert.equal((await fetch(base + '/agenda')).status, 200);
  assert.equal((await request('agenda?week=2026-11-30')).status, 401);
  assert.equal((await request('agenda?week=2026-11-31', { session: office })).status, 400);
  const client = await request('clients', { method: 'POST', session: office, data: { name: 'Planta ficticia', kind: 'Abonado' } });
  const serviceCase = await request('cases', { method: 'POST', session: office, data: { client_id: client.body.id, subject: 'Visita de prueba' } });
  const route = 'cases/' + serviceCase.body.id + '/actions';
  const data = {
    kind: 'Agendar visita', owner_id: luis.id, status: 'Pendiente',
    due_date: '2026-12-02', start_time: '13:00', end_time: '15:30',
    service: 'Control periódico', visit_location: 'Planta de prueba', shift: 'B',
  };
  assert.equal((await request(route, { method: 'POST', session: office, data: { ...data, end_time: '12:00' } })).status, 400);
  const scheduled = await request(route, { method: 'POST', session: office, data });
  assert.equal(scheduled.status, 201);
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
  assert.equal((await request('my-visits', { session: technician })).body.length, 1);
});
