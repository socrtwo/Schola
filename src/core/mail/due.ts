/** What is due by the school's own clock, wherever the server or the device is. */
import type { ISODate, Registration, Settings } from '../model';
import { addDays, weekdayOf, type WeekRange } from '../schedule';
import { schoolTime } from '../calendar';
import { defaultEmailWeek } from '../weekly';

const HOUR = 3_600_000;
/** An email that should have gone out longer ago than this is not sent any more. */
const GRACE = 24 * HOUR;
/** Reminders go out in the daytime. */
const REMIND_FROM = 9 * 60;
const REMIND_UNTIL = 20 * 60;

/** The day and the minutes since midnight at the school. An unknown time zone counts as the device's own. */
export function schoolNow(now: Date, timeZone: string | null | undefined): { date: ISODate; minutes: number } {
  const read = (zone: string | undefined) => Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(now).map(p => [p.type, p.value]));
  let p: Record<string, string>;
  try { p = read(timeZone || undefined); } catch { p = read(undefined); }
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

const minutesOf = (time: string): number => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };
const moment = (date: ISODate, minutes: number, zone: string): Date => schoolTime(date, minutes, zone) ?? new Date(Date.parse(`${date}T00:00:00Z`) + minutes * 60_000);

type Clock = Pick<Settings, 'communications' | 'timezone' | 'weekStartsOn'>;

/** The next time the weekly email goes out, and the week it is about. */
export function nextWeekly(s: Clock, now: Date): { at: Date; date: ISODate; week: WeekRange } {
  const { weeklyEmailDay, weeklyEmailTime } = s.communications;
  const here = schoolNow(now, s.timezone);
  let date = addDays(here.date, (weeklyEmailDay - weekdayOf(here.date) + 7) % 7);
  if (moment(date, minutesOf(weeklyEmailTime), s.timezone) <= now) date = addDays(date, 7);
  return { at: moment(date, minutesOf(weeklyEmailTime), s.timezone), date, week: defaultEmailWeek(date, weeklyEmailDay, s.weekStartsOn) };
}

/** The weekly email that should be out by now, or null. `since`: when sending was switched on. */
export function weeklyDue(s: Clock, now: Date, since: string | null): { at: Date; date: ISODate; week: WeekRange } | null {
  if (!s.communications.weeklyEmailEnabled) return null;
  const date = addDays(nextWeekly(s, now).date, -7);
  const at = moment(date, minutesOf(s.communications.weeklyEmailTime), s.timezone);
  if (now.getTime() - at.getTime() > GRACE || (since && at.getTime() < Date.parse(since))) return null;
  return { at, date, week: defaultEmailWeek(date, s.communications.weeklyEmailDay, s.weekStartsOn) };
}

/** The day whose classes people are to be reminded of now, or null. */
export function reminderDue(s: Clock, now: Date): ISODate | null {
  const ahead = s.communications.remindDaysBefore ?? 0;
  const here = schoolNow(now, s.timezone);
  return ahead > 0 && here.minutes >= REMIND_FROM && here.minutes < REMIND_UNTIL ? addDays(here.date, ahead) : null;
}

/** The end of a day at the school: a message about that day is of no use later. */
export const endOfDay = (date: ISODate, zone: string): string => moment(date, 24 * 60 - 1, zone).toISOString();
export const startOfDay = (date: ISODate, zone: string): string => moment(date, 0, zone).toISOString();
export const inDays = (now: Date, days: number): string => new Date(now.getTime() + days * 24 * HOUR).toISOString();

/** Registrations older than this are not confirmed by themselves. */
export const LOOK_BACK_DAYS = 14;

/** By the day on which it was entered: a paper form may carry an older date. `since`: when sending was switched on. */
export function emailsByThemselves(s: Pick<Settings, 'communications'>, reg: Pick<Registration, 'createdAt' | 'source'>, since: string | null, now: Date): boolean {
  if (s.communications.confirmations === false || reg.source === 'import' || !since) return false;
  const oldest = inDays(now, -LOOK_BACK_DAYS);
  return Date.parse(reg.createdAt) >= Math.max(Date.parse(since), Date.parse(oldest));
}
