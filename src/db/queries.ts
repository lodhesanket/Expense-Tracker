// src/db/queries.ts
import { format } from 'date-fns';
import { getDb } from './database';
import { formatMonthKey, getMonthRange, getYearRange } from './ranges';

// Shape of a category row
export interface Category {
  id: number;
  name: string;
  color: string;
}

// Shape of an expense row joined with its category
export interface Expense {
  id: number;
  amount: number; // in paise
  note: string;
  details: string;
  category_id: number;
  spent_at: string; // ISO date and time
  category_name: string;
  category_color: string;
}

// Aggregated spending for a single category in a period
export interface CategorySpend {
  category_id: number;
  category_name: string;
  category_color: string;
  total: number; // in paise
}

// Total spending summary for a period
export interface RangeSummary {
  totalSpent: number; // in paise
  count: number;
}

// Month-specific budget row; category_id 0 represents the overall monthly budget
export interface BudgetRow {
  id: number;
  month: string;
  category_id: number;
  amount: number; // in paise
}

// Daily chart bar point inside a month
export interface DailySpendPoint {
  day: number;
  label: string;
  total: number; // in paise
}

// Monthly financial point for trends and yearly comparisons
export interface MonthlySpendPoint {
  monthKey: string;
  label: string;
  expenses: number; // in paise
  income: number; // in paise
  savings: number; // in paise
}

// Raw expense row as stored in SQLite, including soft-deleted rows for backup
export interface RawExpenseRow {
  id: number;
  amount: number; // in paise
  note: string;
  details?: string;
  category_id: number;
  spent_at: string;
  deleted_at: string | null;
}

// Raw income row as stored in SQLite
export interface IncomeRow {
  id: number;
  amount: number; // in paise
  month: string;
  source: string;
}

export interface NoteEntry {
  id: number;
  title: string;
  content: string;
  created_at: string;
  updated_at: string;
}

export type ShoppingCategory =
  | 'Groceries'
  | 'Electronics'
  | 'Clothing'
  | 'Shopping'
  | 'Home'
  | 'Personal'
  | 'Travel'
  | 'Other';

export type ShoppingPriority = 'High' | 'Medium' | 'Low';
export type ShoppingStatus = 'pending' | 'purchased';

export interface ShoppingItem {
  id: number;
  name: string;
  category: ShoppingCategory;
  priority: ShoppingPriority;
  expected_purchase_date: string | null;
  notes: string;
  status: ShoppingStatus;
  completed_at: string | null;
  expense_id: number | null;
  linked_expense_id: number | null;
  created_at: string;
  updated_at: string;
}

export interface ShoppingSummary {
  total: number;
  pending: number;
  purchased: number;
}

export type TiffinSlot = 'morning' | 'evening' | 'extra';
export type TiffinType = 'half' | 'full';

// Single tiffin entry for one date and meal slot (price_paise snapshots rate at entry time)
export interface TiffinLogRow {
  id: number;
  date: string; // YYYY-MM-DD local calendar day
  slot: TiffinSlot;
  tiffin_type: TiffinType;
  price_paise: number;
  note: string;
  created_at: string;
}

export interface TiffinRates {
  halfPaise: number;
  fullPaise: number;
}

export interface TiffinMonthSummary {
  totalCount: number;
  totalPaise: number;
  halfCount: number;
  halfPaise: number;
  fullCount: number;
  fullPaise: number;
  morningCount: number;
  eveningCount: number;
  extraCount: number;
  activeDays: number;
}

// JSON structure written on export and validated on import
export interface BackupPayload {
  app: 'expense-tracker';
  version: 1;
  exportedAt: string;
  categories: Category[];
  expenses: RawExpenseRow[];
  income: IncomeRow[];
  budgets?: BudgetRow[];
  shopping_items?: ShoppingItem[];
  tiffin_logs?: TiffinLogRow[];
  notes?: NoteEntry[];
}

export type ImportMode = 'merge' | 'replace';

export interface ImportResult {
  expensesImported: number;
  expensesSkipped: number;
  incomeImported: number;
  incomeSkipped: number;
  budgetsImported: number;
  notesImported: number;
}

// Build optional spent_at date filter clause and parameters
function buildRangeFilter(
  from: string | null,
  to: string | null,
  alias = ''
): { clause: string; params: string[] } {
  const col = alias ? `${alias}.spent_at` : 'spent_at';
  if (from !== null && to !== null) {
    return {
      clause: ` AND ${col} >= ? AND ${col} < ?`,
      params: [from, to],
    };
  }
  return { clause: '', params: [] };
}

// Load all categories in consistent order
export async function getCategories(): Promise<Category[]> {
  const db = await getDb();
  const result = await db.query('SELECT id, name, color FROM categories ORDER BY id');
  return (result.values ?? []) as Category[];
}

// Load saved notes with the most recently updated note first
export async function getNotes(): Promise<NoteEntry[]> {
  const db = await getDb();
  const result = await db.query(
    'SELECT id, title, content, created_at, updated_at FROM notes ORDER BY updated_at DESC, id DESC'
  );
  return (result.values ?? []) as NoteEntry[];
}

