/**
 * Looks through the records for what is most likely a slip: a class without a
 * room, two people's payment typed twice, a place in a class that was called
 * off. It only points things out; a person decides, and nothing is changed.
 * Checks that need records the viewer may not see are left out, never guessed.
 */
import { clockMinutes, ASSUMED_LENGTH_MINUTES, roomConflicts } from './conflicts';
import { normalizeCheckNumber, registrationAccounts, reversedPaymentIds, unbatchedChecks } from './ledger';
import type { Enrollment, ID, ISODate, Offering, Payment } from './model';
import { formatCents } from './money';
import { personName } from './people';
import type { ReportCollection, ReportRecords } from './reports/context';
import { addDays, formatShortDate, formatTime, lastSessionDate, noMeetings, sessionDates } from './schedule';

export interface CheckItem {
  /** The record it is about. */
  what: string;
  problem: string;
  /** Where it can be put right. */
  to: string;
}
export interface RecordsCheck {
  key: string;
  group: 'Program' | 'Registration' | 'Attendance' | 'Money';
  title: string;
  /** Why it matters, or what to do about it. */
  why: string;
  items: CheckItem[];
}

/** Days a check may wait before it is mentioned. */
export const DEPOSIT_DAYS = 14;
const ATTENDANCE_DAYS = 60;
const PAYMENT_DAYS = 365;

const named = (o: Offering) => [o.number, o.title].filter(Boolean).join(' · ');
const toOffering = (o: Offering) => `/admin/offerings?find=${encodeURIComponent(o.title)}${o.termId ? `&term=${encodeURIComponent(o.termId)}` : ''}`;
const toRegistration = (id: ID) => `/admin/registrations?registration=${encodeURIComponent(id)}`;
const toPerson = (id: ID) => `/admin/people?person=${encodeURIComponent(id)}`;
const things = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const listed = (all: string[], most = 4) => (all.length > most ? `${all.slice(0, most).join(', ')} and ${all.length - most} more` : all.join(', '));

function groups<T>(items: readonly T[], key: (t: T) => string | null): T[][] {
  const out = new Map<string, T[]>();
  for (const t of items) {
    const k = key(t);
    if (k !== null) out.set(k, [...out.get(k) ?? [], t]);
  }
  return [...out.values()];
}

export const CHECK_RECORDS: readonly ReportCollection[] = ['offerings', 'venues', 'people', 'registrations', 'enrollments', 'sessions', 'payments'];

