// src/screens/TiffinTracker.tsx
import { format, isToday } from 'date-fns';
import { motion, useReducedMotion } from 'framer-motion';
import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MoonIcon,
  PlusCircleIcon,
  SunIcon,
  TrashIcon,
  UtensilsIcon,
  XIcon,
} from '../components/Icons';
import { SideMenuButton } from '../components/SideDrawer';
import {
  type TiffinAdvanceEntry,
  type TiffinLogRow,
  type TiffinRates,
  type TiffinType,
  addExtraTiffin,
  addTiffinAdvanceEntry,
  deleteTiffinAdvanceEntry,
  deleteTiffinLog,
  getTiffinAdvanceEntriesForMonth,
  getTiffinLeaveDates,
  getTiffinLogsForMonth,
  getTiffinOpeningCarryForward,
  getTiffinRates,
  saveTiffinRates,
  setTiffinSlot,
  summarizeTiffinLogs,
} from '../db/queries';
import {
  type TiffinPdfAdvanceRow,
  type TiffinPdfDayRow,
  exportTiffinPdfAndShare,
} from '../db/tiffinPdf';
import {
  formatDateInputValue,
  formatMonthKey,
  formatRupees,
  isCurrentMonth,
  parseMonthKey,
  shiftMonth,
} from '../db/ranges';

export interface TiffinBillPrefill {
  amountPaise: number;
  note: string;
  details: string;
}

interface TiffinTrackerProps {
  monthAnchor: Date;
  dataVersion: number;
  onMonthChange: (nextAnchor: Date) => void;
  onBackHome: () => void;
  onDataChanged: () => void;
  onAddBillToExpenses: (prefill: TiffinBillPrefill) => void;
  onOpenNavigation: () => void;
}

interface DaySummaryItem {
  dateKey: string;
  dateObj: Date;
  morning: TiffinLogRow | null;
  evening: TiffinLogRow | null;
  extras: TiffinLogRow[];
  totalPaise: number;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MAX_RATE_RUPEES = 10_000;
const MAX_ADVANCE_RUPEES = 100_000_000;

// Parse a 'YYYY-MM-DD' date string into a local Date object
function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

// Pick the default selected day when switching months (today if current month, else 1st)
function defaultDateForMonth(anchor: Date): string {
  const now = new Date();
  if (isCurrentMonth(anchor, now)) {
    return formatDateInputValue(now);
  }
  return formatDateInputValue(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
}

export default function TiffinTracker({
  monthAnchor,
  dataVersion,
  onMonthChange,
  onBackHome,
  onDataChanged,
  onAddBillToExpenses,
  onOpenNavigation,
}: TiffinTrackerProps) {
  const prefersReduced = useReducedMotion();
  const monthKey = formatMonthKey(monthAnchor);
  const requestKey = `${monthKey}:${dataVersion}`;

  const [logs, setLogs] = useState<TiffinLogRow[]>([]);
  const [advanceEntries, setAdvanceEntries] = useState<TiffinAdvanceEntry[]>([]);
  const [carryForward, setCarryForward] = useState<{
    carryPaise: number;
    fromMonthKey: string | null;
  }>({ carryPaise: 0, fromMonthKey: null });
  const [loadedKey, setLoadedKey] = useState('');
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    defaultDateForMonth(monthAnchor)
  );
  const [rates, setRates] = useState<TiffinRates>(() => getTiffinRates());
  const [busy, setBusy] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfMessage, setPdfMessage] = useState('');
  const [error, setError] = useState('');

  // Rates editor modal state
  const [showRatesSheet, setShowRatesSheet] = useState(false);
  const [halfDraft, setHalfDraft] = useState('');
  const [fullDraft, setFullDraft] = useState('');
  const [ratesError, setRatesError] = useState('');

  // Monthly dated advance modal state
  const [showAdvanceSheet, setShowAdvanceSheet] = useState(false);
  const [advanceDraft, setAdvanceDraft] = useState('');
  const [advanceDateDraft, setAdvanceDateDraft] = useState(() =>
    defaultDateForMonth(monthAnchor)
  );
  const [advanceNoteDraft, setAdvanceNoteDraft] = useState('');
  const [advanceError, setAdvanceError] = useState('');
  const [savingAdvance, setSavingAdvance] = useState(false);

