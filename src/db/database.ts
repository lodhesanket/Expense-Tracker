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

// Additive schema so existing user data survives every app update
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS user_profile (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    username TEXT NOT NULL DEFAULT '',
    photo TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS categories (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    name      TEXT NOT NULL UNIQUE,
    color     TEXT NOT NULL,
    parent_id INTEGER REFERENCES categories(id)
  );

  CREATE TABLE IF NOT EXISTS expenses (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    amount       INTEGER NOT NULL,
    note         TEXT NOT NULL,
    category_id  INTEGER NOT NULL REFERENCES categories(id),
    spent_at     TEXT NOT NULL,
    deleted_at   TEXT,
    details      TEXT NOT NULL DEFAULT '',
    payment_mode TEXT NOT NULL DEFAULT 'UPI'
  );

  CREATE TABLE IF NOT EXISTS income (
    id     INTEGER PRIMARY KEY AUTOINCREMENT,
    amount INTEGER NOT NULL,
    month  TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'Salary'
  );

  CREATE TABLE IF NOT EXISTS budgets (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    month       TEXT NOT NULL,
    category_id INTEGER NOT NULL DEFAULT 0,
    amount      INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS shopping_items (
    id                     INTEGER PRIMARY KEY AUTOINCREMENT,
    name                   TEXT NOT NULL,
    category               TEXT NOT NULL,
    priority               TEXT NOT NULL DEFAULT 'Medium',
    expected_purchase_date TEXT,
    notes                  TEXT NOT NULL DEFAULT '',
    status                 TEXT NOT NULL DEFAULT 'pending',
    completed_at           TEXT,
    expense_id             INTEGER,
    created_at             TEXT NOT NULL,
    updated_at             TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tiffin_logs (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    date        TEXT NOT NULL,
    slot        TEXT NOT NULL,
    tiffin_type TEXT NOT NULL,
    price_paise INTEGER NOT NULL,
    note        TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tiffin_advances (
    month        TEXT PRIMARY KEY,
    amount_paise INTEGER NOT NULL,
    updated_at   TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS notes (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    title      TEXT NOT NULL,
    content    TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS expense_templates (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    label       TEXT NOT NULL,
    amount      INTEGER NOT NULL,
    category_id INTEGER NOT NULL REFERENCES categories(id),
    created_at  TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS activity_logs (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    section    TEXT NOT NULL,
    action     TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tiffin_advance_entries (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    month        TEXT NOT NULL,
    paid_on      TEXT NOT NULL,
    amount_paise INTEGER NOT NULL,
    note         TEXT NOT NULL DEFAULT '',
    created_at   TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_expenses_spent_at ON expenses(spent_at);
  CREATE INDEX IF NOT EXISTS idx_income_month ON income(month);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_income_month_unique ON income(month, source);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_month_category ON budgets(month, category_id);
  CREATE INDEX IF NOT EXISTS idx_shopping_status ON shopping_items(status);
  CREATE INDEX IF NOT EXISTS idx_tiffin_logs_date ON tiffin_logs(date);
  CREATE INDEX IF NOT EXISTS idx_notes_updated_at ON notes(updated_at);
  CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON activity_logs(created_at);
  CREATE INDEX IF NOT EXISTS idx_tiffin_advance_entries_month ON tiffin_advance_entries(month);
`;

// Starter categories that match the app's five core spending groups
const DEFAULT_CATEGORIES = [
  ['Food', '#C2410C'],
  ['Shopping', '#7138C5'],
  ['Travel', '#1D4ED8'],
  ['Bills', '#54249C'],
  ['Other', '#6B7280'],
];

// Holds the in-progress or finished opening of the database.
// Every caller shares this one promise, so the database is opened only once.
let dbPromise: Promise<SQLiteDBConnection> | null = null;

// Safely add new columns to existing tables without dropping data
async function ensureExpensesDetailsColumn(conn: SQLiteDBConnection): Promise<void> {
  const info = await conn.query('PRAGMA table_info(expenses)');
  const columns = (info.values ?? []) as { name?: string }[];
  const hasDetails = columns.some((col) => col.name === 'details');
  if (!hasDetails) {
    await conn.execute("ALTER TABLE expenses ADD COLUMN details TEXT NOT NULL DEFAULT ''");
  }
}

// Safely add optional parent_id column to categories for 1-level subcategories
async function ensureCategoriesParentColumn(conn: SQLiteDBConnection): Promise<void> {
  const info = await conn.query('PRAGMA table_info(categories)');
  const columns = (info.values ?? []) as { name?: string }[];
  const hasParent = columns.some((col) => col.name === 'parent_id');
  if (!hasParent) {
    await conn.execute('ALTER TABLE categories ADD COLUMN parent_id INTEGER REFERENCES categories(id)');
  }
}

// Safely add optional payment_mode column to expenses (defaults to 'UPI')
async function ensureExpensesPaymentModeColumn(conn: SQLiteDBConnection): Promise<void> {
  const info = await conn.query('PRAGMA table_info(expenses)');
  const columns = (info.values ?? []) as { name?: string }[];
  const hasMode = columns.some((col) => col.name === 'payment_mode');
  if (!hasMode) {
    await conn.execute(
      "ALTER TABLE expenses ADD COLUMN payment_mode TEXT NOT NULL DEFAULT 'UPI'"
    );
  }
}

// Copy any legacy single-value monthly advances into dated entries once
async function migrateLegacyTiffinAdvances(conn: SQLiteDBConnection): Promise<void> {
  const legacyRes = await conn.query(
    'SELECT month, amount_paise, updated_at FROM tiffin_advances WHERE amount_paise > 0'
  );
  const legacyRows = (legacyRes.values ?? []) as {
    month: string;
    amount_paise: number;
    updated_at: string;
  }[];
  if (legacyRows.length === 0) return;

  for (const row of legacyRows) {
    const existingRes = await conn.query(
      'SELECT COUNT(*) AS cnt FROM tiffin_advance_entries WHERE month = ?',
      [row.month]
    );
    const count = Number(
      (existingRes.values?.[0] as { cnt?: number } | undefined)?.cnt ?? 0
    );
    if (count > 0) continue;

    const updatedDay =
      typeof row.updated_at === 'string' && row.updated_at.startsWith(row.month)
        ? row.updated_at.slice(0, 10)
        : `${row.month}-01`;
    await conn.run(
      `INSERT INTO tiffin_advance_entries (month, paid_on, amount_paise, note, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [
        row.month,
        updatedDay,
        row.amount_paise,
        'Advance',
        row.updated_at || new Date().toISOString(),
      ]
    );
  }
}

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

  // Create tables and indexes if missing
  await conn.execute(SCHEMA);

  // Add optional notes, payment_mode, and category parent_id columns for existing databases
  await ensureExpensesDetailsColumn(conn);
  await ensureExpensesPaymentModeColumn(conn);
  await ensureCategoriesParentColumn(conn);
  await migrateLegacyTiffinAdvances(conn);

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
