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
