/**
 * Offering numbers for another term by changing only some of their characters:
 * 101, 102, 150 become 201, 202, 250 when the first character becomes 2.
 * Any places can change: a prefix, a suffix, or something in the middle.
 */
import type { Term } from './model';
import { meansSeason, seasonLike, seasonOf } from './seasons';

/** Neighbouring places that change together. */
export interface Run {
  /** The place nearest to the side they are counted from; the first place is 0. */
  at: number;
  length: number;
}

export interface NumberChange {
  /** The side places are counted from. It matters when the numbers are not all equally long. */
  side: 'start' | 'end';
  /** What is written in each run; it may be longer or shorter than what was there. */
  runs: readonly (Run & { to: string })[];
  /** The number the places were chosen on: only numbers that have the same characters there are changed. */
  sample?: string;
  /** Added in front of and behind the number. */
  before: string;
  after: string;
}

/** Runs of neighbouring places, from left to right. */
export function runsOf(places: Iterable<number>, side: NumberChange['side']): Run[] {
  const runs: Run[] = [];
  for (const p of [...new Set(places)].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last && p === last.at + last.length) last.length += 1;
    else runs.push({ at: p, length: 1 });
  }
  return side === 'start' ? runs : runs.reverse();
}

/** Where a run begins in a number of this length, counted from the left; negative when the number is too short. */
const leftOf = (run: Run, side: NumberChange['side'], length: number): number =>
  (side === 'start' ? (run.at + run.length <= length ? run.at : -1) : length - run.at - run.length);

/** The characters of a run in a number, or '' when the number is too short for it. */
export function charactersAt(number: string, run: Run, side: NumberChange['side']): string {
  const chars = [...number.trim()];
  const left = leftOf(run, side, chars.length);
  return left < 0 ? '' : chars.slice(left, left + run.length).join('');
}

const kindOf = (c: string | undefined): 'letter' | 'figure' | null => (!c ? null : /\p{L}/u.test(c) ? 'letter' : /\d/.test(c) ? 'figure' : null);

/** The number has the same characters in a run as the sample, and a word of its own where the sample has one: the SP of SPECIAL is not the SP of SP-1. */
function sameThere(number: string, sample: string, run: Run, side: NumberChange['side']): boolean {
  if (charactersAt(number, run, side).toLowerCase() !== charactersAt(sample, run, side).toLowerCase()) return false;
  /** Whether the word or figure goes on before the run, and after it. */
  const goesOn = (text: string) => {
    const chars = [...text.trim()];
    const left = leftOf(run, side, chars.length);
    const right = left + run.length;
    const joined = (inside: string, outside: string | undefined) => kindOf(inside) !== null && kindOf(inside) === kindOf(outside);
    return [joined(chars[left], chars[left - 1]), joined(chars[right - 1], chars[right])];
  };
  const [here, there] = [goesOn(number), goesOn(sample)];
  return !(here[0] && !there[0]) && !(here[1] && !there[1]);
}

/** The new number; null when the old one has something else, or nothing, in one of the places: SPECIAL-1 is not in spring. */
export function changeNumber(number: string, change: NumberChange): string | null {
  const chars = [...number.trim()];
  if (!chars.length) return '';
  const spots = change.runs.map(r => ({ left: leftOf(r, change.side, chars.length), length: r.length, to: r.to }));
  if (spots.some(s => s.left < 0) || change.runs.some(r => change.sample !== undefined && !sameThere(number, change.sample, r, change.side))) return null;
  let out = '';
  for (let i = 0; i < chars.length;) {
    const spot = spots.find(s => s.left === i);
    out += spot ? spot.to : chars[i];
    i += spot ? spot.length : 1;
  }
  return `${change.before}${out}${change.after}`.trim();
}

type TermParts = Pick<Term, 'sequence' | 'code' | 'startDate'> & { name?: string };

/** Characters of a number that stand for its term, counted from the left, and what stands for the other term. */
interface TermPart { at: number; length: number; is: string }

const size = (text: string) => [...text].length;

/** Where a term's code stands in a number: not in the middle of a word or of a longer figure. -1 when it is not there. */
function codeIn(text: string, code: string): number {
  const letter = (c: string | undefined) => !!c && /\p{L}/u.test(c);
  const figure = (c: string | undefined) => !!c && /\d/.test(c);
  for (let i = text.indexOf(code); i >= 0; i = text.indexOf(code, i + 1)) {
    const [before, after] = [text[i - 1], text[i + code.length]];
    const begins = !(letter(code[0]) && letter(before)) && !(figure(code[0]) && figure(before));
    // At the very beginning the count may follow without a space: F26101.
    const ends = !(letter(code.at(-1)) && letter(after)) && !(i > 0 && figure(code.at(-1)) && figure(after));
    if (begins && ends) return i;
  }
  return -1;
}

/**
 * What stands for the old term in one number: the term's code, or its season
 * in any usual spelling, its year, and its own number at the very beginning.
 * Only what is different for the new term is listed.
 */
