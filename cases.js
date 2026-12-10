import { createHash } from 'node:crypto';
import { quickActions, actionStatuses, visitsReadyForReview, reopenStatuses, reopenActionChange } from './action-types.js';
import { quoteFiles, quoteHours } from './quote-data.js';

export { quickActions, actionStatuses } from './action-types.js';

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const visitLabels = {
  start_time: 'hora de inicio', end_time: 'hora de fin', service: 'servicio',
  visit_location: 'ubicación', shift: 'turno',
};
const visitColumns = Object.keys(visitLabels);
const quoteLabels = {quote_hours:'Horas totales', quote_technicians:'Cantidad de técnicos',
  quote_hours_per_technician:'Horas por técnico', quote_parts:'Repuestos', quote_extras:'Adicionales'};
const quoteColumns = Object.keys(quoteLabels);
const quoteColumnTypes = {quote_hours:'REAL', quote_technicians:'INTEGER', quote_hours_per_technician:'REAL'};
const editableActionColumns = ['owner_id','status','due_date','note', ...visitColumns, ...quoteColumns];

export function initializeCases(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS clients (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      kind TEXT NOT NULL CHECK(kind IN ('Abonado', 'Tercero'))
    );
    CREATE TABLE IF NOT EXISTS cases (
      id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id),
      subject TEXT NOT NULL, equipment TEXT NOT NULL DEFAULT '',
      owner_id INTEGER REFERENCES users(id), created_at TEXT NOT NULL, closed_at TEXT, version INTEGER NOT NULL DEFAULT 1, assigned_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS actions (
      id INTEGER PRIMARY KEY, case_id INTEGER NOT NULL REFERENCES cases(id),
      kind TEXT NOT NULL, owner_id INTEGER NOT NULL REFERENCES users(id),
      status TEXT NOT NULL CHECK(status IN ('Pendiente', 'En curso', 'Completada')),
      due_date TEXT NOT NULL, note TEXT NOT NULL, pending_since TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS actions_case ON actions(case_id);
    CREATE TABLE IF NOT EXISTS quote_attachments (
      id INTEGER PRIMARY KEY, action_id INTEGER NOT NULL REFERENCES actions(id),
      category TEXT NOT NULL CHECK(category IN ('parts', 'attachment')),
      name TEXT NOT NULL, mime TEXT NOT NULL, content BLOB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS quote_attachments_action ON quote_attachments(action_id);
    CREATE TABLE IF NOT EXISTS history (
      id INTEGER PRIMARY KEY, case_id INTEGER NOT NULL REFERENCES cases(id),
      author_id INTEGER NOT NULL REFERENCES users(id), timestamp TEXT NOT NULL,
      description TEXT NOT NULL, author_name TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS history_case ON history(case_id);
  `);
  db.exec('BEGIN IMMEDIATE');
  try {
    const actionColumns = db.prepare("PRAGMA table_info('actions')").all();
    for (const column of ['completed_at', 'completed_by', 'observation', ...visitColumns]) {
      if (!actionColumns.some(item => item.name === column)) {
        db.exec(`ALTER TABLE actions ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
      }
    }
    for (const column of quoteColumns) {
      if (!actionColumns.some(item => item.name === column)) {
        db.exec(`ALTER TABLE actions ADD COLUMN ${column} ${quoteColumnTypes[column] ?? "TEXT NOT NULL DEFAULT ''"}`);
      }
    }
    if (!actionColumns.some(column => column.name === 'service_order_id')) {
      db.exec('ALTER TABLE actions ADD COLUMN service_order_id INTEGER REFERENCES actions(id)');
    }
    db.exec('CREATE INDEX IF NOT EXISTS visit_service_order ON actions(service_order_id) WHERE service_order_id IS NOT NULL');
    if (!db.prepare("PRAGMA table_info('history')").all().some(column => column.name === 'author_name')) {
      db.exec(`
        ALTER TABLE history ADD COLUMN author_name TEXT NOT NULL DEFAULT '';
        UPDATE history SET author_name = (SELECT name FROM users WHERE id = author_id);
      `);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function field(value, label, limit, required = false) {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.trim().length > limit || (required && !value.trim())) {
    throw new HttpError(400, 'Revisá el campo ' + label + '.');
  }
  return value.trim();
}

export function linkedId(db, table, value, label, optional = false) {
  if (optional && (value == null || value === '')) return null;
  if (!Number.isSafeInteger(Number(value)) || !db.prepare(`SELECT id FROM ${table} WHERE id = ?`).get(Number(value))) {
    throw new HttpError(400, 'Seleccioná ' + label + ' válido.');
  }
  return Number(value);
}

function responsibleId(db, value, previousId, optional = false) {
  const id = linkedId(db, 'users', value, 'un responsable', optional);
  if (id !== null && id !== previousId &&
      !db.prepare('SELECT enabled FROM users WHERE id = ?').get(id).enabled) {
    throw new HttpError(400, 'Seleccioná un responsable activo.');
  }
  return id;
}

export function createClient(db, data) {
  const name = field(data.name, 'cliente', 160, true);
  if (!['Abonado', 'Tercero'].includes(data.kind)) throw new HttpError(400, 'Seleccioná el tipo de cliente.');
  const row = db.prepare('INSERT INTO clients (name, kind) VALUES (?, ?) ON CONFLICT(name) DO NOTHING RETURNING *').get(name, data.kind);
  if (!row) throw new HttpError(409, 'Ya existe un cliente con ese nombre. Seleccionalo de la lista.');
  return row;
}

export function options(db) {
  return {
    clients: db.prepare('SELECT * FROM clients ORDER BY name COLLATE NOCASE').all(),
    users: db.prepare('SELECT id, name, role FROM users WHERE enabled = 1 ORDER BY name, id').all(),
    equipment: db.prepare(`
      SELECT equipment.*, plants.client_id, plants.name AS plant
      FROM equipment JOIN plants ON plants.id = equipment.plant_id
      ORDER BY plants.name, equipment.name, equipment.id
    `).all(),
  };
}

const caseQuery = `
  SELECT cases.*, COALESCE(clients.name, internal_equipment.category) AS client,
         COALESCE(clients.kind, internal_equipment.category) AS kind,
         users.name AS owner, COALESCE(equipment.reference, internal_equipment.reference) AS equipment_reference, COALESCE(plants.name, internal_equipment.location) AS equipment_plant
  FROM cases LEFT JOIN clients ON clients.id = cases.client_id
  LEFT JOIN internal_equipment ON internal_equipment.id = cases.internal_equipment_id
  LEFT JOIN users ON users.id = cases.owner_id
  LEFT JOIN equipment ON equipment.id = cases.equipment_id
  LEFT JOIN plants ON plants.id = equipment.plant_id
`;

export function listCases(db) {
  return readSnapshot(db, () => {
    const actions = db.prepare("SELECT actions.*, users.name AS owner FROM actions JOIN users ON users.id = actions.owner_id ORDER BY actions.id").all();
    const byCase = Map.groupBy(actions, action => action.case_id);
    return db.prepare(caseQuery + ' ORDER BY cases.id DESC').all().map(row => ({
      ...row, ...caseProgress(row, byCase.get(row.id) ?? []),
    }));
  });
}

export function getCase(db, id) {
  const row = db.prepare(caseQuery + ' WHERE cases.id = ?').get(id);
  if (!row) throw new HttpError(404, 'Caso no encontrado.');
  return row;
}

function caseEquipment(db, clientId, value) {
  const id = Number(value);
  const row = Number.isSafeInteger(id) && db.prepare(`
    SELECT equipment.* FROM equipment JOIN plants ON plants.id = equipment.plant_id
    WHERE equipment.id = ? AND plants.client_id = ?
  `).get(id, clientId);
  if (!row) throw new HttpError(400, 'Seleccioná un equipo de este cliente.');
  return row;
}

function caseFields(db, data, previous, author) {
  const owner = previous
    ? data.owner_id === undefined ? previous.owner_id : responsibleId(db, data.owner_id, previous.owner_id, true)
    : responsibleId(db, author);
  const internalId = data.internal_equipment_id ?? previous?.internal_equipment_id;
  if (internalId) {
    if (data.client_id || data.equipment_id) throw new HttpError(400, 'Elegí un cliente o un equipo propio.');
    const id = linkedId(db, 'internal_equipment', internalId, 'un equipo propio');
    const unit = db.prepare('SELECT name FROM internal_equipment WHERE id = ?').get(id);
    return [null, field(data.subject, 'asunto', 180, true), unit.name,
      owner, null, id];
  }
  const client = linkedId(db, 'clients', data.client_id, 'un cliente');
  const keepEquipment = data.equipment_id === undefined && previous?.client_id === client &&
    (data.equipment === undefined || data.equipment === previous.equipment);
  const selected = keepEquipment ? previous.equipment_id : data.equipment_id;
  const equipment = selected ? caseEquipment(db, client, selected) : null;
  return [
    client,
    field(data.subject, 'asunto', 180, true),
    equipment?.name ?? field(data.equipment, 'equipo', 160),
    owner,
    equipment?.id ?? null, null,
  ];
}

function record(db, id, author, timestamp, description) {
  db.prepare('INSERT INTO history (case_id, author_id, timestamp, description, author_name) VALUES (?, ?, ?, ?, (SELECT name FROM users WHERE id = ?))')
    .run(id, author, timestamp, description, author);
}

function changedFields(before, after, fields) {
  return Object.entries(fields).filter(([key]) => before[key] !== after[key]).map(([key, label]) => {
    const oldValue = before[key] === '' || before[key] == null ? '—' : before[key];
    const newValue = after[key] === '' || after[key] == null ? '—' : after[key];
    return `${label} «${oldValue}» → «${newValue}»`;
  }).join(' · ');
}

function checkVersion(row, data) {
  if (data.version !== row.version) {
    throw new HttpError(409, 'Otra sesión cambió estos datos. Tu edición sigue abierta. Cerrá el editor para revisar los datos actuales y volvé a abrirlo para aplicar el cambio.');
  }
}

export function createCase(db, data, author) {
  return transaction(db, () => {
    const now = new Date().toISOString();
    const row = db.prepare(`
      INSERT INTO cases (client_id, subject, equipment, owner_id, equipment_id, internal_equipment_id, created_at, assigned_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id
    `).get(...caseFields(db, data, null, author), now, now);
    const saved = getCase(db, row.id);
    const equipmentLabel = saved.equipment ? ' · Equipo ' + saved.equipment : '';
    const assignment = saved.owner ? ' · Responsable ' + saved.owner : '';
    record(db, row.id, author, now, 'Caso abierto · ' + saved.client + ' · ' + saved.subject + equipmentLabel + assignment);
    return row;
  });
}

function readSnapshot(db, operation) {
  return transaction(db, operation, 'BEGIN');
}

function transaction(db, operation, begin = 'BEGIN IMMEDIATE') {
  db.exec(begin);
  try {
    const result = operation();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function actionsFor(db, id) {
  return db.prepare(`
    SELECT actions.*, users.name AS owner FROM actions JOIN users ON users.id = actions.owner_id
    WHERE case_id = ? ORDER BY actions.id
  `).all(id);
}

function quoteAttachments(db, actionId) {
  return db.prepare(`
    SELECT id, category, name, mime, length(content) AS size
    FROM quote_attachments WHERE action_id = ? ORDER BY id
  `).all(actionId);
}

export function quoteAttachment(db, actionId, fileId) {
  const file = db.prepare('SELECT name, mime, content FROM quote_attachments WHERE id = ? AND action_id = ?').get(fileId, actionId);
  if (!file) throw new HttpError(404, 'Adjunto no encontrado.');
  return file;
}

export function detail(db, id) {
  return readSnapshot(db, () => {
    const row = getCase(db, id);
    const actions = actionsFor(db, id).map(action => action.kind === 'Solicitar cotización'
      ? {...action, attachments:quoteAttachments(db, action.id)} : action);
    const history = db.prepare(`
      SELECT id, timestamp, description, author_name AS author
      FROM history WHERE case_id = ? ORDER BY history.id DESC
    `).all(id);
    return { ...row, actions, history, ...caseProgress(row, actions) };
  });
}

function ensureOpen(row) {
  if (row.closed_at) throw new HttpError(409, 'El caso está cerrado.');
}

export function updateCase(db, id, data, author) {
  return transaction(db, () => {
    const previous = getCase(db, id);
    ensureOpen(previous);
    checkVersion(previous, data);
    const values = caseFields(db, data, previous);
    if (values.every((value, index) => value === previous[['client_id', 'subject', 'equipment', 'owner_id', 'equipment_id', 'internal_equipment_id'][index]])) return previous;
    const now = new Date().toISOString();
    const assigned = previous.owner_id === values[3] ? previous.assigned_at : now;
    db.prepare('UPDATE cases SET client_id = ?, subject = ?, equipment = ?, owner_id = ?, equipment_id = ?, internal_equipment_id = ?, assigned_at = ?, version = version + 1 WHERE id = ?')
      .run(...values, assigned, id);
    const row = getCase(db, id);
    const changes = changedFields(previous, row, {
      client: 'Cliente', kind: 'Tipo', subject: 'Asunto', equipment: 'Equipo', equipment_reference: 'Referencia de equipo', equipment_plant: 'Planta del equipo', owner: 'Responsable',
    });
    record(db, id, author, now, 'Datos del caso actualizados · ' + changes);
    return row;
  });
}

function actionFields(db, data, kind, previous) {
  if (!actionStatuses.includes(data.status)) {
    throw new HttpError(400, 'Seleccioná un estado válido.');
  }
  const due = field(data.due_date, 'fecha prevista', 10);
  if (kind === 'Agendar visita' && !due) throw new HttpError(400, 'Elegí la fecha de la visita.');
  if (due && (!/^\d{4}-\d{2}-\d{2}$/.test(due) ||
      !Number.isFinite(Date.parse(due)) || new Date(due).toISOString().slice(0, 10) !== due)) {
    throw new HttpError(400, 'Ingresá una fecha válida.');
  }
  const owner = responsibleId(db, data.owner_id, previous?.owner_id);
  return [owner, data.status, due,
    field(data.note, 'detalle', 3000, kind !== 'Agendar visita')];
}

function visitFields(data, previous, kind) {
  if (kind !== 'Agendar visita') return visitColumns.map(() => '');
  const limits = [5, 5, 80, 180, 12];
  const values = visitColumns.map((key, index) => field(
    Object.hasOwn(data, key) ? data[key] : previous?.[key],
    visitLabels[key], limits[index],
  ));
  const [start, end] = values;
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  if ((start || end) && (!time.test(start) || !time.test(end) || end <= start)) {
    throw new HttpError(400, 'Ingresá ambos horarios. La hora de fin tiene que ser posterior al inicio.');
  }
  return values;
}

function checkVisitSchedule(db, values, previous, confirmation) {
  const [owner, status, date, , start, end] = values;
  const changed = !previous || previous.owner_id !== owner || previous.due_date !== date ||
    previous.start_time !== start || previous.end_time !== end;
  const reactivating = previous?.status === 'Completada' && status !== 'Completada';
  if ((!changed && !reactivating) || status === 'Completada' && previous?.owner_id === owner) return;
  const person = db.prepare('SELECT name, role, enabled FROM users WHERE id = ?').get(owner);
  if (changed && (person.role !== 'technician' || !person.enabled)) throw new HttpError(400, 'Seleccioná un técnico activo para la visita.');
  if (!start || status === 'Completada') return;
  const conflicts = db.prepare(`
    SELECT actions.id, actions.version, actions.due_date, actions.start_time, actions.end_time,
           cases.subject, COALESCE(clients.kind, internal_equipment.category) AS origin
    FROM actions JOIN cases ON cases.id = actions.case_id
    LEFT JOIN clients ON clients.id = cases.client_id
    LEFT JOIN internal_equipment ON internal_equipment.id = cases.internal_equipment_id
    WHERE actions.owner_id = ? AND actions.due_date = ? AND actions.id != ?
      AND actions.kind = 'Agendar visita' AND actions.status != 'Completada'
      AND cases.closed_at IS NULL AND actions.start_time != '' AND actions.end_time != ''
      AND actions.start_time < ? AND actions.end_time > ?
    ORDER BY actions.start_time, actions.id
  `).all(owner, date, previous?.id ?? 0, end, start);
  if (!conflicts.length) return;
  const expected = createHash('sha256').update(JSON.stringify([previous?.id, owner, date, start, end, conflicts])).digest('hex');
  if (confirmation === expected) return;
  throw new HttpError(409, 'El horario se superpone con otra visita.', {
    code:'visit-overlap', confirmation:expected, technician:person.name, conflicts,
  });
}

function visitOrder(db, caseId, kind, data, previous) {
  if (data.service_order_id == null || data.service_order_id === '') return previous?.service_order_id ?? null;
  const orderId = Number(data.service_order_id);
  const order = kind === 'Agendar visita' && Number.isSafeInteger(orderId) && orderId > 0 &&
    db.prepare("SELECT status FROM actions WHERE id = ? AND case_id = ? AND kind = 'Pedir servicio'").get(orderId, caseId);
  if (!order) {
    throw new HttpError(400, 'Seleccioná un pedido de servicio del mismo caso.');
  }
  if (previous && orderId !== previous.service_order_id) {
    throw new HttpError(400, 'El vínculo con el pedido se establece al agendar desde la bandeja.');
  }
  if (!previous && order.status === 'Completada') {
    throw new HttpError(409, 'El pedido ya está listo. Si necesitás otra visita, agendala desde un pedido abierto o directamente desde el caso.');
  }
  return orderId;
}

function quoteFields(data, previous, kind) {
  if (kind !== 'Solicitar cotización') return [null, null, null, '', ''];
  const read = key => Object.hasOwn(data, key) ? data[key] : previous?.[key];
  try {
    return [...quoteHours(data, previous), field(read('quote_parts'), 'repuestos', 3000),
      field(read('quote_extras'), 'adicionales', 3000)];
  } catch (error) {
    throw new HttpError(400, error.message);
  }
}

function newQuoteAttachments(db, kind, data, previous) {
  if (!Object.hasOwn(data, 'quote_files')) return [];
  if (kind !== 'Solicitar cotización') throw new HttpError(400, 'Los adjuntos se guardan en solicitudes de cotización.');
  try {
    return quoteFiles(data.quote_files, previous ? quoteAttachments(db, previous.id) : [],
      encoded => Buffer.from(encoded, 'base64'));
  } catch (error) {
    throw new HttpError(400, error.message);
  }
}

function reopenAction(db, previous, data, author) {
  if (data.complete === true) throw new HttpError(400, 'Elegí un solo cambio de estado.');
  if (previous?.status !== 'Completada') throw new HttpError(409, 'Solo se puede reabrir una acción completada.');
  if (!db.prepare("SELECT id FROM users WHERE id = ? AND enabled = 1 AND role = 'office'").get(author)) {
    throw new HttpError(403, 'La reapertura requiere una cuenta activa de Oficina.');
  }
  checkVersion(previous, data);
  const status = data.status ?? 'Pendiente';
  if (!reopenStatuses.includes(status)) throw new HttpError(400, 'Elegí Pendiente o En curso.');
  if (previous.kind === 'Agendar visita') {
    checkVisitSchedule(db, [previous.owner_id, status, previous.due_date, previous.note, previous.start_time, previous.end_time],
      previous, data.overlap_confirmation);
  }
  const now = new Date().toISOString();
  const {changes, description} = reopenActionChange(previous, status, now);
  const row = db.prepare(`UPDATE actions SET status = ?, pending_since = ?, completed_at = ?, completed_by = ?,
    observation = ?, version = ? WHERE id = ? RETURNING *`).get(changes.status, changes.pending_since,
    changes.completed_at, changes.completed_by, changes.observation, changes.version, previous.id);
  record(db, previous.case_id, author, now, description);
  return previous.kind === 'Solicitar cotización' ? {...row, attachments:quoteAttachments(db, row.id)} : row;
}

export function saveAction(db, caseId, data, author, actionId) {
  return transaction(db, () => {
    ensureOpen(getCase(db, caseId));
    const previous = actionId && actionsFor(db, caseId).find(action => action.id === actionId);
    if (actionId && !previous) throw new HttpError(404, 'Acción no encontrada.');
    const kind = previous ? previous.kind : data.kind;
    if (!quickActions.includes(kind)) throw new HttpError(400, 'Seleccioná un tipo de acción vigente.');
    if (data.reopen === true) return reopenAction(db, previous, data, author);
    const complete = data.complete === true;
    if (complete && !previous) throw new HttpError(400, 'Registrá la acción antes de completarla.');
    if (kind === 'Agendar visita' && previous && (complete || (previous.status !== 'Completada' && data.status === 'Completada')) &&
        !db.prepare("SELECT id FROM users WHERE id = ? AND enabled = 1 AND role = 'office'").get(author)) {
      throw new HttpError(403, 'El resultado lo registra una cuenta activa de Oficina.');
    }
    if (previous?.status === 'Completada') {
      if (complete && (data.observation === undefined ||
          field(data.observation, 'observación', 3000) === previous.observation)) return previous;
      throw new HttpError(409, 'La acción ya está completada.');
    }
    if (previous) checkVersion(previous, data);
    if (complete) data = { ...previous, status: 'Completada', observation: data.observation };
    const orderId = visitOrder(db, caseId, kind, data, previous);
    const observation = data.observation === undefined ? previous?.observation ?? '' : field(data.observation, 'observación', 3000);
    const values = [...actionFields(db, data, kind, previous), ...visitFields(data, previous, kind), ...quoteFields(data, previous, kind)];
    const attachments = newQuoteAttachments(db, kind, data, previous);
    if (kind === 'Agendar visita') {
      if (!previous && values[1] === 'Completada') throw new HttpError(400, 'Agendá la visita antes de marcarla como realizada.');
      checkVisitSchedule(db, values, previous, data.overlap_confirmation);
    }
    if (previous && !attachments.length && previous.observation === observation &&
        values.every((value, index) => value === previous[editableActionColumns[index]])) return previous;
    const timestamp = new Date().toISOString();
    const since = previous && previous.owner_id === values[0] ? previous.pending_since : timestamp;
    const completion = values[1] === 'Completada'
      ? [timestamp, db.prepare('SELECT name FROM users WHERE id = ?').get(author).name, observation]
      : ['', '', ''];
    const row = previous
      ? db.prepare(`UPDATE actions SET owner_id = ?, status = ?, due_date = ?, note = ?, start_time = ?, end_time = ?, service = ?, visit_location = ?, shift = ?,
        ${quoteColumns.map(column => column + ' = ?').join(', ')}, pending_since = ?, completed_at = ?, completed_by = ?, observation = ?,
        version = version + 1 WHERE id = ? RETURNING *`)
        .get(...values, since, ...completion, actionId)
      : db.prepare(`INSERT INTO actions (case_id, kind, owner_id, status, due_date, note, start_time, end_time, service, visit_location, shift,
        ${quoteColumns.join(', ')}, pending_since, completed_at, completed_by, observation, service_order_id)
        VALUES (?, ?, ${values.map(() => '?').join(', ')}, ?, ?, ?, ?, ?) RETURNING *`)
        .get(caseId, kind, ...values, since, ...completion, orderId);
    const owner = db.prepare('SELECT name FROM users WHERE id = ?').get(row.owner_id).name;
    const description = previous
      ? ['Acción actualizada', kind, changedFields(previous, { ...row, owner }, {
        status: 'Estado', owner: 'Responsable', due_date: 'Fecha prevista', note: 'Detalle', observation: 'Observación', ...visitLabels, ...quoteLabels,
      })].filter(Boolean).join(' · ')
      : ['Acción registrada', kind, row.status, owner, row.due_date, row.note, orderId && 'Pedido #' + orderId].filter(Boolean).join(' · ');
    if (attachments.length) {
      const insert = db.prepare('INSERT INTO quote_attachments (action_id, category, name, mime, content) VALUES (?, ?, ?, ?, ?)');
      for (const file of attachments) insert.run(row.id, file.category, file.name, file.mime, file.content);
    }
    const fileHistory = attachments.length ? ' · Archivos agregados: ' + attachments.map(file => file.name).join(', ') : '';
    record(db, caseId, author, timestamp, description + fileHistory);
    return kind === 'Solicitar cotización' ? {...row, attachments:quoteAttachments(db, row.id)} : row;
  });
}

function caseProgress(row, actions) {
  return {
    without_pending: !row.closed_at && actions.length > 0 && actions.every(action => action.status === 'Completada'),
    next: nextAction(row, actions),
  };
}

export function nextAction(row, actions) {
  return actions.find(action => action.status === 'En curso') ??
    actions.find(action => action.status === 'Pendiente') ??
    (row.closed_at || actions.length ? null : { kind: '', owner: row.owner, pending_since: row.assigned_at });
}

export function myPending(db, personId) {
  return db.prepare(`
    SELECT cases.id AS case_id, cases.subject, COALESCE(clients.name, internal_equipment.category) AS client,
           NULL AS action_id, 'Responsable del caso' AS kind,
           'Abierto' AS status, cases.assigned_at AS pending_since, '' AS due_date,
           COALESCE(clients.kind, internal_equipment.category) AS origin
    FROM cases LEFT JOIN clients ON clients.id = cases.client_id
  LEFT JOIN internal_equipment ON internal_equipment.id = cases.internal_equipment_id
    WHERE cases.closed_at IS NULL AND cases.owner_id = ?
      AND (NOT EXISTS (SELECT 1 FROM actions WHERE case_id = cases.id)
        OR EXISTS (SELECT 1 FROM actions WHERE case_id = cases.id AND status != 'Completada'))
    UNION ALL
    SELECT cases.id, cases.subject, COALESCE(clients.name, internal_equipment.category), actions.id, actions.kind,
           actions.status, actions.pending_since, actions.due_date, COALESCE(clients.kind, internal_equipment.category)
    FROM actions JOIN cases ON cases.id = actions.case_id
    LEFT JOIN clients ON clients.id = cases.client_id
  LEFT JOIN internal_equipment ON internal_equipment.id = cases.internal_equipment_id
    WHERE cases.closed_at IS NULL AND actions.owner_id = ? AND actions.status != 'Completada'
    ORDER BY pending_since, case_id, action_id
  `).all(personId, personId);
}

export function actionQueue(db, kind, personId = null, includeCompleted = false) {
  if (!quickActions.includes(kind)) throw new HttpError(400, 'Seleccioná un puesto válido.');
  const rows = db.prepare(`
    SELECT cases.id AS case_id, cases.subject, COALESCE(clients.name, internal_equipment.category) AS client, cases.equipment,
           COALESCE(clients.kind, internal_equipment.category) AS origin,
           actions.id AS action_id, actions.kind, actions.status, actions.due_date,
           actions.pending_since, actions.note, users.name AS owner,
           actions.start_time, actions.end_time, actions.visit_location, actions.service,
           actions.completed_at, actions.completed_by, actions.observation,
           CASE WHEN actions.kind = 'Pedir servicio' THEN (
             SELECT json_group_array(json_object('id', visits.id, 'due_date', visits.due_date,
               'start_time', visits.start_time, 'end_time', visits.end_time, 'status', visits.status)
               ORDER BY visits.due_date, visits.start_time, visits.id)
             FROM actions AS visits WHERE visits.service_order_id = actions.id AND visits.kind = 'Agendar visita'
           ) END AS linked_visits
    FROM actions JOIN cases ON cases.id = actions.case_id
    LEFT JOIN clients ON clients.id = cases.client_id
  LEFT JOIN internal_equipment ON internal_equipment.id = cases.internal_equipment_id JOIN users ON users.id = actions.owner_id
    WHERE actions.kind = ? AND (
      (cases.closed_at IS NULL AND actions.status != 'Completada') OR (? AND actions.status = 'Completada')
    ) AND (? IS NULL OR actions.owner_id = ?)
    ORDER BY NULLIF(actions.due_date, '') IS NULL, actions.due_date, actions.pending_since, actions.id
  `).all(kind, Number(includeCompleted), personId, personId);
  return rows.map(({linked_visits, ...row}) => {
    if (kind !== 'Pedir servicio') return row;
    const visits = JSON.parse(linked_visits);
    return {...row, linked_visits:visits,
      awaiting_review:row.status !== 'Completada' && visitsReadyForReview(visits)};
  });
}


export function agendaVisits(db, week) {
  if (!week || !/^\d{4}-\d{2}-\d{2}$/.test(week) || !Number.isFinite(Date.parse(week)) ||
      new Date(week).toISOString().slice(0, 10) !== week) {
    throw new HttpError(400, 'Elegí una fecha de inicio válida para la agenda.');
  }
  return db.prepare(`
    SELECT actions.*, cases.subject, cases.equipment, cases.internal_equipment_id, COALESCE(clients.name, internal_equipment.category) AS client, users.name AS owner,
           COALESCE(clients.kind, internal_equipment.category) AS origin,
           COALESCE(plants.name, internal_equipment.location) AS equipment_plant
    FROM actions JOIN cases ON cases.id = actions.case_id
    LEFT JOIN clients ON clients.id = cases.client_id
  LEFT JOIN internal_equipment ON internal_equipment.id = cases.internal_equipment_id JOIN users ON users.id = actions.owner_id
    LEFT JOIN equipment ON equipment.id = cases.equipment_id
    LEFT JOIN plants ON plants.id = equipment.plant_id
    WHERE actions.kind = 'Agendar visita' AND actions.due_date >= ? AND actions.due_date < date(?, '+7 days')
    ORDER BY actions.due_date, NULLIF(actions.start_time, '') IS NULL, actions.start_time, actions.id
  `).all(week, week);
}
