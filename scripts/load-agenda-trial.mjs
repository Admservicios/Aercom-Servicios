import { execFileSync } from 'node:child_process';
import { existsSync, linkSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCase, createClient, saveAction } from '../cases.js';
import { openApplicationDatabase } from '../db.js';

const reviewReader = fileURLToPath(new URL('./review-agenda.py', import.meta.url));
const backupCommand = fileURLToPath(new URL('../backup.js', import.meta.url));
const key = value => value.trim().normalize('NFC').toLocaleLowerCase('es-AR');

function importVisits(db, visits, responsible) {
  const owner = db.prepare(`
    SELECT id FROM users WHERE username = ? AND enabled = 1 AND role = 'office'
  `).get(key(responsible));
  if (!owner) throw new Error('La base de ensayo debe tener habilitada la cuenta de Oficina indicada.');
  const technicians = Map.groupBy(db.prepare(`
    SELECT id, name FROM users WHERE enabled = 1 AND role = 'technician'
  `).all(), person => key(person.name));
  const findClient = db.prepare('SELECT id, kind FROM clients WHERE name = ?');
  const findCase = db.prepare('SELECT id FROM cases WHERE client_id = ? AND subject = ?');
  const importedClients = new Map();
  for (const visit of visits) {
    try {
      const personnel = technicians.get(key(visit.technician)) ?? [];
      if (personnel.length !== 1) throw new Error('Revisá el nombre del técnico y que esté disponible en la Agenda de ensayo.');
      const name = key(visit.client);
      const known = importedClients.get(name);
      if (known && known.client_code !== key(visit.client_code) &&
          (!visit.native_code || known.native_code !== key(visit.native_code))) {
        throw new Error('Hay fichas con el mismo nombre y distinto código de cliente.');
      }
      const client = known?.client ?? findClient.get(visit.client) ??
        createClient(db, {name:visit.client, kind:visit.kind});
      if (client.kind !== visit.kind) throw new Error('El tipo de cliente difiere del que figura en la base de ensayo.');
      importedClients.set(name, {client, client_code:key(visit.client_code), native_code:key(visit.native_code)});
      const subject = visit.service + ' · Trabajo ' + visit.work;
      if (findCase.get(client.id, subject)) throw new Error('El trabajo ya figura en la base de ensayo.');
      const row = createCase(db, {client_id:client.id, subject, equipment:visit.equipment, work_reference:String(visit.work ?? '')}, owner.id);
      const note = [
        'Agenda 2026 · fila DATOS ' + visit.row,
        'Cód. cliente ' + visit.client_code,
        visit.service_ref && 'N.S. ' + visit.service_ref,
        visit.order_ref && 'P.S. ' + visit.order_ref,
        visit.note,
      ].filter(Boolean).join('\n');
      saveAction(db, row.id, {
        kind:'Agendar visita', status:'Pendiente', owner_id:personnel[0].id,
        due_date:visit.date, start_time:visit.start, end_time:visit.end, shift:visit.shift,
        visit_location:visit.location, service:visit.service, note,
      }, owner.id);
    } catch (error) {
      throw new Error(`Fila DATOS ${visit.row}: ${error.message}`, {cause:error});
    }
  }
}

function loadTrial(review, sourceDatabase, destination, responsible) {
  if (existsSync(destination)) throw new Error('El archivo de salida ya existe. Elegí un nombre nuevo.');
  const plan = JSON.parse(execFileSync('python3', [reviewReader, '--confirmados', review], {
    encoding:'utf8', maxBuffer:32 * 1024 * 1024, stdio:['ignore', 'pipe', 'pipe'],
  }));
  if (plan.errors.length) throw new Error(plan.errors.join('\n'));
  const {sin_confirmar = 0, realizado = 0, cancelado = 0} = plan.counts;
  console.log(`Revisión · ${sin_confirmar} sin confirmar, ${realizado} realizados y ${cancelado} cancelados.`);
  if (!plan.visits.length) {
    console.log('La planilla todavía no tiene visitas pendientes confirmadas para el ensayo.');
    return;
  }

  const directory = mkdtempSync(join(dirname(destination), '.aercom-agenda-'));
  const copy = join(directory, 'ensayo.sqlite');
  try {
    execFileSync(process.execPath, [backupCommand, copy], {
      env:{...process.env, AERCOM_DB:sourceDatabase}, stdio:['ignore', 'pipe', 'pipe'],
    });
    const db = openApplicationDatabase(copy);
    try {
      importVisits(db, plan.visits, responsible);
      if (db.prepare('PRAGMA quick_check').get().quick_check !== 'ok' || db.prepare('PRAGMA foreign_key_check').get()) {
        throw new Error('La base de ensayo no pasó la verificación de integridad.');
      }
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    } finally {
      db.close();
    }
    linkSync(copy, destination);
    console.log(`${plan.visits.length} visitas pendientes cargadas en ${destination}`);
  } finally {
    rmSync(directory, {recursive:true, force:true});
  }
}

try {
  const [review, source, output, responsible] = process.argv.slice(2);
  if (!review || !source || !output || !responsible || process.argv.length !== 6) {
    throw new Error('Uso: node scripts/load-agenda-trial.mjs revisión.xlsx base-ensayo.sqlite salida-nueva.sqlite usuario-oficina');
  }
  process.umask(0o077);
  loadTrial(resolve(review), resolve(source), resolve(output), responsible);
} catch (error) {
  console.error(error.stderr?.toString().trim() || error.message);
  process.exitCode = 1;
}
