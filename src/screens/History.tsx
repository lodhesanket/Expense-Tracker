// src/screens/History.tsx
import { format, isToday, isYesterday } from 'date-fns';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CategoryIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  SearchIcon,
  XIcon,
} from '../components/Icons';
import { SideMenuButton } from '../components/SideDrawer';
import TransactionModal from '../components/TransactionModal';
import {
  type Category,
  type Expense,
  type PaymentMode,
  getCategories,
  getExpensesInRange,
  restoreExpense,
  softDeleteExpense,
} from '../db/queries';
import {
  calcPercent,
  formatDateInputValue,
  formatRupees,
  getCategoryAccent,
  getDayRange,
  getMonthRange,
  getYearRange,
  isCurrentMonth,
  isSameDay,
  shiftDay,
  shiftMonth,
} from '../db/ranges';

export type HistoryViewMode = 'daily' | 'monthly' | 'yearly';

interface HistoryProps {
  viewMode: HistoryViewMode;
  dayAnchor: Date;
  monthAnchor: Date;
  yearAnchor: number;
  dataVersion: number;
  onViewModeChange: (mode: HistoryViewMode) => void;
  onDayChange: (next: Date) => void;
  onMonthChange: (next: Date) => void;
  onYearChange: (next: number) => void;
  onEditExpense: (expense: Expense) => void;
  onDataChanged: () => void;
  onOpenNavigation: () => void;
}

interface GroupedExpenses {
  key: string;
  label: string;
  total: number;
  items: Expense[];
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatDayGroupLabel(date: Date): string {
  if (isToday(date)) return `Today - ${format(date, 'd MMM')}`;
  if (isYesterday(date)) return `Yesterday - ${format(date, 'd MMM')}`;
  return format(date, 'EEE, d MMM yyyy');
}

function groupByDate(expenses: Expense[]): GroupedExpenses[] {
  const groups: GroupedExpenses[] = [];
  const map = new Map<string, GroupedExpenses>();
  for (const item of expenses) {
    const d = new Date(item.spent_at);
    const key = format(d, 'yyyy-MM-dd');
    let grp = map.get(key);
    if (!grp) {
      grp = { key, label: formatDayGroupLabel(d), total: 0, items: [] };
      map.set(key, grp);
      groups.push(grp);
    }
    grp.items.push(item);
    grp.total += item.amount;
  }
  return groups;
}

function groupByMonth(expenses: Expense[]): GroupedExpenses[] {
  const groups: GroupedExpenses[] = [];
  const map = new Map<string, GroupedExpenses>();
  for (const item of expenses) {
    const d = new Date(item.spent_at);
    const key = format(d, 'yyyy-MM');
    let grp = map.get(key);
    if (!grp) {
      grp = { key, label: format(d, 'MMMM yyyy'), total: 0, items: [] };
      map.set(key, grp);
      groups.push(grp);
    }
    grp.items.push(item);
    grp.total += item.amount;
  }
  return groups;
}

export default function History({
  viewMode,
  dayAnchor,
  monthAnchor,
  yearAnchor,
  dataVersion,
  onViewModeChange,
  onDayChange,
  onMonthChange,
  onYearChange,
  onEditExpense,
  onDataChanged,
  onOpenNavigation,
}: HistoryProps) {
  const prefersReduced = useReducedMotion();
  const [rawExpenses, setRawExpenses] = useState<Expense[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loadedKey, setLoadedKey] = useState('');
  const [error, setError] = useState('');

  // Search and category/payment filter controls
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategoryId, setFilterCategoryId] = useState<number | null>(null);
  const [paymentModeFilter, setPaymentModeFilter] = useState<PaymentMode | null>(null);

  // Selected transaction for View / Edit / Confirmed Delete modal
  const [selectedTx, setSelectedTx] = useState<Expense | null>(null);

