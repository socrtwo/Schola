/** Figures for the dashboard tiles (pure, so they are tested without a screen). */
import type { Cents, Enrollment, Offering, Payment, Person } from '../../../core/model';
import { normalizeEmail, normalizeName } from '../../../core/text';
import { phoneKey, possibleDuplicate, samePerson } from '../../../core/people';

export interface SeatStats {
  /** People enrolled in offerings that have a limit. */
  filled: number;
  /** Total seats in offerings that have a limit. */
  capacity: number;
  /** People enrolled in offerings with no limit. */
  enrolledNoLimit: number;
  full: number;
  withWaitlist: number;
  waitlisted: number;
}

/** Seats in published offerings: filled vs available, full offerings and waitlists. */
export function seatStats(offerings: readonly Offering[], enrollments: readonly Enrollment[]): SeatStats {
  const enrolled = new Map<string, number>();
  const waiting = new Map<string, number>();
  for (const e of enrollments) {
    if (e.status === 'enrolled') enrolled.set(e.offeringId, (enrolled.get(e.offeringId) ?? 0) + 1);
    else if (e.status === 'waitlisted') waiting.set(e.offeringId, (waiting.get(e.offeringId) ?? 0) + 1);
  }
  const out: SeatStats = { filled: 0, capacity: 0, enrolledNoLimit: 0, full: 0, withWaitlist: 0, waitlisted: 0 };
  for (const o of offerings) {
    if (o.status !== 'published') continue;
    const n = enrolled.get(o.id) ?? 0;
    const w = waiting.get(o.id) ?? 0;
    if (o.capacity === null) out.enrolledNoLimit += n;
    else {
      out.capacity += o.capacity;
      out.filled += Math.min(n, o.capacity);
      if (n >= o.capacity) out.full += 1;
    }
    if (w > 0) { out.withWaitlist += 1; out.waitlisted += w; }
  }
  return out;
}

/** Checks received that are not yet in a deposit batch. */
export function undepositedChecks(payments: readonly Payment[]): { count: number; totalCents: Cents } {
  const list = payments.filter(p => p.method === 'check' && p.batchId === null && p.amountCents > 0);
  return { count: list.length, totalCents: list.reduce((s, p) => s + p.amountCents, 0) };
}

/**
 * How many people (not merged away) may be entered twice: two records that
 * are the same person by samePerson() (they should be merged), or that share
 * a name, an email address or a phone number (possibleDuplicate; a person must
 * decide). Compares only people who share one of those keys, so it stays
 * quick with thousands of records.
 */
export function possibleDuplicatePeople(people: readonly Person[]): number {
  const live = people.filter(p => !p.mergedIntoId);
  const buckets = new Map<string, Person[]>();
  const put = (key: string, p: Person) => {
    const list = buckets.get(key);
    if (list) list.push(p); else buckets.set(key, [p]);
  };
  for (const p of live) {
    const name = normalizeName(`${p.firstName} ${p.lastName}`);
    if (name) put(`n:${name}`, p);
    const email = normalizeEmail(p.email ?? '');
    if (email) put(`e:${email}`, p);
    const phone = phoneKey(p.phone);
    if (phone) put(`p:${phone}`, p);
  }
  const flagged = new Set<string>();
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        if (a.id !== b.id && (samePerson(a, b) || possibleDuplicate(a, b))) { flagged.add(a.id); flagged.add(b.id); }
      }
    }
  }
  return flagged.size;
}

/** Money received (refunds count as negative). */
export function moneyReceived(payments: readonly Payment[]): Cents {
  return payments.reduce((s, p) => s + p.amountCents, 0);
}
