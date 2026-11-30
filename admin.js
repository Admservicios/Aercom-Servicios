import { initializePeople, openDatabase } from './db.js';
import { saveAccount } from './accounts.js';
import { initializeCases } from './cases.js';
import { initializeClientRecords } from './client-records.js';

const [username, name, option] = process.argv.slice(2);
if (!username || !name || (option !== undefined && option !== '--reset') || process.argv.length > 5) {
  console.error('Uso: npm run admin -- usuario "Nombre de Sistemas" [--reset]');
  process.exitCode = 1;
} else {
  const db = openDatabase();
  try {
    initializePeople(db);
    initializeCases(db);
    initializeClientRecords(db);
    const existing = db.prepare('SELECT id, is_admin FROM users WHERE username = ?').get(username.trim().toLowerCase());
    if ((existing && (!existing.is_admin || option !== '--reset')) || (!existing && option === '--reset')) {
      throw new Error('Usá un usuario nuevo para el alta o --reset para un administrador existente.');
    }
    const account = await saveAccount(db, {username, name, role:'office', reset:true}, existing?.id, true);
    console.log('Usuario: ' + account.username + '\nContraseña temporal: ' + account.temporary);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally { db.close(); }
}
