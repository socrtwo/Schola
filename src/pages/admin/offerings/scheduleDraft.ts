/**
 * What the schedule editor holds while someone types (all text), and the
 * conversion to and from the stored Schedule. Pure, so it is unit-tested.
 */
import { clockMinutes } from '../../../core/conflicts';
import type { ISODate, Schedule } from '../../../core/model';
import { noMeetings } from '../../../core/schedule';
import { isISODate } from '../../../core/text';

/** 'none' = no meetings at all, stored as a kind of 'tba'. */
export type ScheduleKind = Schedule['kind'] | 'none';
export type Ordinal = '1' | '2' | '3' | '4' | '-1';

export interface ScheduleDraft {
  kind: ScheduleKind;
  /** single */
  date: string;
  /** weekly and monthly */
  firstDate: string;
  everyNWeeks: string;
  endMode: 'count' | 'until';
  count: string;
  until: string;
  skipDates: ISODate[];
  ordinal: Ordinal;
  /** list of dates */
  dates: ISODate[];
  start: string;
  end: string;
}

export type ScheduleField = 'date' | 'firstDate' | 'everyNWeeks' | 'count' | 'until' | 'dates' | 'start' | 'end';
export type ScheduleErrors = Partial<Record<ScheduleField, string>>;

export const SCHEDULE_KIND_LABELS: Record<ScheduleKind, string> = {
  single: 'One date',
  weekly: 'Every week (or every few weeks)',
  monthly: 'Once a month (for example, the second Tuesday)',
  dates: 'A list of dates',
  tba: 'To be announced',
  none: 'No meetings: a book or another item',
};

export const ORDINAL_LABELS: Record<Ordinal, string> = {
  '1': 'First', '2': 'Second', '3': 'Third', '4': 'Fourth', '-1': 'Last',
};

export function emptyScheduleDraft(kind: ScheduleKind = 'single'): ScheduleDraft {
  return {
    kind, date: '', firstDate: '', everyNWeeks: '1', endMode: 'count', count: '', until: '',
    skipDates: [], ordinal: '1', dates: [], start: '', end: '',
  };
}

export function draftFromSchedule(s: Schedule): ScheduleDraft {
  const d = emptyScheduleDraft(noMeetings(s) ? 'none' : s.kind);
  if (s.kind === 'tba') return d;
  d.start = s.start ?? '';
  d.end = s.end ?? '';
  switch (s.kind) {
    case 'single':
      d.date = s.date;
      break;
    case 'dates':
      d.dates = [...new Set(s.dates)].sort();
      break;
    case 'weekly':
    case 'monthly':
      d.firstDate = s.firstDate;
      d.endMode = s.count === null && s.until ? 'until' : 'count';
      d.count = s.count === null ? '' : String(s.count);
      d.until = s.until ?? '';
      d.skipDates = [...s.skipDates].sort();
      if (s.kind === 'weekly') d.everyNWeeks = String(s.everyNWeeks || 1);
      else d.ordinal = String(s.ordinal) as Ordinal;
      break;
  }
  return d;
}

function wholeIn(text: string, min: number, max: number): number | null {
  const t = text.trim();
  if (!/^\d{1,4}$/.test(t)) return null;
  const n = Number(t);
  return n >= min && n <= max ? n : null;
}

/** The Schedule to store, or null with a message beside each box that needs fixing. */
export function scheduleFromDraft(d: ScheduleDraft): { schedule: Schedule | null; errors: ScheduleErrors } {
  const errors: ScheduleErrors = {};
  if (d.kind === 'tba') return { schedule: { kind: 'tba' }, errors };
  if (d.kind === 'none') return { schedule: { kind: 'tba', never: true }, errors };

  const start = d.start.trim();
  const end = d.end.trim();
  const startMin = start ? clockMinutes(start) : null;
  const endMin = end ? clockMinutes(end) : null;
  if (start && startMin === null) errors.start = 'That is not a time of day. Enter it like 10:00 AM.';
  if (end && endMin === null) errors.end = 'That is not a time of day. Enter it like 12:00 PM.';
  if (!start && end) errors.start = 'Enter the start time as well, or clear the end time.';
  if (startMin !== null && endMin !== null && endMin <= startMin) {
    errors.end = 'The end time must be later than the start time.';
  }
  const times = { start: start || null, end: end || null };

  switch (d.kind) {
    case 'single': {
      if (!d.date) errors.date = 'Enter the date it takes place.';
      else if (!isISODate(d.date)) errors.date = 'That is not a real date.';
      if (Object.keys(errors).length) return { schedule: null, errors };
      return { schedule: { kind: 'single', date: d.date, ...times }, errors };
    }
    case 'dates': {
      const dates = [...new Set(d.dates.filter(Boolean))].sort();
      if (dates.length === 0) errors.dates = 'Add at least one date, or choose “To be announced”.';
      else if (dates.some(x => !isISODate(x))) errors.dates = 'One of the dates is not a real date. Remove it and add it again.';
      if (Object.keys(errors).length) return { schedule: null, errors };
      return { schedule: { kind: 'dates', dates, ...times }, errors };
    }
    case 'weekly':
    case 'monthly': {
      if (!d.firstDate) errors.firstDate = 'Enter the date of the first meeting.';
      else if (!isISODate(d.firstDate)) errors.firstDate = 'That is not a real date.';
      let every = 1;
      if (d.kind === 'weekly') {
        const n = wholeIn(d.everyNWeeks, 1, 52);
        if (n === null) errors.everyNWeeks = 'Enter a whole number of weeks from 1 to 52 (1 = every week).';
        else every = n;
      }
      let count: number | null = null;
      let until: ISODate | null = null;
      if (d.endMode === 'count') {
        count = wholeIn(d.count, 1, 200);
        if (count === null) errors.count = 'Enter how many times it meets, a whole number from 1 to 200.';
      } else {
        if (!d.until) errors.until = 'Enter the date of the last meeting.';
        else if (!isISODate(d.until)) errors.until = 'That is not a real date.';
        else if (d.firstDate && isISODate(d.firstDate) && d.until < d.firstDate) errors.until = 'The last date is before the first meeting.';
        else until = d.until;
      }
      if (Object.keys(errors).length) return { schedule: null, errors };
      const skipDates = [...new Set(d.skipDates.filter(x => isISODate(x)))].sort();
      const schedule: Schedule = d.kind === 'weekly'
        ? { kind: 'weekly', firstDate: d.firstDate, everyNWeeks: every, count, until, skipDates, ...times }
        : { kind: 'monthly', firstDate: d.firstDate, ordinal: Number(d.ordinal) as 1 | 2 | 3 | 4 | -1, count, until, skipDates, ...times };
      return { schedule, errors };
    }
  }
}
