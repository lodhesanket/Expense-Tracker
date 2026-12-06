// src/screens/AddExpense.tsx
import { useEffect, useState } from 'react';
import {
  type Category,
  type Expense,
  addExpense,
  getCategories,
  updateExpense,
} from '../db/queries';

interface AddExpenseProps {
  editingExpense?: Expense | null;
  onSaved: () => void;
  onCancelEdit?: () => void;
}

// Add or edit a single expense entry
export default function AddExpense({
  editingExpense = null,
  onSaved,
  onCancelEdit,
}: AddExpenseProps) {
  // Categories loaded from the database
  const [categories, setCategories] = useState<Category[]>([]);

  // Form fields initialized from editingExpense when editing
  const [amount, setAmount] = useState(() =>
    editingExpense ? String(editingExpense.amount / 100) : ''
  );
  const [note, setNote] = useState(() => (editingExpense ? editingExpense.note : ''));
  const [categoryId, setCategoryId] = useState<number | null>(() =>
    editingExpense ? editingExpense.category_id : null
  );

  // Visible error or save confirmation text
  const [error, setError] = useState('');
  const [savedNotice, setSavedNotice] = useState('');
  const [saving, setSaving] = useState(false);

  // Load categories once when the screen mounts
  useEffect(() => {
    let cancelled = false;
    getCategories()
      .then((list) => {
        if (cancelled) return;
        setCategories(list);
        // Select the first category by default when creating a new entry
        if (list.length > 0 && !editingExpense) {
          setCategoryId((prev) => prev ?? list[0].id);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setError('Could not open the database: ' + String(e));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [editingExpense]);

  async function handleSave() {
    // Convert text to rupees, then to whole paise to avoid decimal errors
    const rupees = parseFloat(amount);
    if (!Number.isFinite(rupees) || rupees <= 0) {
      setError('Enter an amount greater than zero');
      return;
    }
    if (categoryId === null) {
      setError('Pick a category');
      return;
    }

    // If the note is empty, use the category name instead
    const category = categories.find((c) => c.id === categoryId);
    const finalNote = note.trim() || category?.name || 'Expense';
    const amountPaise = Math.round(rupees * 100);

    setSaving(true);
    try {
      if (editingExpense) {
        // Keep the original spent_at timestamp when updating
        await updateExpense(editingExpense.id, amountPaise, finalNote, categoryId);
        setError('');
        onSaved();
      } else {
        // The date and time are taken automatically at the moment of saving
        await addExpense(amountPaise, finalNote, categoryId, new Date().toISOString());
        setAmount('');
        setNote('');
        setError('');
        setSavedNotice('Expense saved');
        onSaved();
      }
    } catch (e) {
      setError('Could not save: ' + String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card">
      <h1>{editingExpense ? 'Edit expense' : 'Add expense'}</h1>

      {/* Amount field, numeric keyboard on the phone */}
      <label>
        Amount
        <input
          type="number"
          inputMode="decimal"
          placeholder="500"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
            if (savedNotice) setSavedNotice('');
          }}
        />
      </label>

      {/* Short description */}
      <label>
        What was it for
        <input
          type="text"
          placeholder="Bought shoes"
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            if (savedNotice) setSavedNotice('');
          }}
        />
      </label>

      {/* Category chips, the selected one is filled with wine */}
      <div className="chips">
        {categories.map((c) => (
          <button
            key={c.id}
            type="button"
            className={c.id === categoryId ? 'chip on' : 'chip'}
            onClick={() => {
              setCategoryId(c.id);
              if (savedNotice) setSavedNotice('');
            }}
          >
            {c.name}
          </button>
        ))}
      </div>

      {/* Error or confirmation message */}
      {error && <p className="error">{error}</p>}
      {savedNotice && <p className="success">{savedNotice}</p>}

      <button type="button" className="primary" onClick={handleSave} disabled={saving}>
        {editingExpense ? 'Save changes' : 'Save expense'}
      </button>

      {editingExpense && onCancelEdit && (
        <button type="button" className="secondary" onClick={onCancelEdit} disabled={saving}>
          Cancel
        </button>
      )}
    </section>
  );
}
