// src/db/expenseExport.ts
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { format } from 'date-fns';
import { type CategorySpend, type Expense } from './queries';

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN_X = 42;
const TOP_Y = 795;
const BOTTOM_Y = 50;

function csvCell(value: string): string {
  const escaped = value.replace(/"/g, '""');
  return `"${escaped}"`;
}

function formatPdfRs(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const rupees = Math.abs(paise) / 100;
  return `${sign}Rs. ${rupees.toLocaleString('en-IN')}`;
}

function pdfEscape(text: string): string {
  const ascii = text.replace(/[^\x20-\x7E]/g, ' ');
  return ascii
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen - 3) + '...';
}

// Export expenses for a period to a UTF-8 CSV file in cache and open the Android Share sheet
export async function exportExpensesCsvAndShare(
  expenses: Expense[],
  periodLabel: string,
  fileSlug: string
): Promise<string> {
  const lines: string[] = [
    ['Date', 'Time', 'Category', 'Payment Mode', 'Description', 'Notes', 'Amount (INR)'].join(','),
  ];

  let totalPaise = 0;
  const chronological = [...expenses].reverse();
  for (const tx of chronological) {
    totalPaise += tx.amount;
    const d = new Date(tx.spent_at);
    lines.push(
      [
        csvCell(format(d, 'yyyy-MM-dd')),
        csvCell(format(d, 'HH:mm')),
        csvCell(tx.category_name),
        csvCell(tx.payment_mode ?? 'UPI'),
        csvCell(tx.note),
        csvCell(tx.details || ''),
        (tx.amount / 100).toFixed(2),
      ].join(',')
    );
  }

  lines.push(
    [
      csvCell('TOTAL'),
      csvCell(periodLabel),
      csvCell(''),
      csvCell(''),
      csvCell(`${expenses.length} transactions`),
      csvCell(''),
      (totalPaise / 100).toFixed(2),
    ].join(',')
  );

  const fileName = `expenses-${fileSlug}.csv`;
  const written = await Filesystem.writeFile({
    path: fileName,
    data: '\uFEFF' + lines.join('\r\n'),
    directory: Directory.Cache,
    encoding: Encoding.UTF8,
  });

  await Share.share({
    title: `Expenses - ${periodLabel}`,
    files: [written.uri],
    dialogTitle: 'Export expenses CSV',
  });

  return fileName;
}

// Build a clean multi-page PDF 1.4 expense statement
function buildExpensesPdf(
  expenses: Expense[],
  periodLabel: string,
  totalSpentPaise: number,
  categoryTotals: CategorySpend[]
): string {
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

  function drawText(x: number, yPos: number, text: string, size = 10, bold = false) {
    const font = bold ? 'F2' : 'F1';
    cmds.push(`BT /${font} ${size} Tf 1 0 0 1 ${x} ${yPos} Tm (${pdfEscape(text)}) Tj ET`);
  }

  function drawLine(x1: number, y1: number, x2: number, y2: number, gray = 0.82) {
    cmds.push(`${gray} G 0.6 w ${x1} ${y1} m ${x2} ${y2} l S 0 G`);
  }

  drawText(MARGIN_X, y, `Expense Statement - ${periodLabel}`, 16, true);
  y -= 18;
  drawText(
    MARGIN_X,
    y,
    `Generated on ${format(new Date(), 'd MMM yyyy, h:mm a')} | ${expenses.length} transactions`,
    9,
    false
  );
  y -= 14;
  drawLine(MARGIN_X, y, PAGE_WIDTH - MARGIN_X, y, 0.7);
  y -= 22;

  drawText(MARGIN_X, y, 'Total Spent', 11, true);
  drawText(PAGE_WIDTH - MARGIN_X - 110, y, formatPdfRs(totalSpentPaise), 12, true);
  y -= 20;

  if (categoryTotals.length > 0) {
    drawText(MARGIN_X, y, 'Category Breakdown', 11, true);
    y -= 16;
    for (const cat of categoryTotals) {
      ensureSpace(16);
      const pct =
        totalSpentPaise > 0 ? Math.round((cat.total / totalSpentPaise) * 100) : 0;
      drawText(MARGIN_X, y, `${cat.category_name} (${pct}%)`, 9.5, false);
      drawText(PAGE_WIDTH - MARGIN_X - 110, y, formatPdfRs(cat.total), 9.5, true);
      y -= 14;
    }
    y -= 6;
    drawLine(MARGIN_X, y, PAGE_WIDTH - MARGIN_X, y, 0.85);
    y -= 18;
  }

  ensureSpace(36);
  drawText(MARGIN_X, y, 'Transactions', 11, true);
  y -= 16;

  const colDate = MARGIN_X;
  const colCat = MARGIN_X + 86;
  const colDesc = MARGIN_X + 170;
  const colAmt = PAGE_WIDTH - MARGIN_X - 75;

  function drawTableHeader() {
    drawText(colDate, y, 'Date', 9.5, true);
    drawText(colCat, y, 'Category', 9.5, true);
    drawText(colDesc, y, 'Description', 9.5, true);
    drawText(colAmt, y, 'Amount', 9.5, true);
    y -= 6;
    drawLine(MARGIN_X, y, PAGE_WIDTH - MARGIN_X, y, 0.7);
    y -= 14;
  }

  if (expenses.length === 0) {
    drawText(MARGIN_X, y, 'No expenses recorded for this period.', 9.5, false);
  } else {
    drawTableHeader();
    const chronological = [...expenses].reverse();
    for (const tx of chronological) {
      if (y - 16 < BOTTOM_Y) {
        startNewPage();
        drawTableHeader();
      }
      const d = new Date(tx.spent_at);
      drawText(colDate, y, format(d, 'd MMM yyyy'), 9, false);
      drawText(colCat, y, truncateText(tx.category_name, 13), 9, false);
      drawText(colDesc, y, truncateText(tx.note, 36), 9, false);
      drawText(colAmt, y, formatPdfRs(tx.amount), 9, true);
      y -= 15;
    }
  }

  pages.push(cmds.join('\n'));

  const objects: string[] = [];
  const pageObjIds: number[] = [];
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push('');
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
  objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n');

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

// Export expenses for a period to a PDF file in cache and open the Android Share sheet
export async function exportExpensesPdfAndShare(
  expenses: Expense[],
  periodLabel: string,
  fileSlug: string,
  totalSpentPaise: number,
  categoryTotals: CategorySpend[]
): Promise<string> {
  const pdfString = buildExpensesPdf(
    expenses,
    periodLabel,
    totalSpentPaise,
    categoryTotals
  );
  const base64Data = globalThis.btoa(pdfString);
  const fileName = `expenses-${fileSlug}.pdf`;

  const written = await Filesystem.writeFile({
    path: fileName,
    data: base64Data,
    directory: Directory.Cache,
  });

  await Share.share({
    title: `Expenses - ${periodLabel}`,
    files: [written.uri],
    dialogTitle: 'Export expenses PDF',
  });

  return fileName;
}
