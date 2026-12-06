// src/screens/Home.tsx
import { useCallback, useEffect, useState } from 'react';
import {
  type CategorySpend,
  getIncomeForMonth,
  incomeForRange,
  spendByCategory,
  summaryForRange,
  upsertIncome,
} from '../db/queries';
import {
  type RangeMode,
  formatMonthKey,
  formatRangeLabel,
  formatRupees,
  getMonthsInRange,
  getRange,
  isCurrentMonth,
  shiftMonth,
} from '../db/ranges';

interface HomeProps {
  mode: RangeMode;
  anchor: Date;
  dataVersion: number;
  onPeriodChange: (mode: RangeMode, anchor: Date) => void;
  onDataChanged: () => void;
}

const FILTER_OPTIONS: { mode: RangeMode; label: string }[] = [
  { mode: 'month', label: 'Month' },
  { mode: '2m', label: '2 months' },
  { mode: '3m', label: '3 months' },
  { mode: 'all', label: 'All time' },
];

export default function Home({
  mode,
  anchor,
  dataVersion,
  onPeriodChange,
  onDataChanged,
}: HomeProps) {
  const periodKey = `${mode}:${anchor.getTime()}`;
  const [totalSpent, setTotalSpent] = useState(0);
  const [totalIncome, setTotalIncome] = useState(0);
  const [categories, setCategories] = useState<CategorySpend[]>([]);
  const [loadedKey, setLoadedKey] = useState('');
  const [error, setError] = useState('');

  // State for the "Set income" bottom sheet form
  const [showIncomeForm, setShowIncomeForm] = useState(false);
  const [incomeMonth, setIncomeMonth] = useState(() => formatMonthKey(anchor));
  const [incomeAmount, setIncomeAmount] = useState('');
  const [incomeError, setIncomeError] = useState('');
  const [savingIncome, setSavingIncome] = useState(false);

  // Load summary, category breakdown, and income for the selected period
  useEffect(() => {
    let cancelled = false;
    const { from, to } = getRange(mode, anchor);
    const months = getMonthsInRange(mode, anchor);

    Promise.all([
      summaryForRange(from, to),
      spendByCategory(from, to),
      incomeForRange(months),
    ])
      .then(([summary, byCategory, income]) => {
        if (cancelled) return;
        setTotalSpent(summary.totalSpent);
        setCategories(byCategory);
        setTotalIncome(income);
        setError('');
        setLoadedKey(periodKey);
      })
      .catch((e) => {
        if (cancelled) return;
        setError('Could not load summary: ' + String(e));
        setLoadedKey(periodKey);
      });

    return () => {
      cancelled = true;
    };
  }, [mode, anchor, dataVersion, periodKey]);

  const loading = loadedKey !== periodKey;

  // Pre-fill the income amount whenever a month is loaded in the Set income sheet
  const loadIncomeDraft = useCallback(async (monthKey: string) => {
    try {
      const existing = await getIncomeForMonth(monthKey);
      setIncomeAmount(existing !== null ? String(existing / 100) : '');
      setIncomeError('');
    } catch (e) {
      setIncomeError('Could not read saved income: ' + String(e));
    }
  }, []);

  function openIncomeForm() {
    const defaultMonth = formatMonthKey(anchor);
    setIncomeMonth(defaultMonth);
    setIncomeAmount('');
    setIncomeError('');
    setShowIncomeForm(true);
    loadIncomeDraft(defaultMonth);
  }

  function handleIncomeMonthChange(nextMonth: string) {
    setIncomeMonth(nextMonth);
    if (/^\d{4}-\d{2}$/.test(nextMonth)) {
      loadIncomeDraft(nextMonth);
    }
  }

  async function handleSaveIncome() {
    if (!/^\d{4}-\d{2}$/.test(incomeMonth)) {
      setIncomeError('Pick a valid month');
      return;
    }

    const rupees = parseFloat(incomeAmount);
    if (!Number.isFinite(rupees) || rupees < 0) {
      setIncomeError('Enter an amount of zero or more');
      return;
    }

    setSavingIncome(true);
    try {
      await upsertIncome(incomeMonth, Math.round(rupees * 100));
      setShowIncomeForm(false);
      setIncomeError('');
      onDataChanged();
    } catch (e) {
      setIncomeError('Could not save income: ' + String(e));
    } finally {
      setSavingIncome(false);
    }
  }

  const periodLabel = formatRangeLabel(mode, anchor);
  const nextDisabled = isCurrentMonth(anchor);
  const savedPaise = totalIncome - totalSpent;

  return (
    <section>
      {/* Period header: arrows in month mode, plain range label otherwise */}
      <header className="period-header">
        {mode === 'month' ? (
          <>
            <button
              type="button"
              className="arrow-btn"
              aria-label="Previous month"
              onClick={() => onPeriodChange('month', shiftMonth(anchor, -1))}
            >
              &lt;
            </button>
            <h1 className="period-title">{periodLabel}</h1>
            <button
              type="button"
              className="arrow-btn"
              aria-label="Next month"
              disabled={nextDisabled}
              onClick={() => onPeriodChange('month', shiftMonth(anchor, 1))}
            >
              &gt;
            </button>
          </>
        ) : (
          <h1 className="period-title">{periodLabel}</h1>
        )}
      </header>

      {/* Period filter chips */}
      <div className="chips filter-chips" role="group" aria-label="Period filter">
        {FILTER_OPTIONS.map((opt) => (
          <button
            key={opt.mode}
            type="button"
            className={mode === opt.mode ? 'chip on' : 'chip'}
            onClick={() => onPeriodChange(opt.mode, anchor)}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {error && <p className="error">{error}</p>}

      {/* Summary card */}
      <section className="card">
        <div className="saved-block">
          <div>
            <p className="muted">Saved</p>
            <div className="saved-amount">
              {loading ? '...' : formatRupees(savedPaise)}
            </div>
          </div>
          <button type="button" className="pill-btn" onClick={openIncomeForm}>
            Set income
          </button>
        </div>

        <div className="summary-grid">
          <div className="summary-metric">
            <span className="muted">Income</span>
            <span className="summary-value">
              {loading ? '...' : formatRupees(totalIncome)}
            </span>
          </div>
          <div className="summary-metric">
            <span className="muted">Spent</span>
            <span className="summary-value">
              {loading ? '...' : formatRupees(totalSpent)}
            </span>
          </div>
        </div>
      </section>

      {/* Category breakdown */}
      <section className="card">
        <h2>Where it went</h2>

        {loading && <p className="muted">Loading spending...</p>}

        {!loading && !error && (totalSpent === 0 || categories.length === 0) && (
          <p className="muted">No spending in this period.</p>
        )}

        {!loading && totalSpent > 0 && categories.length > 0 && (
          <div className="bar-list">
            {categories.map((cat) => {
              const share = Math.min(100, Math.max(0, (cat.total / totalSpent) * 100));
              return (
                <div className="bar-item" key={cat.category_id}>
                  <div className="bar-head">
                    <span>{cat.category_name}</span>
                    <strong>{formatRupees(cat.total)}</strong>
                  </div>
                  <div className="bar-track" aria-hidden="true">
                    <div
                      className="bar-fill"
                      style={{
                        width: `${share}%`,
                        backgroundColor: cat.category_color,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Bottom sheet form for setting monthly income */}
      {showIncomeForm && (
        <div
          className="sheet-backdrop"
          onClick={() => setShowIncomeForm(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Set monthly income"
        >
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <h2>Set income</h2>

            <label>
              Month
              <input
                type="month"
                value={incomeMonth}
                onChange={(e) => handleIncomeMonthChange(e.target.value)}
              />
            </label>

            <label>
              Amount (rupees)
              <input
                type="number"
                inputMode="decimal"
                placeholder="50000"
                value={incomeAmount}
                onChange={(e) => setIncomeAmount(e.target.value)}
              />
            </label>

            {incomeError && <p className="error">{incomeError}</p>}

            <div className="sheet-actions">
              <button
                type="button"
                className="primary"
                onClick={handleSaveIncome}
                disabled={savingIncome}
              >
                Save income
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => setShowIncomeForm(false)}
                disabled={savingIncome}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
