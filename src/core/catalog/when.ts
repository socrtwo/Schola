/** When and where an offering meets, in the words of a printed catalog. */
import type { ISODate, ISOTime, Offering, Schedule, Venue } from '../model';
import { noMeetings, sessionDates, weekdayOf } from '../schedule';
import { weekdayName } from '../holidays';

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "7:30 pm" */
export function printedTime(t: ISOTime): string {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'pm' : 'am'}`;
}

/** "7:30 pm", "2:00–3:30 pm", "10:00 am–12:00 pm"; empty when no time is known. */
export function printedTimes(start: ISOTime | null, end: ISOTime | null): string {
  if (!start) return '';
  const a = printedTime(start);
  if (!end) return a;
  const b = printedTime(end);
  return `${a.slice(-2) === b.slice(-2) ? a.slice(0, -3) : a}–${b}`;
}

/** "February 17; March 10, 31; April 21", with the year where it changes. */
export function printedDates(dates: readonly ISODate[]): string {
  const years = new Set(dates.map(d => d.slice(0, 4)));
  const months: { key: string; days: number[] }[] = [];
  for (const d of dates) {
    const key = d.slice(0, 7);
    const last = months[months.length - 1];
    if (last?.key === key) last.days.push(Number(d.slice(8))); else months.push({ key, days: [Number(d.slice(8))] });
  }
  return months.map((m, i) => {
    const next = months[i + 1]?.key.slice(0, 4);
    const year = years.size > 1 && next !== m.key.slice(0, 4) ? `, ${m.key.slice(0, 4)}` : '';
    return `${MONTHS[Number(m.key.slice(5)) - 1]} ${m.days.join(', ')}${year}`;
  }).join('; ');
}

/** "Monday, February 2" */
export const printedDay = (d: ISODate): string => `${weekdayName(d)}, ${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8))}`;
/** "Feb 2" */
export const shortDay = (d: ISODate): string => `${MONTHS[Number(d.slice(5, 7)) - 1].slice(0, 3)} ${Number(d.slice(8))}`;

const ORDINALS: Record<string, string> = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', '-1': 'last' };

/** "Monday, February 2, 7:30 pm", or "Five third Tuesdays, 2:00–3:30 pm" with the list of the dates. */
export function printedWhen(s: Schedule): { line: string; dates: string } {
  const dates = sessionDates(s);
  if (noMeetings(s)) return { line: '', dates: '' };
  if (s.kind === 'tba' || !dates.length) return { line: 'Dates to be announced', dates: '' };
  const times = printedTimes(s.start, s.end);
  const withTime = (text: string) => (times ? `${text}, ${times}` : text);
  if (dates.length === 1) return { line: withTime(printedDay(dates[0])), dates: '' };
  const count = capital(NUMBERS[dates.length] ?? `${dates.length}`);
  const sameDay = dates.every(d => weekdayOf(d) === weekdayOf(dates[0]));
  const days = sameDay ? `${s.kind === 'monthly' ? `${ORDINALS[s.ordinal]} ` : ''}${weekdayName(dates[0])}s` : 'meetings';
  return { line: withTime(`${count} ${days}`), dates: printedDates(dates) };
}

/** "Monday, November 30; Thursday, December 3, 7:30 pm" for the same event on several evenings; null for one offering. */
export function printedEvenings(same: readonly Pick<Offering, 'schedule'>[]): { line: string; dates: string } | null {
  if (same.length < 2) return null;
  const s = same[0].schedule;
  const days = same.flatMap(o => sessionDates(o.schedule)).map(printedDay).join('; ');
  return { line: [days, s.kind === 'single' && printedTimes(s.start, s.end)].filter(Boolean).join(', '), dates: '' };
}

/** Where it meets; empty when nobody has decided. */
export function printedPlace(o: Pick<Offering, 'venueId' | 'locationNote'>, venues: ReadonlyMap<string, Venue>): string {
  const v = o.venueId ? venues.get(o.venueId) : undefined;
  return [v ? [v.name, v.room].filter(Boolean).join(', ') : '', o.locationNote?.trim() ?? ''].filter(Boolean).join(', ');
}

/** For a narrow column: "Feb 2" or "5 days". */
export function datesInShort(s: Schedule): string {
  const dates = sessionDates(s);
  return dates.length === 0 ? '' : dates.length === 1 ? shortDay(dates[0]) : `${dates.length} days`;
}
