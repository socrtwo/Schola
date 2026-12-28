/**
 * Calendar files (.ics, RFC 5545), which Google Calendar, Outlook, Thunderbird
 * and Apple Calendar import. Every meeting is an entry of its own, so that one date that is
 * skipped or called off needs no special rule. Times are written in universal
 * time, worked out with the school's time zone, so they are right on a device
 * that is set to another one.
 */
import { ASSUMED_LENGTH_MINUTES, clockMinutes } from './conflicts';
import type { ID, ISODate, Schedule } from './model';
import { addDays, sessionDates } from './schedule';

export interface CalendarOffering {
  id: ID;
  number: string;
  title: string;
  schedule: Schedule;
  place?: string | null;
  presenters?: readonly string[];
}
export interface CalendarOptions {
  /** Shown as the calendar's name. */
  name: string;
  /** Without it the times are the clock times wherever the calendar is looked at. */
  timeZone?: string | null;
  /** Now, for the time stamp the format wants. */
  now?: Date;
  /** `${offeringId}|${date}` of meetings called off. */
  calledOff?: ReadonlySet<string>;
  from?: ISODate;
}

const digits = (d: Date) => `${d.toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;

/** A clock time at the school as a moment; null when the device does not know the time zone. */
export function schoolTime(date: ISODate, minutes: number, timeZone: string | null | undefined): Date | null {
  if (!timeZone) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
    const clock = Date.parse(`${date}T00:00:00Z`) + minutes * 60_000;
    let at = clock;
    // Twice, because the first guess can be on the other side of a change of the clocks.
    for (let i = 0; i < 2; i += 1) {
      const p = Object.fromEntries(parts.formatToParts(at).map(x => [x.type, Number(x.value)]));
      at += clock - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    }
    return new Date(at);
  } catch {
    return null;
  }
}

const text = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');

/** No line is longer than 75 bytes; the rest goes on the next line after a space. */
function fold(line: string): string {
  const out: string[] = [];
  let part = '';
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) { out.push(part); part = ''; size = 0; }
    part += ch;
    size += n;
  }
  return [...out, part].join('\r\n ');
}

/** An offering as the public pages know it. */
export const forCalendar = (o: { id: ID; number: string; title: string; schedule: Schedule; venueName: string | null; venueAddress: string | null; presenterNames: readonly string[] }): CalendarOffering => ({
  id: o.id, number: o.number, title: o.title, schedule: o.schedule, place: [o.venueName, o.venueAddress].filter(Boolean).join(', '), presenters: o.presenterNames,
});

const wanted = (o: CalendarOffering, date: ISODate, { from, calledOff }: Pick<CalendarOptions, 'from' | 'calledOff'>) =>
  !(from && date < from) && !calledOff?.has(`${o.id}|${date}`);

/** How many meetings there are to write; without any a calendar file is of no use. */
export const meetingCount = (offerings: readonly CalendarOffering[], opts: Pick<CalendarOptions, 'from' | 'calledOff'>): number =>
  offerings.reduce((n, o) => n + sessionDates(o.schedule).filter(d => wanted(o, d, opts)).length, 0);

export function calendarFile(offerings: readonly CalendarOffering[], { name, timeZone, now = new Date(), calledOff, from }: CalendarOptions): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Schola//Schola//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${text(name)}`];
  for (const o of offerings) {
    if (o.schedule.kind === 'tba') continue;
    const start = clockMinutes(o.schedule.start);
    const given = clockMinutes(o.schedule.end);
    const dates = sessionDates(o.schedule);
    dates.forEach((date, i) => {
      if (!wanted(o, date, { from, calledOff })) return;
      const compact = date.replace(/-/g, '');
      const about = [
        o.presenters?.length ? `With ${o.presenters.join(' and ')}` : '',
        dates.length > 1 ? `Meeting ${i + 1} of ${dates.length}` : '',
        start !== null && given === null ? 'The end time was not given; one hour is assumed.' : '',
      ].filter(Boolean).join('\n');
      const when = (() => {
        if (start === null) return [`DTSTART;VALUE=DATE:${compact}`, `DTEND;VALUE=DATE:${addDays(date, 1).replace(/-/g, '')}`];
        const end = given !== null && given > start ? given : start + ASSUMED_LENGTH_MINUTES;
        const [a, b] = [schoolTime(date, start, timeZone), schoolTime(date, end, timeZone)];
        if (a && b) return [`DTSTART:${digits(a)}`, `DTEND:${digits(b)}`];
        // Without a time zone: the clock time wherever the calendar is looked at.
        const plain = (m: number) => new Date(Date.parse(`${date}T00:00:00Z`) + m * 60_000).toISOString().slice(0, 19).replace(/[-:]/g, '');
        return [`DTSTART:${plain(start)}`, `DTEND:${plain(end)}`];
      })();
      lines.push(
        'BEGIN:VEVENT', `UID:${o.id}-${compact}@schola`, `DTSTAMP:${digits(now)}`, ...when,
        `SUMMARY:${text(o.title)}`, ...(o.place ? [`LOCATION:${text(o.place)}`] : []), ...(about ? [`DESCRIPTION:${text(about)}`] : []), 'END:VEVENT',
      );
    });
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}