// Add a note and return its database ID
export async function addNote(title: string, content: string): Promise<number> {
  const db = await getDb();
  const now = new Date().toISOString();
  const result = await db.run(
    'INSERT INTO notes (title, content, created_at, updated_at) VALUES (?, ?, ?, ?)',
    [title.trim(), content.trim(), now, now]
  );
  if (typeof result.changes?.lastId === 'number') {
    return result.changes.lastId;
  }
  const fallback = await db.query('SELECT last_insert_rowid() AS id');
  return Number((fallback.values?.[0] as { id?: number } | undefined)?.id ?? 0);
}

// Update a note's title and body while preserving its original creation date
export async function updateNote(
  id: number,
  title: string,
  content: string
): Promise<void> {
  const db = await getDb();
  await db.run(
    'UPDATE notes SET title = ?, content = ?, updated_at = ? WHERE id = ?',
    [title.trim(), content.trim(), new Date().toISOString(), id]
  );
}

// Permanently remove a note
export async function deleteNote(id: number): Promise<void> {
  const db = await getDb();
  await db.run('DELETE FROM notes WHERE id = ?', [id]);
}

// Save one expense. The amount must already be converted to paise. Returns the inserted ID.
export async function addExpense(
  amountPaise: number,
  note: string,
  categoryId: number,
  spentAt: string,
  details = ''
): Promise<number> {
  const db = await getDb();
  const res = await db.run(
    'INSERT INTO expenses (amount, note, category_id, spent_at, details) VALUES (?, ?, ?, ?, ?)',
    [amountPaise, note, categoryId, spentAt, details]
  );
  if (typeof res.changes?.lastId === 'number') {
    return res.changes.lastId;
  }
  const fallback = await db.query('SELECT last_insert_rowid() AS id');
  return Number((fallback.values?.[0] as { id?: number } | undefined)?.id ?? 0);
}

// Update an existing expense's amount, description, category, timestamp, and optional notes
export async function updateExpense(
  id: number,
  amountPaise: number,
  note: string,
  categoryId: number,
  spentAt?: string,
  details = ''
): Promise<void> {
  const db = await getDb();
  if (spentAt !== undefined) {
    await db.run(
      'UPDATE expenses SET amount = ?, note = ?, category_id = ?, spent_at = ?, details = ? WHERE id = ?',
      [amountPaise, note, categoryId, spentAt, details, id]
    );
  } else {
    await db.run(
      'UPDATE expenses SET amount = ?, note = ?, category_id = ?, details = ? WHERE id = ?',
      [amountPaise, note, categoryId, details, id]
    );
  }
}

// Mark an expense as soft-deleted by setting deleted_at
export async function softDeleteExpense(id: number): Promise<void> {
  const db = await getDb();
  await db.run('UPDATE expenses SET deleted_at = ? WHERE id = ?', [
    new Date().toISOString(),
    id,
  ]);
}

// Undo a soft delete by clearing deleted_at
export async function restoreExpense(id: number): Promise<void> {
  const db = await getDb();
  await db.run('UPDATE expenses SET deleted_at = NULL WHERE id = ?', [id]);
}

// Latest entries first, skipping anything soft deleted
export async function getRecentExpenses(limit = 10): Promise<Expense[]> {
  const db = await getDb();
  const result = await db.query(
    `SELECT e.id, e.amount, e.note, COALESCE(e.details, '') AS details,
            e.category_id, e.spent_at,
            c.name AS category_name, c.color AS category_color
       FROM expenses e
       JOIN categories c ON c.id = e.category_id
      WHERE e.deleted_at IS NULL
      ORDER BY e.spent_at DESC
      LIMIT ?`,
    [limit]
  );
  return (result.values ?? []) as Expense[];
}

// Load all non-deleted expenses within the selected range, newest first
export async function getExpensesInRange(
  from: string | null,
  to: string | null
): Promise<Expense[]> {
  const db = await getDb();
  const { clause, params } = buildRangeFilter(from, to, 'e');
  const result = await db.query(
    `SELECT e.id, e.amount, e.note, COALESCE(e.details, '') AS details,
            e.category_id, e.spent_at,
            c.name AS category_name, c.color AS category_color
       FROM expenses e
       JOIN categories c ON c.id = e.category_id
      WHERE e.deleted_at IS NULL${clause}
      ORDER BY e.spent_at DESC`,
    params
  );
  return (result.values ?? []) as Expense[];
}

// Total spent and entry count for the selected range, skipping soft-deleted rows
export async function summaryForRange(
  from: string | null,
  to: string | null
): Promise<RangeSummary> {
  const db = await getDb();
  const { clause, params } = buildRangeFilter(from, to);
  const result = await db.query(
    `SELECT COALESCE(SUM(amount), 0) AS totalSpent, COUNT(*) AS count
       FROM expenses
      WHERE deleted_at IS NULL${clause}`,
    params
  );
  const row = result.values?.[0] as RangeSummary | undefined;
  return {
    totalSpent: Number(row?.totalSpent ?? 0),
    count: Number(row?.count ?? 0),
  };
}

