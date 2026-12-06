// src/db/ranges.ts
import { format } from 'date-fns';

// Supported period filter modes shared between Home and History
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

// Format a Date into 'YYYY-MM' for the income table
export function formatMonthKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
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
