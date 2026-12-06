// src/App.tsx
import { useState } from 'react';
import { type Expense } from './db/queries';
import { type RangeMode } from './db/ranges';
import AddExpense from './screens/AddExpense';
import History from './screens/History';
import Home from './screens/Home';

type Tab = 'home' | 'add' | 'history';

// Return the first day of the current month as the initial anchor
function currentMonthAnchor(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

export default function App() {
  // Active bottom navigation tab
  const [tab, setTab] = useState<Tab>('home');

  // Shared period filter state used by both Home and History
  const [mode, setMode] = useState<RangeMode>('month');
  const [anchor, setAnchor] = useState<Date>(currentMonthAnchor);

  // Expense currently being edited in the Add form, or null when adding a new one
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);

  // Incremented after any write so Home and History reload fresh data
  const [dataVersion, setDataVersion] = useState(0);

  function bumpDataVersion() {
    setDataVersion((v) => v + 1);
  }

  // Switch tabs and clear pending edit state if navigating away
  function handleSelectTab(nextTab: Tab) {
    if (nextTab !== 'add' && editingExpense !== null) {
      setEditingExpense(null);
    }
    setTab(nextTab);
  }

  // Open the Add screen pre-filled for editing an existing expense
  function handleEditExpense(expense: Expense) {
    setEditingExpense(expense);
    setTab('add');
  }

  // Refresh data after saving; return to History when finishing an edit
  function handleSaved() {
    bumpDataVersion();
    if (editingExpense !== null) {
      setEditingExpense(null);
      setTab('history');
    }
  }

  // Abort editing and return to History without saving
  function handleCancelEdit() {
    setEditingExpense(null);
    setTab('history');
  }

  // Update the shared period filter from Home
  function handlePeriodChange(nextMode: RangeMode, nextAnchor: Date) {
    setMode(nextMode);
    setAnchor(nextAnchor);
  }

  return (
    <>
      <main className="app">
        {tab === 'home' && (
          <Home
            mode={mode}
            anchor={anchor}
            dataVersion={dataVersion}
            onPeriodChange={handlePeriodChange}
            onDataChanged={bumpDataVersion}
          />
        )}

        {tab === 'add' && (
          <AddExpense
            key={editingExpense ? editingExpense.id : 'new'}
            editingExpense={editingExpense}
            onSaved={handleSaved}
            onCancelEdit={handleCancelEdit}
          />
        )}

        {tab === 'history' && (
          <History
            mode={mode}
            anchor={anchor}
            dataVersion={dataVersion}
            onEditExpense={handleEditExpense}
            onDataChanged={bumpDataVersion}
          />
        )}
      </main>

      {/* Fixed bottom navigation bar with three tabs */}
      <nav className="bottom-nav" aria-label="Main navigation">
        <button
          type="button"
          className={tab === 'home' ? 'nav-btn on' : 'nav-btn'}
          aria-current={tab === 'home' ? 'page' : undefined}
          onClick={() => handleSelectTab('home')}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 10.5L12 3l9 7.5" />
            <path d="M5 9.5V21h14V9.5" />
          </svg>
          <span>Home</span>
        </button>

        <button
          type="button"
          className={tab === 'add' ? 'nav-btn on' : 'nav-btn'}
          aria-current={tab === 'add' ? 'page' : undefined}
          onClick={() => handleSelectTab('add')}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 8v8" />
            <path d="M8 12h8" />
          </svg>
          <span>Add</span>
        </button>

        <button
          type="button"
          className={tab === 'history' ? 'nav-btn on' : 'nav-btn'}
          aria-current={tab === 'history' ? 'page' : undefined}
          onClick={() => handleSelectTab('history')}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 6h16" />
            <path d="M4 12h16" />
            <path d="M4 18h10" />
          </svg>
          <span>History</span>
        </button>
      </nav>
    </>
  );
}
