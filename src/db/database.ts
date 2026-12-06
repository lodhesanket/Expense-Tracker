// src/db/database.ts
import {
  CapacitorSQLite,
  SQLiteConnection,
  type SQLiteDBConnection,
} from '@capacitor-community/sqlite';

// One connection manager for the whole app
const sqlite = new SQLiteConnection(CapacitorSQLite);

// Name of the database file inside the app's private storage
const DB_NAME = 'expenses';

// Tables are created only if they do not exist yet,
// so running this on every app start is safe
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS categories (
    id    INTEGER PRIMARY KEY AUTOINCREMENT,
    name  TEXT NOT NULL UNIQUE,
    color TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS expenses (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    amount      INTEGER NOT NULL,
    note        TEXT NOT NULL,
    category_id INTEGER NOT NULL REFERENCES categories(id),
    spent_at    TEXT NOT NULL,
    deleted_at  TEXT
  );

  CREATE TABLE IF NOT EXISTS income (
    id     INTEGER PRIMARY KEY AUTOINCREMENT,
    amount INTEGER NOT NULL,
    month  TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'Salary'
  );

  CREATE INDEX IF NOT EXISTS idx_expenses_spent_at ON expenses(spent_at);
  CREATE INDEX IF NOT EXISTS idx_income_month ON income(month);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_income_month_unique ON income(month, source);
`;

// Starter categories that match the demo screens
const DEFAULT_CATEGORIES = [
  ['Food', '#C2410C'],
  ['Shopping', '#8C2F4B'],
  ['Travel', '#1D4ED8'],
  ['Bills', '#6D28D9'],
  ['Other', '#6B7280'],
];

// Holds the in-progress or finished opening of the database.
// Every caller shares this one promise, so the database is opened only once.
let dbPromise: Promise<SQLiteDBConnection> | null = null;

// The real opening work, run a single time
async function openDb(): Promise<SQLiteDBConnection> {
  // After a restart the native side may still hold the connection,
  // so check for it first to avoid a "connection already exists" error
  const existing = (await sqlite.isConnection(DB_NAME, false)).result;
  const conn = existing
    ? await sqlite.retrieveConnection(DB_NAME, false)
    : await sqlite.createConnection(DB_NAME, false, 'no-encryption', 1, false);

  // Open the database file
  await conn.open();

  // Create the tables
  await conn.execute(SCHEMA);

  // Add the starter categories, skipping any that already exist
  for (const [name, color] of DEFAULT_CATEGORIES) {
    await conn.run('INSERT OR IGNORE INTO categories (name, color) VALUES (?, ?)', [
      name,
      color,
    ]);
  }
  return conn;
}

// Everyone calls this. The first call starts opening, later calls wait for the same result.
export function getDb(): Promise<SQLiteDBConnection> {
  if (!dbPromise) {
    dbPromise = openDb().catch((e) => {
      // If opening fails, clear the promise so the next call can try again
      dbPromise = null;
      throw e;
    });
  }
  return dbPromise;
}