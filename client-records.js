import { HttpError, field } from './cases.js';

export function initializeClientRecords(db) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS plants (
        id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id),
        name TEXT NOT NULL, address TEXT NOT NULL,
        UNIQUE(client_id, name COLLATE NOCASE)
      );
      CREATE TABLE IF NOT EXISTS equipment (
        id INTEGER PRIMARY KEY, plant_id INTEGER NOT NULL REFERENCES plants(id),
        name TEXT NOT NULL, reference TEXT NOT NULL,
        UNIQUE(plant_id, name COLLATE NOCASE, reference COLLATE NOCASE)
      );
      CREATE TABLE IF NOT EXISTS contracts (
        id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id),
        reference TEXT NOT NULL, description TEXT NOT NULL,
        UNIQUE(client_id, reference COLLATE NOCASE)
      );
      CREATE TABLE IF NOT EXISTS monthly_billing (
        id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id),
        period TEXT NOT NULL, reference TEXT NOT NULL,
        UNIQUE(client_id, period, reference COLLATE NOCASE)
      );
    `);
    if (!db.prepare("PRAGMA table_info('cases')").all().some(column => column.name === 'equipment_id')) {
      db.exec('ALTER TABLE cases ADD COLUMN equipment_id INTEGER REFERENCES equipment(id)');
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function listClients(db) {
  return db.prepare('SELECT id, name, kind FROM clients ORDER BY name COLLATE NOCASE, id').all();
}

function findClient(db, id) {
  const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
  if (!client) throw new HttpError(404, 'Cliente no encontrado.');
  return client;
}

export function clientEquipment(db, clientId) {
  return db.prepare(`
    SELECT equipment.*, plants.name AS plant
    FROM equipment JOIN plants ON plants.id = equipment.plant_id
    WHERE plants.client_id = ? ORDER BY plants.name, equipment.name, equipment.id
  `).all(clientId);
}

export function clientRecord(db, id) {
  const client = findClient(db, id);
  const cases = db.prepare('SELECT id, subject, closed_at FROM cases WHERE client_id = ? ORDER BY id DESC').all(id);
  if (client.kind !== 'Abonado') return { ...client, cases };
  return {
    ...client, cases,
    plants: db.prepare('SELECT * FROM plants WHERE client_id = ? ORDER BY name, id').all(id),
    equipment: clientEquipment(db, id),
    contracts: db.prepare('SELECT * FROM contracts WHERE client_id = ? ORDER BY reference, id').all(id),
    billing: db.prepare('SELECT * FROM monthly_billing WHERE client_id = ? ORDER BY period DESC, id DESC').all(id),
  };
}

export function saveClientItem(db, id, kind, data) {
  if (findClient(db, id).kind !== 'Abonado') throw new HttpError(400, 'Esta ficha corresponde a un abonado.');
  let row;
  if (kind === 'plants') {
    row = db.prepare('INSERT INTO plants (client_id, name, address) VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING id')
      .get(id, field(data.name, 'planta', 120, true), field(data.address, 'dirección', 240));
  } else if (kind === 'equipment') {
    const plantId = Number(data.plant_id);
    if (!Number.isSafeInteger(plantId) || !db.prepare('SELECT id FROM plants WHERE id = ? AND client_id = ?').get(plantId, id)) {
      throw new HttpError(400, 'Seleccioná una planta de este abonado.');
    }
    row = db.prepare('INSERT INTO equipment (plant_id, name, reference) VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING id')
      .get(plantId, field(data.name, 'equipo', 160, true), field(data.reference, 'referencia', 120));
  } else if (kind === 'contracts') {
    row = db.prepare('INSERT INTO contracts (client_id, reference, description) VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING id')
      .get(id, field(data.reference, 'referencia', 120, true), field(data.description, 'descripción', 1000));
  } else if (kind === 'billing') {
    const period = field(data.period, 'período', 7, true);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new HttpError(400, 'Seleccioná un período válido.');
    row = db.prepare('INSERT INTO monthly_billing (client_id, period, reference) VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING id')
      .get(id, period, field(data.reference, 'referencia de factura', 120, true));
  } else {
    throw new HttpError(404, 'Registro no encontrado.');
  }
  if (!row) throw new HttpError(409, 'Ese registro ya figura en la ficha.');
  return row;
}
