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
  spent_at: string; // ISO date and time
  category_name: string;
  category_color: string;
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

// Latest entries first, skipping anything soft deleted
export async function getRecentExpenses(limit = 10): Promise<Expense[]> {
  const db = await getDb();
  const result = await db.query(
    `SELECT e.id, e.amount, e.note, e.spent_at,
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