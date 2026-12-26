// src/db/tiffinPdf.ts
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { format } from 'date-fns';
import { type TiffinMonthSummary } from './queries';

export interface TiffinPdfDayRow {
  dateLabel: string;
  morningText: string;
  eveningText: string;
  extraText: string;
  totalPaise: number;
}

export interface TiffinPdfAdvanceRow {
  paidOnLabel: string;
  amountPaise: number;
  note: string;
}

export interface TiffinPdfInput {
  monthKey: string;
  monthLabel: string;
  advancePaise: number;
  carryForwardPaise?: number;
  carryForwardFromLabel?: string | null;
  advanceEntries?: TiffinPdfAdvanceRow[];
  summary: TiffinMonthSummary;
  leaveDatesFormatted: string[];
  dayRows: TiffinPdfDayRow[];
}

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN_X = 42;
const TOP_Y = 795;
const BOTTOM_Y = 50;

// Format integer paise into ASCII-safe 'Rs. X,XXX' for standard Type1 PDF fonts
function formatPdfRs(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const rupees = Math.abs(paise) / 100;
  return `${sign}Rs. ${rupees.toLocaleString('en-IN')}`;
}

// Escape special PDF literal string characters and strip non-ASCII bytes
function pdfEscape(text: string): string {
  const ascii = text.replace(/[^\x20-\x7E]/g, ' ');
  return ascii
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

// Wrap a list of items across lines within maxChars
function wrapItems(items: string[], maxChars: number): string[] {
  if (items.length === 0) return ['None'];
  const lines: string[] = [];
  let current = '';
  for (const item of items) {
    const candidate = current ? `${current}, ${item}` : item;
    if (candidate.length > maxChars && current) {
      lines.push(current);
      current = item;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

// Build a clean multi-page PDF 1.4 document string from monthly tiffin data
function buildPdfDocument(input: TiffinPdfInput): string {
  const pages: string[] = [];
  let cmds: string[] = [];
  let y = TOP_Y;

  function startNewPage() {
    if (cmds.length > 0) {
      pages.push(cmds.join('\n'));
    }
    cmds = [];
    y = TOP_Y;
  }

  function ensureSpace(needed: number) {
    if (y - needed < BOTTOM_Y) {
      startNewPage();
    }
  }

  function drawText(
    x: number,
    yPos: number,
    text: string,
    size = 10,
    bold = false
  ) {
    const font = bold ? 'F2' : 'F1';
    cmds.push(`BT /${font} ${size} Tf 1 0 0 1 ${x} ${yPos} Tm (${pdfEscape(text)}) Tj ET`);
  }

  function drawLine(x1: number, y1: number, x2: number, y2: number, gray = 0.82) {
    cmds.push(`${gray} G 0.6 w ${x1} ${y1} m ${x2} ${y2} l S 0 G`);
  }

  // Title Header
  drawText(MARGIN_X, y, `Monthly Mess / Tiffin Statement - ${input.monthLabel}`, 16, true);
  y -= 18;
  drawText(
    MARGIN_X,
    y,
    `Generated on ${format(new Date(), 'd MMM yyyy, h:mm a')}`,
    9,
    false
  );
  y -= 14;
  drawLine(MARGIN_X, y, PAGE_WIDTH - MARGIN_X, y, 0.7);
  y -= 22;

  // Monthly Calculation & Settlement Section
  drawText(MARGIN_X, y, 'Monthly Summary & Settlement', 12, true);
  y -= 18;

  const carryPaise = input.carryForwardPaise ?? 0;
  const totalCreditPaise = input.advancePaise + carryPaise;
  const balancePaise = input.summary.totalPaise - totalCreditPaise;
  const settlementLabel =
    balancePaise > 0
      ? 'Balance to Pay'
      : balancePaise < 0
        ? 'Remaining Advance (Carries Next Month)'
        : 'Settlement Status';
  const settlementValue =
    balancePaise > 0
      ? formatPdfRs(balancePaise)
      : balancePaise < 0
        ? formatPdfRs(Math.abs(balancePaise))
        : 'Settled (Rs. 0)';

  const summaryRows: [string, string, boolean][] = [
    [
      `Half Tiffins (${input.summary.halfCount})`,
      formatPdfRs(input.summary.halfPaise),
      false,
    ],
    [
      `Full Tiffins (${input.summary.fullCount})`,
      formatPdfRs(input.summary.fullPaise),
      false,
    ],
    [
      `Meal Breakdown (Morning: ${input.summary.morningCount}, Evening: ${input.summary.eveningCount}, Extra: ${input.summary.extraCount})`,
      `${input.summary.totalCount} total`,
      false,
    ],
    ['Active Tiffin Days', `${input.summary.activeDays} days`, false],
    ['Total Tiffin Bill', formatPdfRs(input.summary.totalPaise), true],
    ...(carryPaise > 0
      ? [
          [
            `Carry-Forward from ${input.carryForwardFromLabel || 'Last Month'}`,
            formatPdfRs(carryPaise),
            false,
          ] as [string, string, boolean],
        ]
      : []),
    ['Advance Paid This Month', formatPdfRs(input.advancePaise), false],
    [settlementLabel, settlementValue, true],
  ];

  for (const [label, val, isBold] of summaryRows) {
    ensureSpace(18);
    drawText(MARGIN_X, y, label, 10, isBold);
    drawText(PAGE_WIDTH - MARGIN_X - 110, y, val, 10, isBold);
    y -= 16;
  }

  const advEntries = input.advanceEntries ?? [];
  if (advEntries.length > 0) {
    ensureSpace(24);
    y -= 4;
    drawText(MARGIN_X, y, `Advance Payments (${advEntries.length})`, 10.5, true);
    y -= 15;
    for (const adv of advEntries) {
      ensureSpace(16);
      const notePart = adv.note ? ` (${adv.note})` : '';
      drawText(MARGIN_X + 10, y, `${adv.paidOnLabel}${notePart}`, 9.5, false);
      drawText(PAGE_WIDTH - MARGIN_X - 110, y, formatPdfRs(adv.amountPaise), 9.5, false);
      y -= 14;
    }
  }

  y -= 6;
  drawLine(MARGIN_X, y, PAGE_WIDTH - MARGIN_X, y, 0.85);
  y -= 20;

  // Leaves Section
  ensureSpace(36);
  drawText(
    MARGIN_X,
    y,
    `Leaves / No-Tiffin Days (${input.leaveDatesFormatted.length})`,
    12,
    true
  );
  y -= 16;

  const leaveLines = wrapItems(input.leaveDatesFormatted, 84);
  for (const line of leaveLines) {
    ensureSpace(16);
    drawText(MARGIN_X, y, line, 9.5, false);
    y -= 14;
  }

  y -= 8;
  drawLine(MARGIN_X, y, PAGE_WIDTH - MARGIN_X, y, 0.85);
  y -= 20;

  // Day-by-Day Tiffin Log Table
  ensureSpace(40);
  drawText(MARGIN_X, y, `Daily Tiffin Log (${input.dayRows.length} days)`, 12, true);
  y -= 18;

  const colDate = MARGIN_X;
  const colMorning = MARGIN_X + 120;
  const colEvening = MARGIN_X + 225;
  const colExtra = MARGIN_X + 330;
  const colTotal = PAGE_WIDTH - MARGIN_X - 70;

  function drawTableHeader() {
    drawText(colDate, y, 'Date', 9.5, true);
    drawText(colMorning, y, 'Morning', 9.5, true);
    drawText(colEvening, y, 'Evening', 9.5, true);
    drawText(colExtra, y, 'Extra', 9.5, true);
    drawText(colTotal, y, 'Total', 9.5, true);
    y -= 6;
    drawLine(MARGIN_X, y, PAGE_WIDTH - MARGIN_X, y, 0.7);
    y -= 14;
  }

  if (input.dayRows.length === 0) {
    drawText(MARGIN_X, y, 'No tiffins logged for this month.', 9.5, false);
  } else {
    drawTableHeader();
    for (const row of input.dayRows) {
      if (y - 18 < BOTTOM_Y) {
        startNewPage();
        drawTableHeader();
      }
      drawText(colDate, y, row.dateLabel, 9.5, false);
      drawText(colMorning, y, row.morningText, 9.5, false);
      drawText(colEvening, y, row.eveningText, 9.5, false);
      drawText(colExtra, y, row.extraText, 9.5, false);
      drawText(colTotal, y, formatPdfRs(row.totalPaise), 9.5, true);
      y -= 16;
    }
  }

  pages.push(cmds.join('\n'));

  // Assemble PDF 1.4 objects with exact byte offsets for xref
  const objects: string[] = [];
  const pageObjIds: number[] = [];

  // 1: Catalog, 2: Pages placeholder, 3: Helvetica, 4: Helvetica-Bold
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push(''); // Index 1 reserved for Pages object 2
  objects.push(
    '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n'
  );
  objects.push(
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n'
  );

  let nextId = 5;
  for (const streamBody of pages) {
    const contentId = nextId++;
    const pageId = nextId++;
    pageObjIds.push(pageId);

    objects.push(
      `${contentId} 0 obj\n<< /Length ${streamBody.length} >>\nstream\n${streamBody}\nendstream\nendobj\n`
    );
    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );
  }

  const kids = pageObjIds.map((id) => `${id} 0 R`).join(' ');
  objects[1] = `2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${pageObjIds.length} >>\nendobj\n`;

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  return pdf;
}

// Generate the monthly mess PDF in cache and open the native Share sheet
export async function exportTiffinPdfAndShare(
  input: TiffinPdfInput
): Promise<string> {
  const pdfString = buildPdfDocument(input);
  const base64Data = globalThis.btoa(pdfString);
  const fileName = `tiffin-bill-${input.monthKey}.pdf`;

  const written = await Filesystem.writeFile({
    path: fileName,
    data: base64Data,
    directory: Directory.Cache,
  });

  await Share.share({
    title: `Tiffin Bill - ${input.monthLabel}`,
    files: [written.uri],
    dialogTitle: 'Export monthly mess PDF',
  });

  return fileName;
}
