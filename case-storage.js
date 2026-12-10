export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function record(db, id, author, timestamp, description) {
  db.prepare('INSERT INTO history (case_id, author_id, timestamp, description, author_name) VALUES (?, ?, ?, ?, (SELECT name FROM users WHERE id = ?))')
    .run(id, author, timestamp, description, author);
}

export function transaction(db, operation, begin = 'BEGIN IMMEDIATE') {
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
