/**
 * Escape a value per RFC 4180: wrap in quotes, double any embedded quotes.
 * Text that a spreadsheet would execute as a formula (leading = + - @, tab or
 * CR) is prefixed with an apostrophe; registrant-typed names and notes end up
 * in these exports, so they must never be evaluated. Real numbers pass through.
 */
function escapeCell(value: string | number): string {
  let s = String(value);
  const isNumeric = typeof value === 'number' || /^[+-]?\d+(\.\d+)?$/.test(s);
  if (!isNumeric && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/** Build the CSV text (exported separately so it can be tested). */
export function toCSV(rows: (string | number)[][]): string {
  return rows.map(r => r.map(escapeCell).join(',')).join('\r\n');
}

/** Build a CSV string and trigger a browser download of it. */
export function downloadCSV(filename: string, rows: (string | number)[][]): void {
  // Leading BOM so Excel opens the file as UTF-8.
  const blob = new Blob(['﻿' + toCSV(rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke later: some browsers cancel the download if the URL dies immediately.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
