/**
 * Offering numbers for another term by changing only some of their characters:
 * 101, 102, 150 become 201, 202, 250 when the first character becomes 2.
 * Any places can change: a prefix, a suffix, or something in the middle.
 */
import type { Term } from './model';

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

/** The new number; null when the old one has no characters in one of the places. */
export function changeNumber(number: string, change: NumberChange): string | null {
  const chars = [...number.trim()];
  if (!chars.length) return '';
  const spots = change.runs.map(r => ({ left: leftOf(r, change.side, chars.length), length: r.length, to: r.to }));
  if (spots.some(s => s.left < 0)) return null;
  let out = '';
  for (let i = 0; i < chars.length;) {
    const spot = spots.find(s => s.left === i);
    out += spot ? spot.to : chars[i];
    i += spot ? spot.length : 1;
  }
  return `${change.before}${out}${change.after}`.trim();
}

type TermParts = Pick<Term, 'sequence' | 'code' | 'startDate'>;

/** What may stand for a term in an offering number, in both terms: the code, the year, the term's own number, or year and number. */
export function termTexts(from: TermParts, to: TermParts): { was: string; is: string }[] {
  const of = (t: TermParts) => {
    const year = t.startDate?.slice(0, 4) ?? '';
    const seq = String(t.sequence);
    return [t.code?.trim() ?? '', year && year + seq, year && year.slice(2) + seq, year, year.slice(2), seq];
  };
  const now = of(to);
  return of(from).map((was, i) => ({ was, is: now[i] })).filter(t => t.was && t.is && t.was !== t.is);
}

/** The places that stand for the term in every one of these numbers, so that they are marked to begin with. */
export function suggestPlaces(numbers: readonly string[], from: TermParts, to: TermParts): { side: NumberChange['side']; places: number[] } {
  const all = numbers.map(n => n.trim()).filter(Boolean);
  if (all.length) {
    const longest = termTexts(from, to).sort((a, b) => b.was.length - a.was.length);
    for (const { was } of longest) {
      const places = [...was].map((_, i) => i);
      if (all.every(n => n.startsWith(was))) return { side: 'start', places };
      // One figure at the end is hardly ever the term: it counts the classes.
      if (was.length > 1 && all.every(n => n.endsWith(was))) return { side: 'end', places };
    }
  }
  return { side: 'start', places: [] };
}

/** A number to show the places on: one of the length most of them have. */
export function sampleNumber(numbers: readonly string[]): string {
  const all = numbers.map(n => n.trim()).filter(Boolean);
  const count = new Map<number, number>();
  for (const n of all) count.set([...n].length, (count.get([...n].length) ?? 0) + 1);
  const [length] = [...count].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0] ?? [0];
  return all.find(n => [...n].length === length) ?? '';
}
