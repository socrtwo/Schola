/** How report values are written: for reading, and plainly for a CSV file. */
import { centsToDecimal, formatCents } from '../money';
import { formatShortDate, formatTime } from '../schedule';
import { isISODate } from '../text';
import type { CellValue, ValueType } from './types';

export const isNumeric = (t: ValueType): boolean => t === 'count' || t === 'number' || t === 'money' || t === 'percent';

export function formatNumber(n: number, decimals = 0): string {
  const [whole, frac] = Math.abs(n).toFixed(decimals).split('.');
  const text = `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${frac && Number(frac) ? `.${frac.replace(/0+$/, '')}` : ''}`;
  return n < 0 && text !== '0' ? `-${text}` : text;
}

/** "Dec 28, 2026, 3:05 PM" on this device's clock. */
export function formatMoment(m: string): string {
  const d = new Date(m);
  if (Number.isNaN(d.getTime())) return m;
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).replace(/\u202f/g, ' ');
}

/** What a person reads. Empty values are ''. */
export function formatValue(v: CellValue, type: ValueType): string {
  if (v === null) return '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number') {
    if (type === 'money') return formatCents(v);
    if (type === 'percent') return `${formatNumber(v * 100, Math.abs(v) < 0.1 && v !== 0 ? 1 : 0)}%`;
    return formatNumber(v, Number.isInteger(v) ? 0 : 2);
  }
  if (type === 'date' && isISODate(v)) return formatShortDate(v);
  if (type === 'moment' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return formatMoment(v);
  if (type === 'time' && /^\d{2}:\d{2}/.test(v)) return formatTime(v);
  return v;
}

/** What a spreadsheet program reads as a number or a date: 85.00, 0.83, 2026-09-08. */
export function plainValue(v: CellValue, type: ValueType): string | number {
  if (v === null) return '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number') return type === 'money' ? centsToDecimal(v) : type === 'percent' ? Math.round(v * 10000) / 10000 : v;
  if (type === 'moment' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return formatMoment(v);
  if (type === 'time' && /^\d{2}:\d{2}/.test(v)) return formatTime(v);
  return v;
}
