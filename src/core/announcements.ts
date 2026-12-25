/**
 * Text for whoever announces the program aloud, for example at mealtimes:
 * short sentences, times in words people say, no abbreviations or addresses.
 */
import type { ISODate, Offering, OrgProfile, Presenter, SessionLog, Venue } from './model';
import { formatPrice } from './money';
import { formatTime, sessionsBetween, weekdayOf } from './schedule';
import { schoolName } from './weekly';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "10:30 in the morning", "noon", "7 o'clock in the evening". */
export function spokenTime(t: string | null | undefined): string {
  if (!t) return '';
  if (t === '12:00') return 'noon';
  if (t === '00:00') return 'midnight';
  const [h, m] = t.split(':').map(Number);
  const part = h < 12 ? 'in the morning' : h < 17 ? 'in the afternoon' : 'in the evening';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${hh} o’clock ${part}` : `${formatTime(t).replace(/ [AP]M$/, '')} ${part}`;
}

export function spokenDate(date: ISODate, today: ISODate): string {
  const [, m, d] = date.split('-').map(Number);
  const day = `${DAYS[weekdayOf(date)]}, ${MONTHS[m - 1]} ${d}`;
  return date === today ? `today, ${day}` : day;
}

const andList = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** The first sentence or two, so that a long description can be read out. */
export function shortText(text: string, max = 220): string {
  const plain = text.replace(/[*#_]/g, '').replace(/\s+/g, ' ').trim();
  if (plain.length <= max) return plain;
  const sentences = plain.match(/[^.!?]+[.!?]+/g) ?? [];
  let out = '';
  for (const s of sentences) { if ((out + s).length > max) break; out += s; }
  return (out || `${plain.slice(0, max).replace(/\s+\S*$/, '')}…`).trim();
}

export interface Announcement { offeringId: string; date: ISODate; text: string; calledOff: boolean }

export function announcements(input: {
  offerings: readonly Offering[]; presenters: readonly Presenter[]; venues: readonly Venue[]; sessions: readonly SessionLog[];
  org: OrgProfile; from: ISODate; to: ISODate; today: ISODate;
  /** Only meetings that begin at or after this time, e.g. '17:00' for evening programs; null = all. */
  startingFrom: string | null;
}): Announcement[] {
  const presenter = new Map(input.presenters.map(p => [p.id, p.name]));
  const venue = new Map(input.venues.map(v => [v.id, [v.name, v.room].filter(Boolean).join(', ')]));
  const off = new Map(input.sessions.filter(s => !s.held).map(s => [`${s.offeringId}|${s.date}`, s]));
  return sessionsBetween(input.offerings, input.from, input.to).flatMap(({ offering: o, date }): Announcement[] => {
    const start = 'start' in o.schedule ? o.schedule.start : null;
    if (input.startingFrom && (!start || start < input.startingFrom)) return [];
    const when = `${spokenDate(date, input.today)}${start ? `, at ${spokenTime(start)}` : ''}`;
    const cancelled = off.get(`${o.id}|${date}`);
    if (cancelled) {
      return [{
        offeringId: o.id, date, calledOff: true,
        text: `Please note: “${o.title}”, planned for ${when}, has been called off${cancelled.calledOffReason ? ` (${cancelled.calledOffReason.replace(/[.\s]+$/, '')})` : ''}.`,
      }];
    }
    const names = andList(o.presenterIds.map(id => presenter.get(id)).filter((n): n is string => !!n));
    const where = o.venueId ? venue.get(o.venueId) : undefined;
    const about = shortText(o.catalogBlurb || o.description);
    return [{
      offeringId: o.id, date, calledOff: false,
      text: [
        `${schoolName(input.org)} invites you to “${o.title}”${names ? ` with ${names}` : ''}, ${when}${where ? `, in ${where}` : ''}.`,
        about,
        o.doorPriceCents !== null && (o.doorPriceCents === 0 ? 'Admission is free.' : `Admission at the door is ${formatPrice(o.doorPriceCents)}.`),
      ].filter(Boolean).join(' '),
    }];
  });
}
