/**
 * CSV export for the rosters, weekly-email and report screens.
 *
 * Text that a spreadsheet would run as a formula (leading = + - @, tab or
 * carriage return) is prefixed with an apostrophe: names and notes typed by
 * registrants end up in these files and must never be evaluated. Plain
 * numbers pass through unchanged.
 */
export type Cell = string | number | boolean | null | undefined;

function escapeCell(value: Cell): string {
  if (value === null || value === undefined) return '""';
  let s = String(value);
  const numeric = typeof value === 'number' || /^[+-]?\d+(\.\d+)?$/.test(s);
  if (!numeric && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/** RFC 4180 text, CRLF line ends. */
export function toCsv(rows: readonly (readonly Cell[])[]): string {
  return rows.map(r => r.map(escapeCell).join(',')).join('\r\n');
}

/** Something every operating system accepts as a file name. */
export function fileSlug(text: string, fallback = 'export'): string {
  const slug = text.replace(/[\\/:*?"<>|#%&{}$!'@+`=]+/g, ' ').trim().replace(/[\s.]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return slug.slice(0, 80) || fallback;
}
