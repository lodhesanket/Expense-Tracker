// src/screens/History.tsx
import { format, isToday, isYesterday } from 'date-fns';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type Expense,
  getExpensesInRange,
  restoreExpense,
  softDeleteExpense,
} from '../db/queries';
import {
  type RangeMode,
  formatRangeLabel,
  formatRupees,
  getRange,
} from '../db/ranges';

interface HistoryProps {
  mode: RangeMode;
  anchor: Date;
  dataVersion: number;
  onEditExpense: (expense: Expense) => void;
  onDataChanged: () => void;
}

interface DayGroup {
  key: string;
  label: string;
  total: number; // in paise
  items: Expense[];
}

// Format a day header as Today, Yesterday, or '6 Dec' (with year if not current year)
function formatDayHeader(date: Date, now: Date): string {
  if (isToday(date)) return 'Today';
  if (isYesterday(date)) return 'Yesterday';
  if (date.getFullYear() === now.getFullYear()) {
    return format(date, 'd MMM');
  }
  return format(date, 'd MMM yyyy');
}

// Group newest-first expenses by local calendar day
function groupExpensesByDay(expenses: Expense[]): DayGroup[] {
  const now = new Date();
  const groups: DayGroup[] = [];
  const byKey = new Map<string, DayGroup>();

  for (const item of expenses) {
    const date = new Date(item.spent_at);
    const key = format(date, 'yyyy-MM-dd');
    let group = byKey.get(key);
    if (!group) {
      group = {
        key,
        label: formatDayHeader(date, now),
        total: 0,
        items: [],
      };
      byKey.set(key, group);
      groups.push(group);
    }
    group.items.push(item);
    group.total += item.amount;
  }

  return groups;
}

// Format local time for each expense row
function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function History({
  mode,
  anchor,
  dataVersion,
  onEditExpense,
  onDataChanged,
}: HistoryProps) {
  const periodKey = `${mode}:${anchor.getTime()}`;
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loadedKey, setLoadedKey] = useState('');
  const [error, setError] = useState('');

  // Expense selected for the Edit / Delete action sheet
  const [selected, setSelected] = useState<Expense | null>(null);

  // Soft-deleted expense ID eligible for 6-second undo
  const [undoId, setUndoId] = useState<number | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  // Clear pending snackbar timeout
  const clearUndoTimer = useCallback(() => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
  }, []);

  // Clean up timer on unmount
  useEffect(() => {
    return () => clearUndoTimer();
  }, [clearUndoTimer]);

  // Load expenses for the active shared period
  useEffect(() => {
    let cancelled = false;
    const { from, to } = getRange(mode, anchor);

    getExpensesInRange(from, to)
      .then((rows) => {
        if (cancelled) return;
        setExpenses(rows);
        setError('');
        setLoadedKey(periodKey);
      })
      .catch((e) => {
        if (cancelled) return;
        setError('Could not load history: ' + String(e));
        setLoadedKey(periodKey);
      });

    return () => {
      cancelled = true;
    };
  }, [mode, anchor, dataVersion, periodKey]);

  const loading = loadedKey !== periodKey;
  const groups = useMemo(() => groupExpensesByDay(expenses), [expenses]);
  const periodLabel = formatRangeLabel(mode, anchor);

  // Soft-delete the selected expense and show the 6-second Undo snackbar
  async function handleDelete() {
    if (!selected) return;
    const targetId = selected.id;
    setSelected(null);

    try {
      await softDeleteExpense(targetId);
      clearUndoTimer();
      setUndoId(targetId);
      undoTimerRef.current = window.setTimeout(() => {
        setUndoId(null);
        undoTimerRef.current = null;
      }, 6000);
      onDataChanged();
    } catch (e) {
      setError('Could not delete entry: ' + String(e));
    }
  }

  // Restore the soft-deleted expense when Undo is tapped
  async function handleUndo() {
    if (undoId === null) return;
    const targetId = undoId;
    clearUndoTimer();
    setUndoId(null);

    try {
      await restoreExpense(targetId);
      onDataChanged();
    } catch (e) {
      setError('Could not restore entry: ' + String(e));
    }
  }

  return (
    <section>
      <div className="screen-head">
        <h1>History</h1>
        <span className="muted">{periodLabel}</span>
      </div>

      {error && <p className="error">{error}</p>}

      {loading && <p className="muted">Loading entries...</p>}

      {!loading && !error && groups.length === 0 && (
        <div className="empty-state">No expenses recorded in this period.</div>
      )}

      {!loading &&
        groups.map((group) => (
          <div className="day-group" key={group.key}>
            <div className="day-header">
              <span>{group.label}</span>
              <span>{formatRupees(group.total)}</span>
            </div>

            {group.items.map((item) => (
              <button
                key={item.id}
                type="button"
                className="row-btn"
                onClick={() => setSelected(item)}
              >
                <div className="row-main">
                  <div className="row-note">{item.note}</div>
                  <div className="muted">
                    {item.category_name} · {formatTime(item.spent_at)}
                  </div>
                </div>
                <strong className="row-amount">{formatRupees(item.amount)}</strong>
              </button>
            ))}
          </div>
        ))}

      {/* Action sheet opened when tapping an expense row */}
      {selected && (
        <div
          className="sheet-backdrop"
          onClick={() => setSelected(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Entry options"
        >
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div>
              <h2>{selected.note}</h2>
              <p className="muted">
                {selected.category_name} · {formatRupees(selected.amount)}
              </p>
            </div>

            <div className="sheet-actions">
              <button
                type="button"
                className="primary"
                onClick={() => {
                  const target = selected;
                  setSelected(null);
                  onEditExpense(target);
                }}
              >
                Edit
              </button>
              <button type="button" className="danger" onClick={handleDelete}>
                Delete
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => setSelected(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Undo snackbar visible for 6 seconds after a soft delete */}
      {undoId !== null && (
        <div className="snackbar" role="status" aria-live="polite">
          <span>Entry deleted</span>
          <button type="button" className="snackbar-undo" onClick={handleUndo}>
            Undo
          </button>
        </div>
      )}
    </section>
  );
}
