// src/screens/Home.tsx
import { format } from 'date-fns';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DonutChart } from '../components/Charts';
import {
  CategoryIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  MoonIcon,
  SettingsIcon,
  ShoppingBagIcon,
  SunIcon,
  UtensilsIcon,
  WalletIcon,
  XIcon,
} from '../components/Icons';
import { SideMenuButton } from '../components/SideDrawer';
import SettingsSheet from '../components/SettingsSheet';
import TransactionModal from '../components/TransactionModal';
import {
  type CategorySpend,
  type Expense,
  type ShoppingSummary,
  type TiffinLogRow,
  type TiffinMonthSummary,
  type TiffinType,
  addExtraTiffin,
  getBudgetsForMonth,
  getExpensesInRange,
  getShoppingSummary,
  getTiffinLogsForDate,
  getTiffinLogsForMonth,
  getTiffinRates,
  restoreExpense,
  setTiffinSlot,
  softDeleteExpense,
  spendByCategory,
  summarizeTiffinLogs,
  summaryForRange,
  upsertBudget,
} from '../db/queries';
import {
  formatDateInputValue,
  formatMonthKey,
  formatRupees,
  getCategoryAccent,
  getDayRange,
  getMonthRange,
  isCurrentMonth,
  shiftMonth,
} from '../db/ranges';

interface HomeProps {
  username: string;
  monthAnchor: Date;
  dataVersion: number;
  onMonthChange: (nextAnchor: Date) => void;
  onDataChanged: () => void;
  onAddExpense: () => void;
  onEditExpense: (expense: Expense) => void;
  onViewAllToday: () => void;
  onOpenBudgets: () => void;
  onOpenShoppingList: () => void;
  onQuickAddShoppingItem: () => void;
  onOpenTiffinTracker: () => void;
  onLogout: () => void;
  onOpenNavigation: () => void;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function Home({
  username,
  monthAnchor,
  dataVersion,
  onMonthChange,
  onDataChanged,
  onAddExpense,
  onEditExpense,
  onViewAllToday,
  onOpenBudgets,
  onOpenShoppingList,
  onQuickAddShoppingItem,
  onOpenTiffinTracker,
  onLogout,
  onOpenNavigation,
}: HomeProps) {
  const prefersReduced = useReducedMotion();
  const monthKey = formatMonthKey(monthAnchor);
  const requestKey = `${monthKey}:${dataVersion}`;

  const [monthSpent, setMonthSpent] = useState(0);
  const [monthlyBudget, setMonthlyBudget] = useState<number | null>(null);
  const [categorySpend, setCategorySpend] = useState<CategorySpend[]>([]);
  const [todayExpenses, setTodayExpenses] = useState<Expense[]>([]);
  const [todayTotal, setTodayTotal] = useState(0);
  const [shoppingSummary, setShoppingSummary] = useState<ShoppingSummary>({
    total: 0,
    pending: 0,
    purchased: 0,
  });
  const [todayTiffinLogs, setTodayTiffinLogs] = useState<TiffinLogRow[]>([]);
  const [monthTiffinSummary, setMonthTiffinSummary] = useState<TiffinMonthSummary>(() =>
    summarizeTiffinLogs([])
  );
  const [tiffinBusy, setTiffinBusy] = useState(false);
  const [loadedKey, setLoadedKey] = useState('');
  const [error, setError] = useState('');

  // Modal & sheet state
  const [selectedTx, setSelectedTx] = useState<Expense | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showBudgetSheet, setShowBudgetSheet] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState('');
  const [budgetError, setBudgetError] = useState('');
  const [savingBudget, setSavingBudget] = useState(false);

  // Undo snackbar after deleting a transaction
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