function termPartsOf(number: string, from: TermParts, to: TermParts): TermPart[] {
  const text = number.trim();
  const part = (index: number, was: string, is: string): TermPart[] => (was === is ? [] : [{ at: size(text.slice(0, index)), length: size(was), is }]);

  const parts: TermPart[] = [];
  const [code, newCode] = [from.code?.trim() ?? '', to.code?.trim() ?? ''];
  const codeAt = code && newCode && code !== newCode ? codeIn(text, code) : -1;
  if (codeAt >= 0) parts.push(...part(codeAt, code, newCode));
  const codeEnd = codeAt < 0 ? -1 : codeAt + code.length;

  const year = (t: TermParts) => t.startDate?.slice(0, 4) ?? '';
  const years: [string, string][] = year(from) && year(to) ? [[year(from), year(to)], [year(from).slice(2), year(to).slice(2)]] : [];
  const [season, newSeason] = [seasonOf(from), seasonOf(to)];
  const [seq, newSeq] = [String(from.sequence), String(to.sequence)];
  let atBeginning: TermPart[] = [];
  // The code says which season it is, and the year too when it has figures.
  let seasonSeen = codeAt >= 0;
  let yearSeen = seasonSeen && /\d/.test(code);
  let afterSeason = false;
  for (const m of text.matchAll(/\p{L}+|\d+/gu)) {
    const [run, index] = [m[0], m.index];
    if (index >= codeAt && index < codeEnd) continue;
    afterSeason ||= index === codeEnd;
    if (!/\d/.test(run)) {
      afterSeason = !seasonSeen && !!season && !!newSeason && meansSeason(run, season);
      if (!afterSeason) continue;
      parts.push(...part(index, run, seasonLike(run, newSeason!)));
      seasonSeen = true;
      continue;
    }
    const isLast = index + run.length === text.length;
    const first: [string, string] | undefined = yearSeen ? undefined
      : years.find(([y]) => run === y) ?? (index === 0 || afterSeason ? years.find(([y]) => run.startsWith(y)) : undefined);
    const end: [string, string] | undefined = yearSeen || first || !isLast ? undefined : years.find(([y]) => run.endsWith(y));
    if (first) {
      parts.push(...part(index, ...first));
      // 262-01: the second term of 2026.
      if (!seasonSeen && run.slice(first[0].length).startsWith(seq)) parts.push(...part(index + first[0].length, seq, newSeq));
    } else if (end) parts.push(...part(index + run.length - end[0].length, ...end));
    if (index === 0 && !first && run.startsWith(seq)) atBeginning = part(0, seq, newSeq);
    yearSeen ||= !!first || !!end;
    afterSeason = false;
  }
  // The term's own number is only a figure: it counts when nothing else stands for the term.
  return parts.length || seasonSeen ? parts : atBeginning;
}

/**
 * The places that stand for the term in most of these numbers, so that they
 * are marked to begin with, and a number to show them on.
 */
export function suggestPlaces(numbers: readonly string[], from: TermParts, to: TermParts): { side: NumberChange['side']; places: number[]; sample: string } {
  const all = numbers.map(n => n.trim()).filter(Boolean).map(n => ({ number: n, length: size(n), parts: termPartsOf(n, from, to) }));
  let best: { side: NumberChange['side']; places: number[]; sample: string; count: number } | null = null;
  for (const side of ['start', 'end'] as const) {
    const groups = new Map<string, { places: number[]; sample: string; count: number }>();
    for (const n of all) {
      if (!n.parts.length) continue;
      const places = n.parts.flatMap(p => Array.from({ length: p.length }, (_, i) => (side === 'start' ? p.at + i : n.length - 1 - p.at - i))).sort((a, b) => a - b);
      const words = n.parts.map(p => [...n.number].slice(p.at, p.at + p.length).join('').toLowerCase());
      const key = JSON.stringify([places, words]);
      const group = groups.get(key) ?? { places, sample: n.number, count: 0 };
      group.count += 1;
      groups.set(key, group);
    }
    for (const g of groups.values()) if (g.count > (best?.count ?? 0)) best = { side, ...g };
  }
  if (best && best.count * 2 > all.length) return { side: best.side, places: best.places, sample: best.sample };
  return { side: 'start', places: [], sample: sampleNumber(numbers) };
}

/** What a run of a number probably becomes for the other term; as it is now where it does not stand for the term. */
export function proposeText(number: string, run: Run, side: NumberChange['side'], from: TermParts, to: TermParts): string {
  const chars = [...number.trim()];
  const left = leftOf(run, side, chars.length);
  if (left < 0) return '';
  const parts = termPartsOf(number, from, to).filter(p => p.at >= left && p.at + p.length <= left + run.length);
  let out = '';
  for (let i = left; i < left + run.length;) {
    const p = parts.find(x => x.at === i);
    out += p ? p.is : chars[i];
    i += p ? p.length : 1;
  }
  return out;
}

/** A number to show the places on: one of the length most of them have. */
export function sampleNumber(numbers: readonly string[]): string {
  const all = numbers.map(n => n.trim()).filter(Boolean);
  const count = new Map<number, number>();
  for (const n of all) count.set([...n].length, (count.get([...n].length) ?? 0) + 1);
  const [length] = [...count].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0] ?? [0];
  return all.find(n => [...n].length === length) ?? '';
}