// Spending grouped by category, sorted largest total first, skipping soft-deleted rows
export async function spendByCategory(
  from: string | null,
  to: string | null
): Promise<CategorySpend[]> {
  const db = await getDb();
  const { clause, params } = buildRangeFilter(from, to, 'e');
  const result = await db.query(
    `SELECT c.id AS category_id, c.name AS category_name, c.color AS category_color,
            COALESCE(SUM(e.amount), 0) AS total
       FROM expenses e
       JOIN categories c ON c.id = e.category_id
      WHERE e.deleted_at IS NULL${clause}
      GROUP BY c.id, c.name, c.color
      HAVING total > 0
      ORDER BY total DESC`,
    params
  );
  return (result.values ?? []) as CategorySpend[];
}

// Aggregate daily spending in local calendar days across every day of the month
export async function getDailySpendingForMonth(
  anchor: Date
): Promise<DailySpendPoint[]> {
  const { from, to } = getMonthRange(anchor);
  const rows = await getExpensesInRange(from, to);
  const daysInMonth = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate();
  const totalsByDay = new Array<number>(daysInMonth + 1).fill(0);

  for (const row of rows) {
    const day = new Date(row.spent_at).getDate();
    if (day >= 1 && day <= daysInMonth) {
      totalsByDay[day] += row.amount;
    }
  }

  const points: DailySpendPoint[] = [];
  for (let day = 1; day <= daysInMonth; day += 1) {
    points.push({
      day,
      label: String(day),
      total: totalsByDay[day],
    });
  }
  return points;
}

// Load monthly expenses, income, and savings for all 12 months of a year
export async function getMonthlyBreakdownForYear(
  year: number
): Promise<MonthlySpendPoint[]> {
  const db = await getDb();
  const { from, to } = getYearRange(year);
  const [expenses, incomeRes] = await Promise.all([
    getExpensesInRange(from, to),
    db.query('SELECT month, COALESCE(SUM(amount), 0) AS total FROM income WHERE month LIKE ? GROUP BY month', [
      `${year}-%`,
    ]),
  ]);

  const expenseByMonth = new Array<number>(12).fill(0);
  for (const item of expenses) {
    const d = new Date(item.spent_at);
    if (d.getFullYear() === year) {
      expenseByMonth[d.getMonth()] += item.amount;
    }
  }

  const incomeByKey = new Map<string, number>();
  for (const row of (incomeRes.values ?? []) as { month: string; total: number }[]) {
    incomeByKey.set(row.month, Number(row.total ?? 0));
  }

  const points: MonthlySpendPoint[] = [];
  for (let monthIdx = 0; monthIdx < 12; monthIdx += 1) {
    const d = new Date(year, monthIdx, 1);
    const monthKey = formatMonthKey(d);
    const exp = expenseByMonth[monthIdx];
    const inc = incomeByKey.get(monthKey) ?? 0;
    points.push({
      monthKey,
      label: format(d, 'MMM'),
      expenses: exp,
      income: inc,
      savings: inc - exp,
    });
  }
  return points;
}

// Load trailing N months ending at anchor for the spending trend chart
export async function getMonthlyTrend(
  anchor: Date,
  count = 6
): Promise<MonthlySpendPoint[]> {
  const db = await getDb();
  const startDate = new Date(anchor.getFullYear(), anchor.getMonth() - (count - 1), 1, 0, 0, 0, 0);
  const endDate = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1, 0, 0, 0, 0);

  const months: { monthKey: string; label: string }[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(anchor.getFullYear(), anchor.getMonth() - i, 1);
    months.push({
      monthKey: formatMonthKey(d),
      label: format(d, 'MMM'),
    });
  }

  const placeholders = months.map(() => '?').join(', ');
  const [expenses, incomeRes] = await Promise.all([
    getExpensesInRange(startDate.toISOString(), endDate.toISOString()),
    db.query(
      `SELECT month, COALESCE(SUM(amount), 0) AS total FROM income WHERE month IN (${placeholders}) GROUP BY month`,
      months.map((m) => m.monthKey)
    ),
  ]);

  const expenseByKey = new Map<string, number>();
  for (const item of expenses) {
    const key = formatMonthKey(new Date(item.spent_at));
    expenseByKey.set(key, (expenseByKey.get(key) ?? 0) + item.amount);
  }

  const incomeByKey = new Map<string, number>();
  for (const row of (incomeRes.values ?? []) as { month: string; total: number }[]) {
    incomeByKey.set(row.month, Number(row.total ?? 0));
  }

  return months.map((m) => {
    const exp = expenseByKey.get(m.monthKey) ?? 0;
    const inc = incomeByKey.get(m.monthKey) ?? 0;
    return {
      monthKey: m.monthKey,
      label: m.label,
      expenses: exp,
      income: inc,
      savings: inc - exp,
    };
  });
}

// Total income in paise across the given 'YYYY-MM' months, or all rows when months is null
export async function incomeForRange(months: string[] | null): Promise<number> {
  const db = await getDb();
  if (months === null) {
    const result = await db.query('SELECT COALESCE(SUM(amount), 0) AS total FROM income');
    return Number((result.values?.[0] as { total?: number } | undefined)?.total ?? 0);
  }
  if (months.length === 0) {
    return 0;
  }

  const placeholders = months.map(() => '?').join(', ');
  const result = await db.query(
    `SELECT COALESCE(SUM(amount), 0) AS total FROM income WHERE month IN (${placeholders})`,
    months
  );
  return Number((result.values?.[0] as { total?: number } | undefined)?.total ?? 0);
}