  // Load month summary, month budget, category breakdown, and today's expenses
  useEffect(() => {
    let cancelled = false;
    const today = new Date();
    const todayKey = formatDateInputValue(today);
    const { from: mFrom, to: mTo } = getMonthRange(monthAnchor);
    const { from: dFrom, to: dTo } = getDayRange(today);

    Promise.all([
      summaryForRange(mFrom, mTo),
      getBudgetsForMonth(monthKey),
      spendByCategory(mFrom, mTo),
      getExpensesInRange(dFrom, dTo),
      summaryForRange(dFrom, dTo),
      getShoppingSummary(),
      getTiffinLogsForDate(todayKey),
      getTiffinLogsForMonth(monthKey),
    ])
      .then(
        ([
          mSummary,
          budgets,
          catRows,
          tRows,
          tSummary,
          shopSum,
          todayTiffin,
          monthTiffin,
        ]) => {
          if (cancelled) return;
          const overall = budgets.find((b) => b.category_id === 0);
          setMonthSpent(mSummary.totalSpent);
          setMonthlyBudget(overall ? overall.amount : null);
          setCategorySpend(catRows);
          setTodayExpenses(tRows);
          setTodayTotal(tSummary.totalSpent);
          setShoppingSummary(shopSum);
          setTodayTiffinLogs(todayTiffin);
          setMonthTiffinSummary(summarizeTiffinLogs(monthTiffin));
          setError('');
          setLoadedKey(requestKey);
        }
      )
      .catch((e) => {
        if (cancelled) return;
        setError('Could not load dashboard: ' + String(e));
        setLoadedKey(requestKey);
      });

    return () => {
      cancelled = true;
    };
  }, [monthAnchor, monthKey, requestKey]);

  const loading = loadedKey === '';

  function openBudgetEditor() {
    setBudgetDraft(monthlyBudget !== null ? String(monthlyBudget / 100) : '');
    setBudgetError('');
    setShowBudgetSheet(true);
  }

  async function handleSaveBudget() {
    const rupees = parseFloat(budgetDraft);
    if (!Number.isFinite(rupees) || rupees <= 0) {
      setBudgetError('Enter a budget greater than zero');
      return;
    }

    setSavingBudget(true);
    try {
      await upsertBudget(monthKey, 0, Math.round(rupees * 100));
      setShowBudgetSheet(false);
      setBudgetError('');
      onDataChanged();
    } catch (e) {
      setBudgetError('Could not save budget: ' + String(e));
    } finally {
      setSavingBudget(false);
    }
  }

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

  async function handleTodayTiffinSlot(
    slot: 'morning' | 'evening',
    nextType: TiffinType | null
  ) {
    if (tiffinBusy) return;
    const rates = getTiffinRates();
    const todayKey = formatDateInputValue(new Date());
    const price =
      nextType === 'half'
        ? rates.halfPaise
        : nextType === 'full'
          ? rates.fullPaise
          : 0;
    setTiffinBusy(true);
    try {
      await setTiffinSlot(todayKey, slot, nextType, price);
      onDataChanged();
    } catch (e) {
      setError('Could not update tiffin: ' + String(e));
    } finally {
      setTiffinBusy(false);
    }
  }

  async function handleTodayExtraTiffin(type: TiffinType) {
    if (tiffinBusy) return;
    const rates = getTiffinRates();
    const todayKey = formatDateInputValue(new Date());
    const price = type === 'half' ? rates.halfPaise : rates.fullPaise;
    setTiffinBusy(true);
    try {
      await addExtraTiffin(todayKey, type, price);
      onDataChanged();
    } catch (e) {
      setError('Could not add extra tiffin: ' + String(e));
    } finally {
      setTiffinBusy(false);
    }
  }

  const today = new Date();
  const tiffinRates = getTiffinRates();
  const todayMorning = todayTiffinLogs.find((r) => r.slot === 'morning') ?? null;
  const todayEvening = todayTiffinLogs.find((r) => r.slot === 'evening') ?? null;
  const todayExtraCount = todayTiffinLogs.filter((r) => r.slot === 'extra').length;
  const todayTiffinTotal = todayTiffinLogs.reduce((sum, r) => sum + r.price_paise, 0);
  const monthLabel = format(monthAnchor, 'MMMM yyyy');
  const nextMonthDisabled = isCurrentMonth(monthAnchor);
  const hasBudget = monthlyBudget !== null && monthlyBudget > 0;
  const remaining = hasBudget ? monthlyBudget - monthSpent : 0;
  const usagePct = hasBudget ? Math.round((monthSpent / monthlyBudget) * 100) : 0;
  const progressWidth = hasBudget ? Math.min(100, Math.max(0, usagePct)) : 0;
  const budgetStateClass =
    usagePct > 100 ? 'over' : usagePct >= 80 ? 'warn' : '';

