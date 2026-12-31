/** Copying an offering into another term (pure helpers, tested without a screen). */
import type { ID, NewRecord, NumberingSeries, Offering, Schedule, Term } from '../../../core/model';
import { nextNumber, numberTaken, seriesForKind, usedNumbers } from '../../../core/numbering';
import { changeNumber, type NumberChange } from '../../../core/renumber';
import { addDays, noMeetings, sessionDates, toDayNumber } from '../../../core/schedule';

export type DatesChoice = 'shift' | 'keep' | 'tba';

/** Whole weeks from one term's start to another's (so weekdays stay the same), or null if a start date is missing. */
export function weeksBetweenTerms(from: Term | null | undefined, to: Term | null | undefined): number | null {
  if (!from?.startDate || !to?.startDate) return null;
  return Math.round((toDayNumber(to.startDate) - toDayNumber(from.startDate)) / 7);
}

/**
 * The schedule moved by a number of weeks. Dates to skip (holidays) belong to
 * the old term and are dropped.
 */
export function shiftSchedule(s: Schedule, weeks: number): Schedule {
  const days = weeks * 7;
  const move = (d: string) => addDays(d, days);
  switch (s.kind) {
    case 'tba':
      return s;
    case 'single':
      return { ...s, date: move(s.date) };
    case 'dates':
      return { ...s, dates: s.dates.map(move) };
    case 'weekly':
      return { ...s, firstDate: move(s.firstDate), until: s.until ? move(s.until) : null, skipDates: [] };
    case 'monthly':
      return { ...s, firstDate: move(s.firstDate), until: s.until ? move(s.until) : null, skipDates: [] };
  }
}

/**
 * The number the copy gets in the target term: the next free number of the
 * kind's series there; without a series, the old number if it is still free.
 */
export function numberInTerm(
  source: Offering, target: Term | null, series: readonly NumberingSeries[], offerings: readonly Offering[],
): string {
  const s = seriesForKind(source.kind, series);
  const targetId: ID | null = target?.id ?? null;
  if (s) {
    try {
      const n = nextNumber(s, target, usedNumbers(offerings, targetId, s.perTerm));
      if (n) return n;
    } catch {
      // A broken pattern falls through to keeping the old number.
    }
  }
  return numberTaken(source.number, targetId, offerings) ? '' : source.number;
}

/** The new record: a draft with no enrollments, payments or attendance (those are never copied). */
export function copiedOffering(source: Offering, targetTermId: ID | null, number: string, schedule: Schedule): NewRecord<Offering> {
  const { id: _id, createdAt: _c, updatedAt: _u, version: _v, ...rest } = source;
  void _id; void _c; void _u; void _v;
  const copy: NewRecord<Offering> = {
    ...rest,
    termId: targetTermId,
    number,
    status: 'draft',
    schedule,
    presenterIds: [...source.presenterIds],
    custom: { ...source.custom },
  };
  // A closing date belongs to the old term's calendar; the copy follows the school's rule again.
  // ("No deadline", null, is kept: it does not depend on the calendar.)
  if (typeof copy.registrationCloses === 'string') delete copy.registrationCloses;
  // What each meeting is about moves with the meeting: the third stays the third.
  if (source.topics) {
    const [from, to] = [sessionDates(source.schedule), sessionDates(schedule)];
    copy.topics = source.topics.flatMap(t => { const date = to[from.indexOf(t.date)]; return date ? [{ ...t, date }] : []; });
  }
  return copy;
}

export interface NewNumber {
  number: string;
  /** It cannot be used like this: another offering of that term has it, two copies would get it, or nothing is left of the old one. */
  problem?: 'taken' | 'twice' | 'nothing';
  /** The old number has something else in the places that change, so it stays as it was. */
  stays?: boolean;
}

/**
 * The numbers the copies get, in the order of `sources`. `change`: the old
 * numbers with some characters changed; null: the next ones of the series,
 * where each takes those given just before it into account.
 */
export function newNumbers(
  sources: readonly Offering[], target: Term, series: readonly NumberingSeries[], offerings: readonly Offering[], change: NumberChange | null,
): NewNumber[] {
  if (!change) {
    const known = [...offerings];
    return sources.map(o => {
      const number = numberInTerm(o, target, series, known);
      known.push({ ...o, id: `copy of ${o.id}`, termId: target.id, number, status: 'draft' });
      return { number };
    });
  }
  const changed = sources.map((o): NewNumber => {
    const old = o.number.trim();
    const number = changeNumber(old, change);
    if (number === null) return { number: old, stays: true };
    return { number, ...(old && !number ? { problem: 'nothing' as const } : {}) };
  });
  const times = new Map<string, number>();
  for (const { number } of changed) times.set(number, (times.get(number) ?? 0) + 1);
  return changed.map(n => {
    if (n.problem || !n.number) return n;
    if (numberTaken(n.number, target.id, offerings)) return { ...n, problem: 'taken' };
    return times.get(n.number)! > 1 ? { ...n, problem: 'twice' } : n;
  });
}

/** Many offerings for another term. `weeks`: null = no dates yet. */
export function termCopies(
  sources: readonly Offering[], target: Term, series: readonly NumberingSeries[], offerings: readonly Offering[], weeks: number | null, change: NumberChange | null = null,
): NewRecord<Offering>[] {
  const numbers = newNumbers(sources, target, series, offerings, change);
  return sources.map((o, i) => copiedOffering(o, target.id, numbers[i].number, weeks === null && !noMeetings(o.schedule) ? { kind: 'tba' } : shiftSchedule(o.schedule, weeks ?? 0)));
}
