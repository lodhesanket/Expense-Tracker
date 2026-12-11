// src/screens/Reports.tsx
import { format } from 'date-fns';
import { motion, useReducedMotion } from 'framer-motion';
import { useEffect, useMemo, useState } from 'react';
import {
  DailyBarChart,
  DonutChart,
  MonthlyTrendChart,
} from '../components/Charts';
import {
  CategoryIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  XIcon,
} from '../components/Icons';
import { SideMenuButton } from '../components/SideDrawer';
import {
  type BudgetRow,
  type Category,
  type CategorySpend,
  type DailySpendPoint,
  type MonthlySpendPoint,
  copyBudgetsToMonth,
  deleteBudget,
  getBudgetsForMonth,
  getCategories,
  getDailySpendingForMonth,
  getIncomeForMonth,
  getMonthlyBreakdownForYear,
  getMonthlyTrend,
  getPreviousBudgetsMonth,
  incomeForRange,
  spendByCategory,
  summaryForRange,
  upsertBudget,
  upsertIncome,
} from '../db/queries';
import {
  formatMonthKey,
  formatRupees,
  getCategoryAccent,
  getMonthRange,
  getYearRange,
  isCurrentMonth,
  parseMonthKey,
  shiftMonth,
} from '../db/ranges';

export type ReportsSubTab = 'monthly' | 'yearly' | 'budgets';

interface ReportsProps {
  subTab: ReportsSubTab;
  monthAnchor: Date;
  yearAnchor: number;
  dataVersion: number;
  onSubTabChange: (tab: ReportsSubTab) => void;
  onMonthChange: (next: Date) => void;
  onYearChange: (next: number) => void;
  onDataChanged: () => void;
  onOpenNavigation: () => void;
}

