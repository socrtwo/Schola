/**
 * Meeting dates from an offering's Schedule. All arithmetic is on calendar
 * dates (ISODate) in UTC, so daylight-saving changes cannot shift a day.
 *
 * Weekly/monthly `count` is the number of meetings actually held: a skipped
 * date (holiday) does not use up one of the meetings, the series runs one
 * week (or month) longer instead.
 */
import type { ISODate, Offering, Schedule } from './model';

const DAY = 86_400_000;
/** Upper bound on generated meetings for open-ended schedules. */
export const MAX_SESSIONS = 200;

export function toDayNumber(d: ISODate): number {
  const [y, m, dd] = d.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, dd) / DAY);
}

export function fromDayNumber(n: number): ISODate {
  return new Date(n * DAY).toISOString().slice(0, 10);
}

export function addDays(d: ISODate, days: number): ISODate {
  return fromDayNumber(toDayNumber(d) + days);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(d: ISODate): number {
  return new Date(toDayNumber(d) * DAY).getUTCDay();
}

/** The Nth (1–4) or last (-1) given weekday of a month (month 1–12). */
export function nthWeekdayOfMonth(year: number, month: number, weekday: number, ordinal: 1 | 2 | 3 | 4 | -1): ISODate {
  if (ordinal === -1) {
    const last = new Date(Date.UTC(year, month, 0));
    const back = (last.getUTCDay() - weekday + 7) % 7;
    return fromDayNumber(Math.floor(last.getTime() / DAY) - back);
  }
  const first = new Date(Date.UTC(year, month - 1, 1));
  const fwd = (weekday - first.getUTCDay() + 7) % 7;
  return fromDayNumber(Math.floor(first.getTime() / DAY) + fwd + (ordinal - 1) * 7);
}

export interface SessionRange {
  from?: ISODate;
  to?: ISODate;
}

/** All meeting dates in order (optionally only those within from..to, inclusive). */
export function sessionDates(schedule: Schedule, range: SessionRange = {}): ISODate[] {
  const all = allDates(schedule);
  return all.filter(d => (!range.from || d >= range.from) && (!range.to || d <= range.to));
}

function allDates(s: Schedule): ISODate[] {
  switch (s.kind) {
    case 'tba':
      return [];
    case 'single':
      return [s.date];
    case 'dates':
      return [...new Set(s.dates)].sort();
    case 'weekly': {
      const out: ISODate[] = [];
      const skip = new Set(s.skipDates);
      const step = 7 * Math.max(1, Math.floor(s.everyNWeeks || 1));
      const limit = s.count ?? MAX_SESSIONS;
      for (let d = s.firstDate, guard = 0; out.length < limit && guard < MAX_SESSIONS * 4; d = addDays(d, step), guard++) {
        if (s.until && d > s.until) break;
        if (!skip.has(d)) out.push(d);
      }
      return out;
    }
    case 'monthly': {
      const out: ISODate[] = [];
      const skip = new Set(s.skipDates);
      const weekday = weekdayOf(s.firstDate);
      let [y, m] = s.firstDate.split('-').map(Number);
      const limit = s.count ?? MAX_SESSIONS;
      for (let guard = 0; out.length < limit && guard < MAX_SESSIONS * 2; guard++) {
        const d = nthWeekdayOfMonth(y, m, weekday, s.ordinal);
        if (s.until && d > s.until) break;
        if (d >= s.firstDate && !skip.has(d)) out.push(d);
        m += 1;
        if (m > 12) { m = 1; y += 1; }
      }
      return out;
    }
  }
}

export function firstSessionDate(s: Schedule): ISODate | null {
  return sessionDates(s)[0] ?? null;
}

export function lastSessionDate(s: Schedule): ISODate | null {
  const all = sessionDates(s);
  return all.length ? all[all.length - 1] : null;
}

export interface WeekRange {
  start: ISODate;
  end: ISODate;
}

/** The week containing `date`, starting on Sunday (0) or Monday (1). */
export function weekContaining(date: ISODate, weekStartsOn: 0 | 1 = 0): WeekRange {
  const back = (weekdayOf(date) - weekStartsOn + 7) % 7;
  const start = addDays(date, -back);
  return { start, end: addDays(start, 6) };
}

export interface ScheduledSession {
  offering: Offering;
  date: ISODate;
}

/**
 * Every meeting of the given offerings between two dates, sorted by date then
 * start time then title — e.g. "this week's offerings" for the Sunday email,
 * including each meeting of repeating courses. Cancelled and draft offerings
 * are left out.
 */
export function sessionsBetween(offerings: readonly Offering[], from: ISODate, to: ISODate): ScheduledSession[] {
  const out: ScheduledSession[] = [];
  for (const o of offerings) {
    if (o.status !== 'published') continue;
    for (const date of sessionDates(o.schedule, { from, to })) out.push({ offering: o, date });
  }
  const start = (x: ScheduledSession) => ('start' in x.offering.schedule ? x.offering.schedule.start ?? '' : '');
  return out.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1)
    : start(a) !== start(b) ? (start(a) < start(b) ? -1 : 1)
    : a.offering.title.localeCompare(b.offering.title)));
}