// Load saved income in paise for one 'YYYY-MM' month and source, or null if not set
export async function getIncomeForMonth(
  month: string,
  source = 'Salary'
): Promise<number | null> {
  const db = await getDb();
  const result = await db.query(
    'SELECT amount FROM income WHERE month = ? AND source = ?',
    [month, source]
  );
  const row = result.values?.[0] as { amount?: number } | undefined;
  return row?.amount !== undefined ? Number(row.amount) : null;
}

// Insert or update income for a single 'YYYY-MM' month and source
export async function upsertIncome(
  month: string,
  amountPaise: number,
  source = 'Salary'
): Promise<void> {
  const db = await getDb();
  const cleanSource = source.trim() || 'Salary';
  await db.run(
    `INSERT INTO income (amount, month, source)
     VALUES (?, ?, ?)
     ON CONFLICT(month, source) DO UPDATE SET amount = excluded.amount`,
    [amountPaise, month, cleanSource]
  );
}

// Add income to a month/source, accumulating if that source already exists in the month
export async function addIncomeEntry(
  month: string,
  amountPaise: number,
  source = 'Salary'
): Promise<void> {
  const db = await getDb();
  const cleanSource = source.trim() || 'Salary';
  await db.run(
    `INSERT INTO income (amount, month, source)
     VALUES (?, ?, ?)
     ON CONFLICT(month, source) DO UPDATE SET amount = income.amount + excluded.amount`,
    [amountPaise, month, cleanSource]
  );
}

// Load all budgets (overall category_id=0 and per-category) for a 'YYYY-MM' month
export async function getBudgetsForMonth(month: string): Promise<BudgetRow[]> {
  const db = await getDb();
  const result = await db.query(
    'SELECT id, month, category_id, amount FROM budgets WHERE month = ? ORDER BY category_id',
    [month]
  );
  return (result.values ?? []) as BudgetRow[];
}

// Save or update a month-specific budget (categoryId=0 for overall monthly budget)
export async function upsertBudget(
  month: string,
  categoryId: number,
  amountPaise: number
): Promise<void> {
  const db = await getDb();
  await db.run(
    `INSERT INTO budgets (month, category_id, amount)
     VALUES (?, ?, ?)
     ON CONFLICT(month, category_id) DO UPDATE SET amount = excluded.amount`,
    [month, categoryId, amountPaise]
  );
}

// Remove a month-specific budget entry
export async function deleteBudget(month: string, categoryId: number): Promise<void> {
  const db = await getDb();
  await db.run('DELETE FROM budgets WHERE month = ? AND category_id = ?', [
    month,
    categoryId,
  ]);
}

// Find the most recent month earlier than targetMonth that has saved budgets
export async function getPreviousBudgetsMonth(targetMonth: string): Promise<string | null> {
  const db = await getDb();
  const result = await db.query(
    'SELECT month FROM budgets WHERE month < ? ORDER BY month DESC LIMIT 1',
    [targetMonth]
  );
  const row = result.values?.[0] as { month?: string } | undefined;
  return row?.month ?? null;
}

// Copy budgets from an earlier month into targetMonth inside a transaction
export async function copyBudgetsToMonth(
  sourceMonth: string,
  targetMonth: string
): Promise<number> {
  const db = await getDb();
  const sourceBudgets = await getBudgetsForMonth(sourceMonth);
  if (sourceBudgets.length === 0) return 0;

  await db.beginTransaction();
  try {
    for (const b of sourceBudgets) {
      await db.run(
        `INSERT INTO budgets (month, category_id, amount)
         VALUES (?, ?, ?)
         ON CONFLICT(month, category_id) DO UPDATE SET amount = excluded.amount`,
        [targetMonth, b.category_id, b.amount],
        false
      );
    }
    await db.commitTransaction();
    return sourceBudgets.length;
  } catch (e) {
    try {
      await db.rollbackTransaction();
    } catch {
      // Ignore rollback errors if transaction was already closed
    }
    throw e;
  }
}

// Load all shopping checklist items with active linked expense status
export async function getShoppingItems(): Promise<ShoppingItem[]> {
  const db = await getDb();
  const result = await db.query(
    `SELECT s.id, s.name, s.category, s.priority, s.expected_purchase_date,
            COALESCE(s.notes, '') AS notes, s.status, s.completed_at,
            s.expense_id, e.id AS linked_expense_id, s.created_at, s.updated_at
       FROM shopping_items s
       LEFT JOIN expenses e ON e.id = s.expense_id AND e.deleted_at IS NULL
      ORDER BY s.created_at DESC`
  );
  return (result.values ?? []) as ShoppingItem[];
}

