import { formatDate } from '../../domain/text';
import type { Course, OfferingFormat } from '../../domain/types';

/** Words for the four kinds of offering. */
export const FORMAT_LABELS: Record<OfferingFormat, string> = {
  course: 'Course',
  lecture: 'Lecture',
  workshop: 'Workshop',
  performance: 'Performance',
};

/** Weekdays in the order a printed schedule lists them. */
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
export type Weekday = typeof WEEKDAYS[number];

/** Heading for offerings that have no day yet. */
export const DAY_TBA = 'Day to be announced';
/** Heading for offerings whose day is written in words Schola cannot file under a weekday ("First Monday of the month"). */
export const DAY_OTHER = 'Other days';

/**
 * The weekday an offering's `day` text names, or null when it is blank or is
 * not one recognisable weekday. Accepts "tuesday", "Tuesdays", "Tue" and "Tues.".
 */
export function weekdayOf(day: string): Weekday | null {
  const d = String(day ?? '').trim().toLowerCase().replace(/\.$/, '');
  // Abbreviations: "mon", "tue"/"tues", "wed"/"weds", "thu"/"thur"/"thurs", "fri", "sat", "sun".
  const stem = d.replace(/s$/, '');
  for (const name of WEEKDAYS) {
    const full = name.toLowerCase();
    if (d === full || d === `${full}s`) return name;
    if (stem.length >= 3 && stem.length <= 4 && full.startsWith(stem)) return name;
  }
  return null;
}

/**
 * Every weekday the `day` text names, in week order: "Tuesday and Thursday" and
 * "Mon/Wed" give two. Empty when the text is blank or any part of it is not a weekday.
 */
export function weekdaysOf(day: string): Weekday[] {
  const parts = String(day ?? '').split(/\s*(?:,|&|\/|\+|\band\b)\s*/i).map(p => p.trim()).filter(Boolean);
  if (parts.length === 0) return [];
  const named = parts.map(weekdayOf);
  if (named.some(d => d === null)) return [];
  return WEEKDAYS.filter(d => named.includes(d));
}

/** The headings an offering belongs under on the weekly schedule: its weekday(s), or one of the two catch-alls. */
export function scheduleDaysOf(day: string): string[] {
  if (!String(day ?? '').trim()) return [DAY_TBA];
  const days = weekdaysOf(day);
  return days.length > 0 ? days : [DAY_OTHER];
}

/** "Tuesday, 6:00 PM – 8:00 PM", or just the part that is known, or '' when neither is. */
export function dayTimeLabel(c: Pick<Course, 'day' | 'time'>): string {
  return [c.day, c.time].map(v => String(v ?? '').trim()).filter(Boolean).join(', ');
}

/** "Starts Sep 2, 2025 · 8 weeks" — whichever parts are known. */
export function datesLabel(c: Pick<Course, 'startDate' | 'weeks'>): string {
  const start = c.startDate ? formatDate(c.startDate) : '';
  if (c.weeks <= 1) return start ? `One session on ${start}` : 'One session';
  return start ? `Starts ${start} · ${c.weeks} weeks` : `${c.weeks} weeks`;
}

/**
 * Seats in words, e.g. "12 of 20 enrolled — 8 seats left" or
 * "20 of 20 enrolled — Full". Never relies on colour.
 */
export function seatsText(enrolled: number, capacity: number, left: number): string {
  const head = `${enrolled} of ${capacity} enrolled`;
  if (left > 0) return `${head} — ${left} ${left === 1 ? 'seat' : 'seats'} left`;
  const over = enrolled - capacity;
  return over > 0 ? `${head} — Full (${over} over capacity)` : `${head} — Full`;
}

