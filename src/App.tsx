// src/App.tsx
import { useCallback, useEffect, useState } from 'react';
import AddExpense from './screens/AddExpense';
import { type Expense, getRecentExpenses } from './db/queries';

export default function App() {
  // Latest saved expenses, shown only to prove that saving works
  const [recent, setRecent] = useState<Expense[]>([]);

  // Message shown if loading fails, so problems are never hidden
  const [loadError, setLoadError] = useState('');

  // Reload the list from the database
  const load = useCallback(() => {
    getRecentExpenses()
      .then((list) => {
        setRecent(list);
        setLoadError('');
      })
      .catch((e) => setLoadError('Could not load entries: ' + String(e)));
  }, []);

  // Load once when the app opens
  useEffect(() => {
    load();
  }, [load]);

  return (
    <main className="app">
      <h1>Expense Tracker</h1>

      {/* After every save, reload the list */}
      <AddExpense onSaved={load} />

      <h2>Recent</h2>

      {/* Show the error text if loading failed */}
      {loadError && <p className="error">{loadError}</p>}

      {/* Empty state, only when there is no error and no entries */}
      {!loadError && recent.length === 0 && <p className="muted">Nothing saved yet</p>}

      {recent.map((e) => (
        <div className="row" key={e.id}>
          <div>
            <div>{e.note}</div>
            <div className="muted">
              {e.category_name} ·{' '}
              {new Date(e.spent_at).toLocaleString('en-IN', {
                day: 'numeric',
                month: 'short',
                hour: 'numeric',
                minute: '2-digit',
              })}
            </div>
          </div>
          {/* Convert paise back to rupees for display */}
          <strong>₹{(e.amount / 100).toLocaleString('en-IN')}</strong>
        </div>
      ))}
    </main>
  );
}