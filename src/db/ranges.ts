// src/db/ranges.ts
import { format } from 'date-fns';

// Supported period filter modes
export type RangeMode = 'month' | '2m' | '3m' | 'all';

// Exclusive upper-bound ISO range; both null when mode is 'all'
export interface DateRange {
  from: string | null;
  to: string | null;
}

// Number of prior months included before the anchor month for each multi-month mode
function monthsBeforeAnchor(mode: Exclude<RangeMode, 'all'>): number {
  if (mode === 'month') return 0;
  if (mode === '2m') return 1;
  return 2;
}

// Compute the local-time period boundaries as UTC ISO strings ('to' is exclusive)
export function getRange(mode: RangeMode, anchor: Date): DateRange {
  if (mode === 'all') {
    return { from: null, to: null };
  }

  const back = monthsBeforeAnchor(mode);
  const start = new Date(anchor.getFullYear(), anchor.getMonth() - back, 1, 0, 0, 0, 0);
  const end = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1, 0, 0, 0, 0);
  return {
    from: start.toISOString(),
    to: end.toISOString(),
  };
}

// Compute exact local-time start and exclusive end for one calendar day
export function getDayRange(date: Date): { from: string; to: string } {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
  const end = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 0, 0, 0, 0);
  return {
    from: start.toISOString(),
    to: end.toISOString(),
  };
}

// Compute exact local-time start and exclusive end for one calendar month
export function getMonthRange(anchor: Date): { from: string; to: string } {
  const start = new Date(anchor.getFullYear(), anchor.getMonth(), 1, 0, 0, 0, 0);
  const end = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1, 0, 0, 0, 0);
  return {
    from: start.toISOString(),
    to: end.toISOString(),
  };
}

// Compute exact local-time start and exclusive end for one calendar year
export function getYearRange(year: number): { from: string; to: string } {
  const start = new Date(year, 0, 1, 0, 0, 0, 0);
  const end = new Date(year + 1, 0, 1, 0, 0, 0, 0);
  return {
    from: start.toISOString(),
    to: end.toISOString(),
  };
}

// Format a Date into 'YYYY-MM' for income and budgets tables
export function formatMonthKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

// Parse a 'YYYY-MM' key into a Date on the 1st of that month
export function parseMonthKey(monthKey: string): Date {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, 1);
}

// Format a Date into 'YYYY-MM-DD' for date inputs in local time
export function formatDateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Format a Date into 'HH:mm' for time inputs in local time
export function formatTimeInputValue(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

// Combine local YYYY-MM-DD and HH:mm strings into a UTC ISO timestamp
export function combineLocalDateAndTime(dateStr: string, timeStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = (timeStr || '12:00').split(':').map(Number);
  const local = new Date(
    y,
    (m || 1) - 1,
    d || 1,
    Number.isFinite(hh) ? hh : 12,
    Number.isFinite(mm) ? mm : 0,
    0,
    0
  );
  return local.toISOString();
}

// List every 'YYYY-MM' month included in the active period, or null for 'all'
export function getMonthsInRange(mode: RangeMode, anchor: Date): string[] | null {
  if (mode === 'all') {
    return null;
  }

  const back = monthsBeforeAnchor(mode);
  const months: string[] = [];
  for (let offset = back; offset >= 0; offset -= 1) {
    const d = new Date(anchor.getFullYear(), anchor.getMonth() - offset, 1);
    months.push(formatMonthKey(d));
  }
  return months;
}

// Return a new Date shifted by delta days
export function shiftDay(date: Date, delta: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + delta);
}

// Return a new Date set to the first day of the month shifted by delta months
export function shiftMonth(anchor: Date, delta: number): Date {
  return new Date(anchor.getFullYear(), anchor.getMonth() + delta, 1);
}

// Check whether the anchor falls in the current calendar month
export function isCurrentMonth(anchor: Date, now: Date = new Date()): boolean {
  return (
    anchor.getFullYear() === now.getFullYear() &&
    anchor.getMonth() === now.getMonth()
  );
}

// Check whether a date falls on the same local calendar day as today
export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

// Build the human-readable label for the selected period
export function formatRangeLabel(mode: RangeMode, anchor: Date): string {
  if (mode === 'all') {
    return 'All time';
  }
  if (mode === 'month') {
    return format(anchor, 'MMMM yyyy');
  }

  const back = monthsBeforeAnchor(mode);
  const start = new Date(anchor.getFullYear(), anchor.getMonth() - back, 1);
  if (start.getFullYear() === anchor.getFullYear()) {
    return `${format(start, 'MMM')} to ${format(anchor, 'MMM yyyy')}`;
  }
  return `${format(start, 'MMM yyyy')} to ${format(anchor, 'MMM yyyy')}`;
}

// Convert whole paise to a formatted rupee string
export function formatRupees(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const rupees = Math.abs(paise) / 100;
  return `${sign}\u20B9${rupees.toLocaleString('en-IN')}`;
}

// Consistent purple-harmonized category colours used across charts and badges
const CATEGORY_ACCENTS: Record<string, string> = {
  food: '#F59E0B',
  bills: '#7138C5',
  shopping: '#EC4899',
  travel: '#3B82F6',
  other: '#8B8798',
};

export function getCategoryAccent(name: string, dbColor: string): string {
  return CATEGORY_ACCENTS[name.trim().toLowerCase()] ?? dbColor;
}

// Compute rounded integer percentage for a slice of total spending
export function calcPercent(part: number, total: number): number {
  if (total <= 0 || part <= 0) return 0;
  return Math.round((part / total) * 100);
}