export default function Reports({
  subTab,
  monthAnchor,
  yearAnchor,
  dataVersion,
  onSubTabChange,
  onMonthChange,
  onYearChange,
  onDataChanged,
  onOpenNavigation,
}: ReportsProps) {
  const prefersReduced = useReducedMotion();
  const monthKey = formatMonthKey(monthAnchor);
  const currentYear = new Date().getFullYear();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Monthly Report & Budgets state
  const [monthIncome, setMonthIncome] = useState(0);
  const [monthSpent, setMonthSpent] = useState(0);
  const [monthCategories, setMonthCategories] = useState<CategorySpend[]>([]);
  const [dailyPoints, setDailyPoints] = useState<DailySpendPoint[]>([]);
  const [trendPoints, setTrendPoints] = useState<MonthlySpendPoint[]>([]);
  const [allCategories, setAllCategories] = useState<Category[]>([]);
  const [budgets, setBudgets] = useState<BudgetRow[]>([]);
  const [prevBudgetMonth, setPrevBudgetMonth] = useState<string | null>(null);

  // Yearly Summary state
  const [yearPoints, setYearPoints] = useState<MonthlySpendPoint[]>([]);
  const [yearCategories, setYearCategories] = useState<CategorySpend[]>([]);

  // Modal editors (budget & monthly income)
  const [editingBudgetTarget, setEditingBudgetTarget] = useState<{
    categoryId: number;
    label: string;
    existing: number | null;
  } | null>(null);
  const [budgetInput, setBudgetInput] = useState('');
  const [budgetError, setBudgetError] = useState('');
  const [savingBudget, setSavingBudget] = useState(false);

  const [showIncomeModal, setShowIncomeModal] = useState(false);
  const [incomeInput, setIncomeInput] = useState('');
  const [incomeError, setIncomeError] = useState('');
  const [savingIncome, setSavingIncome] = useState(false);

  // Load Monthly Report + Budget data
  useEffect(() => {
    if (subTab === 'yearly') return;
    let cancelled = false;
    const { from, to } = getMonthRange(monthAnchor);

    Promise.all([
      incomeForRange([monthKey]),
      summaryForRange(from, to),
      spendByCategory(from, to),
      getDailySpendingForMonth(monthAnchor),
      getMonthlyTrend(monthAnchor, 6),
      getCategories(),
      getBudgetsForMonth(monthKey),
      getPreviousBudgetsMonth(monthKey),
    ])
      .then(
        ([
          inc,
          summary,
          catSpend,
          daily,
          trend,
          cats,
          monthBudgets,
          prevMonth,
        ]) => {
          if (cancelled) return;
          setMonthIncome(inc);
          setMonthSpent(summary.totalSpent);
          setMonthCategories(catSpend);
          setDailyPoints(daily);
          setTrendPoints(trend);
          setAllCategories(cats);
          setBudgets(monthBudgets);
          setPrevBudgetMonth(prevMonth);
          setError('');
          setLoading(false);
        }
      )
      .catch((e) => {
        if (cancelled) return;
        setError('Could not load report: ' + String(e));
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [subTab, monthAnchor, monthKey, dataVersion]);

  // Load Yearly Summary data
  useEffect(() => {
    if (subTab !== 'yearly') return;
    let cancelled = false;
    const { from, to } = getYearRange(yearAnchor);

    Promise.all([
      getMonthlyBreakdownForYear(yearAnchor),
      spendByCategory(from, to),
    ])
      .then(([points, catSpend]) => {
        if (cancelled) return;
        setYearPoints(points);
        setYearCategories(catSpend);
        setError('');
        setLoading(false);
      })
      .catch((e) => {
        if (cancelled) return;
        setError('Could not load yearly summary: ' + String(e));
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [subTab, yearAnchor, dataVersion]);

  // Derived Monthly Budget metrics
  const overallBudgetRow = budgets.find((b) => b.category_id === 0) ?? null;
  const overallBudget = overallBudgetRow ? overallBudgetRow.amount : 0;
  const hasOverallBudget = overallBudgetRow !== null && overallBudget > 0;
  const remainingBudget = hasOverallBudget ? overallBudget - monthSpent : 0;
  const budgetUsagePct = hasOverallBudget
    ? Math.round((monthSpent / overallBudget) * 100)
    : 0;
  const monthSavings = monthIncome - monthSpent;

  // Derived Yearly Summary metrics (counting only months with data in monthly average)
  const yearlyMetrics = useMemo(() => {
    const totalIncome = yearPoints.reduce((s, p) => s + p.income, 0);
    const totalExpenses = yearPoints.reduce((s, p) => s + p.expenses, 0);
    const totalSavings = totalIncome - totalExpenses;
    const activeMonths = yearPoints.filter((p) => p.expenses > 0);
    const monthlyAverage =
      activeMonths.length > 0 ? Math.round(totalExpenses / activeMonths.length) : 0;

    let highest: MonthlySpendPoint | null = null;
    let lowest: MonthlySpendPoint | null = null;
    for (const m of activeMonths) {
      if (!highest || m.expenses > highest.expenses) highest = m;
      if (!lowest || m.expenses < lowest.expenses) lowest = m;
    }

    return {
      totalIncome,
      totalExpenses,
      totalSavings,
      activeMonthCount: activeMonths.length,
      monthlyAverage,
      highest,
      lowest,
    };
  }, [yearPoints]);

  function openBudgetEditor(categoryId: number, label: string, existing: number | null) {
    setEditingBudgetTarget({ categoryId, label, existing });
    setBudgetInput(existing !== null ? String(existing / 100) : '');
    setBudgetError('');
  }

  async function handleSaveBudget() {
    if (!editingBudgetTarget) return;
    const rupees = parseFloat(budgetInput);
    if (!Number.isFinite(rupees) || rupees <= 0) {
      setBudgetError('Enter a budget greater than zero');
      return;
    }

    setSavingBudget(true);
    try {
      await upsertBudget(
        monthKey,
        editingBudgetTarget.categoryId,
        Math.round(rupees * 100)
      );
      setEditingBudgetTarget(null);
      onDataChanged();
    } catch (e) {
      setBudgetError('Could not save budget: ' + String(e));
    } finally {
      setSavingBudget(false);
    }
  }

  async function handleClearBudget() {
    if (!editingBudgetTarget) return;
    setSavingBudget(true);
    try {
      await deleteBudget(monthKey, editingBudgetTarget.categoryId);
      setEditingBudgetTarget(null);
      onDataChanged();
    } catch (e) {
      setBudgetError('Could not remove budget: ' + String(e));
    } finally {
      setSavingBudget(false);
    }
  }

  async function handleCopyPreviousBudgets() {
    if (!prevBudgetMonth) return;
    setLoading(true);
    try {
      await copyBudgetsToMonth(prevBudgetMonth, monthKey);
      onDataChanged();
    } catch (e) {
      setError('Could not copy budgets: ' + String(e));
      setLoading(false);
    }
  }

  async function openIncomeEditor() {
    setIncomeError('');
    try {
      const existing = await getIncomeForMonth(monthKey);
      setIncomeInput(existing !== null ? String(existing / 100) : '');
    } catch {
      setIncomeInput('');
    }
    setShowIncomeModal(true);
  }

  async function handleSaveIncome() {
    const rupees = parseFloat(incomeInput);
    if (!Number.isFinite(rupees) || rupees < 0) {
      setIncomeError('Enter an amount of zero or more');
      return;
    }
    setSavingIncome(true);
    try {
      await upsertIncome(monthKey, Math.round(rupees * 100));
      setShowIncomeModal(false);
      onDataChanged();
    } catch (e) {
      setIncomeError('Could not save income: ' + String(e));
    } finally {
      setSavingIncome(false);
    }
  }

  const monthLabel = format(monthAnchor, 'MMMM yyyy');
  const nextMonthDisabled = isCurrentMonth(monthAnchor);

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
            <h1 className="screen-title">Reports</h1>
            <p className="screen-subtitle">
              {subTab === 'yearly'
                ? `${yearAnchor} financial summary`
                : `${monthLabel} insights`}
            </p>
          </div>
        </div>
      </header>

      {/* Sub-navigation: Monthly Report / Yearly Summary / Budgets */}
      <div className="segmented" role="tablist" aria-label="Reports view">
        {(['monthly', 'yearly', 'budgets'] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={subTab === t}
            className={subTab === t ? 'seg-btn on' : 'seg-btn'}
            onClick={() => onSubTabChange(t)}
          >
            {subTab === t && (
              <motion.span className="seg-pill" layoutId="reports-subtab-pill" />
            )}
            {t === 'monthly' ? 'Monthly' : t === 'yearly' ? 'Yearly' : 'Budgets'}
          </button>
        ))}
      </div>

      {/* Period Stepper */}
      <div className="period-stepper">
        <button
          type="button"
          className="icon-btn"
          aria-label={subTab === 'yearly' ? 'Previous year' : 'Previous month'}
          onClick={() => {
            if (subTab === 'yearly') onYearChange(yearAnchor - 1);
            else onMonthChange(shiftMonth(monthAnchor, -1));
          }}
        >
          <ChevronLeftIcon size={18} />
        </button>

        <div className="period-stepper-label">
          {subTab === 'yearly' ? String(yearAnchor) : monthLabel}
        </div>

        <button
          type="button"
          className="icon-btn"
          aria-label={subTab === 'yearly' ? 'Next year' : 'Next month'}
          disabled={
            subTab === 'yearly' ? yearAnchor >= currentYear : nextMonthDisabled
          }
          onClick={() => {
            if (subTab === 'yearly') onYearChange(yearAnchor + 1);
            else onMonthChange(shiftMonth(monthAnchor, 1));
          }}
        >
          <ChevronRightIcon size={18} />
        </button>
      </div>

      {error && (
        <p className="error" style={{ marginBottom: 12 }}>
          {error}
        </p>
      )}

      {/* MONTHLY REPORT */}
      {subTab === 'monthly' && (
        <div className="reports-grid">
          <section className="card reports-col-full">
            <div className="card-head">
              <h2 className="card-title">Monthly Report</h2>
              <button type="button" className="link-btn" onClick={openIncomeEditor}>
                Set Income
              </button>
            </div>

            <div className="metrics-grid cols-3">
              <div className="metric-box">
                <span className="metric-label">Total Income</span>
                <strong className="metric-value text-success">
                  {formatRupees(monthIncome)}
                </strong>
              </div>
              <div className="metric-box">
                <span className="metric-label">Total Expenses</span>
                <strong className="metric-value text-expense">
                  {formatRupees(monthSpent)}
                </strong>
              </div>
              <div className="metric-box">
                <span className="metric-label">Savings</span>
                <strong className="metric-value">{formatRupees(monthSavings)}</strong>
              </div>
              <div className="metric-box">
                <span className="metric-label">Monthly Budget</span>
                <strong className="metric-value">
                  {hasOverallBudget ? formatRupees(overallBudget) : 'Not set'}
                </strong>
              </div>
              <div className="metric-box">
                <span className="metric-label">Remaining Budget</span>
                <strong className="metric-value">
                  {hasOverallBudget ? formatRupees(remainingBudget) : '-'}
                </strong>
              </div>
              <div className="metric-box">
                <span className="metric-label">Budget Usage</span>
                <strong className="metric-value">
                  {hasOverallBudget ? `${budgetUsagePct}%` : '-'}
                </strong>
              </div>
            </div>
          </section>

          <section className="card">
            <h2 className="card-title">Category Breakdown</h2>
            {monthCategories.length === 0 ? (
              <div className="empty-state">
                <p className="muted">No expenses in {monthLabel}.</p>
              </div>
            ) : (
              <DonutChart
                items={monthCategories}
                totalSpent={monthSpent}
                centerLabel="Spent"
              />
            )}
          </section>

          <section className="card">
            <h2 className="card-title">Daily Spending</h2>
            {monthSpent === 0 ? (
              <div className="empty-state">
                <p className="muted">No daily spending to chart this month.</p>
              </div>
            ) : (
              <DailyBarChart points={dailyPoints} />
            )}
          </section>

          <section className="card reports-col-full">
            <h2 className="card-title">6-Month Spending Trend</h2>
            <MonthlyTrendChart points={trendPoints} />
          </section>
        </div>
      )}

      {/* YEARLY SUMMARY */}
      {subTab === 'yearly' && (
        <div className="reports-grid">
          <section className="card reports-col-full">
            <h2 className="card-title">Yearly Financial Metrics ({yearAnchor})</h2>

            <div className="metrics-grid cols-3">
              <div className="metric-box">
                <span className="metric-label">Total Income</span>
                <strong className="metric-value text-success">
                  {formatRupees(yearlyMetrics.totalIncome)}
                </strong>
              </div>
              <div className="metric-box">
                <span className="metric-label">Total Expenses</span>
                <strong className="metric-value text-expense">
                  {formatRupees(yearlyMetrics.totalExpenses)}
                </strong>
              </div>
              <div className="metric-box">
                <span className="metric-label">Total Savings</span>
                <strong className="metric-value">
                  {formatRupees(yearlyMetrics.totalSavings)}
                </strong>
              </div>
              <div className="metric-box">
                <span className="metric-label">
                  Monthly Average ({yearlyMetrics.activeMonthCount}{' '}
                  {yearlyMetrics.activeMonthCount === 1 ? 'mo' : 'mos'})
                </span>
                <strong className="metric-value">
                  {formatRupees(yearlyMetrics.monthlyAverage)}
                </strong>
              </div>
              <div className="metric-box">
                <span className="metric-label">Highest Month</span>
                <strong className="metric-value">
                  {yearlyMetrics.highest
                    ? `${yearlyMetrics.highest.label} (${formatRupees(yearlyMetrics.highest.expenses)})`
                    : 'None'}
                </strong>
              </div>
              <div className="metric-box">
                <span className="metric-label">Lowest Month</span>
                <strong className="metric-value">
                  {yearlyMetrics.lowest
                    ? `${yearlyMetrics.lowest.label} (${formatRupees(yearlyMetrics.lowest.expenses)})`
                    : 'None'}
                </strong>
              </div>
            </div>
          </section>

          <section className="card reports-col-full">
            <h2 className="card-title">Jan to Dec Comparison</h2>
            <MonthlyTrendChart points={yearPoints} showIncome />
          </section>

          <section className="card reports-col-full">
            <h2 className="card-title">Yearly Category Analysis</h2>
            {yearCategories.length === 0 ? (
              <div className="empty-state">
                <p className="muted">No expenses recorded in {yearAnchor}.</p>
              </div>
            ) : (
              <DonutChart
                items={yearCategories}
                totalSpent={yearlyMetrics.totalExpenses}
                centerLabel={String(yearAnchor)}
              />
            )}
          </section>
        </div>
      )}

      {/* MONTHLY BUDGET MANAGEMENT */}
      {subTab === 'budgets' && (
        <div className="reports-grid">
          {budgets.length === 0 && prevBudgetMonth && (
            <section className="card reports-col-full">
              <div className="card-head">
                <div>
                  <h2 className="card-title">No budgets set for {monthLabel}</h2>
                  <p className="muted">
                    Copy budgets from{' '}
                    {format(parseMonthKey(prevBudgetMonth), 'MMMM yyyy')} or set
                    new limits below.
                  </p>
                </div>
                <button
                  type="button"
                  className="pill-action"
                  onClick={handleCopyPreviousBudgets}
                  disabled={loading}
                >
                  Copy Previous
                </button>
              </div>
            </section>
          )}

          {/* Overall Monthly Budget Card */}
          <section className="card reports-col-full">
            <div className="card-head">
              <div>
                <h2 className="card-title">Overall Monthly Budget</h2>
                <p className="muted">{monthLabel}</p>
              </div>
              <button
                type="button"
                className="pill-action"
                onClick={() =>
                  openBudgetEditor(
                    0,
                    'Overall Monthly Budget',
                    overallBudgetRow ? overallBudgetRow.amount : null
                  )
                }
              >
                {hasOverallBudget ? 'Edit' : 'Set Budget'}
              </button>
            </div>

            {hasOverallBudget ? (
              <div className="budget-item">
                <div className="budget-item-head">
                  <strong>
                    {formatRupees(monthSpent)} / {formatRupees(overallBudget)}
                  </strong>
                  <span>
                    {budgetUsagePct > 100 ? (
                      <span className="badge-over">
                        Over by {formatRupees(monthSpent - overallBudget)}
                      </span>
                    ) : budgetUsagePct >= 80 ? (
                      <span className="badge-warn">{budgetUsagePct}% used</span>
                    ) : (
                      <span className="muted">{budgetUsagePct}% used</span>
                    )}
                  </span>
                </div>
                <div className="budget-bar-track">
                  <div
                    className={`budget-bar-fill ${
                      budgetUsagePct > 100
                        ? 'over'
                        : budgetUsagePct >= 80
                          ? 'warn'
                          : ''
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, budgetUsagePct))}%` }}
                  />
                </div>
                <span className="muted">
                  Remaining: {formatRupees(remainingBudget)}
                </span>
              </div>
            ) : (
              <p className="muted">
                Spent so far: {formatRupees(monthSpent)}. Set an overall limit to
                monitor monthly progress.
              </p>
            )}
          </section>

          {/* Category-wise Budgets */}
          <section className="card reports-col-full">
            <h2 className="card-title">Category Budgets</h2>

            {allCategories.map((cat) => {
              const bud = budgets.find((b) => b.category_id === cat.id) ?? null;
              const spentObj = monthCategories.find((c) => c.category_id === cat.id);
              const spent = spentObj ? spentObj.total : 0;
              const hasCatBudget = bud !== null && bud.amount > 0;
              const pct = hasCatBudget ? Math.round((spent / bud.amount) * 100) : 0;
              const accent = getCategoryAccent(cat.name, cat.color);

              return (
                <div className="budget-item" key={cat.id}>
                  <div className="budget-item-head">
                    <div className="tx-left">
                      <span
                        className="cat-icon-badge"
                        style={{ backgroundColor: `${accent}1A`, color: accent }}
                      >
                        <CategoryIcon name={cat.name} size={18} />
                      </span>
                      <div>
                        <strong style={{ fontSize: 15 }}>{cat.name}</strong>
                        <p className="muted">
                          Spent: {formatRupees(spent)}
                          {hasCatBudget
                            ? ` of ${formatRupees(bud.amount)}`
                            : ' (no limit)'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="link-btn"
                      onClick={() =>
                        openBudgetEditor(
                          cat.id,
                          `${cat.name} Budget`,
                          bud ? bud.amount : null
                        )
                      }
                    >
                      {hasCatBudget ? 'Edit' : 'Set'}
                    </button>
                  </div>

                  {hasCatBudget && (
                    <>
                      <div className="budget-bar-track">
                        <div
                          className={`budget-bar-fill ${
                            pct > 100 ? 'over' : pct >= 80 ? 'warn' : ''
                          }`}
                          style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                        />
                      </div>
                      <div className="budget-item-head">
                        <span className="muted">
                          Remaining: {formatRupees(bud.amount - spent)}
                        </span>
                        {pct > 100 ? (
                          <span className="badge-over">Over ({pct}%)</span>
                        ) : pct >= 80 ? (
                          <span className="badge-warn">Near limit ({pct}%)</span>
                        ) : (
                          <span className="muted">{pct}% used</span>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </section>
        </div>
      )}

      {/* Budget Edit Modal */}
      {editingBudgetTarget && (
        <div
          className="sheet-backdrop"
          onClick={() => !savingBudget && setEditingBudgetTarget(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Edit budget"
        >
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-top">
              <div>
                <h2>{editingBudgetTarget.label}</h2>
                <p className="muted">{monthLabel}</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close"
                onClick={() => setEditingBudgetTarget(null)}
                disabled={savingBudget}
              >
                <XIcon size={18} />
              </button>
            </div>

            <label className="field">
              Budget Amount (rupees)
              <div className="amount-input-wrap">
                <span className="amount-prefix">&#8377;</span>
                <input
                  type="number"
                  inputMode="decimal"
                  className="amount-input"
                  placeholder="5000"
                  value={budgetInput}
                  onChange={(e) => setBudgetInput(e.target.value)}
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
              {editingBudgetTarget.existing !== null && (
                <button
                  type="button"
                  className="danger"
                  onClick={handleClearBudget}
                  disabled={savingBudget}
                >
                  Remove Budget
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Monthly Income Editor Modal */}
      {showIncomeModal && (
        <div
          className="sheet-backdrop"
          onClick={() => !savingIncome && setShowIncomeModal(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Set monthly income"
        >
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-top">
              <div>
                <h2>Monthly Income</h2>
                <p className="muted">{monthLabel}</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close"
                onClick={() => setShowIncomeModal(false)}
                disabled={savingIncome}
              >
                <XIcon size={18} />
              </button>
            </div>

            <label className="field">
              Salary / Base Income (rupees)
              <div className="amount-input-wrap">
                <span className="amount-prefix">&#8377;</span>
                <input
                  type="number"
                  inputMode="decimal"
                  className="amount-input"
                  placeholder="50000"
                  value={incomeInput}
                  onChange={(e) => setIncomeInput(e.target.value)}
                />
              </div>
            </label>

            {incomeError && <p className="error">{incomeError}</p>}

            <div className="sheet-actions">
              <button
                type="button"
                className="primary"
                onClick={handleSaveIncome}
                disabled={savingIncome}
              >
                {savingIncome ? 'Saving...' : 'Save Income'}
              </button>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}
