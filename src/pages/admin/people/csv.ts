/** CSV files in and out, for the People, Payments and Expenses screens. */
import { localISODate } from '../../../core/text';

/**
 * One cell per RFC 4180. Text a spreadsheet would run as a formula (starting
 * with = + - @, tab or CR) gets a leading apostrophe; plain numbers pass.
 */
function cell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '""';
  let s = String(value);
  const numeric = typeof value === 'number' || /^[+-]?\d+(\.\d+)?$/.test(s);
  if (!numeric && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function toCsv(rows: readonly (readonly (string | number | boolean | null | undefined)[])[]): string {
  return rows.map(r => r.map(cell).join(',')).join('\r\n');
}

/** Start a download of the rows as a CSV file. Returns false when this device cannot save files this way. */
export function downloadCsv(fileName: string, rows: readonly (readonly (string | number | boolean | null | undefined)[])[]): boolean {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return false;
  const blob = new Blob(['\uFEFF' + toCsv(rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

/** "schola-people-2026-12-20.csv" */
export function datedFileName(stem: string): string {
  return `${stem}-${localISODate()}.csv`;
}

/** Read a chosen file as text. */
export function readTextFile(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'));
    reader.readAsText(file);
  });
}