// Compute total, pending, and purchased shopping item counts
export async function getShoppingSummary(): Promise<ShoppingSummary> {
  const db = await getDb();
  const result = await db.query(
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending,
            COALESCE(SUM(CASE WHEN status = 'purchased' THEN 1 ELSE 0 END), 0) AS purchased
       FROM shopping_items`
  );
  const row = result.values?.[0] as ShoppingSummary | undefined;
  return {
    total: Number(row?.total ?? 0),
    pending: Number(row?.pending ?? 0),
    purchased: Number(row?.purchased ?? 0),
  };
}

// Add a new checklist item (never stores price or quantity)
export async function addShoppingItem(input: {
  name: string;
  category: ShoppingCategory;
  priority: ShoppingPriority;
  expectedPurchaseDate: string | null;
  notes: string;
}): Promise<number> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const res = await db.run(
    `INSERT INTO shopping_items
       (name, category, priority, expected_purchase_date, notes, status, completed_at, expense_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'pending', NULL, NULL, ?, ?)`,
    [
      input.name.trim(),
      input.category,
      input.priority,
      input.expectedPurchaseDate || null,
      input.notes.trim(),
      nowIso,
      nowIso,
    ]
  );
  if (typeof res.changes?.lastId === 'number') {
    return res.changes.lastId;
  }
  const fallback = await db.query('SELECT last_insert_rowid() AS id');
  return Number((fallback.values?.[0] as { id?: number } | undefined)?.id ?? 0);
}

// Update an existing shopping item's details
export async function updateShoppingItem(
  id: number,
  input: {
    name: string;
    category: ShoppingCategory;
    priority: ShoppingPriority;
    expectedPurchaseDate: string | null;
    notes: string;
  }
): Promise<void> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  await db.run(
    `UPDATE shopping_items
        SET name = ?, category = ?, priority = ?, expected_purchase_date = ?, notes = ?, updated_at = ?
      WHERE id = ?`,
    [
      input.name.trim(),
      input.category,
      input.priority,
      input.expectedPurchaseDate || null,
      input.notes.trim(),
      nowIso,
      id,
    ]
  );
}

// Toggle a shopping item between pending and purchased without creating an expense
export async function toggleShoppingItemStatus(
  id: number,
  nextStatus: ShoppingStatus
): Promise<void> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const completedAt = nextStatus === 'purchased' ? nowIso : null;
  await db.run(
    'UPDATE shopping_items SET status = ?, completed_at = ?, updated_at = ? WHERE id = ?',
    [nextStatus, completedAt, nowIso, id]
  );
}

// Permanently delete a shopping item
export async function deleteShoppingItem(id: number): Promise<void> {
  const db = await getDb();
  await db.run('DELETE FROM shopping_items WHERE id = ?', [id]);
}

// Link a shopping item to an expense so duplicate expenses cannot be created for the same purchase
export async function linkShoppingItemToExpense(
  shoppingItemId: number,
  expenseId: number
): Promise<void> {
  const db = await getDb();
  await db.run(
    'UPDATE shopping_items SET expense_id = ?, updated_at = ? WHERE id = ?',
    [expenseId, new Date().toISOString(), shoppingItemId]
  );
}

// Check whether a shopping item already has an active non-deleted expense linked
export async function getShoppingItemLinkedExpenseId(
  shoppingItemId: number
): Promise<number | null> {
  const db = await getDb();
  const result = await db.query(
    `SELECT e.id AS linked_id
       FROM shopping_items s
       JOIN expenses e ON e.id = s.expense_id AND e.deleted_at IS NULL
      WHERE s.id = ?`,
    [shoppingItemId]
  );
  const row = result.values?.[0] as { linked_id?: number } | undefined;
  return row?.linked_id !== undefined ? Number(row.linked_id) : null;
}

const TIFFIN_RATES_KEY = 'expense_tracker_tiffin_rates_v1';
export const DEFAULT_TIFFIN_RATES: TiffinRates = {
  halfPaise: 6000,
  fullPaise: 8000,
};

// Read saved default half/full tiffin rates in paise, falling back to 60 / 80 rupees
export function getTiffinRates(): TiffinRates {
  try {
    const raw = globalThis.localStorage.getItem(TIFFIN_RATES_KEY);
    if (!raw) return DEFAULT_TIFFIN_RATES;
    const parsed = JSON.parse(raw) as Partial<TiffinRates>;
    const half = parsed.halfPaise;
    const full = parsed.fullPaise;
    if (
      typeof half === 'number' &&
      Number.isInteger(half) &&
      half > 0 &&
      typeof full === 'number' &&
      Number.isInteger(full) &&
      full > 0
    ) {
      return { halfPaise: half, fullPaise: full };
    }
    return DEFAULT_TIFFIN_RATES;
  } catch {
    return DEFAULT_TIFFIN_RATES;
  }
}

// Persist updated half/full tiffin rates in paise for future entries
export function saveTiffinRates(rates: TiffinRates): void {
  globalThis.localStorage.setItem(TIFFIN_RATES_KEY, JSON.stringify(rates));
}

// Load all tiffin logs for a 'YYYY-MM' month, newest date first
export async function getTiffinLogsForMonth(monthKey: string): Promise<TiffinLogRow[]> {
  const db = await getDb();
  const result = await db.query(
    `SELECT id, date, slot, tiffin_type, price_paise, COALESCE(note, '') AS note, created_at
       FROM tiffin_logs
      WHERE date LIKE ?
      ORDER BY date DESC, id ASC`,
    [`${monthKey}-%`]
  );
  return (result.values ?? []) as TiffinLogRow[];
}

// Load all tiffin logs for a single 'YYYY-MM-DD' date
export async function getTiffinLogsForDate(dateKey: string): Promise<TiffinLogRow[]> {
  const db = await getDb();
  const result = await db.query(
    `SELECT id, date, slot, tiffin_type, price_paise, COALESCE(note, '') AS note, created_at
       FROM tiffin_logs
      WHERE date = ?
      ORDER BY id ASC`,
    [dateKey]
  );
  return (result.values ?? []) as TiffinLogRow[];
}

// Set or clear the single morning or evening tiffin entry for a given date inside a transaction
export async function setTiffinSlot(
  dateKey: string,
  slot: 'morning' | 'evening',
  tiffinType: TiffinType | null,
  pricePaise: number
): Promise<void> {
  const db = await getDb();
  const nowIso = new Date().toISOString();

  await db.beginTransaction();
  try {
    await db.run(
      'DELETE FROM tiffin_logs WHERE date = ? AND slot = ?',
      [dateKey, slot],
      false
    );
    if (tiffinType !== null) {
      await db.run(
        `INSERT INTO tiffin_logs (date, slot, tiffin_type, price_paise, note, created_at)
         VALUES (?, ?, ?, ?, '', ?)`,
        [dateKey, slot, tiffinType, pricePaise, nowIso],
        false
      );
    }
    await db.commitTransaction();
  } catch (e) {
    try {
      await db.rollbackTransaction();
    } catch {
      // Ignore rollback errors if transaction was already closed
    }
    throw e;
  }
}

// Add an extra tiffin entry (half or full) for a given date
export async function addExtraTiffin(
  dateKey: string,
  tiffinType: TiffinType,
  pricePaise: number,
  note = ''
): Promise<number> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const res = await db.run(
    `INSERT INTO tiffin_logs (date, slot, tiffin_type, price_paise, note, created_at)
     VALUES (?, 'extra', ?, ?, ?, ?)`,
    [dateKey, tiffinType, pricePaise, note.trim(), nowIso]
  );
  if (typeof res.changes?.lastId === 'number') {
    return res.changes.lastId;
  }
  const fallback = await db.query('SELECT last_insert_rowid() AS id');
  return Number((fallback.values?.[0] as { id?: number } | undefined)?.id ?? 0);
}

// Delete a single tiffin log entry by ID (used for removing extra tiffins)
export async function deleteTiffinLog(id: number): Promise<void> {
  const db = await getDb();
  await db.run('DELETE FROM tiffin_logs WHERE id = ?', [id]);
}

// Aggregate counts and total cost in paise across a list of tiffin logs
export function summarizeTiffinLogs(logs: TiffinLogRow[]): TiffinMonthSummary {
  let halfCount = 0;
  let halfPaise = 0;
  let fullCount = 0;
  let fullPaise = 0;
  let morningCount = 0;
  let eveningCount = 0;
  let extraCount = 0;
  const days = new Set<string>();

  for (const row of logs) {
    days.add(row.date);
    if (row.tiffin_type === 'half') {
      halfCount += 1;
      halfPaise += row.price_paise;
    } else {
      fullCount += 1;
      fullPaise += row.price_paise;
    }
    if (row.slot === 'morning') morningCount += 1;
    else if (row.slot === 'evening') eveningCount += 1;
    else extraCount += 1;
  }

  return {
    totalCount: logs.length,
    totalPaise: halfPaise + fullPaise,
    halfCount,
    halfPaise,
    fullCount,
    fullPaise,
    morningCount,
    eveningCount,
    extraCount,
    activeDays: days.size,
  };
}

// Export all application data, including soft-deleted expenses
export async function exportAllData(): Promise<BackupPayload> {
  const db = await getDb();
  const [catRes, expRes, incRes, budRes, shopRes, tiffinRes, notesRes] = await Promise.all([
    db.query('SELECT id, name, color FROM categories ORDER BY id'),
    db.query(
      "SELECT id, amount, note, COALESCE(details, '') AS details, category_id, spent_at, deleted_at FROM expenses ORDER BY id"
    ),
    db.query('SELECT id, amount, month, source FROM income ORDER BY id'),
    db.query('SELECT id, month, category_id, amount FROM budgets ORDER BY id'),
    db.query(
      "SELECT id, name, category, priority, expected_purchase_date, COALESCE(notes, '') AS notes, status, completed_at, expense_id, created_at, updated_at FROM shopping_items ORDER BY id"
    ),
    db.query(
      "SELECT id, date, slot, tiffin_type, price_paise, COALESCE(note, '') AS note, created_at FROM tiffin_logs ORDER BY id"
    ),
    db.query(
      'SELECT id, title, content, created_at, updated_at FROM notes ORDER BY id'
    ),
  ]);

  return {
    app: 'expense-tracker',
    version: 1,
    exportedAt: new Date().toISOString(),
    categories: (catRes.values ?? []) as Category[],
    expenses: (expRes.values ?? []) as RawExpenseRow[],
    income: (incRes.values ?? []) as IncomeRow[],
    budgets: (budRes.values ?? []) as BudgetRow[],
    shopping_items: (shopRes.values ?? []) as ShoppingItem[],
    tiffin_logs: (tiffinRes.values ?? []) as TiffinLogRow[],
    notes: (notesRes.values ?? []) as NoteEntry[],
  };
}

// Import a validated backup inside a single SQLite transaction
export async function importBackupData(
  backup: BackupPayload,
  mode: ImportMode
): Promise<ImportResult> {
  const db = await getDb();
  let expensesImported = 0;
  let expensesSkipped = 0;
  let incomeImported = 0;
  let incomeSkipped = 0;
  let budgetsImported = 0;
  let notesImported = 0;
  const backupBudgets = backup.budgets ?? [];
  const backupShopping = backup.shopping_items ?? [];
  const backupTiffin = backup.tiffin_logs ?? [];
  const backupNotes = backup.notes ?? [];

  // All writes pass transaction=false so they run inside this outer transaction
  await db.beginTransaction();
  try {
    if (mode === 'replace') {
      await db.run('DELETE FROM notes', [], false);
      await db.run('DELETE FROM tiffin_logs', [], false);
      await db.run('DELETE FROM shopping_items', [], false);
      await db.run('DELETE FROM expenses', [], false);
      await db.run('DELETE FROM budgets', [], false);
      await db.run('DELETE FROM income', [], false);
      await db.run('DELETE FROM categories', [], false);

      for (const c of backup.categories) {
        await db.run(
          'INSERT INTO categories (id, name, color) VALUES (?, ?, ?)',
          [c.id, c.name.trim(), c.color.trim()],
          false
        );
      }

      for (const e of backup.expenses) {
        await db.run(
          'INSERT INTO expenses (amount, note, details, category_id, spent_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?)',
          [e.amount, e.note, e.details ?? '', e.category_id, e.spent_at, e.deleted_at ?? null],
          false
        );
        expensesImported += 1;
      }

      for (const inc of backup.income) {
        const source = inc.source.trim() || 'Salary';
        await db.run(
          'INSERT INTO income (amount, month, source) VALUES (?, ?, ?)',
          [inc.amount, inc.month, source],
          false
        );
        incomeImported += 1;
      }

      for (const b of backupBudgets) {
        await db.run(
          'INSERT INTO budgets (month, category_id, amount) VALUES (?, ?, ?)',
          [b.month, b.category_id, b.amount],
          false
        );
        budgetsImported += 1;
      }

      for (const s of backupShopping) {
        await db.run(
          `INSERT INTO shopping_items
             (name, category, priority, expected_purchase_date, notes, status, completed_at, expense_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
          [
            s.name,
            s.category,
            s.priority,
            s.expected_purchase_date ?? null,
            s.notes ?? '',
            s.status,
            s.completed_at ?? null,
            s.created_at,
            s.updated_at,
          ],
          false
        );
      }

      for (const t of backupTiffin) {
        await db.run(
          `INSERT INTO tiffin_logs (date, slot, tiffin_type, price_paise, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [t.date, t.slot, t.tiffin_type, t.price_paise, t.note ?? '', t.created_at],
          false
        );
      }

      for (const note of backupNotes) {
        await db.run(
          'INSERT INTO notes (title, content, created_at, updated_at) VALUES (?, ?, ?, ?)',
          [note.title, note.content, note.created_at, note.updated_at],
          false
        );
        notesImported += 1;
      }
    } else {
      // Merge mode: map backup categories by name, inserting any missing categories
      const existingCatsRes = await db.query(
        'SELECT id, name, color FROM categories ORDER BY id'
      );
      const existingCats = (existingCatsRes.values ?? []) as Category[];
      const nameToId = new Map<string, number>();
      for (const c of existingCats) {
        nameToId.set(c.name.trim().toLowerCase(), c.id);
      }

      const backupCatToLocalId = new Map<number, number>();
      for (const c of backup.categories) {
        const cleanName = c.name.trim();
        const key = cleanName.toLowerCase();
        const existingId = nameToId.get(key);
        if (existingId !== undefined) {
          backupCatToLocalId.set(c.id, existingId);
        } else {
          const res = await db.run(
            'INSERT INTO categories (name, color) VALUES (?, ?)',
            [cleanName, c.color.trim()],
            false
          );
          let newId = res.changes?.lastId;
          if (newId === undefined) {
            const lookup = await db.query(
              'SELECT id FROM categories WHERE LOWER(TRIM(name)) = ?',
              [key]
            );
            newId = (lookup.values?.[0] as { id?: number } | undefined)?.id;
          }
          if (newId === undefined) {
            throw new Error('Could not resolve category ID for ' + cleanName);
          }
          nameToId.set(key, newId);
          backupCatToLocalId.set(c.id, newId);
        }
      }

      // Build lookup set of existing expenses matched by amount, note, category, and spent_at
      const existingExpRes = await db.query(
        'SELECT amount, note, category_id, spent_at FROM expenses'
      );
      const existingExpKeys = new Set<string>();
      for (const row of (existingExpRes.values ?? []) as {
        amount: number;
        note: string;
        category_id: number;
        spent_at: string;
      }[]) {
        existingExpKeys.add(
          JSON.stringify([row.amount, row.note, row.category_id, row.spent_at])
        );
      }

      for (const e of backup.expenses) {
        const localCategoryId = backupCatToLocalId.get(e.category_id);
        if (localCategoryId === undefined) {
          throw new Error('Backup references an unknown category');
        }
        const sig = JSON.stringify([e.amount, e.note, localCategoryId, e.spent_at]);
        if (existingExpKeys.has(sig)) {
          expensesSkipped += 1;
          continue;
        }
        await db.run(
          'INSERT INTO expenses (amount, note, details, category_id, spent_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?)',
          [e.amount, e.note, e.details ?? '', localCategoryId, e.spent_at, e.deleted_at ?? null],
          false
        );
        existingExpKeys.add(sig);
        expensesImported += 1;
      }

      // Merge income rows without overwriting months that already have income
      const existingIncRes = await db.query('SELECT month, source FROM income');
      const existingIncKeys = new Set<string>();
      for (const row of (existingIncRes.values ?? []) as {
        month: string;
        source: string;
      }[]) {
        existingIncKeys.add(JSON.stringify([row.month, row.source]));
      }

      for (const inc of backup.income) {
        const source = inc.source.trim() || 'Salary';
        const sig = JSON.stringify([inc.month, source]);
        if (existingIncKeys.has(sig)) {
          incomeSkipped += 1;
          continue;
        }
        await db.run(
          'INSERT INTO income (amount, month, source) VALUES (?, ?, ?)',
          [inc.amount, inc.month, source],
          false
        );
        existingIncKeys.add(sig);
        incomeImported += 1;
      }

      // Merge budgets without overwriting existing month/category budgets
      const existingBudRes = await db.query('SELECT month, category_id FROM budgets');
      const existingBudKeys = new Set<string>();
      for (const row of (existingBudRes.values ?? []) as {
        month: string;
        category_id: number;
      }[]) {
        existingBudKeys.add(JSON.stringify([row.month, row.category_id]));
      }

      for (const b of backupBudgets) {
        const localCatId = b.category_id === 0 ? 0 : backupCatToLocalId.get(b.category_id);
        if (localCatId === undefined) continue;
        const sig = JSON.stringify([b.month, localCatId]);
        if (existingBudKeys.has(sig)) continue;
        await db.run(
          'INSERT INTO budgets (month, category_id, amount) VALUES (?, ?, ?)',
          [b.month, localCatId, b.amount],
          false
        );
        existingBudKeys.add(sig);
        budgetsImported += 1;
      }

      // Merge shopping checklist items matched by name, category, and created_at
      const existingShopRes = await db.query(
        'SELECT name, category, created_at FROM shopping_items'
      );
      const existingShopKeys = new Set<string>();
      for (const row of (existingShopRes.values ?? []) as {
        name: string;
        category: string;
        created_at: string;
      }[]) {
        existingShopKeys.add(JSON.stringify([row.name, row.category, row.created_at]));
      }

      for (const s of backupShopping) {
        const sig = JSON.stringify([s.name, s.category, s.created_at]);
        if (existingShopKeys.has(sig)) continue;
        await db.run(
          `INSERT INTO shopping_items
             (name, category, priority, expected_purchase_date, notes, status, completed_at, expense_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
          [
            s.name,
            s.category,
            s.priority,
            s.expected_purchase_date ?? null,
            s.notes ?? '',
            s.status,
            s.completed_at ?? null,
            s.created_at,
            s.updated_at,
          ],
          false
        );
        existingShopKeys.add(sig);
      }

      // Merge tiffin logs matched by date, slot, tiffin_type, and created_at
      const existingTiffinRes = await db.query(
        'SELECT date, slot, tiffin_type, created_at FROM tiffin_logs'
      );
      const existingTiffinKeys = new Set<string>();
      for (const row of (existingTiffinRes.values ?? []) as {
        date: string;
        slot: string;
        tiffin_type: string;
        created_at: string;
      }[]) {
        existingTiffinKeys.add(
          JSON.stringify([row.date, row.slot, row.tiffin_type, row.created_at])
        );
      }

      for (const t of backupTiffin) {
        const sig = JSON.stringify([t.date, t.slot, t.tiffin_type, t.created_at]);
        if (existingTiffinKeys.has(sig)) continue;
        await db.run(
          `INSERT INTO tiffin_logs (date, slot, tiffin_type, price_paise, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [t.date, t.slot, t.tiffin_type, t.price_paise, t.note ?? '', t.created_at],
          false
        );
        existingTiffinKeys.add(sig);
      }

      // Merge notes by their title, content, and original creation timestamp
      const existingNotesRes = await db.query(
        'SELECT title, content, created_at FROM notes'
      );
      const existingNoteKeys = new Set<string>();
      for (const note of (existingNotesRes.values ?? []) as {
        title: string;
        content: string;
        created_at: string;
      }[]) {
        existingNoteKeys.add(
          JSON.stringify([note.title, note.content, note.created_at])
        );
      }

      for (const note of backupNotes) {
        const sig = JSON.stringify([note.title, note.content, note.created_at]);
        if (existingNoteKeys.has(sig)) continue;
        await db.run(
          'INSERT INTO notes (title, content, created_at, updated_at) VALUES (?, ?, ?, ?)',
          [note.title, note.content, note.created_at, note.updated_at],
          false
        );
        existingNoteKeys.add(sig);
        notesImported += 1;
      }
    }

    await db.commitTransaction();
    return {
      expensesImported,
      expensesSkipped,
      incomeImported,
      incomeSkipped,
      budgetsImported,
      notesImported,
    };
  } catch (e) {
    try {
      await db.rollbackTransaction();
    } catch {
      // Ignore rollback error if transaction was already closed
    }
    throw e;
  }
}
