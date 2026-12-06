// src/screens/AddExpense.tsx
import { useEffect, useState } from 'react';
import { type Category, addExpense, getCategories } from '../db/queries';

// onSaved lets the parent screen refresh its list after a save
export default function AddExpense({ onSaved }: { onSaved: () => void }) {
  // Categories loaded from the database
  const [categories, setCategories] = useState<Category[]>([]);

  // Form fields
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [categoryId, setCategoryId] = useState<number | null>(null);

  // Message shown when something is wrong
  const [error, setError] = useState('');

  // Load categories once when the screen opens
  useEffect(() => {
    getCategories()
      .then((list) => {
        setCategories(list);
        // Select the first category by default
        if (list.length > 0) setCategoryId(list[0].id);
      })
      .catch((e) => setError('Could not open the database: ' + String(e)));
  }, []);

  async function handleSave() {
    // Convert text to rupees, then to whole paise to avoid decimal errors
    const rupees = parseFloat(amount);
    if (!rupees || rupees <= 0) {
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

    try {
      // The date and time are taken automatically at the moment of saving
      await addExpense(Math.round(rupees * 100), finalNote, categoryId, new Date().toISOString());

      // Clear the form and tell the parent to refresh
      setAmount('');
      setNote('');
      setError('');
      onSaved();
    } catch (e) {
      setError('Could not save: ' + String(e));
    }
  }

  return (
    <section className="card">
      <h2>Add expense</h2>

      {/* Amount field, numeric keyboard on the phone */}
      <label>
        Amount
        <input
          type="number"
          inputMode="decimal"
          placeholder="500"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </label>

      {/* Short description */}
      <label>
        What was it for
        <input
          type="text"
          placeholder="Bought shoes"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>

      {/* Category chips, the selected one is filled with wine */}
      <div className="chips">
        {categories.map((c) => (
          <button
            key={c.id}
            className={c.id === categoryId ? 'chip on' : 'chip'}
            onClick={() => setCategoryId(c.id)}
          >
            {c.name}
          </button>
        ))}
      </div>

      {/* Error message, only shown when needed */}
      {error && <p className="error">{error}</p>}

      <button className="primary" onClick={handleSave}>
        Save expense
      </button>
    </section>
  );
}