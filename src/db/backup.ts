// src/db/backup.ts
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { MailComposer } from '@capawesome/capacitor-mail-composer';
import { format } from 'date-fns';
import {
  type BackupPayload,
  type BudgetRow,
  type Category,
  type IncomeRow,
  type NoteEntry,
  type PaymentMode,
  type RawExpenseRow,
  type RawExpenseTemplateRow,
  type ShoppingCategory,
  type ShoppingItem,
  type ShoppingPriority,
  type ShoppingStatus,
  type TiffinAdvanceEntry,
  type TiffinAdvanceRow,
  type TiffinLogRow,
  type TiffinSlot,
  type TiffinType,
  exportAllData,
} from './queries';

// Narrow helper to verify a value is a non-null plain object
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Validate a parsed JSON backup before touching SQLite
export function parseAndValidateBackup(rawText: string): BackupPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('The selected file is not valid JSON.');
  }

  if (!isRecord(parsed)) {
    throw new Error('Backup file must contain a JSON object.');
  }
  if (parsed.app !== 'expense-tracker') {
    throw new Error('This file is not an Expense Tracker backup.');
  }
  if (parsed.version !== 1) {
    throw new Error('Unsupported backup version: ' + String(parsed.version));
  }
  if (typeof parsed.exportedAt !== 'string' || Number.isNaN(Date.parse(parsed.exportedAt))) {
    throw new Error('Backup file has an invalid exportedAt timestamp.');
  }
  if (!Array.isArray(parsed.categories)) {
    throw new Error('Backup file is missing categories.');
  }
  if (!Array.isArray(parsed.expenses)) {
    throw new Error('Backup file is missing expenses.');
  }
  if (!Array.isArray(parsed.income)) {
    throw new Error('Backup file is missing income.');
  }

  const categories: Category[] = [];
  const categoryIds = new Set<number>();
  for (let i = 0; i < parsed.categories.length; i += 1) {
    const item = parsed.categories[i];
    if (
      !isRecord(item) ||
      typeof item.id !== 'number' ||
      !Number.isInteger(item.id) ||
      typeof item.name !== 'string' ||
      item.name.trim().length === 0 ||
      typeof item.color !== 'string' ||
      item.color.trim().length === 0
    ) {
      throw new Error(`Invalid category entry at index ${i}.`);
    }
    const parentId =
      item.parent_id === undefined || item.parent_id === null
        ? null
        : typeof item.parent_id === 'number' && Number.isInteger(item.parent_id)
          ? item.parent_id
          : undefined;
    if (parentId === undefined) {
      throw new Error(`Invalid parent_id in category entry at index ${i}.`);
    }
    categoryIds.add(item.id);
    categories.push({
      id: item.id,
      name: item.name,
      color: item.color,
      parent_id: parentId,
    });
  }

  const expenses: RawExpenseRow[] = [];
  for (let i = 0; i < parsed.expenses.length; i += 1) {
    const item = parsed.expenses[i];
    if (
      !isRecord(item) ||
      typeof item.amount !== 'number' ||
      !Number.isInteger(item.amount) ||
      item.amount < 0 ||
      typeof item.note !== 'string' ||
      typeof item.category_id !== 'number' ||
      !Number.isInteger(item.category_id) ||
      !categoryIds.has(item.category_id) ||
      typeof item.spent_at !== 'string' ||
      Number.isNaN(Date.parse(item.spent_at))
    ) {
      throw new Error(`Invalid expense entry at index ${i}.`);
    }

    const deletedAt = item.deleted_at ?? null;
    if (
      deletedAt !== null &&
      (typeof deletedAt !== 'string' || Number.isNaN(Date.parse(deletedAt)))
    ) {
      throw new Error(`Invalid deleted_at value in expense at index ${i}.`);
    }

    const details =
      item.details === undefined
        ? ''
        : typeof item.details === 'string'
          ? item.details
          : null;
    if (details === null) {
      throw new Error(`Invalid details value in expense at index ${i}.`);
    }

    const paymentMode: PaymentMode =
      item.payment_mode === 'Cash' || item.payment_mode === 'Card'
        ? item.payment_mode
        : 'UPI';

    expenses.push({
      id: typeof item.id === 'number' && Number.isInteger(item.id) ? item.id : i + 1,
      amount: item.amount,
      note: item.note,
      details,
      payment_mode: paymentMode,
      category_id: item.category_id,
      spent_at: item.spent_at,
      deleted_at: deletedAt,
    });
  }

  const income: IncomeRow[] = [];
  for (let i = 0; i < parsed.income.length; i += 1) {
    const item = parsed.income[i];
    if (
      !isRecord(item) ||
      typeof item.amount !== 'number' ||
      !Number.isInteger(item.amount) ||
      item.amount < 0 ||
      typeof item.month !== 'string' ||
      !/^\d{4}-\d{2}$/.test(item.month)
    ) {
      throw new Error(`Invalid income entry at index ${i}.`);
    }

    const source =
      item.source === undefined
        ? 'Salary'
        : typeof item.source === 'string'
          ? item.source
          : null;
    if (source === null) {
      throw new Error(`Invalid income source at index ${i}.`);
    }

    income.push({
      id: typeof item.id === 'number' && Number.isInteger(item.id) ? item.id : i + 1,
      amount: item.amount,
      month: item.month,
      source,
    });
  }

  const notes: NoteEntry[] = [];
  if (parsed.notes !== undefined) {
    if (!Array.isArray(parsed.notes)) {
      throw new Error('Backup file has invalid notes field.');
    }
    for (let i = 0; i < parsed.notes.length; i += 1) {
      const item = parsed.notes[i];
      if (
        !isRecord(item) ||
        typeof item.title !== 'string' ||
        item.title.trim().length === 0 ||
        typeof item.content !== 'string' ||
        typeof item.created_at !== 'string' ||
        Number.isNaN(Date.parse(item.created_at)) ||
        typeof item.updated_at !== 'string' ||
        Number.isNaN(Date.parse(item.updated_at))
      ) {
        throw new Error(`Invalid note entry at index ${i}.`);
      }

      notes.push({
        id: typeof item.id === 'number' && Number.isInteger(item.id) ? item.id : i + 1,
        title: item.title,
        content: item.content,
        created_at: item.created_at,
        updated_at: item.updated_at,
      });
    }
  }

  const budgets: BudgetRow[] = [];
  if (parsed.budgets !== undefined) {
    if (!Array.isArray(parsed.budgets)) {
      throw new Error('Backup file has invalid budgets field.');
    }
    for (let i = 0; i < parsed.budgets.length; i += 1) {
      const item = parsed.budgets[i];
      if (
        !isRecord(item) ||
        typeof item.month !== 'string' ||
        !/^\d{4}-\d{2}$/.test(item.month) ||
        typeof item.category_id !== 'number' ||
        !Number.isInteger(item.category_id) ||
        (item.category_id !== 0 && !categoryIds.has(item.category_id)) ||
        typeof item.amount !== 'number' ||
        !Number.isInteger(item.amount) ||
        item.amount < 0
      ) {
        throw new Error(`Invalid budget entry at index ${i}.`);
      }
      budgets.push({
        id: typeof item.id === 'number' && Number.isInteger(item.id) ? item.id : i + 1,
        month: item.month,
        category_id: item.category_id,
        amount: item.amount,
      });
    }
  }

  const shoppingItems: ShoppingItem[] = [];
  if (parsed.shopping_items !== undefined) {
    if (!Array.isArray(parsed.shopping_items)) {
      throw new Error('Backup file has invalid shopping_items field.');
    }
    const validCategories = new Set([
      'Groceries',
      'Electronics',
      'Clothing',
      'Shopping',
      'Home',
      'Personal',
      'Travel',
      'Other',
    ]);
    const validPriorities = new Set(['High', 'Medium', 'Low']);
    const validStatuses = new Set(['pending', 'purchased']);

    for (let i = 0; i < parsed.shopping_items.length; i += 1) {
      const item = parsed.shopping_items[i];
      if (
        !isRecord(item) ||
        typeof item.name !== 'string' ||
        item.name.trim().length === 0 ||
        typeof item.category !== 'string' ||
        !validCategories.has(item.category) ||
        typeof item.priority !== 'string' ||
        !validPriorities.has(item.priority) ||
        typeof item.status !== 'string' ||
        !validStatuses.has(item.status) ||
        typeof item.created_at !== 'string' ||
        typeof item.updated_at !== 'string'
      ) {
        throw new Error(`Invalid shopping item at index ${i}.`);
      }

      shoppingItems.push({
        id: typeof item.id === 'number' && Number.isInteger(item.id) ? item.id : i + 1,
        name: item.name,
        category: item.category as ShoppingCategory,
        priority: item.priority as ShoppingPriority,
        expected_purchase_date:
          typeof item.expected_purchase_date === 'string'
            ? item.expected_purchase_date
            : null,
        notes: typeof item.notes === 'string' ? item.notes : '',
        status: item.status as ShoppingStatus,
        completed_at: typeof item.completed_at === 'string' ? item.completed_at : null,
        expense_id: typeof item.expense_id === 'number' ? item.expense_id : null,
        linked_expense_id: null,
        created_at: item.created_at,
        updated_at: item.updated_at,
      });
    }
  }

  const tiffinLogs: TiffinLogRow[] = [];
  if (parsed.tiffin_logs !== undefined) {
    if (!Array.isArray(parsed.tiffin_logs)) {
      throw new Error('Backup file has invalid tiffin_logs field.');
    }
    const validSlots = new Set(['morning', 'evening', 'extra']);
    const validTypes = new Set(['half', 'full']);

    for (let i = 0; i < parsed.tiffin_logs.length; i += 1) {
      const item = parsed.tiffin_logs[i];
      if (
        !isRecord(item) ||
        typeof item.date !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(item.date) ||
        typeof item.slot !== 'string' ||
        !validSlots.has(item.slot) ||
        typeof item.tiffin_type !== 'string' ||
        !validTypes.has(item.tiffin_type) ||
        typeof item.price_paise !== 'number' ||
        !Number.isInteger(item.price_paise) ||
        item.price_paise <= 0 ||
        typeof item.created_at !== 'string'
      ) {
        throw new Error(`Invalid tiffin log entry at index ${i}.`);
      }

      tiffinLogs.push({
        id: typeof item.id === 'number' && Number.isInteger(item.id) ? item.id : i + 1,
        date: item.date,
        slot: item.slot as TiffinSlot,
        tiffin_type: item.tiffin_type as TiffinType,
        price_paise: item.price_paise,
        note: typeof item.note === 'string' ? item.note : '',
        created_at: item.created_at,
      });
    }
  }

  const tiffinAdvances: TiffinAdvanceRow[] = [];
  if (parsed.tiffin_advances !== undefined) {
    if (!Array.isArray(parsed.tiffin_advances)) {
      throw new Error('Backup file has invalid tiffin_advances field.');
    }
    for (let i = 0; i < parsed.tiffin_advances.length; i += 1) {
      const item = parsed.tiffin_advances[i];
      if (
        !isRecord(item) ||
        typeof item.month !== 'string' ||
        !/^\d{4}-\d{2}$/.test(item.month) ||
        typeof item.amount_paise !== 'number' ||
        !Number.isInteger(item.amount_paise) ||
        item.amount_paise < 0 ||
        typeof item.updated_at !== 'string'
      ) {
        throw new Error(`Invalid tiffin advance entry at index ${i}.`);
      }
      tiffinAdvances.push({
        month: item.month,
        amount_paise: item.amount_paise,
        updated_at: item.updated_at,
      });
    }
  }

  return {
    app: 'expense-tracker',
    version: 1,
    exportedAt: parsed.exportedAt,
    categories,
    expenses,
    income,
    budgets,
    shopping_items: shoppingItems,
    tiffin_logs: tiffinLogs,
    tiffin_advances: tiffinAdvances,
    tiffin_advance_entries: parseTiffinAdvanceEntries(parsed.tiffin_advance_entries),
    notes,
    expense_templates: parseExpenseTemplates(parsed.expense_templates, categoryIds),
  };
}