  return (
    <motion.div
      initial={prefersReduced ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
    >
      {/* Compact Header */}
      <header className="top-header">
        <div className="top-header-left">
          <SideMenuButton onClick={onOpenNavigation} />
          <span className="brand-mark" aria-hidden="true">
            <WalletIcon size={18} />
          </span>
          <div>
            <h1 className="screen-title">Expense Tracker</h1>
            <p className="screen-subtitle">{monthLabel}</p>
          </div>
        </div>

        <div className="header-actions">
          <button
            type="button"
            className="icon-btn"
            aria-label="Previous month"
            onClick={() => onMonthChange(shiftMonth(monthAnchor, -1))}
          >
            <ChevronLeftIcon size={18} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Next month"
            disabled={nextMonthDisabled}
            onClick={() => onMonthChange(shiftMonth(monthAnchor, 1))}
          >
            <ChevronRightIcon size={18} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Settings and backup"
            onClick={() => setShowSettings(true)}
          >
            <SettingsIcon size={18} />
          </button>
        </div>
      </header>

      {error && (
        <p className="error" style={{ marginBottom: 12 }}>
          {error}
        </p>
      )}

      {loading ? (
        <div className="home-grid">
          <div className="card">
            <div className="skeleton-line skeleton-sm" />
            <div className="skeleton-line skeleton-lg" />
            <div className="skeleton-line skeleton-md" />
          </div>
          <div className="card">
            <div className="skeleton-line skeleton-sm" />
            <div className="skeleton-line skeleton-md" />
            <div className="skeleton-line skeleton-md" />
          </div>
        </div>
      ) : (
        <div className="home-grid">
          {/* Monthly Budget Card */}
          <section className="budget-card" aria-label="Monthly budget summary">
            <div className="budget-card-head">
              <div>
                <p className="budget-eyebrow">
                  {hasBudget ? 'Monthly Budget' : `Spent in ${monthLabel}`}
                </p>
                <p className="budget-main-amount">
                  {hasBudget ? formatRupees(monthlyBudget) : formatRupees(monthSpent)}
                </p>
              </div>
              <button
                type="button"
                className="budget-edit-btn"
                onClick={openBudgetEditor}
              >
                {hasBudget ? 'Edit Budget' : 'Set Budget'}
              </button>
            </div>

            {hasBudget ? (
              <>
                <div className="budget-stats-row">
                  <div className="budget-stat">
                    <span className="budget-stat-label">Spent</span>
                    <span className="budget-stat-value">{formatRupees(monthSpent)}</span>
                  </div>
                  <div className="budget-stat">
                    <span className="budget-stat-label">Remaining</span>
                    <span className="budget-stat-value">{formatRupees(remaining)}</span>
                  </div>
                  <div className="budget-stat">
                    <span className="budget-stat-label">Used</span>
                    <span className="budget-stat-value">{usagePct}%</span>
                  </div>
                </div>

                <div className="budget-progress-track" aria-hidden="true">
                  <motion.div
                    className={`budget-progress-fill ${budgetStateClass}`}
                    initial={prefersReduced ? false : { scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 0.3 }}
                    style={{ width: `${progressWidth}%` }}
                  />
                </div>

                {usagePct > 100 && (
                  <span className="budget-warning-pill">
                    Over budget by {formatRupees(monthSpent - monthlyBudget)}
                  </span>
                )}
                {usagePct >= 80 && usagePct <= 100 && (
                  <span className="budget-warning-pill">
                    Approaching monthly limit ({usagePct}% used)
                  </span>
                )}
              </>
            ) : (
              <p className="budget-eyebrow">
                Set a monthly budget to track remaining balance and daily pace.
              </p>
            )}
          </section>

          {/* Monthly Spending Overview ("Where It Went This Month") */}
          <section className="card">
            <div className="card-head">
              <h2 className="card-title">Where It Went This Month</h2>
              <button type="button" className="link-btn" onClick={onOpenBudgets}>
                Budgets
              </button>
            </div>

            {categorySpend.length === 0 ? (
              <div className="empty-state">
                <p className="muted">No spending recorded in {monthLabel}.</p>
              </div>
            ) : (
              <DonutChart
                items={categorySpend}
                totalSpent={monthSpent}
                centerLabel="Spent"
              />
            )}
          </section>

          {/* Today's Expenses Section */}
          <section className="card home-col-full">
            <div className="card-head">
              <div>
                <h2 className="card-title">
                  Today - {format(today, 'd MMMM yyyy')}
                </h2>
                <p className="muted">
                  {todayExpenses.length}{' '}
                  {todayExpenses.length === 1 ? 'transaction' : 'transactions'}
                </p>
              </div>
              <button type="button" className="link-btn" onClick={onViewAllToday}>
                View All Today
              </button>
            </div>

            <div className="today-strip">
              <span className="muted">Total Spent Today</span>
              <strong className="today-total">{formatRupees(todayTotal)}</strong>
            </div>

            {todayExpenses.length === 0 ? (
              <div className="empty-state">
                <p className="muted">No expenses recorded today yet.</p>
                <button type="button" className="pill-action" onClick={onAddExpense}>
                  Add Expense
                </button>
              </div>
            ) : (
              <div className="tx-list">
                {todayExpenses.map((tx) => {
                  const accent = getCategoryAccent(tx.category_name, tx.category_color);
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
                          <span className="tx-meta">
                            {tx.category_name} - {formatTime(tx.spent_at)}
                          </span>
                        </div>
                      </div>
                      <strong className="tx-amount">{formatRupees(tx.amount)}</strong>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Today's Tiffin Quick-Check Card */}
          <section className="card home-col-full" aria-label="Daily Tiffin Tracker">
            <div className="card-head">
              <div className="tx-left">
                <span
                  className="cat-icon-badge"
                  style={{ backgroundColor: '#FEF3C7', color: '#D97706' }}
                >
                  <UtensilsIcon size={18} />
                </span>
                <div>
                  <h2 className="card-title">Today&apos;s Tiffin</h2>
                  <p className="muted">
                    {monthLabel}: {monthTiffinSummary.totalCount}{' '}
                    {monthTiffinSummary.totalCount === 1 ? 'tiffin' : 'tiffins'} (
                    {formatRupees(monthTiffinSummary.totalPaise)})
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="pill-action"
                onClick={onOpenTiffinTracker}
              >
                View Monthly
              </button>
            </div>

            <div className="tiffin-home-grid">
              <div className="tiffin-slot-row">
                <div className="tiffin-slot-label">
                  <span className="tiffin-slot-badge morning">
                    <SunIcon size={15} />
                  </span>
                  <span>Morning</span>
                </div>
                <div className="tiffin-choice-group" role="group" aria-label="Today morning tiffin">
                  <button
                    type="button"
                    className={!todayMorning ? 'tiffin-choice on-skip' : 'tiffin-choice'}
                    disabled={tiffinBusy}
                    onClick={() => handleTodayTiffinSlot('morning', null)}
                  >
                    Skip
                  </button>
                  <button
                    type="button"
                    className={
                      todayMorning?.tiffin_type === 'half'
                        ? 'tiffin-choice on'
                        : 'tiffin-choice'
                    }
                    disabled={tiffinBusy}
                    onClick={() =>
                      handleTodayTiffinSlot(
                        'morning',
                        todayMorning?.tiffin_type === 'half' ? null : 'half'
                      )
                    }
                  >
                    Half {formatRupees(tiffinRates.halfPaise)}
                  </button>
                  <button
                    type="button"
                    className={
                      todayMorning?.tiffin_type === 'full'
                        ? 'tiffin-choice on'
                        : 'tiffin-choice'
                    }
                    disabled={tiffinBusy}
                    onClick={() =>
                      handleTodayTiffinSlot(
                        'morning',
                        todayMorning?.tiffin_type === 'full' ? null : 'full'
                      )
                    }
                  >
                    Full {formatRupees(tiffinRates.fullPaise)}
                  </button>
                </div>
              </div>

              <div className="tiffin-slot-row">
                <div className="tiffin-slot-label">
                  <span className="tiffin-slot-badge evening">
                    <MoonIcon size={15} />
                  </span>
                  <span>Evening</span>
                </div>
                <div className="tiffin-choice-group" role="group" aria-label="Today evening tiffin">
                  <button
                    type="button"
                    className={!todayEvening ? 'tiffin-choice on-skip' : 'tiffin-choice'}
                    disabled={tiffinBusy}
                    onClick={() => handleTodayTiffinSlot('evening', null)}
                  >
                    Skip
                  </button>
                  <button
                    type="button"
                    className={
                      todayEvening?.tiffin_type === 'half'
                        ? 'tiffin-choice on'
                        : 'tiffin-choice'
                    }
                    disabled={tiffinBusy}
                    onClick={() =>
                      handleTodayTiffinSlot(
                        'evening',
                        todayEvening?.tiffin_type === 'half' ? null : 'half'
                      )
                    }
                  >
                    Half {formatRupees(tiffinRates.halfPaise)}
                  </button>
                  <button
                    type="button"
                    className={
                      todayEvening?.tiffin_type === 'full'
                        ? 'tiffin-choice on'
                        : 'tiffin-choice'
                    }
                    disabled={tiffinBusy}
                    onClick={() =>
                      handleTodayTiffinSlot(
                        'evening',
                        todayEvening?.tiffin_type === 'full' ? null : 'full'
                      )
                    }
                  >
                    Full {formatRupees(tiffinRates.fullPaise)}
                  </button>
                </div>
              </div>
            </div>

            <div className="tiffin-home-footer">
              <span className="muted">
                Today: <strong>{formatRupees(todayTiffinTotal)}</strong>
                {todayExtraCount > 0 ? ` (${todayExtraCount} extra)` : ''}
              </span>
              <div className="tiffin-extra-btns">
                <button
                  type="button"
                  className="link-btn"
                  disabled={tiffinBusy}
                  onClick={() => handleTodayExtraTiffin('half')}
                >
                  + Extra Half
                </button>
                <button
                  type="button"
                  className="link-btn"
                  disabled={tiffinBusy}
                  onClick={() => handleTodayExtraTiffin('full')}
                >
                  + Extra Full
                </button>
              </div>
            </div>
          </section>

          {/* Compact Shopping List Integration Card */}
          <section className="card home-col-full" aria-label="My Shopping List summary">
            <div className="card-head">
              <div className="tx-left">
                <span
                  className="cat-icon-badge"
                  style={{ backgroundColor: 'var(--purple-light)', color: 'var(--purple)' }}
                >
                  <ShoppingBagIcon size={18} />
                </span>
                <div>
                  <h2 className="card-title">My Shopping List</h2>
                  <p className="muted">
                    {shoppingSummary.pending}{' '}
                    {shoppingSummary.pending === 1 ? 'Item' : 'Items'} Pending -{' '}
                    {shoppingSummary.purchased}{' '}
                    {shoppingSummary.purchased === 1 ? 'Item' : 'Items'} Purchased
                  </p>
                </div>
              </div>

              <div className="header-actions">
                <button
                  type="button"
                  className="link-btn"
                  onClick={onQuickAddShoppingItem}
                >
                  + Add Item
                </button>
                <button
                  type="button"
                  className="pill-action"
                  onClick={onOpenShoppingList}
                >
                  View List
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Quick Monthly Budget Editor Sheet */}
      {showBudgetSheet && (
        <div
          className="sheet-backdrop"
          onClick={() => !savingBudget && setShowBudgetSheet(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Set monthly budget"
        >
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-top">
              <div>
                <h2>Monthly Budget</h2>
                <p className="muted">{monthLabel}</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close"
                onClick={() => setShowBudgetSheet(false)}
                disabled={savingBudget}
              >
                <XIcon size={18} />
              </button>
            </div>

            <label className="field">
              Overall Budget (rupees)
              <div className="amount-input-wrap">
                <span className="amount-prefix">&#8377;</span>
                <input
                  type="number"
                  inputMode="decimal"
                  className="amount-input"
                  placeholder="20000"
                  value={budgetDraft}
                  onChange={(e) => setBudgetDraft(e.target.value)}
                />
              </div>
            </label>

            {budgetError && <p className="error">{budgetError}</p>}

            <div className="sheet-actions">
              <button
                type="button"
                className="primary"
                onClick={handleSaveBudget}
                disabled={savingBudget}
              >
                {savingBudget ? 'Saving...' : 'Save Budget'}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setShowBudgetSheet(false);
                  onOpenBudgets();
                }}
                disabled={savingBudget}
              >
                Manage Category Budgets
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Transaction Detail / Edit / Confirm Delete Modal */}
      <TransactionModal
        expense={selectedTx}
        onClose={() => setSelectedTx(null)}
        onEdit={(tx) => {
          setSelectedTx(null);
          onEditExpense(tx);
        }}
        onConfirmDelete={handleDeleteTx}
      />

      {/* Settings & Backup Sheet */}
      <SettingsSheet
        open={showSettings}
        username={username}
        onClose={() => setShowSettings(false)}
        onDataChanged={onDataChanged}
        onOpenBudgets={onOpenBudgets}
        onOpenShoppingList={onOpenShoppingList}
        onOpenTiffin={onOpenTiffinTracker}
        onLogout={onLogout}
      />

      {/* Undo Snackbar */}
      <AnimatePresence>
        {undoId !== null && (
          <motion.div
            key="home-undo"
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
