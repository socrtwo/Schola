/**
 * Room clashes: two offerings booked into the same venue on the same day at
 * overlapping times. Pure, so the schedule screen, the offering form and tests
 * all use the same rule.
 *
 * Rules:
 *  - only offerings with a venue are compared, and only within the same venue
 *    (a Venue record is one room; two rooms are two venues);
 *  - schedules "to be announced" have no dates and are ignored;
 *  - a meeting with no start time cannot be placed in the day and is ignored;
 *  - a meeting with a start time but no end time (or an end not after the start)
 *    is taken to last ASSUMED_LENGTH_MINUTES;
 *  - meetings that only touch (one ends at 12:00, the next starts at 12:00) do
 *    not clash;
 *  - cancelled and archived offerings are left out by default.
 */
import type { ID, ISODate, ISOTime, Offering, OfferingStatus } from './model';
import { sessionDates } from './schedule';

export const ASSUMED_LENGTH_MINUTES = 60;

export interface RoomConflict {
  venueId: ID;
  date: ISODate;
  /** The two offerings, ordered by start time then number. */
  first: Offering;
  second: Offering;
  /** When both are in the room. */
  overlapStart: ISOTime;
  overlapEnd: ISOTime;
}

export interface ConflictOptions {
  from?: ISODate;
  to?: ISODate;
  /** Which offerings count. Default: draft and published. */
  statuses?: readonly OfferingStatus[];
}

/** Minutes after midnight for 'HH:MM', or null when it is not a time. */
export function clockMinutes(t: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((t ?? '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

function asClock(minutes: number): ISOTime {
  const m = Math.min(minutes, 24 * 60 - 1);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

interface Booking {
  offering: Offering;
  date: ISODate;
  start: number;
  end: number;
}

function bookings(o: Offering, opts: ConflictOptions): Booking[] {
  if (!o.venueId || o.schedule.kind === 'tba') return [];
  const start = clockMinutes(o.schedule.start);
  if (start === null) return [];
  const rawEnd = clockMinutes(o.schedule.end);
  const end = rawEnd !== null && rawEnd > start ? rawEnd : start + ASSUMED_LENGTH_MINUTES;
  return sessionDates(o.schedule, { from: opts.from, to: opts.to }).map(date => ({ offering: o, date, start, end }));
}

const byNumber = (a: Offering, b: Offering) =>
  a.number.localeCompare(b.number, 'en', { numeric: true }) || a.title.localeCompare(b.title) || (a.id < b.id ? -1 : 1);

/** Every pair of meetings that share a room at the same time, in date order. */
export function roomConflicts(offerings: readonly Offering[], opts: ConflictOptions = {}): RoomConflict[] {
  const statuses = new Set<OfferingStatus>(opts.statuses ?? ['draft', 'published']);
  const groups = new Map<string, Booking[]>();
  for (const o of offerings) {
    if (!statuses.has(o.status)) continue;
    for (const b of bookings(o, opts)) {
      const key = `${o.venueId}\u0000${b.date}`;
      const list = groups.get(key);
      if (list) list.push(b); else groups.set(key, [b]);
    }
  }
  const out: RoomConflict[] = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.start - b.start || byNumber(a.offering, b.offering));
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        if (b.start >= a.end) break; // sorted by start: nothing later overlaps a either
        if (a.offering.id === b.offering.id) continue;
        out.push({
          venueId: a.offering.venueId as ID,
          date: a.date,
          first: a.offering,
          second: b.offering,
          overlapStart: asClock(Math.max(a.start, b.start)),
          overlapEnd: asClock(Math.min(a.end, b.end)),
        });
      }
    }
  }
  return out.sort((x, y) => (x.date !== y.date ? (x.date < y.date ? -1 : 1)
    : x.overlapStart !== y.overlapStart ? (x.overlapStart < y.overlapStart ? -1 : 1)
    : byNumber(x.first, y.first)));
}

/** Clashes that involve one offering (e.g. the one being edited) with any of the others. */
export function conflictsFor(offering: Offering, others: readonly Offering[], opts: ConflictOptions = {}): RoomConflict[] {
  const rest = others.filter(o => o.id !== offering.id);
  const statuses = opts.statuses ?? ['draft', 'published'];
  // The offering being checked always counts, whatever its status, so a draft or
  // a new offering is warned about before it is saved.
  const self = statuses.includes(offering.status) ? offering : { ...offering, status: statuses[0] ?? 'draft' };
  return roomConflicts([self, ...rest], { ...opts, statuses })
    .filter(c => c.first.id === offering.id || c.second.id === offering.id);
}