// Validate optional dated tiffin advance entries in backup
function parseTiffinAdvanceEntries(raw: unknown): TiffinAdvanceEntry[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    throw new Error('Backup file has invalid tiffin_advance_entries field.');
  }
  const entries: TiffinAdvanceEntry[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (
      !isRecord(item) ||
      typeof item.month !== 'string' ||
      !/^\d{4}-\d{2}$/.test(item.month) ||
      typeof item.paid_on !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(item.paid_on) ||
      typeof item.amount_paise !== 'number' ||
      !Number.isInteger(item.amount_paise) ||
      item.amount_paise <= 0 ||
      typeof item.created_at !== 'string'
    ) {
      throw new Error(`Invalid tiffin advance entry at index ${i}.`);
    }
    entries.push({
      id: typeof item.id === 'number' && Number.isInteger(item.id) ? item.id : i + 1,
      month: item.month,
      paid_on: item.paid_on,
      amount_paise: item.amount_paise,
      note: typeof item.note === 'string' ? item.note : '',
      created_at: item.created_at,
    });
  }
  return entries;
}

// Validate optional quick-add expense templates in backup
function parseExpenseTemplates(
  raw: unknown,
  categoryIds: Set<number>
): RawExpenseTemplateRow[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    throw new Error('Backup file has invalid expense_templates field.');
  }
  const templates: RawExpenseTemplateRow[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (
      !isRecord(item) ||
      typeof item.label !== 'string' ||
      item.label.trim().length === 0 ||
      typeof item.amount !== 'number' ||
      !Number.isInteger(item.amount) ||
      item.amount <= 0 ||
      typeof item.category_id !== 'number' ||
      !Number.isInteger(item.category_id) ||
      !categoryIds.has(item.category_id) ||
      typeof item.created_at !== 'string'
    ) {
      throw new Error(`Invalid expense template at index ${i}.`);
    }
    templates.push({
      id: typeof item.id === 'number' && Number.isInteger(item.id) ? item.id : i + 1,
      label: item.label,
      amount: item.amount,
      category_id: item.category_id,
      created_at: item.created_at,
    });
  }
  return templates;
}