  // Keep activeSelectedDate inside the active month without a synchronous effect
  const activeSelectedDate = selectedDate.startsWith(`${monthKey}-`)
    ? selectedDate
    : defaultDateForMonth(monthAnchor);

  // Load all tiffin logs, dated advance payments, and previous month carry-forward
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getTiffinLogsForMonth(monthKey),
      getTiffinAdvanceEntriesForMonth(monthKey),
      getTiffinOpeningCarryForward(monthKey),
    ])
      .then(([rows, advList, carry]) => {
        if (cancelled) return;
        setLogs(rows);
        setAdvanceEntries(advList);
        setCarryForward(carry);
        setError('');
        setLoadedKey(requestKey);
      })
      .catch((e) => {
        if (cancelled) return;
        setError('Could not load tiffin records: ' + String(e));
        setLoadedKey(requestKey);
      });

    return () => {
      cancelled = true;
    };
  }, [monthKey, requestKey]);

  const loading = loadedKey !== requestKey;

  const advancePaise = useMemo(
    () => advanceEntries.reduce((sum, entry) => sum + entry.amount_paise, 0),
    [advanceEntries]
  );
  const summary = useMemo(() => summarizeTiffinLogs(logs), [logs]);
  const leaveDateKeys = useMemo(
    () => getTiffinLeaveDates(monthAnchor, logs),
    [monthAnchor, logs]
  );
  const leaveDatesFormatted = useMemo(
    () => leaveDateKeys.map((dk) => format(parseDateKey(dk), 'd MMM')),
    [leaveDateKeys]
  );

  // Index logs by 'YYYY-MM-DD' for fast calendar and daily-check lookup
  const byDate = useMemo(() => {
    const map = new Map<string, DaySummaryItem>();
    for (const row of logs) {
      let entry = map.get(row.date);
      if (!entry) {
        entry = {
          dateKey: row.date,
          dateObj: parseDateKey(row.date),
          morning: null,
          evening: null,
          extras: [],
          totalPaise: 0,
        };
        map.set(row.date, entry);
      }
      if (row.slot === 'morning') entry.morning = row;
      else if (row.slot === 'evening') entry.evening = row;
      else entry.extras.push(row);
      entry.totalPaise += row.price_paise;
    }
    return map;
  }, [logs]);

  // Sorted newest-first day groups for the monthly breakdown list
  const dayList = useMemo(
    () =>
      Array.from(byDate.values()).sort((a, b) =>
        b.dateKey.localeCompare(a.dateKey)
      ),
    [byDate]
  );

  // Build Monday-first calendar cells for monthAnchor
  const calendarCells = useMemo(() => {
    const year = monthAnchor.getFullYear();
    const month = monthAnchor.getMonth();
    const firstDay = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    // Convert JS Sunday=0..Saturday=6 into Monday=0..Sunday=6 offset
    const leadingBlanks = (firstDay.getDay() + 6) % 7;

    const cells: ({ day: number; dateKey: string } | null)[] = [];
    for (let i = 0; i < leadingBlanks; i += 1) {
      cells.push(null);
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const dateKey = `${monthKey}-${String(day).padStart(2, '0')}`;
      cells.push({ day, dateKey });
    }
    return cells;
  }, [monthAnchor, monthKey]);

  const activeDayEntry = byDate.get(activeSelectedDate) ?? null;
  const morningType = activeDayEntry?.morning?.tiffin_type ?? null;
  const eveningType = activeDayEntry?.evening?.tiffin_type ?? null;
  const activeExtras = activeDayEntry?.extras ?? [];
  const activeDayTotal = activeDayEntry?.totalPaise ?? 0;

  const selectedDateObj = parseDateKey(activeSelectedDate);
  const selectedDateLabel = isToday(selectedDateObj)
    ? `Today, ${format(selectedDateObj, 'd MMM')}`
    : format(selectedDateObj, 'EEE, d MMM yyyy');

  const todayKey = formatDateInputValue(new Date());
  const monthLabel = format(monthAnchor, 'MMMM yyyy');
  const nextMonthDisabled = isCurrentMonth(monthAnchor);

  async function handleSlotChange(
    slot: 'morning' | 'evening',
    nextType: TiffinType | null
  ) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const price =
        nextType === 'half'
          ? rates.halfPaise
          : nextType === 'full'
            ? rates.fullPaise
            : 0;
      await setTiffinSlot(activeSelectedDate, slot, nextType, price);
      onDataChanged();
    } catch (e) {
      setError('Could not update tiffin: ' + String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleAddExtra(type: TiffinType) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const price = type === 'half' ? rates.halfPaise : rates.fullPaise;
      await addExtraTiffin(activeSelectedDate, type, price);
      onDataChanged();
    } catch (e) {
      setError('Could not add extra tiffin: ' + String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveExtra(id: number) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await deleteTiffinLog(id);
      onDataChanged();
    } catch (e) {
      setError('Could not remove extra tiffin: ' + String(e));
    } finally {
      setBusy(false);
    }
  }

  function openRatesEditor() {
    setHalfDraft(String(rates.halfPaise / 100));
    setFullDraft(String(rates.fullPaise / 100));
    setRatesError('');
    setShowRatesSheet(true);
  }

  function handleSaveRates() {
    const halfVal = parseFloat(halfDraft);
    const fullVal = parseFloat(fullDraft);
    if (
      !Number.isFinite(halfVal) ||
      halfVal <= 0 ||
      halfVal > MAX_RATE_RUPEES ||
      !Number.isFinite(fullVal) ||
      fullVal <= 0 ||
      fullVal > MAX_RATE_RUPEES
    ) {
      setRatesError('Enter valid rates between 1 and 10,000 rupees.');
      return;
    }

    const updated: TiffinRates = {
      halfPaise: Math.round(halfVal * 100),
      fullPaise: Math.round(fullVal * 100),
    };
    saveTiffinRates(updated);
    setRates(updated);
    setShowRatesSheet(false);
  }

  function handleLogMonthlyBill() {
    if (summary.totalPaise <= 0) return;
    onAddBillToExpenses({
      amountPaise: summary.totalPaise,
      note: `Tiffin Bill (${format(monthAnchor, 'MMM yyyy')})`,
      details: `${summary.totalCount} tiffins: ${summary.halfCount} Half, ${summary.fullCount} Full (${summary.extraCount} Extra) across ${summary.activeDays} days.`,
    });
  }

  function openAdvanceEditor() {
    setAdvanceDraft('');
    setAdvanceDateDraft(defaultDateForMonth(monthAnchor));
    setAdvanceNoteDraft('');
    setAdvanceError('');
    setShowAdvanceSheet(true);
  }

  async function handleSaveAdvance() {
    if (savingAdvance) return;
    const rupees = parseFloat(advanceDraft);
    if (!Number.isFinite(rupees) || rupees <= 0 || rupees > MAX_ADVANCE_RUPEES) {
      setAdvanceError('Enter an advance amount greater than zero.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(advanceDateDraft)) {
      setAdvanceError('Select a valid payment date.');
      return;
    }

    setSavingAdvance(true);
    setAdvanceError('');
    try {
      await addTiffinAdvanceEntry(
        monthKey,
        advanceDateDraft,
        Math.round(rupees * 100),
        advanceNoteDraft
      );
      setShowAdvanceSheet(false);
      onDataChanged();
    } catch (e) {
      setAdvanceError('Could not save advance: ' + String(e));
    } finally {
      setSavingAdvance(false);
    }
  }

  async function handleDeleteAdvance(id: number) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await deleteTiffinAdvanceEntry(id);
      onDataChanged();
    } catch (e) {
      setError('Could not remove advance: ' + String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleExportPdf() {
    if (exportingPdf) return;
    setExportingPdf(true);
    setError('');
    setPdfMessage('');
    try {
      const chronologicalDays: TiffinPdfDayRow[] = [...dayList]
        .reverse()
        .map((d) => ({
          dateLabel: format(d.dateObj, 'EEE, d MMM'),
          morningText: d.morning
            ? `${d.morning.tiffin_type === 'half' ? 'Half' : 'Full'} (${d.morning.price_paise / 100})`
            : '-',
          eveningText: d.evening
            ? `${d.evening.tiffin_type === 'half' ? 'Half' : 'Full'} (${d.evening.price_paise / 100})`
            : '-',
          extraText:
            d.extras.length > 0
              ? d.extras
                  .map(
                    (ex) =>
                      `${ex.tiffin_type === 'half' ? 'H' : 'F'}(${ex.price_paise / 100})`
                  )
                  .join(', ')
              : '-',
          totalPaise: d.totalPaise,
        }));

      const pdfAdvances: TiffinPdfAdvanceRow[] = advanceEntries.map((adv) => ({
        paidOnLabel: format(parseDateKey(adv.paid_on), 'd MMM yyyy'),
        amountPaise: adv.amount_paise,
        note: adv.note,
      }));

      const carryFromLabel = carryForward.fromMonthKey
        ? format(parseMonthKey(carryForward.fromMonthKey), 'MMM yyyy')
        : null;

      const fileName = await exportTiffinPdfAndShare({
        monthKey,
        monthLabel,
        advancePaise,
        carryForwardPaise: carryForward.carryPaise,
        carryForwardFromLabel: carryFromLabel,
        advanceEntries: pdfAdvances,
        summary,
        leaveDatesFormatted,
        dayRows: chronologicalDays,
      });
      setPdfMessage(`PDF ready: ${fileName}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.toLowerCase().includes('cancel')) {
        setError('PDF saved to cache, but sharing was canceled.');
      } else {
        setError('Could not export PDF: ' + msg);
      }
    } finally {
      setExportingPdf(false);
    }
  }

  const carryForwardLabel = carryForward.fromMonthKey
    ? format(parseMonthKey(carryForward.fromMonthKey), 'MMM yyyy')
    : null;
  const totalCreditPaise = advancePaise + carryForward.carryPaise;
  const settlementPaise = summary.totalPaise - totalCreditPaise;

  return (
    <motion.div
      initial={prefersReduced ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
    >
      {/* Header */}
      <header className="top-header">
        <div className="top-header-left">
          <SideMenuButton onClick={onOpenNavigation} />
          <button
            type="button"
            className="icon-btn"
            aria-label="Back to Home"
            onClick={onBackHome}
          >
            <ChevronLeftIcon size={18} />
          </button>
          <div>
            <h1 className="screen-title">Tiffin Tracker</h1>
            <p className="screen-subtitle">
              Half {formatRupees(rates.halfPaise)} / Full {formatRupees(rates.fullPaise)}
            </p>
          </div>
        </div>

        <button type="button" className="pill-action" onClick={openRatesEditor}>
          Edit Rates
        </button>
      </header>

      {/* Month Stepper */}
      <div className="period-stepper">
        <button
          type="button"
          className="icon-btn"
          aria-label="Previous month"
          onClick={() => onMonthChange(shiftMonth(monthAnchor, -1))}
        >
          <ChevronLeftIcon size={18} />
        </button>
        <div className="period-stepper-label">{monthLabel}</div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Next month"
          disabled={nextMonthDisabled}
          onClick={() => onMonthChange(shiftMonth(monthAnchor, 1))}
        >
          <ChevronRightIcon size={18} />
        </button>
      </div>

      {error && (
        <p className="error" style={{ marginBottom: 12 }}>
          {error}
        </p>
      )}
      {pdfMessage && (
        <p className="success" style={{ marginBottom: 12 }}>
          {pdfMessage}
        </p>
      )}

      {/* Monthly Tiffin Bill Hero Card */}
      <section className="tiffin-hero-card" aria-label="Monthly tiffin calculation">
        <div className="tiffin-hero-top">
          <div>
            <p className="budget-eyebrow">Monthly Tiffin Total ({monthLabel})</p>
            <p className="budget-main-amount">{formatRupees(summary.totalPaise)}</p>
          </div>
          <span className="tiffin-count-badge tabular">
            <UtensilsIcon size={15} />
            <span>
              {summary.totalCount} {summary.totalCount === 1 ? 'tiffin' : 'tiffins'}
            </span>
          </span>
        </div>

        <div className="tiffin-split-grid">
          <div className="tiffin-split-box">
            <span className="budget-stat-label">Half ({summary.halfCount})</span>
            <strong className="budget-stat-value">{formatRupees(summary.halfPaise)}</strong>
          </div>
          <div className="tiffin-split-box">
            <span className="budget-stat-label">Full ({summary.fullCount})</span>
            <strong className="budget-stat-value">{formatRupees(summary.fullPaise)}</strong>
          </div>
          <div className="tiffin-split-box">
            <span className="budget-stat-label">Extra / Leaves</span>
            <strong className="budget-stat-value">
              {summary.extraCount} / {leaveDatesFormatted.length}d
            </strong>
          </div>
        </div>

        <div className="tiffin-settlement-box">
          {carryForward.carryPaise > 0 && (
            <div className="tiffin-settlement-row">
              <span className="budget-stat-label">
                Carried from {carryForwardLabel ?? 'last month'}
              </span>
              <strong className="budget-stat-value">
                +{formatRupees(carryForward.carryPaise)}
              </strong>
            </div>
          )}

          <div className="tiffin-settlement-row">
            <div>
              <span className="budget-stat-label">Advance Paid</span>
              <strong className="budget-stat-value" style={{ display: 'block' }}>
                {formatRupees(advancePaise)}
              </strong>
            </div>
            <button
              type="button"
              className="budget-edit-btn"
              onClick={openAdvanceEditor}
            >
              + Add Advance
            </button>
          </div>

          <div className="tiffin-settlement-row">
            <span className="budget-stat-label">
              {settlementPaise > 0
                ? 'Balance to Pay'
                : settlementPaise < 0
                  ? 'Remaining Advance'
                  : 'Settlement'}
            </span>
            <strong className="tiffin-settlement-amount">
              {settlementPaise === 0
                ? 'Settled'
                : formatRupees(Math.abs(settlementPaise))}
            </strong>
          </div>
        </div>

        <div className="tiffin-slot-summary">
          <span>Morning: {summary.morningCount}</span>
          <span>Evening: {summary.eveningCount}</span>
          <span>Extra: {summary.extraCount}</span>
        </div>

        <div className="tiffin-hero-actions">
          <button
            type="button"
            className="tiffin-bill-btn"
            disabled={exportingPdf}
            onClick={handleExportPdf}
          >
            {exportingPdf ? 'Generating PDF...' : 'Export Monthly PDF'}
          </button>
          {summary.totalPaise > 0 && (
            <button
              type="button"
              className="tiffin-bill-btn"
              onClick={handleLogMonthlyBill}
            >
              Add Bill to Expenses
            </button>
          )}
        </div>
      </section>

      <div className="tiffin-stack">
        {/* Daily Check-in Card */}
        <section className="card" aria-label="Daily tiffin check-in">
          <div className="card-head">
            <div>
              <h2 className="card-title">{selectedDateLabel}</h2>
              <p className="muted">Tap a meal type to log or skip for this day</p>
            </div>
            <strong className="today-total" style={{ color: 'var(--purple-dark)' }}>
              {formatRupees(activeDayTotal)}
            </strong>
          </div>

          {/* Morning Slot */}
          <div className="tiffin-slot-row">
            <div className="tiffin-slot-label">
              <span className="tiffin-slot-badge morning">
                <SunIcon size={15} />
              </span>
              <span>Morning</span>
            </div>
            <div className="tiffin-choice-group" role="group" aria-label="Morning tiffin">
              <button
                type="button"
                className={morningType === null ? 'tiffin-choice on-skip' : 'tiffin-choice'}
                disabled={busy}
                onClick={() => handleSlotChange('morning', null)}
              >
                Skip
              </button>
              <button
                type="button"
                className={morningType === 'half' ? 'tiffin-choice on' : 'tiffin-choice'}
                disabled={busy}
                onClick={() =>
                  handleSlotChange('morning', morningType === 'half' ? null : 'half')
                }
              >
                Half {formatRupees(rates.halfPaise)}
              </button>
              <button
                type="button"
                className={morningType === 'full' ? 'tiffin-choice on' : 'tiffin-choice'}
                disabled={busy}
                onClick={() =>
                  handleSlotChange('morning', morningType === 'full' ? null : 'full')
                }
              >
                Full {formatRupees(rates.fullPaise)}
              </button>
            </div>
          </div>

          {/* Evening Slot */}
          <div className="tiffin-slot-row">
            <div className="tiffin-slot-label">
              <span className="tiffin-slot-badge evening">
                <MoonIcon size={15} />
              </span>
              <span>Evening</span>
            </div>
            <div className="tiffin-choice-group" role="group" aria-label="Evening tiffin">
              <button
                type="button"
                className={eveningType === null ? 'tiffin-choice on-skip' : 'tiffin-choice'}
                disabled={busy}
                onClick={() => handleSlotChange('evening', null)}
              >
                Skip
              </button>
              <button
                type="button"
                className={eveningType === 'half' ? 'tiffin-choice on' : 'tiffin-choice'}
                disabled={busy}
                onClick={() =>
                  handleSlotChange('evening', eveningType === 'half' ? null : 'half')
                }
              >
                Half {formatRupees(rates.halfPaise)}
              </button>
              <button
                type="button"
                className={eveningType === 'full' ? 'tiffin-choice on' : 'tiffin-choice'}
                disabled={busy}
                onClick={() =>
                  handleSlotChange('evening', eveningType === 'full' ? null : 'full')
                }
              >
                Full {formatRupees(rates.fullPaise)}
              </button>
            </div>
          </div>

          {/* Extra Tiffin Controls */}
          <div className="tiffin-extra-block">
            <div className="tiffin-extra-head">
              <span className="muted" style={{ fontWeight: 600 }}>
                Extra Tiffin
              </span>
              <div className="tiffin-extra-btns">
                <button
                  type="button"
                  className="pill-action"
                  disabled={busy}
                  onClick={() => handleAddExtra('half')}
                >
                  <PlusCircleIcon size={14} /> Extra Half
                </button>
                <button
                  type="button"
                  className="pill-action"
                  disabled={busy}
                  onClick={() => handleAddExtra('full')}
                >
                  <PlusCircleIcon size={14} /> Extra Full
                </button>
              </div>
            </div>

            {activeExtras.length > 0 && (
              <div className="tiffin-extra-list">
                {activeExtras.map((ex, idx) => (
                  <button
                    key={ex.id}
                    type="button"
                    className="tiffin-extra-chip"
                    disabled={busy}
                    aria-label={`Remove extra ${ex.tiffin_type} tiffin`}
                    onClick={() => handleRemoveExtra(ex.id)}
                  >
                    <span>
                      Extra #{idx + 1}: {ex.tiffin_type === 'half' ? 'Half' : 'Full'}{' '}
                      ({formatRupees(ex.price_paise)})
                    </span>
                    <XIcon size={14} />
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Month At A Glance Calendar Grid */}
        <section className="card" aria-label="Monthly tiffin calendar">
          <div className="card-head">
            <h2 className="card-title">Month Calendar</h2>
            <div className="tiffin-dot-legend">
              <span className="tiffin-legend-item">
                <i className="tiffin-dot morning" /> Morning
              </span>
              <span className="tiffin-legend-item">
                <i className="tiffin-dot evening" /> Evening
              </span>
              <span className="tiffin-legend-item">
                <i className="tiffin-dot extra" /> Extra
              </span>
            </div>
          </div>

          {loading ? (
            <div className="form-stack">
              <div className="skeleton-line skeleton-md" />
              <div className="skeleton-line skeleton-md" />
            </div>
          ) : (
            <div className="tiffin-cal-grid">
              {WEEKDAYS.map((w) => (
                <div key={w} className="tiffin-cal-head">
                  {w}
                </div>
              ))}

              {calendarCells.map((cell, idx) => {
                if (!cell) {
                  return <div key={`blank-${idx}`} className="tiffin-cal-blank" />;
                }
                const dayInfo = byDate.get(cell.dateKey);
                const isSelected = cell.dateKey === activeSelectedDate;
                const isCurrentDay = cell.dateKey === todayKey;
                const hasEntries = dayInfo !== undefined;

                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    className={[
                      'tiffin-cal-cell',
                      isSelected ? 'selected' : '',
                      isCurrentDay ? 'today' : '',
                      hasEntries ? 'has-data' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    aria-label={`${cell.dateKey}${dayInfo ? `: ${formatRupees(dayInfo.totalPaise)}` : ': No tiffin'}`}
                    onClick={() => setSelectedDate(cell.dateKey)}
                  >
                    <span className="tiffin-cal-day">{cell.day}</span>
                    <span className="tiffin-cal-dots" aria-hidden="true">
                      {dayInfo?.morning && <i className="tiffin-dot morning" />}
                      {dayInfo?.evening && <i className="tiffin-dot evening" />}
                      {dayInfo && dayInfo.extras.length > 0 && (
                        <i className="tiffin-dot extra" />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Monthly Logged Days List */}
        <section className="card" aria-label="Logged tiffin days">
          <div className="card-head">
            <h2 className="card-title">Logged Days ({dayList.length})</h2>
            <span className="muted">{formatRupees(summary.totalPaise)}</span>
          </div>

          {dayList.length === 0 ? (
            <div className="empty-state">
              <p className="muted">No tiffins logged in {monthLabel} yet.</p>
            </div>
          ) : (
            <div className="tx-list">
              {dayList.map((d) => {
                const parts: string[] = [];
                if (d.morning) {
                  parts.push(`M: ${d.morning.tiffin_type === 'half' ? 'Half' : 'Full'}`);
                }
                if (d.evening) {
                  parts.push(`E: ${d.evening.tiffin_type === 'half' ? 'Half' : 'Full'}`);
                }
                if (d.extras.length > 0) {
                  parts.push(`+${d.extras.length} Extra`);
                }

                return (
                  <button
                    key={d.dateKey}
                    type="button"
                    className="tx-row"
                    onClick={() => setSelectedDate(d.dateKey)}
                  >
                    <div className="tx-left">
                      <span
                        className="cat-icon-badge"
                        style={{
                          backgroundColor: 'var(--purple-light)',
                          color: 'var(--purple-dark)',
                        }}
                      >
                        <UtensilsIcon size={17} />
                      </span>
                      <div className="tx-text">
                        <span className="tx-note">
                          {isToday(d.dateObj)
                            ? `Today (${format(d.dateObj, 'd MMM')})`
                            : format(d.dateObj, 'EEE, d MMM yyyy')}
                        </span>
                        <span className="tx-meta">{parts.join(' / ')}</span>
                      </div>
                    </div>
                    <strong className="tx-amount">{formatRupees(d.totalPaise)}</strong>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Leave Dates Summary Card */}
        <section className="card" aria-label="Leave dates in month">
          <div className="card-head">
            <h2 className="card-title">
              Leaves ({leaveDatesFormatted.length})
            </h2>
            <span className="muted">Days with no tiffin</span>
          </div>

          {leaveDatesFormatted.length === 0 ? (
            <p className="muted">No leave days recorded so far in {monthLabel}.</p>
          ) : (
            <div className="tiffin-leave-chips">
              {leaveDateKeys.map((dk, idx) => (
                <button
                  key={dk}
                  type="button"
                  className="tiffin-leave-chip"
                  onClick={() => setSelectedDate(dk)}
                >
                  {leaveDatesFormatted[idx]}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Dated Advance Payments Card */}
        {advanceEntries.length > 0 && (
          <section className="card" aria-label="Dated advance payments">
            <div className="card-head">
              <h2 className="card-title">
                Advance Payments ({advanceEntries.length})
              </h2>
              <button type="button" className="link-btn" onClick={openAdvanceEditor}>
                + Add
              </button>
            </div>

            <div className="tx-list">
              {advanceEntries.map((adv) => (
                <div className="tx-row" key={adv.id}>
                  <div className="tx-text">
                    <span className="tx-note">
                      {format(parseDateKey(adv.paid_on), 'd MMM yyyy')}
                    </span>
                    <span className="tx-meta">{adv.note || 'Advance paid'}</span>
                  </div>
                  <div className="shopping-actions">
                    <strong className="tx-amount" style={{ marginRight: 6 }}>
                      {formatRupees(adv.amount_paise)}
                    </strong>
                    <button
                      type="button"
                      className="icon-btn-sm danger-icon"
                      aria-label="Remove advance payment"
                      disabled={busy}
                      onClick={() => handleDeleteAdvance(adv.id)}
                    >
                      <TrashIcon size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Add Dated Advance Sheet */}
      {showAdvanceSheet && (
        <div
          className="sheet-backdrop"
          onClick={() => !savingAdvance && setShowAdvanceSheet(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Add advance payment"
        >
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-top">
              <div>
                <h2>Add Advance Payment</h2>
                <p className="muted">{monthLabel}</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close"
                onClick={() => setShowAdvanceSheet(false)}
                disabled={savingAdvance}
              >
                <XIcon size={18} />
              </button>
            </div>

            <label className="field">
              Amount (rupees)
              <div className="amount-input-wrap">
                <span className="amount-prefix">&#8377;</span>
                <input
                  type="number"
                  inputMode="decimal"
                  className="amount-input"
                  placeholder="1000"
                  value={advanceDraft}
                  onChange={(e) => setAdvanceDraft(e.target.value)}
                />
              </div>
            </label>

            <label className="field">
              Date Paid
              <input
                type="date"
                value={advanceDateDraft}
                onChange={(e) => setAdvanceDateDraft(e.target.value)}
              />
            </label>

            <label className="field">
              Note (optional)
              <input
                type="text"
                placeholder="Cash, UPI, Mid-month..."
                value={advanceNoteDraft}
                onChange={(e) => setAdvanceNoteDraft(e.target.value)}
              />
            </label>

            {advanceError && <p className="error">{advanceError}</p>}

            <div className="sheet-actions">
              <button
                type="button"
                className="primary"
                onClick={handleSaveAdvance}
                disabled={savingAdvance}
              >
                {savingAdvance ? 'Saving...' : 'Save Advance'}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => setShowAdvanceSheet(false)}
                disabled={savingAdvance}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Tiffin Rates Sheet */}
      {showRatesSheet && (
        <div
          className="sheet-backdrop"
          onClick={() => setShowRatesSheet(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Edit tiffin rates"
        >
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-top">
              <div>
                <h2>Tiffin Rates</h2>
                <p className="muted">Applies to new tiffin entries</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close"
                onClick={() => setShowRatesSheet(false)}
              >
                <XIcon size={18} />
              </button>
            </div>

            <label className="field">
              Half Tiffin Price (rupees)
              <div className="amount-input-wrap">
                <span className="amount-prefix">&#8377;</span>
                <input
                  type="number"
                  inputMode="decimal"
                  className="amount-input"
                  value={halfDraft}
                  onChange={(e) => setHalfDraft(e.target.value)}
                />
              </div>
            </label>

            <label className="field">
              Full Tiffin Price (rupees)
              <div className="amount-input-wrap">
                <span className="amount-prefix">&#8377;</span>
                <input
                  type="number"
                  inputMode="decimal"
                  className="amount-input"
                  value={fullDraft}
                  onChange={(e) => setFullDraft(e.target.value)}
                />
              </div>
            </label>

            {ratesError && <p className="error">{ratesError}</p>}

            <div className="sheet-actions">
              <button type="button" className="primary" onClick={handleSaveRates}>
                Save Rates
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => setShowRatesSheet(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}
