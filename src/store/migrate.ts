import { allocateSequential, dollarsToCents } from '../domain/money';
import { fullName, genId, isISODate, localISODate, normalizeName, splitName } from '../domain/text';
import type {
  AttendanceSession, CheckBatch, Contact, Db, Payment, Registration, ReminderLog, Student,
} from '../domain/types';
import { syncSessionPayments } from './attendance';
import { demoStudentId } from './demo';
import { getStorage } from './kv';
import { registrationPaymentId } from './registrations';
import { findStudentMatches } from './students';

/**
 * Upgrade of data stored by Schola 1.0–1.3.
 *
 * Those versions kept each list under its own `schola:*` key, identified
 * people by name, and stored money as floating-point dollars. This module
 * converts those lists into the version 2 database.
 *
 *  - The old keys are only read, never changed or removed, so the previous
 *    data is still on the device if anything goes wrong.
 *  - Anything unreadable is skipped and counted, never guessed at.
 *  - Running it again produces the same ids, so nothing can be doubled.
 */

export const LEGACY_KEYS = {
  registrations: 'schola:registrations',
  attendance: 'schola:attendance',
  batches: 'schola:check-batches',
  contacts: 'schola:contacts',
  reminderLog: 'schola:reminder-log',
  overrides: 'schola:offering-overrides',
  cadence: 'schola:reminder-cadence-days',
  preparer: 'schola:preparer-name',
} as const;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const time = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback);

function readLegacy(key: string): { found: boolean; value: unknown; unreadable: boolean } {
  let text: string | null = null;
  try { text = getStorage().getItem(key); } catch { return { found: false, value: undefined, unreadable: false }; }
  if (text === null || text === '') return { found: false, value: undefined, unreadable: false };
  try { return { found: true, value: JSON.parse(text), unreadable: false }; }
  catch { return { found: true, value: undefined, unreadable: true }; }
}

const list = (key: string): { rows: Obj[]; unreadable: boolean } => {
  const r = readLegacy(key);
  return { rows: Array.isArray(r.value) ? r.value.filter(isObj) : [], unreadable: r.unreadable };
};

/** True when a previous version left records worth converting on this device. */
export function hasLegacyData(): boolean {
  for (const key of [LEGACY_KEYS.registrations, LEGACY_KEYS.attendance, LEGACY_KEYS.batches,
    LEGACY_KEYS.contacts, LEGACY_KEYS.reminderLog]) {
    const r = readLegacy(key);
    if (r.unreadable || (Array.isArray(r.value) && r.value.length > 0)) return true;
  }
  const o = readLegacy(LEGACY_KEYS.overrides);
  return o.unreadable || (isObj(o.value) && Object.keys(o.value).length > 0);
}

const METHOD: Record<string, Payment['method']> = { cash: 'Cash', check: 'Check', card: 'Credit Card' };

/**
 * Convert legacy records into `db` (the built-in demo data set, which is what
 * every earlier version displayed) and return it.
 */
