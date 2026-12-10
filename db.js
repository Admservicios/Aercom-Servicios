import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { initializeCases } from './cases.js';
import { initializeClientRecords } from './client-records.js';
import { initializeComputations } from './computations.js';

export const databasePath = () => resolve(process.env.AERCOM_DB || 'data/aercom.sqlite');

export function openDatabase(path = databasePath()) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path, { timeout: 5000 });
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON');
  return db;
}

export function openApplicationDatabase(path) {
  const db = openDatabase(path);
  try {
    initializePeople(db);
    initializeCases(db);
    initializeClientRecords(db);
    initializeComputations(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

const usersSchema = `CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'office' CHECK(role IN ('office', 'technician'))
)`;

export function initializePeople(db) {
  db.exec('PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE');
  try {
    db.exec(usersSchema);
    const existingColumns = db.prepare("PRAGMA table_info('users')").all();
    const needsRoles = !existingColumns.some(column => column.name === 'role');
    if (existingColumns.some(column => column.name === 'password')) {
      db.exec(`
        DROP TABLE IF EXISTS sessions;
        ${usersSchema.replace('EXISTS users', 'EXISTS people_migration')};
        INSERT INTO people_migration (id, name) SELECT id, name FROM users;
        DROP TABLE users;
        ALTER TABLE people_migration RENAME TO users;
      `);
    }
    if (needsRoles) {
      if (!existingColumns.some(column => column.name === 'password')) {
        db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'office' CHECK(role IN ('office', 'technician'))");
      }
      if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'actions'").get()) {
        db.exec("UPDATE users SET role = 'technician' WHERE id IN (SELECT owner_id FROM actions WHERE kind = 'Agendar visita')");
      }
    }
    if (!db.prepare("PRAGMA table_info('users')").all().some(column => column.name === 'menu_views')) {
      db.exec('ALTER TABLE users ADD COLUMN menu_views TEXT');
    }
    const profileColumns = db.prepare("PRAGMA table_info('users')").all();
    if (!profileColumns.some(column => column.name === 'home_view')) db.exec("ALTER TABLE users ADD COLUMN home_view TEXT NOT NULL DEFAULT ''");
    if (!profileColumns.some(column => column.name === 'work_profile')) db.exec("ALTER TABLE users ADD COLUMN work_profile TEXT NOT NULL DEFAULT ''");
    if (!profileColumns.some(column => column.name === 'office_email')) db.exec("ALTER TABLE users ADD COLUMN office_email TEXT NOT NULL DEFAULT ''");
    if (!db.prepare("PRAGMA table_info('users')").all().some(column => column.name === 'username')) {
      db.exec(`
        ALTER TABLE users ADD COLUMN username TEXT;
        ALTER TABLE users ADD COLUMN password_hash TEXT;
        ALTER TABLE users ADD COLUMN enabled INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE users ADD COLUMN must_change INTEGER NOT NULL DEFAULT 0;
        DROP TABLE IF EXISTS sessions;
      `);
    }
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_username ON users(username)');
    db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
        expires INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS account_audit (
        id INTEGER PRIMARY KEY, actor_id INTEGER REFERENCES users(id), actor_name TEXT NOT NULL,
        account_id INTEGER NOT NULL REFERENCES users(id), account_name TEXT NOT NULL,
        event TEXT NOT NULL CHECK(event IN ('created','disabled','permissions','password_reset')),
        timestamp TEXT NOT NULL
      );
    `);
    if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('La base tiene referencias inválidas.');
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}