  // Soft delete 6-second Undo snackbar
  const [undoId, setUndoId] = useState<number | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  const clearUndoTimer = useCallback(() => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearUndoTimer();
  }, [clearUndoTimer]);

  // Load categories once for filter chips
  useEffect(() => {
    let cancelled = false;
    getCategories()
      .then((list) => {
        if (!cancelled) setCategories(list);
      })
      .catch(() => {
        // Non-fatal if chips fail; expense query handles main DB errors
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const periodKey =
    viewMode === 'daily'
      ? `d:${formatDateInputValue(dayAnchor)}:${dataVersion}`
      : viewMode === 'monthly'
        ? `m:${format(monthAnchor, 'yyyy-MM')}:${dataVersion}`
        : `y:${yearAnchor}:${dataVersion}`;

  // Fetch expenses for the active Daily, Monthly, or Yearly range
  useEffect(() => {
    let cancelled = false;
    const range =
      viewMode === 'daily'
        ? getDayRange(dayAnchor)
        : viewMode === 'monthly'
          ? getMonthRange(monthAnchor)
          : getYearRange(yearAnchor);

    getExpensesInRange(range.from, range.to)
      .then((rows) => {
        if (cancelled) return;
        setRawExpenses(rows);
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
  }, [viewMode, dayAnchor, monthAnchor, yearAnchor, periodKey]);

  const loading = loadedKey === '';

  // Apply description/notes search and category filter
  const filteredExpenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rawExpenses.filter((item) => {
      if (
        filterCategoryId !== null &&
        item.category_id !== filterCategoryId &&
        item.parent_category_id !== filterCategoryId
      ) {
        return false;
      }
      if (
        paymentModeFilter !== null &&
        (item.payment_mode ?? 'UPI') !== paymentModeFilter
      ) {
        return false;
      }
      if (q) {
        const hay = `${item.note} ${item.details} ${item.category_name} ${item.parent_category_name ?? ''} ${item.payment_mode ?? 'UPI'}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rawExpenses, searchQuery, filterCategoryId, paymentModeFilter]);

  const totalSpent = useMemo(
    () => filteredExpenses.reduce((sum, tx) => sum + tx.amount, 0),
    [filteredExpenses]
  );

  // Category-wise breakdown computed dynamically from visible transactions
  const categoryBreakdown = useMemo(() => {
    const map = new Map<
      number,
      { id: number; name: string; color: string; total: number }
    >();
    for (const tx of filteredExpenses) {
      const prev = map.get(tx.category_id);
      if (prev) {
        prev.total += tx.amount;
      } else {
        map.set(tx.category_id, {
          id: tx.category_id,
          name: tx.category_name,
          color: tx.category_color,
          total: tx.amount,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [filteredExpenses]);

  const dateGroups = useMemo(
    () => (viewMode === 'monthly' ? groupByDate(filteredExpenses) : []),
    [viewMode, filteredExpenses]
  );

  const monthGroups = useMemo(
    () => (viewMode === 'yearly' ? groupByMonth(filteredExpenses) : []),
    [viewMode, filteredExpenses]
  );

  async function handleDeleteTx(expense: Expense) {
    try {
      await softDeleteExpense(expense.id);
      setSelectedTx(null);
      clearUndoTimer();
      setUndoId(expense.id);
      undoTimerRef.current = window.setTimeout(() => {
        setUndoId(null);
        undoTimerRef.current = null;
      }, 6000);
      onDataChanged();
    } catch (e) {
      setError('Could not delete transaction: ' + String(e));
    }
  }

  async function handleUndo() {
    if (undoId === null) return;
    const id = undoId;
    clearUndoTimer();
    setUndoId(null);
    try {
      await restoreExpense(id);
      onDataChanged();
    } catch (e) {
      setError('Could not restore transaction: ' + String(e));
    }
  }

  const today = new Date();
  const currentYear = today.getFullYear();
  const nextDisabled =
    viewMode === 'daily'
      ? isSameDay(dayAnchor, today)
      : viewMode === 'monthly'
        ? isCurrentMonth(monthAnchor, today)
        : yearAnchor >= currentYear;

  function renderTransactionRow(tx: Expense) {
    const accent = getCategoryAccent(tx.category_name, tx.category_color);
    const mode = tx.payment_mode ?? 'UPI';
    const metaText =
      viewMode === 'daily'
        ? `${tx.category_name} - ${mode} - ${formatTime(tx.spent_at)}`
        : `${tx.category_name} - ${mode} - ${format(new Date(tx.spent_at), 'd MMM, h:mm a')}`;

    return (
      <button
        key={tx.id}
        type="button"
        className="tx-row"
        onClick={() => setSelectedTx(tx)}
      >
        <div className="tx-left">
          <span
            className="cat-icon-badge"
            style={{ backgroundColor: `${accent}1A`, color: accent }}
          >
            <CategoryIcon name={tx.category_name} size={18} />
          </span>
          <div className="tx-text">
            <span className="tx-note">{tx.note}</span>
            <span className="tx-meta">{metaText}</span>
          </div>
        </div>
        <strong className="tx-amount">{formatRupees(tx.amount)}</strong>
      </button>
    );
  }

  return (
    <motion.div
      initial={prefersReduced ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
    >
      {/* Header with Search toggle */}
      <header className="top-header">
        <div className="top-header-left">
          <SideMenuButton onClick={onOpenNavigation} />
          <div>
            <h1 className="screen-title">History</h1>
            <p className="screen-subtitle">
              {filteredExpenses.length}{' '}
              {filteredExpenses.length === 1 ? 'transaction' : 'transactions'}
            </p>
          </div>
        </div>

        <div className="header-actions">
          <button
            type="button"
            className={showSearch || searchQuery ? 'icon-btn active' : 'icon-btn'}
            aria-label="Toggle search"
            onClick={() => setShowSearch((prev) => !prev)}
          >
            <SearchIcon size={18} />
          </button>
        </div>
      </header>

      {/* Time Filter Tabs: Daily / Monthly / Yearly */}
      <div className="segmented" role="tablist" aria-label="History time filter">
        {(['daily', 'monthly', 'yearly'] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={viewMode === m}
            className={viewMode === m ? 'seg-btn on' : 'seg-btn'}
            onClick={() => onViewModeChange(m)}
          >
            {viewMode === m && (
              <motion.span className="seg-pill" layoutId="history-mode-pill" />
            )}
            {m === 'daily' ? 'Daily' : m === 'monthly' ? 'Monthly' : 'Yearly'}
          </button>
        ))}
      </div>

      {/* Period Stepper */}
      <div className="period-stepper">
        <button
          type="button"
          className="icon-btn"
          aria-label="Previous period"
          onClick={() => {
            if (viewMode === 'daily') onDayChange(shiftDay(dayAnchor, -1));
            else if (viewMode === 'monthly') onMonthChange(shiftMonth(monthAnchor, -1));
            else onYearChange(yearAnchor - 1);
          }}
        >
          <ChevronLeftIcon size={18} />
        </button>

        <div className="period-stepper-label">
          {viewMode === 'daily' && format(dayAnchor, 'EEEE, d MMMM yyyy')}
          {viewMode === 'monthly' && format(monthAnchor, 'MMMM yyyy')}
          {viewMode === 'yearly' && String(yearAnchor)}
        </div>

        <button
          type="button"
          className="icon-btn"
          aria-label="Next period"
          disabled={nextDisabled}
          onClick={() => {
            if (viewMode === 'daily') onDayChange(shiftDay(dayAnchor, 1));
            else if (viewMode === 'monthly') onMonthChange(shiftMonth(monthAnchor, 1));
            else onYearChange(yearAnchor + 1);
          }}
        >
          <ChevronRightIcon size={18} />
        </button>
      </div>

      {/* Optional direct date jump in Daily mode */}
      {viewMode === 'daily' && (
        <div style={{ marginBottom: 12 }}>
          <input
            type="date"
            aria-label="Jump to date"
            value={formatDateInputValue(dayAnchor)}
            max={formatDateInputValue(today)}
            onChange={(e) => {
              const val = e.target.value;
              if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
                const [y, m, d] = val.split('-').map(Number);
                onDayChange(new Date(y, m - 1, d));
              }
            }}
          />
        </div>
      )}

      {/* Search bar when toggled open */}
      {(showSearch || searchQuery) && (
        <div className="search-box">
          <SearchIcon size={16} />
          <input
            type="text"
            placeholder="Search by description..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="link-btn"
              aria-label="Clear search"
              onClick={() => setSearchQuery('')}
            >
              <XIcon size={16} />
            </button>
          )}
        </div>
      )}

      {/* Category Filter Chips */}
      <div className="chips" style={{ marginBottom: 14 }} role="group" aria-label="Filter by category">
        <button
          type="button"
          className={filterCategoryId === null ? 'chip on' : 'chip'}
          onClick={() => setFilterCategoryId(null)}
        >
          All
        </button>
        {categories.map((c) => (
          <button
            key={c.id}
            type="button"
            className={filterCategoryId === c.id ? 'chip on' : 'chip'}
            onClick={() =>
              setFilterCategoryId((prev) => (prev === c.id ? null : c.id))
            }
          >
            {c.name}
          </button>
        ))}
      </div>

      {/* Payment Mode Filter Chips */}
      <div className="chips" style={{ marginBottom: 14 }} role="group" aria-label="Filter by payment mode">
        <button
          type="button"
          className={paymentModeFilter === null ? 'chip on' : 'chip'}
          onClick={() => setPaymentModeFilter(null)}
        >
          All Modes
        </button>
        {(['UPI', 'Cash', 'Card'] as PaymentMode[]).map((mode) => (
          <button
            key={mode}
            type="button"
            className={paymentModeFilter === mode ? 'chip on' : 'chip'}
            onClick={() =>
              setPaymentModeFilter((prev) => (prev === mode ? null : mode))
            }
          >
            {mode}
          </button>
        ))}
      </div>

      {error && (
        <p className="error" style={{ marginBottom: 12 }}>
          {error}
        </p>
      )}

      {/* Period Summary + Category Breakdown Card */}
      <section className="card" style={{ marginBottom: 14 }}>
        <div className="card-head">
          <span className="muted">
            {viewMode === 'daily'
              ? 'Total Spent Today'
              : viewMode === 'monthly'
                ? 'Total Monthly Expenses'
                : 'Total Yearly Expenses'}
          </span>
          <strong className="today-total">{formatRupees(totalSpent)}</strong>
        </div>

        {categoryBreakdown.length > 0 && (
          <div className="donut-legend">
            {categoryBreakdown.map((cat) => {
              const accent = getCategoryAccent(cat.name, cat.color);
              return (
                <div className="legend-row" key={cat.id}>
                  <div className="legend-left">
                    <span
                      className="legend-dot"
                      style={{ backgroundColor: accent }}
                      aria-hidden="true"
                    />
                    <span className="legend-name">{cat.name}</span>
                  </div>
                  <div className="legend-right">
                    <strong className="legend-amount">{formatRupees(cat.total)}</strong>
                    <span className="legend-pct">{calcPercent(cat.total, totalSpent)}%</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Yearly Monthly Expense Summaries */}
      {viewMode === 'yearly' && monthGroups.length > 0 && (
        <section className="card" style={{ marginBottom: 14 }}>
          <h2 className="card-title">Monthly Summaries</h2>
          <div className="donut-legend">
            {monthGroups.map((grp) => (
              <div className="legend-row" key={grp.key}>
                <span className="legend-name">
                  {grp.label} ({grp.items.length})
                </span>
                <strong className="legend-amount">{formatRupees(grp.total)}</strong>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Transactions List */}
      {loading ? (
        <section className="card">
          <div className="skeleton-line skeleton-md" />
          <div className="skeleton-line skeleton-md" />
          <div className="skeleton-line skeleton-md" />
        </section>
      ) : filteredExpenses.length === 0 ? (
        <section className="card">
          <div className="empty-state">
            <p className="muted">No matching transactions in this period.</p>
          </div>
        </section>
      ) : viewMode === 'daily' ? (
        <section className="card">
          <div className="tx-list">{filteredExpenses.map(renderTransactionRow)}</div>
        </section>
      ) : viewMode === 'monthly' ? (
        <section className="card">
          {dateGroups.map((grp) => (
            <div className="group-block" key={grp.key}>
              <div className="group-header">
                <span>{grp.label}</span>
                <span>{formatRupees(grp.total)}</span>
              </div>
              <div className="tx-list">{grp.items.map(renderTransactionRow)}</div>
            </div>
          ))}
        </section>
      ) : (
        <section className="card">
          {monthGroups.map((grp) => (
            <div className="group-block" key={grp.key}>
              <div className="group-header">
                <span>{grp.label}</span>
                <span>{formatRupees(grp.total)}</span>
              </div>
              <div className="tx-list">{grp.items.map(renderTransactionRow)}</div>
            </div>
          ))}
        </section>
      )}

      {/* Transaction Detail / Edit / Confirmed Delete Sheet */}
      <TransactionModal
        expense={selectedTx}
        onClose={() => setSelectedTx(null)}
        onEdit={(tx) => {
          setSelectedTx(null);
          onEditExpense(tx);
        }}
        onConfirmDelete={handleDeleteTx}
      />

      {/* Undo Snackbar */}
      <AnimatePresence>
        {undoId !== null && (
          <motion.div
            key="history-undo"
            className="snackbar"
            role="status"
            aria-live="polite"
            initial={prefersReduced ? false : { opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: 20 }}
            transition={{ duration: 0.2 }}
          >
            <span>Transaction deleted</span>
            <button type="button" className="snackbar-undo" onClick={handleUndo}>
              Undo
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
