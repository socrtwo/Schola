/**
 * Terms in the order of time, and the number a further term gets.
 *
 * A term's own number begins the offering numbers (201, 202 …). Many schools
 * use the same one every year, 1 for each fall and 2 for each spring, so the
 * number does not say which term is earlier: only the dates do.
 */
import type { ID, ISODate, Term } from './model';
import { toDayNumber } from './schedule';
import { seasonOf, type Season } from './seasons';

type NamedTerm = Pick<Term, 'name' | 'sequence'> & Partial<Pick<Term, 'code' | 'startDate'>>;

const SEASON_BEGINS: Record<Season, string> = { winter: '01', spring: '03', summer: '06', fall: '09', autumn: '09' };
const QUARTER_BEGINS = ['01', '04', '07', '10'];

const quarterOf = (t: Pick<NamedTerm, 'name'>): number | null => Number(/^Q([1-4])\b/i.exec(t.name.trim())?.[1]) || null;

/** When a term begins: its first day, else about when, from a name such as "Spring 2027" or "Q3 2027". null: nothing says. */
export function termTime(t: NamedTerm): ISODate | null {
  if (t.startDate) return t.startDate;
  const year = /(?:^|\D)((?:19|20)\d\d)(?!\d)/.exec(t.name)?.[1];
  if (!year) return null;
  const quarter = quarterOf(t);
  const season = seasonOf({ name: t.name, code: t.code ?? '' });
  return `${year}-${quarter ? QUARTER_BEGINS[quarter - 1] : season ? SEASON_BEGINS[season] : '01'}-01`;
}

/** Oldest first. Terms that say nothing about their time come last, by their number. */
export function compareTerms(a: NamedTerm, b: NamedTerm): number {
  const [x, y] = [termTime(a), termTime(b)];
  const byTime = x === y ? 0 : x === null ? 1 : y === null ? -1 : x < y ? -1 : 1;
  return byTime || a.sequence - b.sequence || a.name.localeCompare(b.name);
}

export const termsByTime = <T extends NamedTerm>(terms: readonly T[]): T[] => [...terms].sort(compareTerms);
export const newestTermsFirst = <T extends NamedTerm>(terms: readonly T[]): T[] => termsByTime(terms).reverse();

/** Compares records by the time of their term; records without a term (or with an unknown one) come last. */
export function byTermTime(terms: readonly (NamedTerm & { id: ID })[]): (a: ID | null, b: ID | null) => number {
  const rank = new Map(termsByTime(terms).map((t, i) => [t.id as ID | null, i]));
  const of = (id: ID | null) => rank.get(id) ?? terms.length;
  return (a, b) => of(a) - of(b);
}

/** Two terms less than ten months apart belong to one year; null when that cannot be told. */
export function inOneYear(a: NamedTerm, b: NamedTerm): boolean | null {
  const [x, y] = [termTime(a), termTime(b)];
  return x === null || y === null ? null : Math.abs(toDayNumber(x) - toDayNumber(y)) < 300;
}

/** The part of the year a term is named after: a season or a quarter. */
function partOfYear(t: Pick<NamedTerm, 'name' | 'code'>): string | null {
  const quarter = quarterOf(t);
  if (quarter) return `Q${quarter}`;
  const season = seasonOf({ name: t.name, code: t.code ?? '' });
  return season === 'autumn' ? 'fall' : season;
}

/**
 * The number for a further term: the one its season had before, so that the
 * offering numbers are alike every year. A school that has counted on until
 * now (fall 1, spring 2, the next fall 3) goes on counting, and so do terms
 * that are not named after a part of the year.
 * `place`: which term of its year it is (1, 2 …), for a season that is new.
 */
export function numberForTerm(term: Pick<NamedTerm, 'name' | 'code'>, existing: readonly NamedTerm[], place?: number): number {
  const next = existing.reduce((m, t) => Math.max(m, t.sequence || 0), 0) + 1;
  const part = partOfYear(term);
  if (!part) return next;
  const before = new Map<string, number>();
  for (const t of termsByTime(existing)) {
    const p = partOfYear(t);
    if (!p) continue;
    if (before.has(p) && before.get(p) !== t.sequence) return next;
    before.set(p, t.sequence);
  }
  return before.get(part) ?? (place && !existing.some(t => t.sequence === place) ? place : next);
}
