import { DomainError } from '../domain/errors';
import { genId, isISODate } from '../domain/text';
import type { AttendanceSession, Cents, Db, Payment } from '../domain/types';
import { courseById, rosterFor } from './enrollments';

export const doorPaymentId = (sessionId: string): string => `pay-att-${sessionId}-door`;
export const donationPaymentId = (sessionId: string): string => `pay-att-${sessionId}-don`;

export function findSession(db: Db, courseId: string, sessionDate: string): AttendanceSession | undefined {
  return db.attendance.find(a => a.courseId === courseId && a.sessionDate === sessionDate);
}

/** Sessions of one offering, newest first. */
export function sessionsFor(db: Db, courseId: string): AttendanceSession[] {
  return db.attendance.filter(a => a.courseId === courseId)
    .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
}

/** Number of enrolled people counted present for a session (falls back to the legacy total). */
export function presentCount(a: AttendanceSession): number {
  return a.individualsRecorded ? a.presentStudentIds.length : (a.legacyPresentCount ?? a.presentStudentIds.length);
}

export function rosterCount(a: AttendanceSession): number {
  return a.individualsRecorded ? a.rosterStudentIds.length : (a.legacyRosterCount ?? a.rosterStudentIds.length);
}

function removeManaged(db: Db, id: string): void {
  const p = db.payments.find(x => x.id === id);
  if (!p) return;
  const batch = p.batchId ? db.batches.find(b => b.id === p.batchId) : undefined;
  if (batch?.status === 'reconciled') {
    throw new DomainError('batch-reconciled',
      'Money from this session is in a deposit the treasurer has already reconciled. Reopen that batch before changing it.');
  }
  if (batch) batch.paymentIds = batch.paymentIds.filter(x => x !== id);
  db.payments = db.payments.filter(x => x.id !== id);
}

function upsertManaged(
  db: Db, id: string, amountCents: Cents, session: AttendanceSession,
  fields: Pick<Payment, 'category' | 'description' | 'payerName'>, now: number,
): void {
  if (amountCents <= 0) { removeManaged(db, id); return; }
  const existing = db.payments.find(x => x.id === id);
  if (existing) {
    if (existing.amountCents === amountCents && existing.date === session.sessionDate
      && existing.description === fields.description) return;
    const batch = existing.batchId ? db.batches.find(b => b.id === existing.batchId) : undefined;
    if (batch?.status === 'reconciled') {
      throw new DomainError('batch-reconciled',
        'Money from this session is in a deposit the treasurer has already reconciled. Reopen that batch before changing the amount.');
    }
    Object.assign(existing, fields, { amountCents, date: session.sessionDate, updatedAt: now });
    return;
  }
  db.payments.push({
    id, date: session.sessionDate, amountCents, method: 'Cash', ...fields,
    courseId: session.courseId, sessionId: session.id, createdAt: now, updatedAt: now,
  });
}

/**
 * Keep the ledger in step with a session's door money and donations. Each
 * session owns at most one "Door" and one "Donation" ledger entry, with ids
 * derived from the session, so saving a session twice can never count the
 * money twice.
 */
export function syncSessionPayments(db: Db, session: AttendanceSession, now = Date.now()): void {
  const title = courseById(db, session.courseId)?.title ?? 'offering';
  upsertManaged(db, doorPaymentId(session.id), session.doorRevenueCents, session, {
    category: 'Door', payerName: 'Door admissions',
    description: `Door admissions (${session.doorCount}) – ${title}`,
  }, now);
  upsertManaged(db, donationPaymentId(session.id), session.donationsCents, session, {
    category: 'Donation', payerName: 'Session donations',
    description: `Donations collected at session – ${title}`,
  }, now);
}

export interface SessionInput {
  courseId: string;
  sessionDate: string;
  presentStudentIds: string[];
  doorCount: number;
  doorRevenueCents: Cents;
  donationsCents: Cents;
  notes?: string;
}

const wholeNumber = (n: number): boolean => Number.isSafeInteger(n) && n >= 0;

/**
 * Record (or correct) attendance for one meeting. There is one record per
 * offering per date; saving again replaces it and keeps its id.
 */
export function saveSession(db: Db, input: SessionInput, now = Date.now()): AttendanceSession {
  if (!courseById(db, input.courseId)) throw new DomainError('course-not-found', 'That offering no longer exists.');
  if (!isISODate(input.sessionDate)) throw new DomainError('bad-date', 'Choose the date of the class meeting.');
  if (!wholeNumber(input.doorCount)) throw new DomainError('bad-count', 'Door count must be a whole number.');
  if (!wholeNumber(input.doorRevenueCents) || !wholeNumber(input.donationsCents)) {
    throw new DomainError('bad-amount', 'Door money and donations must be amounts of zero or more.');
  }
  const known = new Set(db.students.map(s => s.id));
  const present = [...new Set(input.presentStudentIds)].filter(id => known.has(id));
  const existing = findSession(db, input.courseId, input.sessionDate);
  // Remember who was on the roster, so absences stay visible if enrollments change later.
  const roster = new Set(rosterFor(db, input.courseId).map(r => r.student.id));
  for (const id of present) roster.add(id);
  if (existing?.individualsRecorded) for (const id of existing.rosterStudentIds) if (known.has(id)) roster.add(id);

  const session: AttendanceSession = {
    id: existing?.id ?? genId('att-'),
    courseId: input.courseId,
    sessionDate: input.sessionDate,
    individualsRecorded: true,
    presentStudentIds: present,
    rosterStudentIds: [...roster],
    doorCount: input.doorCount,
    doorRevenueCents: input.doorRevenueCents,
    donationsCents: input.donationsCents,
    notes: input.notes?.trim() || undefined,
    recordedAt: existing?.recordedAt ?? now,
    updatedAt: now,
  };
  if (existing) db.attendance[db.attendance.indexOf(existing)] = session;
  else db.attendance.push(session);
  syncSessionPayments(db, session, now);
  return session;
}

/** Remove a session record together with the ledger entries it produced. */
export function deleteSession(db: Db, id: string): void {
  if (!db.attendance.some(a => a.id === id)) return;
  removeManaged(db, doorPaymentId(id));
  removeManaged(db, donationPaymentId(id));
  db.attendance = db.attendance.filter(a => a.id !== id);
}
