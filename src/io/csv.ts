import Papa from 'papaparse';

export type Cell = string | number | boolean | null | undefined;

/**
 * Spreadsheet programs run a cell as a formula when it starts with = + - or @.
 * A registrant could type such text into a name or notes box, so text cells
 * that start that way get a leading apostrophe, which makes them plain text.
 * Ordinary numbers (including negative amounts) are left alone.
 */
export function neutralizeCell(value: Cell): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  const s = String(value);
  if (/^-?\d+(\.\d+)?$/.test(s)) return s;
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

/** Undo `neutralizeCell` when reading a file this program wrote. */
export function restoreCell(value: string): string {
  return /^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value;
}

function quote(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** Build CSV text (RFC 4180: CRLF line ends, quotes doubled). */
export function toCSV(rows: Cell[][]): string {
  return rows.map(r => r.map(c => quote(neutralizeCell(c))).join(',')).join('\r\n') + '\r\n';
}

export interface ParsedCsv {
  /** Header names exactly as written in the file. */
  headers: string[];
  /** One object per data row, keyed by lower-cased, trimmed header. */
  rows: Record<string, string>[];
  errors: string[];
}

/** Read CSV text. Header names are matched case-insensitively by callers. */
export function parseCSV(text: string): ParsedCsv {
  const result = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), { skipEmptyLines: 'greedy' });
  const data = result.data.filter(r => Array.isArray(r));
  if (data.length === 0) return { headers: [], rows: [], errors: ['The file is empty.'] };
  const headers = data[0].map(h => String(h ?? '').trim());
  const keys = headers.map(h => h.toLowerCase());
  const rows = data.slice(1).map(r => {
    const row: Record<string, string> = {};
    keys.forEach((k, i) => { if (k && !(k in row)) row[k] = restoreCell(String(r[i] ?? '').trim()); });
    return row;
  });
  const errors = result.errors
    .filter(e => e.type !== 'Delimiter')
    .slice(0, 5)
    .map(e => `Line ${(e.row ?? 0) + 1}: ${e.message}`);
  return { headers, rows, errors };
}

/** First non-empty value among several possible column names ("-" counts as empty). */
export function pick(row: Record<string, string>, ...names: string[]): string {
  for (const n of names) {
    const v = row[n];
    if (v !== undefined && v !== '' && v !== '-') return v;
  }
  return '';
}

/** Offer a text file for download. Returns false if the browser would not start it. */
export function downloadText(fileName: string, text: string, mime: string): boolean {
  try {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return true;
  } catch {
    return false;
  }
}

/** Download rows as a CSV file that Excel opens correctly (UTF-8 with a byte-order mark). */
export function downloadCSV(fileName: string, rows: Cell[][]): boolean {
  return downloadText(fileName, `\uFEFF${toCSV(rows)}`, 'text/csv;charset=utf-8');
}