/** The first day after `after` (within a year) with a meeting, or null. */
export function nextMeetingDay(offerings: readonly Offering[], after: ISODate): ISODate | null {
  return sessionsBetween(offerings, addDays(after, 1), addDays(after, 366))[0]?.date ?? null;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Sep 8, 2026" */
export function formatShortDate(d: ISODate): string {
  const [y, m, dd] = d.split('-').map(Number);
  return `${MONTHS[m - 1]} ${dd}, ${y}`;
}

/** "10:00 AM" from "10:00". */
export function formatTime(t: string | null | undefined): string {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${String(m).padStart(2, '0')} ${suffix}`;
}

function timeText(s: { start: string | null; end: string | null }): string {
  if (!s.start) return '';
  return s.end ? `, ${formatTime(s.start)}–${formatTime(s.end)}` : `, ${formatTime(s.start)}`;
}

const ORDINAL_WORDS: Record<number, string> = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', [-1]: 'last' };

/** A book or another item: people register and pay for it, but there is nothing to come to. */
export const noMeetings = (s: Schedule): boolean => s.kind === 'tba' && !!s.never;

/** "Feb 4, 11, 18, 25; Mar 4, 11, 2027": the month and the year only where they change. */
export function formatDateList(dates: readonly ISODate[]): string {
  let out = '';
  dates.forEach((d, i) => {
    const [y, m, dd] = d.split('-').map(Number);
    const [py, pm] = i ? dates[i - 1].split('-').map(Number) : [y, 0];
    if (y !== py) out += `, ${py}`;
    out += y !== py || m !== pm ? `${i ? '; ' : ''}${MONTHS[m - 1]} ${dd}` : `, ${dd}`;
    if (i === dates.length - 1) out += `, ${y}`;
  });
  return out;
}

/** As describeSchedule(), with a list of dates in few words: "6 Thursdays, 1:00 PM–3:00 PM: Feb 4, 11, 18, 25; Mar 4, 11, 2027". */
export function shortSchedule(s: Schedule): string {
  const d = s.kind === 'dates' ? sessionDates(s) : [];
  if (s.kind !== 'dates' || d.length < 2) return describeSchedule(s);
  const days = new Set(d.map(weekdayOf));
  return `${d.length} ${days.size === 1 ? `${WEEKDAYS[weekdayOf(d[0])]}s` : 'meetings'}${timeText(s)}: ${formatDateList(d)}`;
}

/** Plain-language description, e.g. "Tuesdays, 10:00 AM–12:00 PM, 6 meetings from Sep 8, 2026". */
export function describeSchedule(s: Schedule): string {
  switch (s.kind) {
    case 'tba':
      return s.never ? 'No meetings' : 'Dates to be announced';
    case 'single':
      return `${WEEKDAYS[weekdayOf(s.date)]}, ${formatShortDate(s.date)}${timeText(s)}`;
    case 'dates': {
      const d = sessionDates(s);
      if (!d.length) return 'Dates to be announced';
      return `${d.length} meeting${d.length === 1 ? '' : 's'}: ${d.map(formatShortDate).join('; ')}${timeText(s)}`;
    }
    case 'weekly': {
      const n = sessionDates(s).length;
      const every = s.everyNWeeks > 1 ? `Every ${s.everyNWeeks} weeks on ${WEEKDAYS[weekdayOf(s.firstDate)]}` : `${WEEKDAYS[weekdayOf(s.firstDate)]}s`;
      return `${every}${timeText(s)}, ${n} meeting${n === 1 ? '' : 's'} from ${formatShortDate(s.firstDate)}`;
    }
    case 'monthly': {
      const n = sessionDates(s).length;
      return `The ${ORDINAL_WORDS[s.ordinal]} ${WEEKDAYS[weekdayOf(s.firstDate)]} of each month${timeText(s)}, ${n} meeting${n === 1 ? '' : 's'} from ${formatShortDate(s.firstDate)}`;
    }
  }
}