// Read a picked File object as UTF-8 text using FileReader
export function readBackupFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read file as text.'));
      }
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error('Could not read the selected file.'));
    };
    reader.readAsText(file);
  });
}

// Write a full JSON backup to the cache directory and open a prefilled email draft
export async function exportBackupAndEmail(recipient: string): Promise<{
  fileName: string;
  expenseCount: number;
  incomeCount: number;
  status: 'sent' | 'saved' | 'canceled' | 'unknown';
}> {
  const cleanRecipient = recipient.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanRecipient)) {
    throw new Error('Enter a valid email address.');
  }

  const availability = await MailComposer.canComposeMail();
  if (!availability.canCompose) {
    throw new Error('No email app is available on this device.');
  }

  const payload = await exportAllData();
  const dateStamp = format(new Date(), 'yyyy-MM-dd');
  const fileName = `expense-backup-${dateStamp}.json`;

  const written = await Filesystem.writeFile({
    path: fileName,
    data: JSON.stringify(payload, null, 2),
    directory: Directory.Cache,
    encoding: Encoding.UTF8,
  });

  const result = await MailComposer.composeMail({
    to: [cleanRecipient],
    subject: `Expense Tracker backup - ${dateStamp}`,
    body: 'Your Expense Tracker backup is attached. Review it and send it from your email app.',
    attachments: [{ path: written.uri }],
  });

  return {
    fileName,
    expenseCount: payload.expenses.length,
    incomeCount: payload.income.length,
    status: result.status,
  };
}
