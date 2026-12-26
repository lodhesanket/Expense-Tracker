// src/screens/AddExpense.tsx
import { motion, useReducedMotion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { SideMenuButton } from '../components/SideDrawer';
import {
  type Category,
  type Expense,
  type PaymentMode,
  type ShoppingCategory,
  type ShoppingItem,
  addExpense,
  addIncomeEntry,
  getCategories,
  getShoppingItemLinkedExpenseId,
  linkShoppingItemToExpense,
  updateExpense,
} from '../db/queries';
import {
  combineLocalDateAndTime,
  formatDateInputValue,
  formatMonthKey,
  formatTimeInputValue,
} from '../db/ranges';
import { type TiffinBillPrefill } from './TiffinTracker';

interface AddExpenseProps {
  editingExpense?: Expense | null;
  shoppingPrefill?: ShoppingItem | null;
  tiffinBillPrefill?: TiffinBillPrefill | null;
  onSaved: () => void;
  onCancelEdit?: () => void;
  onOpenNavigation: () => void;
}

type EntryKind = 'expense' | 'income';

const PAYMENT_MODES: PaymentMode[] = ['UPI', 'Cash', 'Card'];

const MAX_RUPEES = 100_000_000;

// Map a shopping checklist category to the closest expense category name
function mapShoppingToExpenseCategory(cat: ShoppingCategory): string {
  if (cat === 'Groceries') return 'Food';
  if (cat === 'Travel') return 'Travel';
  if (cat === 'Other') return 'Other';
  return 'Shopping';
}

export default function AddExpense({
  editingExpense = null,
  shoppingPrefill = null,
  tiffinBillPrefill = null,
  onSaved,
  onCancelEdit,
  onOpenNavigation,
}: AddExpenseProps) {
  const prefersReduced = useReducedMotion();
  const isEditing = editingExpense !== null;
  const isFromShopping = !isEditing && shoppingPrefill !== null;
  const isFromTiffin = !isEditing && !isFromShopping && tiffinBillPrefill !== null;

  const [entryKind, setEntryKind] = useState<EntryKind>('expense');
  const [categories, setCategories] = useState<Category[]>([]);
  const [loadingCategories, setLoadingCategories] = useState(true);

  // Expense form fields
  const [amount, setAmount] = useState(() =>
    editingExpense
      ? String(editingExpense.amount / 100)
      : tiffinBillPrefill
        ? String(tiffinBillPrefill.amountPaise / 100)
        : ''
  );
  const [categoryId, setCategoryId] = useState<number | null>(() =>
    editingExpense ? editingExpense.category_id : null
  );
  const [description, setDescription] = useState(() =>
    editingExpense
      ? editingExpense.note
      : shoppingPrefill
        ? shoppingPrefill.name
        : tiffinBillPrefill
          ? tiffinBillPrefill.note
          : ''
  );
  const [dateStr, setDateStr] = useState(() =>
    editingExpense
      ? formatDateInputValue(new Date(editingExpense.spent_at))
      : shoppingPrefill?.completed_at
        ? formatDateInputValue(new Date(shoppingPrefill.completed_at))
        : formatDateInputValue(new Date())
  );
  const [timeStr, setTimeStr] = useState(() =>
    editingExpense
      ? formatTimeInputValue(new Date(editingExpense.spent_at))
      : formatTimeInputValue(new Date())
  );
  const [notes, setNotes] = useState(() =>
    editingExpense
      ? editingExpense.details
      : shoppingPrefill
        ? shoppingPrefill.notes
        : tiffinBillPrefill
          ? tiffinBillPrefill.details
          : ''
  );
  const [paymentMode, setPaymentMode] = useState<PaymentMode>(
    () => editingExpense?.payment_mode ?? 'UPI'
  );

  // Income form fields
  const [incomeAmount, setIncomeAmount] = useState('');
  const [incomeMonth, setIncomeMonth] = useState(() => formatMonthKey(new Date()));
  const [incomeSource, setIncomeSource] = useState('Salary');

  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const transitionTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (transitionTimerRef.current !== null) {
        window.clearTimeout(transitionTimerRef.current);
      }
    };
  }, []);

  // Load categories once when mounting and select default or mapped shopping category
  useEffect(() => {
    let cancelled = false;
    getCategories()
      .then((list) => {
        if (cancelled) return;
        setCategories(list);
        setLoadingCategories(false);
        if (list.length > 0 && !editingExpense) {
          if (shoppingPrefill) {
            const targetName = mapShoppingToExpenseCategory(shoppingPrefill.category);
            const matched = list.find(
              (c) => c.name.toLowerCase() === targetName.toLowerCase()
            );
            setCategoryId((prev) => prev ?? (matched ? matched.id : list[0].id));
          } else if (tiffinBillPrefill) {
            const foodCat = list.find((c) => c.name.toLowerCase() === 'food');
            setCategoryId((prev) => prev ?? (foodCat ? foodCat.id : list[0].id));
          } else {
            setCategoryId((prev) => prev ?? list[0].id);
          }
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setLoadingCategories(false);
          setError('Could not load categories: ' + String(e));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [editingExpense, shoppingPrefill, tiffinBillPrefill]);

  async function handleSubmitExpense() {
    if (saving) return;

    const rupees = parseFloat(amount);
    if (!Number.isFinite(rupees) || rupees <= 0) {
      setError('Enter an amount greater than zero');
      return;
    }
    if (rupees > MAX_RUPEES) {
      setError('Amount is too large');
      return;
    }
    if (categoryId === null) {
      setError('Select a category');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      setError('Select a valid date');
      return;
    }

    const category = categories.find((c) => c.id === categoryId);
    const finalDescription = description.trim() || category?.name || 'Expense';
    const finalDetails = notes.trim();
    const amountPaise = Math.round(rupees * 100);
    const spentAt = combineLocalDateAndTime(dateStr, timeStr);

    setSaving(true);
    setError('');
    setSuccessMsg('');

    try {
      if (editingExpense) {
        await updateExpense(
          editingExpense.id,
          amountPaise,
          finalDescription,
          categoryId,
          spentAt,
          finalDetails,
          paymentMode
        );
        onSaved();
      } else {
        if (shoppingPrefill) {
          // Prevent duplicate expense creation for the same purchased shopping item
          const existingId = await getShoppingItemLinkedExpenseId(shoppingPrefill.id);
          if (existingId !== null) {
            setError('This shopping item was already added to expenses.');
            setSaving(false);
            return;
          }
        }

        const newExpenseId = await addExpense(
          amountPaise,
          finalDescription,
          categoryId,
          spentAt,
          finalDetails,
          paymentMode
        );

        if (shoppingPrefill) {
          await linkShoppingItemToExpense(shoppingPrefill.id, newExpenseId);
        }

        setSuccessMsg('Expense saved');
        transitionTimerRef.current = window.setTimeout(() => {
          onSaved();
        }, 380);
      }
    } catch (e) {
      setError('Could not save expense: ' + String(e));
      setSaving(false);
    }
  }

  async function handleSubmitIncome() {
    if (saving) return;

    const rupees = parseFloat(incomeAmount);
    if (!Number.isFinite(rupees) || rupees <= 0) {
      setError('Enter an income amount greater than zero');
      return;
    }
    if (rupees > MAX_RUPEES) {
      setError('Amount is too large');
      return;
    }
    if (!/^\d{4}-\d{2}$/.test(incomeMonth)) {
      setError('Select a valid month');
      return;
    }

    setSaving(true);
    setError('');
    setSuccessMsg('');

    try {
      await addIncomeEntry(
        incomeMonth,
        Math.round(rupees * 100),
        incomeSource.trim() || 'Salary'
      );
      setSuccessMsg('Income saved');
      transitionTimerRef.current = window.setTimeout(() => {
        onSaved();
      }, 380);
    } catch (e) {
      setError('Could not save income: ' + String(e));
      setSaving(false);
    }
  }

  return (
    <motion.div
      initial={prefersReduced ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
    >
      <header className="top-header">
        <div className="top-header-left">
          <SideMenuButton onClick={onOpenNavigation} />
          <div>
            <h1 className="screen-title">
              {isEditing ? 'Edit Transaction' : 'Add Transaction'}
            </h1>
            <p className="screen-subtitle">
              {isEditing
                ? 'Update transaction details'
                : isFromShopping
                  ? 'Enter actual purchase amount from Shopping List'
                  : isFromTiffin
                    ? 'Confirm monthly tiffin bill before saving'
                    : 'Record a daily expense or monthly income'}
            </p>
          </div>
        </div>
      </header>

      {/* Expense / Income Selector when creating a standard new transaction */}
      {!isEditing && !isFromShopping && !isFromTiffin && (
        <div className="segmented" role="tablist" aria-label="Transaction type">
          <button
            type="button"
            role="tab"
            aria-selected={entryKind === 'expense'}
            className={entryKind === 'expense' ? 'seg-btn on' : 'seg-btn'}
            onClick={() => {
              setEntryKind('expense');
              setError('');
              setSuccessMsg('');
            }}
          >
            {entryKind === 'expense' && (
              <motion.span className="seg-pill" layoutId="add-kind-pill" />
            )}
            Expense
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={entryKind === 'income'}
            className={entryKind === 'income' ? 'seg-btn on' : 'seg-btn'}
            onClick={() => {
              setEntryKind('income');
              setError('');
              setSuccessMsg('');
            }}
          >
            {entryKind === 'income' && (
              <motion.span className="seg-pill" layoutId="add-kind-pill" />
            )}
            Income
          </button>
        </div>
      )}

      <section className="card">
        {entryKind === 'expense' || isEditing || isFromShopping || isFromTiffin ? (
          <div className="form-stack">
            <label className="field">
              Amount
              <div className="amount-input-wrap">
                <span className="amount-prefix">&#8377;</span>
                <input
                  type="number"
                  inputMode="decimal"
                  className="amount-input"
                  placeholder="0"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>
            </label>

            <label className="field">
              Category
              {loadingCategories ? (
                <div className="skeleton-line skeleton-md" />
              ) : (
                <select
                  className="field-select"
                  value={categoryId === null ? '' : String(categoryId)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCategoryId(val ? Number(val) : null);
                  }}
                >
                  <option value="" disabled>
                    Select category
                  </option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
            </label>

            <div className="field">
              Payment Mode
              <div className="chips" role="radiogroup" aria-label="Payment mode">
                {PAYMENT_MODES.map((mode) => {
                  const selected = paymentMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={selected ? 'chip on' : 'chip'}
                      onClick={() => setPaymentMode(mode)}
                    >
                      {mode}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="field">
              Description
              <input
                type="text"
                placeholder="Lunch, Buy earphones, Metro..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>

            <div className="form-row-2">
              <label className="field">
                Date
                <input
                  type="date"
                  value={dateStr}
                  onChange={(e) => setDateStr(e.target.value)}
                />
              </label>

              <label className="field">
                Time
                <input
                  type="time"
                  value={timeStr}
                  onChange={(e) => setTimeStr(e.target.value)}
                />
              </label>
            </div>

            <label className="field">
              Optional Notes
              <textarea
                placeholder="Any extra details..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>

            {error && <p className="error">{error}</p>}
            {successMsg && <p className="success">{successMsg}</p>}

            <button
              type="button"
              className="primary"
              onClick={handleSubmitExpense}
              disabled={saving}
            >
              {saving
                ? successMsg || 'Saving...'
                : isEditing
                  ? 'Save Changes'
                  : 'Save Expense'}
            </button>

            {(isEditing || isFromShopping || isFromTiffin) && onCancelEdit && (
              <button
                type="button"
                className="secondary"
                onClick={onCancelEdit}
                disabled={saving}
              >
                Cancel
              </button>
            )}
          </div>
        ) : (
          <div className="form-stack">
            <label className="field">
              Income Amount
              <div className="amount-input-wrap">
                <span className="amount-prefix">&#8377;</span>
                <input
                  type="number"
                  inputMode="decimal"
                  className="amount-input"
                  placeholder="50000"
                  value={incomeAmount}
                  onChange={(e) => setIncomeAmount(e.target.value)}
                />
              </div>
            </label>

            <label className="field">
              Month
              <input
                type="month"
                value={incomeMonth}
                onChange={(e) => setIncomeMonth(e.target.value)}
              />
            </label>

            <label className="field">
              Source
              <input
                type="text"
                placeholder="Salary, Freelance, Bonus..."
                value={incomeSource}
                onChange={(e) => setIncomeSource(e.target.value)}
              />
            </label>

            {error && <p className="error">{error}</p>}
            {successMsg && <p className="success">{successMsg}</p>}

            <button
              type="button"
              className="primary"
              onClick={handleSubmitIncome}
              disabled={saving}
            >
              {saving ? successMsg || 'Saving...' : 'Save Income'}
            </button>
          </div>
        )}
      </section>
    </motion.div>
  );
}
