import { HttpError, record, transaction } from './case-storage.js';
import { normalizeComputation } from './public/workflow-model.js';

export function initializeComputations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS budget_computations (
      id INTEGER PRIMARY KEY, case_id INTEGER NOT NULL REFERENCES cases(id),
      quote_id INTEGER NOT NULL REFERENCES actions(id), created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS computations_case ON budget_computations(case_id, quote_id);
    CREATE TABLE IF NOT EXISTS computation_revisions (
      computation_id INTEGER NOT NULL REFERENCES budget_computations(id), version INTEGER NOT NULL,
      body TEXT NOT NULL, author_id INTEGER NOT NULL REFERENCES users(id), saved_at TEXT NOT NULL,
      PRIMARY KEY (computation_id, version)
    );
  `);
}

const read = ({body, ...row}) => ({...row, body:JSON.parse(body)});

export function computationsFor(db, caseId) {
  return db.prepare(`SELECT budget_computations.*, revisions.version, revisions.body, revisions.saved_at
    FROM budget_computations JOIN computation_revisions revisions ON revisions.computation_id = budget_computations.id
      AND revisions.version = (SELECT MAX(version) FROM computation_revisions WHERE computation_id = budget_computations.id)
    WHERE case_id = ? ORDER BY budget_computations.id DESC`).all(caseId).map(read);
}

export function computationRevision(db, caseId, id, version) {
  const row = db.prepare(`SELECT budget_computations.*, revisions.version, revisions.body, revisions.saved_at
    FROM budget_computations JOIN computation_revisions revisions ON revisions.computation_id = budget_computations.id
    WHERE case_id = ? AND budget_computations.id = ? AND revisions.version = ?`).get(caseId, id, version);
  if (!row) throw new HttpError(404, 'No se encontró esa versión del cómputo.');
  return read(row);
}

export function saveComputation(db, caseId, quoteId, input, actor, id) {
  return transaction(db, () => {
    const quote = db.prepare(`SELECT actions.status, cases.closed_at FROM actions JOIN cases ON cases.id = actions.case_id
      WHERE actions.id = ? AND actions.case_id = ? AND actions.kind = 'Solicitar cotización'`).get(quoteId, caseId);
    if (!quote) throw new HttpError(404, 'Cotización no encontrada.');
    if (quote.closed_at || quote.status === 'Completada') throw new HttpError(409, 'La cotización solo admite consultas.');
    let body;
    try { body = normalizeComputation(input.body); }
    catch (error) { throw new HttpError(400, error.message); }
    const now = new Date().toISOString();
    let version = 1;
    if (id) {
      const current = computationsFor(db, caseId).find(item => item.id === id && item.quote_id === quoteId);
      if (!current) throw new HttpError(404, 'Cómputo no encontrado.');
      if (current.version !== input.version) throw new HttpError(409, 'El cómputo cambió. Volvé a abrirlo antes de guardar.');
      if (JSON.stringify(current.body) === JSON.stringify(body)) return current;
      version = current.version + 1;
    } else {
      id = db.prepare('INSERT INTO budget_computations (case_id, quote_id, created_at) VALUES (?, ?, ?) RETURNING id').get(caseId, quoteId, now).id;
    }
    db.prepare('INSERT INTO computation_revisions (computation_id, version, body, author_id, saved_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, version, JSON.stringify(body), actor, now);
    record(db, caseId, actor, now, 'Cómputo guardado · Cómputo #' + id + ' versión ' + version + ' · Cotización #' + quoteId);
    return computationRevision(db, caseId, id, version);
  });
}
