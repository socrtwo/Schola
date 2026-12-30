/**
 * Days on which people are likely to be away: the public holidays of the
 * United States, a few religious ones on which schools often close, and the
 * days off the school has entered itself. Nothing is moved because of them;
 * the screens only point them out.
 */
import type { DayOff, ISODate, Settings } from './model';
import { addDays, nthWeekdayOfMonth, weekdayOf } from './schedule';

export interface Holiday {
  date: ISODate;
  name: string;
  /** 'school' = entered by the school; the others are known without it. */
  kind: 'school' | 'public' | 'religious';
}

const iso = (y: number, m: number, d: number): ISODate => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Easter Sunday in the Gregorian calendar. */
export function easterSunday(year: number): ISODate {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return iso(year, Math.floor(n / 31), (n % 31) + 1);
}

/** The day in the ordinary calendar on which a day of the Hebrew calendar falls; null where the device does not know that calendar. */
function hebrewDay(year: number, month: 'Tishri' | 'Nisan', day: number): ISODate | null {
  try {
    const f = new Intl.DateTimeFormat('en-u-ca-hebrew', { month: 'long', day: 'numeric', timeZone: 'UTC' });
    let at = month === 'Tishri' ? Date.UTC(year, 8, 1) : Date.UTC(year, 2, 15);
    for (let i = 0; i < 60; i += 1, at += 86_400_000) {
      const parts = f.formatToParts(at);
      const name = parts.find(p => p.type === 'month')?.value ?? '';
      if (Number(parts.find(p => p.type === 'day')?.value) === day && name.startsWith(month.slice(0, 4))) return new Date(at).toISOString().slice(0, 10);
    }
  } catch { /* Not known here: the other holidays still are. */ }
  return null;
}

const known = new Map<number, Holiday[]>();

/** The holidays of one year that are known without the school's own list. */
export function holidaysOf(year: number): Holiday[] {
  const before = known.get(year);
  if (before) return before;
  const easter = easterSunday(year);
  const thanksgiving = nthWeekdayOfMonth(year, 11, 4, 4);
  const pub = (date: ISODate, name: string): Holiday => ({ date, name, kind: 'public' });
  const rel = (date: ISODate | null, name: string): Holiday[] => (date ? [{ date, name, kind: 'religious' }] : []);
  const newYear = hebrewDay(year, 'Tishri', 1);
  const list: Holiday[] = [
    pub(iso(year, 1, 1), 'New Year’s Day'),
    pub(nthWeekdayOfMonth(year, 1, 1, 3), 'Martin Luther King Jr. Day'),
    pub(nthWeekdayOfMonth(year, 2, 1, 3), 'Presidents’ Day'),
    ...rel(hebrewDay(year, 'Nisan', 15), 'the first day of Passover'),
    ...rel(addDays(easter, -2), 'Good Friday'),
    ...rel(easter, 'Easter Sunday'),
    pub(nthWeekdayOfMonth(year, 5, 1, -1), 'Memorial Day'),
    pub(iso(year, 6, 19), 'Juneteenth'),
    pub(iso(year, 7, 4), 'Independence Day'),
    pub(nthWeekdayOfMonth(year, 9, 1, 1), 'Labor Day'),
    ...rel(newYear, 'Rosh Hashanah'),
    ...rel(newYear && addDays(newYear, 9), 'Yom Kippur'),
    pub(nthWeekdayOfMonth(year, 10, 1, 2), 'Columbus Day and Indigenous Peoples’ Day'),
    pub(iso(year, 11, 11), 'Veterans Day'),
    pub(thanksgiving, 'Thanksgiving Day'),
    pub(addDays(thanksgiving, 1), 'the day after Thanksgiving'),
    pub(iso(year, 12, 24), 'Christmas Eve'),
    pub(iso(year, 12, 25), 'Christmas Day'),
    pub(iso(year, 12, 31), 'New Year’s Eve'),
  ];
  list.sort((x, y) => x.date.localeCompare(y.date));
  known.set(year, list);
  return list;
}

/** What a day is, the school's own days off first; null = an ordinary day. */
export function holidayOn(date: ISODate, daysOff: readonly DayOff[] = []): Holiday | null {
  const own = daysOff.find(d => date >= d.from && date <= (d.to ?? d.from));
  if (own) return { date, name: own.name, kind: 'school' };
  return holidaysOf(Number(date.slice(0, 4))).find(h => h.date === date) ?? null;
}

export const holidaysAmong = (dates: readonly ISODate[], daysOff: readonly DayOff[] = []): Holiday[] =>
  dates.map(d => holidayOn(d, daysOff)).filter((h): h is Holiday => h !== null);

/** The school's days off in order, from settings that may not have any. */
export function daysOffOf(s: Pick<Settings, 'daysOff'> | null | undefined): DayOff[] {
  return [...(s?.daysOff ?? [])].sort((a, b) => a.from.localeCompare(b.from) || a.name.localeCompare(b.name));
}

/** What is wrong with a day off somebody typed, or null. */
export function dayOffProblem(d: Pick<DayOff, 'name' | 'from' | 'to'>): string | null {
  if (!d.name.trim()) return 'Give it a name, such as “Spring break”.';
  if (!d.from) return 'Choose the day.';
  if (d.to && d.to < d.from) return 'The last day is before the first.';
  return null;
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const weekdayName = (d: ISODate): string => DAYS[weekdayOf(d)];