/** File size for people: "640 bytes", "12.4 KB", "3.2 MB". */
export function formatBytes(bytes: number): string {
  const n = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (n < 1024) return `${n} ${n === 1 ? 'byte' : 'bytes'}`;
  const units = ['KB', 'MB', 'GB'];
  let value = n / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) { value /= 1024; i++; }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[i]}`;
}

/** Sort offerings by title, then code, so lists are stable and easy to scan. */
export function byTitle(a: Course, b: Course): number {
  return a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true })
    || a.code.localeCompare(b.code, undefined, { numeric: true })
    || a.id.localeCompare(b.id);
}

/* ---------------- Clock times ---------------- */

/** Minutes after midnight, and whether morning/afternoon was certain from the text alone. */
interface Clock { minutes: number; certain: boolean; meridiem: 'am' | 'pm' | null }

/** Read one clock time a person wrote: "6:00 PM", "6pm", "18:00", "09:30". Null when it is not a time. */
function readClock(text: string, assume?: 'am' | 'pm'): Clock | null {
  const m = /^(\d{1,2})(?:[:.](\d{2}))?(?:\s*([ap])\.?\s*m\.?)?$/i.exec(text.trim());
  if (!m) return null;
  const hourText = m[1];
  let hour = Number(hourText);
  const minute = m[2] ? Number(m[2]) : 0;
  const written = m[3] ? (m[3].toLowerCase() === 'p' ? 'pm' : 'am') : null;
  if (minute > 59) return null;
  const meridiem = written ?? (hour >= 1 && hour <= 12 ? assume ?? null : null);
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
    return { minutes: hour * 60 + minute, certain: true, meridiem };
  }
  if (hour > 23) return null;
  // "14:00", "0:30" and "09:30" can only be 24-hour times; "9:30" could be morning or evening.
  const certain = hour >= 13 || hour === 0 || (hourText.length === 2 && hourText.startsWith('0'));
  return { minutes: hour * 60 + minute, certain, meridiem: null };
}

const toHHMM = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Minutes after midnight for a time-box value ("18:00", "18:00:00"), or null. */
export function clockMinutes(hhmm: string): number | null {
  const m = /^(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(String(hhmm ?? '').trim());
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  return hour <= 23 && minute <= 59 ? hour * 60 + minute : null;
}

/**
 * What was entered in a time box, as "HH:MM". Time boxes give "18:00"; on a
 * device that shows a plain text box instead, "6:00 PM" is accepted too.
 * Null when it cannot be read as one definite time.
 */
export function normalizeClock(value: string): string | null {
  const direct = clockMinutes(value);
  if (direct !== null) return toHHMM(direct);
  const read = readClock(String(value ?? ''));
  return read && read.certain ? toHHMM(read.minutes) : null;
}

/** "6:00 PM" for "18:00". Returns the input when it is not a time-box value. */
export function formatClock(hhmm: string): string {
  const minutes = clockMinutes(hhmm);
  if (minutes === null) return hhmm;
  const hour = Math.floor(minutes / 60);
  return `${hour % 12 === 0 ? 12 : hour % 12}:${String(minutes % 60).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** The text stored for an offering's time: "6:00 PM – 8:00 PM", "6:00 PM", or '' when there is no start. */
export function formatTimeRange(start: string, end: string): string {
  if (clockMinutes(start) === null) return '';
  return clockMinutes(end) === null ? formatClock(start) : `${formatClock(start)} – ${formatClock(end)}`;
}

/**
 * Read an offering's stored time text back into start and end times
 * ("HH:MM", end '' when there is none). Null when the text is blank or cannot
 * be read with certainty — "Mornings", or "1:00 – 3:00" with no AM or PM.
 */
export function parseTimeRange(text: string): { start: string; end: string } | null {
  const parts = String(text ?? '').trim().split(/\s*(?:–|—|-|\bto\b|\buntil\b|\btill\b)\s*/i).filter(Boolean);
  if (parts.length === 1) {
    const only = readClock(parts[0]);
    return only && only.certain ? { start: toHHMM(only.minutes), end: '' } : null;
  }
  if (parts.length !== 2) return null;
  const end = readClock(parts[1]);
  if (!end || !end.certain) return null;
  let start = readClock(parts[0]);
  if (!start) return null;
  if (!start.certain) {
    // "6:00 – 8:00 PM" leaves the first AM/PM unsaid: it is the same half of the day, unless
    // that would put the start after the end ("10:00 – 12:00 PM" starts in the morning).
    // (An end written on the 24-hour clock, "9:30 – 14:00", means the start is on it too.)
    if (end.meridiem) {
      const same = readClock(parts[0], end.meridiem);
      const other = readClock(parts[0], end.meridiem === 'pm' ? 'am' : 'pm');
      start = same && same.minutes < end.minutes ? same : other && other.minutes < end.minutes ? other : null;
      if (!start) return null;
    }
  }
  return { start: toHHMM(start.minutes), end: toHHMM(end.minutes) };
}

/**
 * Rough ordering of a free-text time ("9:30 AM – 11:00 AM", "14:00") so a
 * day's classes list from morning to evening. Unreadable times sort last.
 */
export function timeRank(time: string): number {
  const range = parseTimeRange(time);
  if (range) return clockMinutes(range.start) ?? Number.MAX_SAFE_INTEGER;
  const m = /(\d{1,2})(?::(\d{2}))?\s*([ap])?\.?m?\.?/i.exec(String(time ?? ''));
  if (!m) return Number.MAX_SAFE_INTEGER;
  let hour = Number(m[1]);
  const minute = m[2] ? Number(m[2]) : 0;
  const half = m[3]?.toLowerCase();
  if (hour > 24 || minute > 59) return Number.MAX_SAFE_INTEGER;
  if (half === 'p' && hour < 12) hour += 12;
  if (half === 'a' && hour === 12) hour = 0;
  return hour * 60 + minute;
}
