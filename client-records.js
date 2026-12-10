import { HttpError, field } from './cases.js';

export function initializeClientRecords(db) {
  db.exec('PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE');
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
      CREATE TABLE IF NOT EXISTS contract_expiry_history (
        id INTEGER PRIMARY KEY, contract_id INTEGER NOT NULL REFERENCES contracts(id),
        actor_id INTEGER NOT NULL REFERENCES users(id), actor_name TEXT NOT NULL,
        changed_at TEXT NOT NULL, previous_date TEXT NOT NULL, expires_on TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS contract_expiry_history_contract ON contract_expiry_history(contract_id);
      CREATE TABLE IF NOT EXISTS internal_equipment (
        id INTEGER PRIMARY KEY, category TEXT NOT NULL CHECK(category IN ('Flota de alquiler', 'Stock para venta')),
        name TEXT NOT NULL, reference TEXT NOT NULL UNIQUE COLLATE NOCASE, location TEXT NOT NULL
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
    if (!db.prepare("PRAGMA table_info('cases')").all().some(column => column.name === 'work_reference')) {
      db.exec("ALTER TABLE cases ADD COLUMN work_reference TEXT NOT NULL DEFAULT ''");
    }
    if (!db.prepare("PRAGMA table_info('cases')").all().some(column => column.name === 'internal_equipment_id')) {
      db.exec(`
        CREATE TABLE cases_with_internal_equipment (
          id INTEGER PRIMARY KEY, client_id INTEGER REFERENCES clients(id),
          subject TEXT NOT NULL, equipment TEXT NOT NULL DEFAULT '',
          owner_id INTEGER REFERENCES users(id), created_at TEXT NOT NULL, closed_at TEXT,
          version INTEGER NOT NULL DEFAULT 1, assigned_at TEXT NOT NULL,
          equipment_id INTEGER REFERENCES equipment(id), internal_equipment_id INTEGER REFERENCES internal_equipment(id),
          work_reference TEXT NOT NULL DEFAULT '',
          CHECK ((client_id IS NOT NULL AND internal_equipment_id IS NULL)
            OR (client_id IS NULL AND internal_equipment_id IS NOT NULL AND equipment_id IS NULL))
        );
        INSERT INTO cases_with_internal_equipment (id, client_id, subject, equipment, owner_id, created_at, closed_at, version, assigned_at, equipment_id, work_reference)
          SELECT id, client_id, subject, equipment, owner_id, created_at, closed_at, version, assigned_at, equipment_id, work_reference FROM cases;
        DROP TABLE cases;
        ALTER TABLE cases_with_internal_equipment RENAME TO cases;
      `);
    }
    const contractColumns = db.prepare("PRAGMA table_info('contracts')").all();
    if (!contractColumns.some(column => column.name === 'expires_on')) {
      db.exec("ALTER TABLE contracts ADD COLUMN expires_on TEXT NOT NULL DEFAULT ''");
    }
    if (!contractColumns.some(column => column.name === 'version')) {
      db.exec('ALTER TABLE contracts ADD COLUMN version INTEGER NOT NULL DEFAULT 1');
    }
    if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('La base tiene referencias inválidas.');
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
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
  const cases = db.prepare(`
    SELECT id, subject, closed_at, closed_at IS NULL
      AND EXISTS (SELECT 1 FROM actions WHERE case_id = cases.id)
      AND NOT EXISTS (SELECT 1 FROM actions WHERE case_id = cases.id AND status != 'Completada') AS without_pending
    FROM cases WHERE client_id = ? ORDER BY id DESC
  `).all(id);
  if (client.kind !== 'Abonado') return { ...client, cases };
  const changes = db.prepare(`
    SELECT history.contract_id, history.actor_name, history.changed_at, history.previous_date, history.expires_on
    FROM contract_expiry_history AS history JOIN contracts ON contracts.id = history.contract_id
    WHERE contracts.client_id = ? ORDER BY history.id DESC
  `).all(id);
  const changesByContract = Map.groupBy(changes, change => change.contract_id);
  return {
    ...client, cases,
    plants: db.prepare('SELECT * FROM plants WHERE client_id = ? ORDER BY name, id').all(id),
    equipment: clientEquipment(db, id),
    contracts: db.prepare('SELECT * FROM contracts WHERE client_id = ? ORDER BY reference, id').all(id)
      .map(contract => ({...contract, expiry_history:changesByContract.get(contract.id) ?? []})),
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
    const date = expirationDate(data.expires_on);
    row = db.prepare('INSERT INTO contracts (client_id, reference, description, expires_on) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id')
      .get(id, field(data.reference, 'referencia', 120, true), field(data.description, 'descripción', 1000), date);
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


function expirationDate(value) {
  const date = field(value, 'vencimiento', 10);
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date)) throw new HttpError(400, 'Ingresá un vencimiento válido.');
  return date;
}

export function updateContractExpiry(db, clientId, contractId, data, actorId) {
  if (!Object.hasOwn(data, 'expires_on') || typeof data.expires_on !== 'string') {
    throw new HttpError(400, 'Indicá la fecha de vencimiento o dejala vacía.');
  }
  const expiresOn = expirationDate(data.expires_on);
  db.exec('BEGIN IMMEDIATE');
  try {
    const previous = db.prepare(`
      SELECT contracts.* FROM contracts JOIN clients ON clients.id = contracts.client_id
      WHERE contracts.id = ? AND contracts.client_id = ? AND clients.kind = 'Abonado'
    `).get(contractId, clientId);
    if (!previous) throw new HttpError(404, 'Contrato no encontrado.');
    if (previous.version !== data.version) throw new HttpError(409, 'El contrato cambió. Volvé a cargar la ficha.');
    if (previous.expires_on !== expiresOn) {
      db.prepare('UPDATE contracts SET expires_on = ?, version = version + 1 WHERE id = ?').run(expiresOn, contractId);
      db.prepare(`
        INSERT INTO contract_expiry_history (contract_id, actor_id, actor_name, changed_at, previous_date, expires_on)
        VALUES (?, ?, (SELECT name FROM users WHERE id = ?), ?, ?, ?)
      `).run(contractId, actorId, actorId, new Date().toISOString(), previous.expires_on, expiresOn);
    }
    const contract = db.prepare('SELECT * FROM contracts WHERE id = ?').get(contractId);
    db.exec('COMMIT');
    return contract;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function internalEquipment(db) {
  return db.prepare('SELECT * FROM internal_equipment ORDER BY category, name COLLATE NOCASE, id').all();
}

export function createInternalEquipment(db, data) {
  if (!['Flota de alquiler', 'Stock para venta'].includes(data.category)) throw new HttpError(400, 'Seleccioná una categoría.');
  const row = db.prepare(`
    INSERT INTO internal_equipment (category, name, reference, location)
    VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING *
  `).get(data.category, field(data.name, 'equipo', 160, true), field(data.reference, 'código o serie', 120, true),
    field(data.location, 'ubicación', 180));
  if (!row) throw new HttpError(409, 'Ya hay un equipo con ese código o serie.');
  return row;
}


export function contractDeadlines(db) {
  return db.prepare(`
    SELECT contracts.expires_on AS due_date, clients.name AS client
    FROM contracts JOIN clients ON clients.id = contracts.client_id
    WHERE contracts.expires_on != ''
    ORDER BY contracts.expires_on, contracts.id
  `).all();
}