export function migrateLegacy(db: Db, _appVersion: string, now = Date.now()): Db {
  const summary: Record<string, number> = {};
  const count = (k: string, n = 1) => { summary[k] = (summary[k] ?? 0) + n; };
  const courseById = new Map(db.courses.map(c => [c.id, c]));

  /* Offering edits */
  const over = readLegacy(LEGACY_KEYS.overrides);
  if (over.unreadable) count('unreadableLists');
  if (isObj(over.value)) {
    for (const [id, patch] of Object.entries(over.value)) {
      const c = courseById.get(id);
      if (!c || !isObj(patch)) continue;
      if (typeof patch.description === 'string') c.description = patch.description;
      if (typeof patch.imageUrl === 'string') c.imageUrl = patch.imageUrl.trim() || undefined;
      if (typeof patch.doorPrice === 'number' && patch.doorPrice >= 0) c.doorPriceCents = dollarsToCents(patch.doorPrice);
      if (isISODate(patch.startDate)) c.startDate = patch.startDate;
      if (typeof patch.weeks === 'number' && Number.isInteger(patch.weeks) && patch.weeks >= 1) c.weeks = patch.weeks;
      c.updatedAt = now;
      count('offeringEdits');
    }
  }

  /* Registrations → people, enrollments, ledger entries */
  const regs = list(LEGACY_KEYS.registrations);
  if (regs.unreadable) count('unreadableLists');
  const usedRegIds = new Set<string>();
  const enrolled = new Set(db.enrollments.filter(e => e.status === 'enrolled').map(e => `${e.studentId}\u0000${e.courseId}`));
  /** legacy registration id → new registration id (they differ only if the old id was missing or repeated). */
  const regIdMap = new Map<string, string>();

  for (const raw of [...regs.rows].sort((a, b) => num(a.recordedAt) - num(b.recordedAt))) {
    const studentName = str(raw.studentName).replace(/\s+/g, ' ');
    const courseIdsRaw = Array.isArray(raw.courseIds) ? raw.courseIds.filter((x): x is string => typeof x === 'string') : [];
    if (!studentName) { count('registrationsSkipped'); continue; }
    const recordedAt = time(raw.recordedAt, now);
    let id = str(raw.id);
    if (!id || usedRegIds.has(id)) id = genId('reg-');
    usedRegIds.add(id);
    if (str(raw.id)) regIdMap.set(str(raw.id), id);

    const { firstName, lastName } = splitName(studentName);
    const email = str(raw.email);
    const phone = str(raw.phone);
    const dob = isISODate(raw.dob) ? raw.dob : undefined;

    // The old versions merged people by name alone. Here a record is reused only
    // when a second identifier agrees; otherwise the registrant gets their own
    // record and the two show up under "possible duplicates" for a person to decide.
    const { strong } = findStudentMatches(db, { firstName, lastName, email, phone, dob });
    let student: Student;
    let studentMatch: Registration['studentMatch'] = 'new';
    if (strong.length === 1) {
      student = strong[0].student;
      studentMatch = strong[0].basis;
    } else {
      student = {
        id: genId('stu-'), firstName, lastName, email, phone,
        street: str(raw.street) || undefined, city: str(raw.city) || undefined,
        state: str(raw.state) || undefined, zip: str(raw.zip) || undefined, dob,
        source: 'migration', createdAt: recordedAt, updatedAt: recordedAt,
      };
      db.students.push(student);
      count('peopleAdded');
    }

    const known = [...new Set(courseIdsRaw)].filter(cid => courseById.has(cid));
    if (known.length < new Set(courseIdsRaw).size) count('unknownOfferingsSkipped', new Set(courseIdsRaw).size - known.length);
    const fresh: string[] = [];
    const already: string[] = [];
    for (const cid of known) {
      const key = `${student.id}\u0000${cid}`;
      if (enrolled.has(key)) { already.push(cid); continue; }
      enrolled.add(key);
      fresh.push(cid);
      db.enrollments.push({
        id: `enr-${id}-${cid}`, studentId: student.id, courseId: cid, status: 'enrolled',
        feeCents: courseById.get(cid)!.feeCents, registrationId: id, enrolledAt: recordedAt,
      });
      count('enrollments');
    }

    const amountEnclosedCents = Math.max(0, dollarsToCents(num(raw.amountEnclosed)));
    const method = str(raw.paymentMethod);
    const paymentIds: string[] = [];
    if (amountEnclosedCents > 0) {
      const { applied } = allocateSequential(amountEnclosedCents,
        known.map(cid => ({ key: cid, dueCents: courseById.get(cid)!.feeCents })));
      const payment: Payment = {
        id: registrationPaymentId(id), date: localISODate(new Date(recordedAt)),
        amountCents: amountEnclosedCents, category: 'Course Fee', method: METHOD[method] ?? 'Other',
        description: `Registration – ${known.map(cid => courseById.get(cid)!.title).join(', ') || studentName}`,
        studentId: student.id, payerName: studentName,
        allocations: applied.length ? applied.map(a => ({ courseId: a.key, amountCents: a.amountCents })) : undefined,
        checkNumber: method === 'check' ? str(raw.checkNumber) || undefined : undefined,
        registrationId: id, matchBasis: 'registration', createdAt: recordedAt, updatedAt: recordedAt,
      };
      db.payments.push(payment);
      paymentIds.push(payment.id);
      count('payments');
    }

    db.registrations.push({
      id, mode: raw.mode === 'paper' ? 'paper' : 'online', studentId: student.id,
      studentName, email, phone, dob,
      street: str(raw.street) || undefined, city: str(raw.city) || undefined,
      state: str(raw.state) || undefined, zip: str(raw.zip) || undefined,
      courseIds: fresh, alreadyEnrolledCourseIds: already.length ? already : undefined,
      expectedCents: Math.max(0, dollarsToCents(num(raw.expectedAmount))), amountEnclosedCents,
      paymentMethod: method === 'cash' || method === 'check' || method === 'card' ? method : 'none',
      checkNumber: method === 'check' ? str(raw.checkNumber) || undefined : undefined,
      paymentIds, confirmationCode: id.replace(/^reg-/, '').replace(/[^a-z0-9]/gi, '').slice(-6).toUpperCase(),
      confirmationSent: raw.confirmationSent === true, studentMatch, recordedAt,
    });
    count('registrations');
  }

  /* Attendance */
  const att = list(LEGACY_KEYS.attendance);
  if (att.unreadable) count('unreadableLists');
  const latest = new Map<string, Obj>();
  for (const raw of att.rows) {
    const courseId = str(raw.courseId);
    if (!courseById.has(courseId) || !isISODate(raw.sessionDate)) { count('attendanceSkipped'); continue; }
    const key = `${courseId}\u0000${raw.sessionDate}`;
    const prev = latest.get(key);
    if (!prev || num(raw.recordedAt) >= num(prev.recordedAt)) latest.set(key, raw);
  }
  const usedAttIds = new Set<string>();
  for (const raw of latest.values()) {
    const courseId = str(raw.courseId);
    const roster = db.enrollments.filter(e => e.courseId === courseId && e.status === 'enrolled').map(e => e.studentId);
    const rosterStudents = roster.map(sid => db.students.find(s => s.id === sid)).filter((s): s is Student => !!s);
    // v1.4 development builds stored "s-<number>" (directory) and "r-<name>" (registrant) keys.
    const keys = Array.isArray(raw.presentKeys) ? raw.presentKeys.filter((k): k is string => typeof k === 'string') : null;
    const present: string[] = [];
    let unresolved = keys === null;
    for (const k of keys ?? []) {
      let sid: string | undefined;
      if (/^s-\d+$/.test(k)) {
        const candidate = demoStudentId(Number(k.slice(2)));
        if (db.students.some(s => s.id === candidate)) sid = candidate;
      } else if (k.startsWith('r-')) {
        const matches = rosterStudents.filter(s => normalizeName(fullName(s)) === k.slice(2));
        if (matches.length === 1) sid = matches[0].id;
      }
      if (sid) present.push(sid); else unresolved = true;
    }
    let id = str(raw.id);
    if (!id || usedAttIds.has(id)) id = genId('att-');
    usedAttIds.add(id);
    const recordedAt = time(raw.recordedAt, now);
    const session: AttendanceSession = {
      id, courseId, sessionDate: raw.sessionDate as string,
      individualsRecorded: !unresolved,
      presentStudentIds: [...new Set(present)],
      rosterStudentIds: unresolved ? [] : [...new Set([...roster, ...present])],
      legacyPresentCount: unresolved ? Math.max(0, Math.round(num(raw.registeredPresent))) : undefined,
      legacyRosterCount: unresolved ? Math.max(0, Math.round(num(raw.registeredEnrolled))) : undefined,
      doorCount: Math.max(0, Math.round(num(raw.doorCount))),
      doorRevenueCents: Math.max(0, dollarsToCents(num(raw.doorRevenue))),
      donationsCents: Math.max(0, dollarsToCents(num(raw.donations))),
      notes: str(raw.notes) || undefined, recordedAt, updatedAt: recordedAt,
    };
    db.attendance.push(session);
    syncSessionPayments(db, session, recordedAt);
    count('attendanceSessions');
  }

  /* Check batches: lists of registrations become lists of ledger entries */
  const batches = list(LEGACY_KEYS.batches);
  if (batches.unreadable) count('unreadableLists');
  const usedBatchIds = new Set<string>();
  for (const raw of batches.rows) {
    let id = str(raw.id);
    if (!id || usedBatchIds.has(id)) id = genId('batch-');
    usedBatchIds.add(id);
    const regIds = Array.isArray(raw.registrationIds) ? raw.registrationIds.filter((x): x is string => typeof x === 'string') : [];
    const paymentIds: string[] = [];
    for (const legacyRegId of regIds) {
      const p = db.payments.find(x => x.id === registrationPaymentId(regIdMap.get(legacyRegId) ?? legacyRegId));
      if (!p || p.batchId) { count('batchLinesSkipped'); continue; }
      p.batchId = id;
      paymentIds.push(p.id);
    }
    const batch: CheckBatch = {
      id, label: str(raw.label) || 'Batch', preparedBy: str(raw.preparedBy),
      preparedAt: time(raw.preparedAt, now), notes: str(raw.notes) || undefined,
      paymentIds, status: 'open',
    };
    db.batches.push(batch);
    count('batches');
  }

  /* Reminder contacts and log */
  const contacts = list(LEGACY_KEYS.contacts);
  if (contacts.unreadable) count('unreadableLists');
  const usedContactIds = new Set<string>();
  for (const raw of contacts.rows) {
    const c: Contact = {
      id: str(raw.id) && !usedContactIds.has(str(raw.id)) ? str(raw.id) : genId('con-'),
      name: str(raw.name), email: str(raw.email), phone: str(raw.phone), notes: str(raw.notes) || undefined,
    };
    if (!c.name && !c.email && !c.phone) continue;
    usedContactIds.add(c.id);
    db.contacts.push(c);
    count('contacts');
  }
  const log = list(LEGACY_KEYS.reminderLog);
  if (log.unreadable) count('unreadableLists');
  for (const raw of log.rows) {
    const channel = raw.channel === 'sms' || raw.channel === 'both' ? raw.channel : 'email';
    const row: ReminderLog = {
      id: str(raw.id) || genId('rem-'), weekStart: str(raw.weekStart),
      courseIds: Array.isArray(raw.courseIds) ? raw.courseIds.filter((x): x is string => typeof x === 'string') : [],
      recipientCount: Math.max(0, Math.round(num(raw.recipientCount))), sentAt: time(raw.sentAt, now), channel,
    };
    db.reminderLog.push(row);
  }

  /* Small settings */
  const cadence = readLegacy(LEGACY_KEYS.cadence).value;
  if (typeof cadence === 'number' && Number.isInteger(cadence) && cadence >= 1 && cadence <= 60) {
    db.settings.reminderCadenceDays = cadence;
  }
  const preparer = readLegacy(LEGACY_KEYS.preparer).value;
  if (typeof preparer === 'string') db.settings.preparerName = preparer.trim();

  db.meta.migratedFromLegacyAt = now;
  db.meta.migrationSummary = summary;
  db.meta.lastChangeAt = now;
  return db;
}
