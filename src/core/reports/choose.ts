/** Which records a report takes: terms, a period, and conditions. */
import { fiscalYearLabel, fiscalYearOf, fiscalYearRange, financeRules } from '../finance';
import type { ISODate, Term } from '../model';
import { parseMoney } from '../money';
import { addDays, formatShortDate, toDayNumber } from '../schedule';
import { isISODate } from '../text';
import { localDay, type ReportContext } from './context';
import type { ReportField } from './subjects';
import { TERM_NONE, type CellValue, type Filter, type FilterOp, type Period, type PeriodPreset, type TermChoice, type ValueType } from './types';

// ── Terms ───────────────────────────────────────────────────────────────────

/** The chosen terms, oldest first; null in the list = "no term". The whole answer is null for "all terms". */
export function chosenTerms(choice: TermChoice, cx: ReportContext): (Term | null)[] | null {
  if (choice.mode === 'all') return null;
  const all = cx.termsInOrder();
  const current = cx.currentTerm();
  if (choice.mode === 'chosen') {
    const ids = new Set(choice.ids ?? []);
    return [...all.filter(t => ids.has(t.id)), ...(ids.has(TERM_NONE) ? [null] : [])];
  }
  if (!current) return null;
  const upTo = all.slice(0, all.indexOf(current) + 1);
  switch (choice.mode) {
    case 'current': return [current];
    case 'begun': return [upTo.filter(t => t.startDate && t.startDate <= cx.today).pop() ?? current];
    case 'current-previous': return upTo.slice(-2);
    case 'latest': return upTo.slice(-Math.max(1, Math.min(20, Math.floor(choice.count ?? 4))));
    case 'same-season': { const before = yearEarlier(current, upTo); return before ? [before, current] : [current]; }
  }
}

/** The term that began about a year before this one (within 45 days). */
export function yearEarlier(term: Term, terms: readonly Term[]): Term | null {
  if (!term.startDate) return null;
  const target = toDayNumber(term.startDate) - 365;
  const near = terms.filter(t => t.id !== term.id && t.startDate).map(t => ({ t, off: Math.abs(toDayNumber(t.startDate!) - target) })).filter(x => x.off <= 45);
  return near.sort((a, b) => a.off - b.off)[0]?.t ?? null;
}

export const TERM_MODES: Record<TermChoice['mode'], string> = {
  current: 'The current term',
  begun: 'The latest term that has begun',
  'current-previous': 'The current term and the one before it',
  'same-season': 'The current term and the same term a year earlier',
  latest: 'The latest terms',
  all: 'All terms',
  chosen: 'Terms I choose',
};

// ── Periods ─────────────────────────────────────────────────────────────────

export const PERIODS: Record<PeriodPreset, string> = {
  'this-month': 'This month', 'last-month': 'Last month', 'this-year': 'This calendar year', 'last-year': 'Last calendar year',
  'this-fiscal-year': 'This fiscal year', 'last-fiscal-year': 'Last fiscal year', 'last-12-months': 'The last 12 months',
  'last-30-days': 'The last 30 days', 'next-30-days': 'The next 30 days', between: 'Between two dates',
};

const monthStart = (y: number, m: number): ISODate => new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 10);

export function periodRange(p: Period, today: ISODate, fiscalStartMonth: number): { from: ISODate | null; to: ISODate | null } {
  const [y, m] = today.split('-').map(Number);
  const months = (from: number, to: number) => ({ from: monthStart(y, m + from), to: addDays(monthStart(y, m + to), -1) });
  switch (p.preset) {
    case 'this-month': return months(0, 1);
    case 'last-month': return months(-1, 0);
    case 'last-12-months': return months(-11, 1);
    case 'this-year': return { from: `${y}-01-01`, to: `${y}-12-31` };
    case 'last-year': return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
    case 'this-fiscal-year': return fiscalYearRange(fiscalYearOf(today, fiscalStartMonth), fiscalStartMonth);
    case 'last-fiscal-year': return fiscalYearRange(fiscalYearOf(today, fiscalStartMonth) - 1, fiscalStartMonth);
    case 'last-30-days': return { from: addDays(today, -29), to: today };
    case 'next-30-days': return { from: today, to: addDays(today, 29) };
    case 'between': return { from: isISODate(p.from) ? p.from : null, to: isISODate(p.to) ? p.to : null };
  }
}

export const fiscalStart = (cx: ReportContext): number => financeRules(cx.settings).fiscalYearStartMonth;

export function describePeriod(p: Period, label: string, cx: ReportContext): string {
  const { from, to } = periodRange(p, cx.today, fiscalStart(cx));
  if (!from && !to) return '';
  const range = from && to ? `${formatShortDate(from)} to ${formatShortDate(to)}` : from ? `from ${formatShortDate(from)}` : `until ${formatShortDate(to!)}`;
  const fiscal = p.preset === 'this-fiscal-year' || p.preset === 'last-fiscal-year';
  const name = fiscal ? `fiscal year ${fiscalYearLabel(fiscalYearOf(from!, fiscalStart(cx)), fiscalStart(cx))}, ` : '';
  return `${label}: ${name}${range}`;
}

/** The calendar day of a date or moment. */
export const dayOfValue = (v: CellValue, type: ValueType): ISODate | null =>
  (typeof v !== 'string' ? null : type === 'moment' ? localDay(v) : isISODate(v) ? v : null);

// ── Conditions ──────────────────────────────────────────────────────────────

