/** Calendar arithmetic for the week and month views (pure; ISODate strings only). */
import type { ISODate, Offering } from '../../../core/model';
import { addDays, sessionDates, sessionsBetween, weekContaining, type ScheduledSession } from '../../../core/schedule';

export type View = 'week' | 'month';

export function monthStart(d: ISODate): ISODate {
  return `${d.slice(0, 7)}-01`;
}

export function monthEnd(d: ISODate): ISODate {
  const [y, m] = d.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${d.slice(0, 7)}-${String(last).padStart(2, '0')}`;
}

/** The same day (or the month's last day) n months later. */
export function addMonths(d: ISODate, n: number): ISODate {
  const [y, m, day] = d.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const first = `${String(ny).padStart(4, '0')}-${String(nm).padStart(2, '0')}-01`;
  const last = Number(monthEnd(first).slice(8));
  return `${first.slice(0, 8)}${String(Math.min(day, last)).padStart(2, '0')}`;
}

/** The days shown: one week, or the whole weeks covering a month. */
export function visibleRange(view: View, anchor: ISODate, weekStartsOn: 0 | 1): { from: ISODate; to: ISODate } {
  if (view === 'week') {
    const w = weekContaining(anchor, weekStartsOn);
    return { from: w.start, to: w.end };
  }
  return { from: weekContaining(monthStart(anchor), weekStartsOn).start, to: weekContaining(monthEnd(anchor), weekStartsOn).end };
}

/** Rows of seven days for the month grid. */
export function monthWeeks(anchor: ISODate, weekStartsOn: 0 | 1): ISODate[][] {
  const { from, to } = visibleRange('month', anchor, weekStartsOn);
  const weeks: ISODate[][] = [];
  for (let d = from; d <= to; d = addDays(d, 7)) weeks.push(Array.from({ length: 7 }, (_, i) => addDays(d, i)));
  return weeks;
}

/**
 * Every meeting between two dates. Published offerings always; drafts too
 * when asked (to plan before publishing). Cancelled and archived never.
 */
export function meetingsBetween(offerings: readonly Offering[], from: ISODate, to: ISODate, includeDrafts: boolean): ScheduledSession[] {
  if (!includeDrafts) return sessionsBetween(offerings, from, to);
  const published = sessionsBetween(offerings, from, to);
  const drafts: ScheduledSession[] = [];
  for (const o of offerings) {
    if (o.status !== 'draft') continue;
    for (const date of sessionDates(o.schedule, { from, to })) drafts.push({ offering: o, date });
  }
  const start = (x: ScheduledSession) => (x.offering.schedule.kind === 'tba' ? '' : x.offering.schedule.start ?? '');
  return [...published, ...drafts].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1)
    : start(a) !== start(b) ? (start(a) < start(b) ? -1 : 1)
    : a.offering.title.localeCompare(b.offering.title)));
}