export function checkRecords(records: ReportRecords, today: ISODate, reads: (c: ReportCollection) => boolean): RecordsCheck[] {
  const out: RecordsCheck[] = [];
  const check = (needs: ReportCollection[], c: Omit<RecordsCheck, 'items'>, find: () => CheckItem[]) => { if (needs.every(reads)) out.push({ ...c, items: find() }); };

  const offerings = records.offerings ?? [];
  const offering = new Map(offerings.map(o => [o.id, o]));
  const person = new Map((records.people ?? []).map(p => [p.id, p]));
  const nameOf = (id: ID | null) => { const p = id ? person.get(id) : undefined; return p ? personName(p) : 'Somebody'; };
  const venue = new Map((records.venues ?? []).map(v => [v.id, v]));
  /** Open to the public and not over yet. */
  const ahead = offerings.filter(o => o.status === 'published' && (lastSessionDate(o.schedule) ?? today) >= today);
  const isAhead = new Set(ahead.map(o => o.id));
  const places = groups((records.enrollments ?? []).filter(e => e.status !== 'cancelled'), e => e.offeringId);
  const inOffering = new Map(places.map(list => [list[0].offeringId, list]));
  const count = (o: Offering, status: Enrollment['status']) => (inOffering.get(o.id) ?? []).filter(e => e.status === status).length;

  // ── Program ────────────────────────────────────────────────────────────────
  check(['offerings', 'venues'], {
    key: 'rooms', group: 'Program', title: 'Two classes in one room at the same time', why: 'One of them needs another room or another time.',
  }, () => {
    const seen = new Map<string, { item: CheckItem; more: number }>();
    for (const c of roomConflicts(offerings, { from: today, statuses: ['published'] })) {
      const key = `${c.venueId}|${c.first.id}|${c.second.id}`;
      const before = seen.get(key);
      if (before) { before.more += 1; continue; }
      const v = venue.get(c.venueId);
      seen.set(key, { more: 0, item: {
        what: `${named(c.first)}, and ${named(c.second)}`,
        problem: `${v ? [v.name, v.room].filter(Boolean).join(', ') : 'The same room'}, ${formatShortDate(c.date)}, ${formatTime(c.overlapStart)} to ${formatTime(c.overlapEnd)}`,
        to: `/admin/schedule?date=${c.date}`,
      } });
    }
    return [...seen.values()].map(({ item, more }) => (more ? { ...item, problem: `${item.problem}, and ${things(more, 'later date', 'later dates')}` } : item));
  });

  check(['offerings'], {
    key: 'missing', group: 'Program', title: 'Published, but something is missing', why: 'The public can already see these classes.',
  }, () => ahead.flatMap(o => {
    const item = noMeetings(o.schedule);
    const gaps = [
      item ? '' : o.schedule.kind === 'tba' ? 'the dates' : !o.schedule.start ? 'the time' : '',
      !item && !o.venueId && !o.locationNote?.trim() ? 'the place' : '',
      !item && !o.presenterIds.length ? 'the presenter' : '',
      !(o.description.trim() || o.catalogBlurb?.trim()) ? 'the description' : '',
      !o.number.trim() ? 'the number' : '',
    ].filter(Boolean);
    return gaps.length ? [{ what: named(o), problem: `Without ${gaps.length > 1 ? `${gaps.slice(0, -1).join(', ')} and ${gaps.at(-1)}` : gaps[0]}`, to: toOffering(o) }] : [];
  }));

  check(['offerings'], {
    key: 'numbers', group: 'Program', title: 'One number for two classes', why: 'People who register on paper give only the number.',
  }, () => groups(offerings.filter(o => o.number.trim() && o.status !== 'archived' && o.status !== 'cancelled' && (o.status === 'draft' || isAhead.has(o.id))), o => `${o.termId}|${o.number.trim().toLowerCase()}`)
    .filter(g => g.length > 1).map(g => ({ what: `Number ${g[0].number}`, problem: g.map(o => o.title).join(', '), to: toOffering(g[1]) })));

  check(['offerings', 'venues'], {
    key: 'capacity', group: 'Program', title: 'More places than the room holds', why: 'Lower the enrollment maximum, or find a larger room.',
  }, () => ahead.flatMap(o => {
    const room = o.venueId ? venue.get(o.venueId)?.capacity ?? null : null;
    return room !== null && (o.capacity === null || o.capacity > room)
      ? [{ what: named(o), problem: `${o.capacity === null ? 'No limit' : things(o.capacity, 'place', 'places')}, but the room holds ${room}`, to: toOffering(o) }] : [];
  }));

  // ── Registration ───────────────────────────────────────────────────────────
  check(['offerings', 'enrollments'], {
    key: 'over', group: 'Registration', title: 'More people than places', why: 'Allow more places, or move somebody to the waitlist.',
  }, () => ahead.flatMap(o => {
    const n = count(o, 'enrolled');
    return o.capacity !== null && n > o.capacity ? [{ what: named(o), problem: `${n} enrolled for ${things(o.capacity, 'place', 'places')}`, to: '/admin/registrations' }] : [];
  }));

  check(['offerings', 'enrollments'], {
    key: 'waiting', group: 'Registration', title: 'A place is free while somebody waits', why: 'Offer the place to the first person on the waitlist.',
  }, () => ahead.flatMap(o => {
    const [n, waiting] = [count(o, 'enrolled'), count(o, 'waitlisted')];
    return waiting && (o.capacity === null || n < o.capacity)
      ? [{ what: named(o), problem: `${o.capacity === null ? 'No limit on places' : things(o.capacity - n, 'place free', 'places free')}, ${waiting} waiting`, to: '/admin/registrations' }] : [];
  }));

  check(['offerings', 'enrollments', 'registrations', 'people'], {
    key: 'gone', group: 'Registration', title: 'Still holding a place that is gone', why: 'The class was cancelled or the registration was; the place, and perhaps a refund, still has to be seen to.',
  }, () => {
    const cancelled = new Set((records.registrations ?? []).filter(r => r.status === 'cancelled').map(r => r.id));
    return (records.enrollments ?? []).filter(e => e.status === 'enrolled').flatMap(e => {
      const o = offering.get(e.offeringId);
      const off = o?.status === 'cancelled' && (lastSessionDate(o.schedule) ?? today) >= addDays(today, -ATTENDANCE_DAYS);
      const dropped = !!e.registrationId && cancelled.has(e.registrationId);
      return o && (off || dropped) ? [{ what: `${nameOf(e.personId)}: ${named(o)}`, problem: off ? 'The class is cancelled' : 'The registration is cancelled', to: e.registrationId ? toRegistration(e.registrationId) : toPerson(e.personId) }] : [];
    });
  });

  check(['offerings', 'enrollments', 'people'], {
    key: 'twice', group: 'Registration', title: 'Twice in one class', why: 'One of the two places should be cancelled, so that somebody else can have it.',
  }, () => groups((records.enrollments ?? []).filter(e => e.status !== 'cancelled' && isAhead.has(e.offeringId)), e => `${e.personId}|${e.offeringId}`)
    .filter(g => g.length > 1).map(g => ({ what: nameOf(g[0].personId), problem: named(offering.get(g[0].offeringId)!), to: toPerson(g[0].personId) })));

  check(['offerings', 'enrollments', 'people'], {
    key: 'clash', group: 'Registration', title: 'One person in two classes at the same time', why: 'They may not have noticed. A call before the first meeting helps.',
  }, () => {
    const slots = new Map(ahead.flatMap(o => {
      const start = o.schedule.kind === 'tba' ? null : clockMinutes(o.schedule.start);
      if (o.schedule.kind === 'tba' || start === null) return [];
      const end = clockMinutes(o.schedule.end);
      return [[o.id, { o, start, end: end !== null && end > start ? end : start + ASSUMED_LENGTH_MINUTES, dates: new Set(sessionDates(o.schedule, { from: today })) }] as const];
    }));
    return groups((records.enrollments ?? []).filter(e => e.status === 'enrolled' && slots.has(e.offeringId)), e => e.personId).flatMap(mine => {
      const found: CheckItem[] = [];
      const own = [...new Set(mine.map(e => e.offeringId))].map(id => slots.get(id)!);
      own.forEach((a, i) => own.slice(i + 1).forEach(b => {
        if (a.start >= b.end || b.start >= a.end) return;
        const both = [...a.dates].filter(d => b.dates.has(d)).sort();
        if (both.length) found.push({ what: nameOf(mine[0].personId), problem: `${named(a.o)}, and ${named(b.o)}: ${listed(both.map(formatShortDate), 2)}`, to: toPerson(mine[0].personId) });
      }));
      return found;
    });
  });

  check(['offerings', 'enrollments', 'people'], {
    key: 'unreachable', group: 'Registration', title: 'Holds a place, but cannot be reached', why: 'Without a phone number, an email or an address nobody can tell them that a class is called off.',
  }, () => [...new Set((records.enrollments ?? []).filter(e => e.status !== 'cancelled' && isAhead.has(e.offeringId)).map(e => e.personId))].flatMap(id => {
    const p = person.get(id);
    return p && ![p.email, p.phone, p.cellPhone, p.street, p.building, p.unit].some(x => x?.trim())
      ? [{ what: personName(p), problem: 'No phone number, email or address', to: toPerson(id) }] : [];
  }));

  // ── Attendance ─────────────────────────────────────────────────────────────
  check(['offerings', 'enrollments', 'sessions'], {
    key: 'attendance', group: 'Attendance', title: 'Attendance was not taken', why: `Meetings of the last ${ATTENDANCE_DAYS} days with nothing recorded.`,
  }, () => {
    const logged = new Set((records.sessions ?? []).map(s => `${s.offeringId}|${s.date}`));
    return offerings.filter(o => o.status === 'published' && count(o, 'enrolled') > 0).flatMap(o => {
      const open = sessionDates(o.schedule, { from: addDays(today, -ATTENDANCE_DAYS), to: addDays(today, -1) }).filter(d => !logged.has(`${o.id}|${d}`));
      return open.length ? [{ what: named(o), problem: listed(open.map(formatShortDate)), to: '/admin/rosters' }] : [];
    });
  });

  // ── Money ──────────────────────────────────────────────────────────────────
  check(['payments', 'people'], {
    key: 'payment-twice', group: 'Money', title: 'A payment that may have been entered twice', why: 'The same person and amount, on the same day or with the same check number. If it is one payment, correct one of the entries.',
  }, () => {
    const all = records.payments ?? [];
    const reversed = reversedPaymentIds(all);
    const recent = all.filter(p => p.personId && p.amountCents > 0 && p.kind !== 'door' && !p.reversesPaymentId && !reversed.has(p.id) && p.receivedOn >= addDays(today, -PAYMENT_DAYS));
    // Two registrations paid with one check, or on one day, are not a slip.
    const oneRegistration = (g: Payment[]) => new Set(g.map(p => p.registrationId).filter(Boolean)).size <= 1;
    const found = [
      ...groups(recent, p => `${p.personId}|${p.kind}|${p.amountCents}|${p.receivedOn}`),
      ...groups(recent, p => (p.method === 'check' && normalizeCheckNumber(p.checkNumber) ? `${p.personId}|${p.kind}|${p.amountCents}|#${normalizeCheckNumber(p.checkNumber)}` : null)),
    ].filter(g => g.length > 1 && oneRegistration(g));
    const told = new Set<string>();
    return found.flatMap(g => {
      const key = g.map(p => p.id).sort().join();
      if (told.has(key)) return [];
      told.add(key);
      return [{ what: nameOf(g[0].personId), problem: `${g.length} times ${formatCents(g[0].amountCents)}: ${listed([...new Set(g.map(p => formatShortDate(p.receivedOn)))])}`, to: g[0].registrationId ? toRegistration(g[0].registrationId) : '/admin/payments' }];
    });
  });

  check(['payments', 'registrations', 'people'], {
    key: 'overpaid', group: 'Money', title: 'Paid more than was due', why: 'Refund it, or agree with the person what it is for, e.g. a donation.',
  }, () => {
    const accounts = registrationAccounts(records.registrations ?? [], records.payments ?? []);
    return (records.registrations ?? []).flatMap(r => {
      const a = accounts.get(r.id)!;
      return a.balanceCents < 0 ? [{ what: nameOf(r.personId), problem: `${formatCents(-a.balanceCents)} too much${r.status === 'cancelled' ? '; the registration is cancelled' : ''}`, to: toRegistration(r.id) }] : [];
    });
  });

  check(['payments'], {
    key: 'deposit', group: 'Money', title: `Checks not deposited after ${DEPOSIT_DAYS} days`, why: 'An old check can be refused by the bank.',
  }, () => unbatchedChecks(records.payments ?? []).filter(p => p.receivedOn < addDays(today, -DEPOSIT_DAYS)).map(p => ({
    what: p.personId && person.size ? nameOf(p.personId) : `Check${p.checkNumber ? ` ${p.checkNumber}` : ''}`,
    problem: `${formatCents(p.amountCents)}, received ${formatShortDate(p.receivedOn)}`, to: '/admin/batches',
  })));

  return out;
}
