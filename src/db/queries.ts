// src/db/queries.ts
import { getDb } from './database';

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

// Load all categories for the chips on the Add screen
export async function getCategories(): Promise<Category[]> {
  const db = await getDb();
  const result = await db.query('SELECT id, name, color FROM categories ORDER BY id');
  return (result.values ?? []) as Category[];
}

// Save one expense. The amount must already be converted to paise.
export async function addExpense(
  amountPaise: number,
  note: string,
  categoryId: number,
  spentAt: string
): Promise<void> {
  const db = await getDb();
  await db.run(
    'INSERT INTO expenses (amount, note, category_id, spent_at) VALUES (?, ?, ?, ?)',
    [amountPaise, note, categoryId, spentAt]
  );
}

// Update an existing expense's amount, note, and category
export async function updateExpense(
  id: number,
  amountPaise: number,
  note: string,
  categoryId: number
): Promise<void> {
  const db = await getDb();
  await db.run(
    'UPDATE expenses SET amount = ?, note = ?, category_id = ? WHERE id = ?',
    [amountPaise, note, categoryId, id]
  );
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
    `SELECT e.id, e.amount, e.note, e.category_id, e.spent_at,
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
    `SELECT e.id, e.amount, e.note, e.category_id, e.spent_at,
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

// Load saved income in paise for one 'YYYY-MM' month, or null if not set
export async function getIncomeForMonth(month: string): Promise<number | null> {
  const db = await getDb();
  const result = await db.query(
    "SELECT amount FROM income WHERE month = ? AND source = 'Salary'",
    [month]
  );
  const row = result.values?.[0] as { amount?: number } | undefined;
  return row?.amount !== undefined ? Number(row.amount) : null;
}

// Insert or update income for a single 'YYYY-MM' month
export async function upsertIncome(month: string, amountPaise: number): Promise<void> {
  const db = await getDb();
  await db.run(
    `INSERT INTO income (amount, month, source)
     VALUES (?, ?, 'Salary')
     ON CONFLICT(month, source) DO UPDATE SET amount = excluded.amount`,
    [amountPaise, month]
  );
}
