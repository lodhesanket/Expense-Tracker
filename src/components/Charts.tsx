// src/components/Charts.tsx
import { motion, useReducedMotion } from 'framer-motion';
import { useState } from 'react';
import {
  type CategorySpend,
  type DailySpendPoint,
  type MonthlySpendPoint,
} from '../db/queries';
import {
  calcPercent,
  formatRupees,
  getCategoryAccent,
} from '../db/ranges';
import { CategoryIcon } from './Icons';

interface DonutChartProps {
  items: CategorySpend[];
  totalSpent: number;
  centerLabel?: string;
}

// Dynamic SVG Donut Chart with category amounts and percentages
export function DonutChart({
  items,
  totalSpent,
  centerLabel = 'Total',
}: DonutChartProps) {
  const prefersReduced = useReducedMotion();
  const radius = 58;
  const circumference = 2 * Math.PI * radius;

  // Precompute segment dash lengths and cumulative offsets safely without mutation
  const segments = items.reduce<
    {
      item: CategorySpend;
      color: string;
      percent: number;
      dashLength: number;
      offset: number;
    }[]
  >((acc, item) => {
    const prevUsed = acc.reduce((sum, seg) => sum + seg.dashLength, 0);
    const ratio = totalSpent > 0 ? item.total / totalSpent : 0;
    const dashLength = ratio * circumference;
    acc.push({
      item,
      color: getCategoryAccent(item.category_name, item.category_color),
      percent: calcPercent(item.total, totalSpent),
      dashLength,
      offset: -prevUsed,
    });
    return acc;
  }, []);

  return (
    <div className="donut-layout">
      <div className="donut-svg-wrap">
        <svg viewBox="0 0 160 160" className="donut-svg" role="img" aria-label="Spending by category">
          <circle
            cx="80"
            cy="80"
            r={radius}
            fill="none"
            stroke="#F1EAFE"
            strokeWidth="22"
          />
          <g transform="rotate(-90 80 80)">
            {segments.map((seg, idx) => (
              <motion.circle
                key={seg.item.category_id}
                cx="80"
                cy="80"
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth="22"
                strokeDasharray={`${seg.dashLength} ${circumference}`}
                strokeDashoffset={seg.offset}
                strokeLinecap="butt"
                initial={prefersReduced ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.25, delay: idx * 0.05 }}
              />
            ))}
          </g>
        </svg>

        <div className="donut-center">
          <span className="donut-center-label">{centerLabel}</span>
          <strong className="donut-center-value">{formatRupees(totalSpent)}</strong>
        </div>
      </div>

      <div className="donut-legend">
        {segments.map((seg) => (
          <div className="legend-bar-item" key={seg.item.category_id}>
            <div className="legend-row">
              <div className="legend-left">
                <span
                  className="legend-cat-badge"
                  style={{ backgroundColor: `${seg.color}1A`, color: seg.color }}
                  aria-hidden="true"
                >
                  <CategoryIcon name={seg.item.category_name} size={14} />
                </span>
                <span className="legend-name">{seg.item.category_name}</span>
              </div>
              <div className="legend-right">
                <strong className="legend-amount">{formatRupees(seg.item.total)}</strong>
                <span className="legend-pct-pill">{seg.percent}%</span>
              </div>
            </div>
            <div className="legend-bar-track" aria-hidden="true">
              <div
                className="legend-bar-fill"
                style={{
                  width: `${Math.max(4, seg.percent)}%`,
                  backgroundColor: seg.color,
                }}
              />
            </div>
            {seg.item.subcategories && seg.item.subcategories.length > 0 && (
              <div className="legend-sub-list">
                {seg.item.subcategories.map((sub) => (
                  <div className="legend-sub-row" key={sub.category_id}>
                    <span>{sub.category_name}</span>
                    <span className="tabular">{formatRupees(sub.total)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// Daily bar chart across all days of the selected month
export function DailyBarChart({ points }: { points: DailySpendPoint[] }) {
  const prefersReduced = useReducedMotion();
  const [selectedDay, setSelectedDay] = useState<number | null>(null);

  const maxSpend = points.reduce((max, p) => (p.total > max ? p.total : max), 0);
  const activePoint =
    selectedDay !== null
      ? points.find((p) => p.day === selectedDay) ?? null
      : points.reduce<DailySpendPoint | null>(
          (best, p) => (p.total > (best?.total ?? 0) ? p : best),
          null
        );

  return (
    <div className="chart-block">
      <div className="chart-readout">
        {activePoint && activePoint.total > 0 ? (
          <span>
            Day {activePoint.day}: <strong>{formatRupees(activePoint.total)}</strong>
            {selectedDay === null ? ' (highest)' : ''}
          </span>
        ) : (
          <span className="muted">Tap any bar to inspect a day</span>
        )}
      </div>

      <div className="daily-bars" role="img" aria-label="Daily spending chart">
        {points.map((pt) => {
          const pct = maxSpend > 0 ? (pt.total / maxSpend) * 100 : 0;
          const isPeak = maxSpend > 0 && pt.total === maxSpend;
          const isSelected = selectedDay === pt.day;
          const showLabel = pt.day === 1 || pt.day % 5 === 0 || pt.day === points.length;

          return (
            <button
              key={pt.day}
              type="button"
              className="daily-bar-col"
              aria-label={`Day ${pt.day}: ${formatRupees(pt.total)}`}
              onClick={() => setSelectedDay(pt.day)}
            >
              <div className="daily-bar-track">
                <motion.div
                  className={
                    isSelected
                      ? 'daily-bar-fill selected'
                      : isPeak
                        ? 'daily-bar-fill peak'
                        : 'daily-bar-fill'
                  }
                  initial={prefersReduced ? false : { scaleY: 0 }}
                  animate={{ scaleY: 1 }}
                  transition={{ duration: 0.25 }}
                  style={{
                    height: pt.total > 0 ? `${Math.max(8, pct)}%` : '0%',
                  }}
                />
              </div>
              <span className="daily-bar-label">{showLabel ? pt.label : ''}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Monthly spending trend or Jan-Dec Income vs Expenses comparison chart
export function MonthlyTrendChart({
  points,
  showIncome = false,
}: {
  points: MonthlySpendPoint[];
  showIncome?: boolean;
}) {
  const prefersReduced = useReducedMotion();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const maxVal = points.reduce((max, p) => {
    const top = showIncome ? Math.max(p.expenses, p.income) : p.expenses;
    return top > max ? top : max;
  }, 0);

  const activePoint =
    (selectedKey ? points.find((p) => p.monthKey === selectedKey) : null) ??
    points[points.length - 1] ??
    null;

  return (
    <div className="chart-block">
      {activePoint && (
        <div className="trend-readout">
          <strong>{activePoint.label}</strong>
          <span>Spent: {formatRupees(activePoint.expenses)}</span>
          {showIncome && (
            <>
              <span className="text-success">Income: {formatRupees(activePoint.income)}</span>
              <span>Saved: {formatRupees(activePoint.savings)}</span>
            </>
          )}
        </div>
      )}

      {showIncome && (
        <div className="trend-legend">
          <span className="trend-legend-item">
            <span className="legend-dot" style={{ backgroundColor: '#269B70' }} />
            Income
          </span>
          <span className="trend-legend-item">
            <span className="legend-dot" style={{ backgroundColor: '#7138C5' }} />
            Expenses
          </span>
        </div>
      )}

      <div
        className={points.length > 8 ? 'trend-bars dense' : 'trend-bars'}
        role="img"
        aria-label="Monthly spending trend chart"
      >
        {points.map((pt) => {
          const expPct = maxVal > 0 ? (pt.expenses / maxVal) * 100 : 0;
          const incPct = maxVal > 0 ? (pt.income / maxVal) * 100 : 0;
          const isSelected = activePoint?.monthKey === pt.monthKey;

          return (
            <button
              key={pt.monthKey}
              type="button"
              className={isSelected ? 'trend-col on' : 'trend-col'}
              onClick={() => setSelectedKey(pt.monthKey)}
              aria-label={`${pt.label}: spent ${formatRupees(pt.expenses)}`}
            >
              <div className="trend-pair">
                {showIncome && (
                  <motion.div
                    className="trend-bar income"
                    initial={prefersReduced ? false : { scaleY: 0 }}
                    animate={{ scaleY: 1 }}
                    transition={{ duration: 0.25 }}
                    style={{ height: pt.income > 0 ? `${Math.max(6, incPct)}%` : '0%' }}
                  />
                )}
                <motion.div
                  className="trend-bar expense"
                  initial={prefersReduced ? false : { scaleY: 0 }}
                  animate={{ scaleY: 1 }}
                  transition={{ duration: 0.25 }}
                  style={{ height: pt.expenses > 0 ? `${Math.max(6, expPct)}%` : '0%' }}
                />
              </div>
              <span className="trend-label">{pt.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