const TEXT_OPS: readonly FilterOp[] = ['contains', 'contains-not', 'is', 'is-not', 'starts', 'empty', 'not-empty'];
const NUMBER_OPS: readonly FilterOp[] = ['is', 'is-not', 'more', 'at-least', 'less', 'at-most', 'between', 'empty', 'not-empty'];
const DATE_OPS: readonly FilterOp[] = ['at-least', 'at-most', 'between', 'is', 'empty', 'not-empty'];

export function filterOps(type: ValueType): readonly FilterOp[] {
  switch (type) {
    case 'text': return TEXT_OPS;
    case 'longtext': return ['contains', 'contains-not', 'empty', 'not-empty'];
    case 'choice': return ['is', 'is-not', 'empty', 'not-empty'];
    case 'yesno': return ['yes', 'no', 'empty', 'not-empty'];
    case 'date': case 'moment': case 'time': return DATE_OPS;
    default: return NUMBER_OPS;
  }
}

export function opWords(op: FilterOp, type: ValueType): string {
  const dates = type === 'date' || type === 'moment' || type === 'time';
  switch (op) {
    case 'is': return 'is';
    case 'is-not': return 'is not';
    case 'contains': return 'contains';
    case 'contains-not': return 'does not contain';
    case 'starts': return 'starts with';
    case 'more': return 'is more than';
    case 'at-least': return dates ? (type === 'time' ? 'is at or after' : 'is on or after') : 'is at least';
    case 'less': return 'is less than';
    case 'at-most': return dates ? (type === 'time' ? 'is at or before' : 'is on or before') : 'is at most';
    case 'between': return 'is between';
    case 'empty': return 'is empty';
    case 'not-empty': return 'is filled in';
    case 'yes': return 'is Yes';
    case 'no': return 'is No';
  }
}

export const valuesNeeded = (op: FilterOp): 0 | 1 | 2 => (op === 'empty' || op === 'not-empty' || op === 'yes' || op === 'no' ? 0 : op === 'between' ? 2 : 1);

/** What was typed, as a value to compare with; undefined when it cannot be read. */
export function parseTyped(text: string | undefined, type: ValueType): string | number | undefined {
  const s = (text ?? '').trim();
  if (s === '') return undefined;
  switch (type) {
    case 'money': return parseMoney(s, { allowNegative: true }) ?? undefined;
    case 'percent': { const n = Number(s.replace(/[%\s,]/g, '')); return Number.isFinite(n) ? n / 100 : undefined; }
    case 'count': case 'number': { const n = Number(s.replace(/,/g, '')); return Number.isFinite(n) ? n : undefined; }
    case 'date': case 'moment': return isISODate(s) ? s : undefined;
    case 'time': return /^\d{2}:\d{2}$/.test(s) ? s : undefined;
    default: return s;
  }
}

/** Lower case, single spaces, without accents: how text is compared. */
export const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Why a condition cannot be used as it stands, or null. */
export function filterProblem(f: Filter, field: ReportField): string | null {
  if (!filterOps(field.type).includes(f.op)) return `“${field.label}” cannot be compared in that way. Choose the condition again.`;
  const n = valuesNeeded(f.op);
  if (n === 0) return null;
  if (n === 2) {
    const typed = [f.values?.[0], f.values?.[1]].map(v => (v?.trim() ? parseTyped(v, field.type) ?? NaN : null));
    if (typed.every(v => v === null)) return `Fill in the condition on “${field.label}”.`;
    return typed.some(v => Number.isNaN(v)) ? `The condition on “${field.label}” has something that cannot be read as ${valueKind(field.type)}.` : null;
  }
  const given = (f.values ?? []).filter(v => v.trim() !== '');
  if (given.length === 0) return `Fill in the condition on “${field.label}”.`;
  return given.some(v => parseTyped(v, field.type) === undefined) ? `The condition on “${field.label}” has something that cannot be read as ${valueKind(field.type)}.` : null;
}

const valueKind = (t: ValueType) => ({ money: 'an amount of money', percent: 'a percentage', count: 'a number', number: 'a number', date: 'a date', moment: 'a date', time: 'a time' } as Partial<Record<ValueType, string>>)[t] ?? 'text';

export function passes(f: Filter, field: ReportField, r: unknown, cx: ReportContext): boolean {
  let v = field.read(r, cx);
  if (f.op === 'empty') return v === null;
  if (f.op === 'not-empty') return v !== null;
  if (f.op === 'yes') return v === true;
  if (f.op === 'no') return v === false;
  if (field.type === 'moment') v = dayOfValue(v, 'moment');
  const typed = (f.values ?? []).map(x => parseTyped(x, field.type));
  const wanted = typed.filter((x): x is string | number => x !== undefined);
  const texts = field.type === 'text' || field.type === 'longtext';
  const equal = (w: string | number) => (texts && typeof v === 'string' ? fold(v) === fold(String(w)) : v === w);
  switch (f.op) {
    case 'is': return v !== null && wanted.some(equal);
    case 'is-not': return !(v !== null && wanted.some(equal));
    case 'contains': return typeof v === 'string' && wanted.some(w => fold(v as string).includes(fold(String(w))));
    case 'contains-not': return !(typeof v === 'string' && wanted.some(w => fold(v as string).includes(fold(String(w)))));
    case 'starts': return typeof v === 'string' && wanted.some(w => fold(v as string).startsWith(fold(String(w))));
  }
  if (v === null || typeof v === 'boolean') return false;
  const [a, b] = typed;
  switch (f.op) {
    case 'more': return a !== undefined && v > a;
    case 'at-least': return a !== undefined && v >= a;
    case 'less': return a !== undefined && v < a;
    case 'at-most': return a !== undefined && v <= a;
    case 'between': return (a === undefined || v >= a) && (b === undefined || v <= b);
    default: return false;
  }
}

