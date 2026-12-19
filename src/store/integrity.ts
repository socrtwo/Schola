import { isISODate } from '../domain/text';
import {
  COLLECTIONS, PAYMENT_CATEGORIES, PAYMENT_METHODS, type Db,
} from '../domain/types';

/**
 * Structural validation of a database value that came from outside the
 * program (a backup file). Returns human-readable problems; an empty list
 * means the value is safe to load.
 */
export function validateDbShape(value: unknown): string[] {
  const problems: string[] = [];
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (!isObj(value)) return ['The file does not contain a Schola database.'];
  if (!isObj(value.meta) || typeof value.meta.schemaVersion !== 'number') problems.push('The database header is missing.');
  if (!isObj(value.settings)) problems.push('The settings section is missing.');
  for (const name of COLLECTIONS) {
    if (!Array.isArray(value[name])) problems.push(`The "${name}" list is missing.`);
  }
  if (problems.length) return problems;

  const str = (v: unknown): v is string => typeof v === 'string';
  const cents = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
  const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(str);
  const rules: Record<string, (r: Record<string, unknown>) => boolean> = {
    students: r => str(r.firstName) && str(r.lastName) && str(r.email) && str(r.phone),
    courses: r => str(r.title) && cents(r.feeCents) && r.feeCents >= 0 && cents(r.doorPriceCents)
      && typeof r.capacity === 'number' && Number.isInteger(r.capacity) && r.capacity >= 0,
    enrollments: r => str(r.studentId) && str(r.courseId) && (r.status === 'enrolled' || r.status === 'cancelled') && cents(r.feeCents),
    payments: r => isISODate(r.date) && cents(r.amountCents) && r.amountCents !== 0
      && PAYMENT_CATEGORIES.includes(r.category as never) && PAYMENT_METHODS.includes(r.method as never)
      && (r.allocations === undefined || (Array.isArray(r.allocations)
        && r.allocations.every(a => isObj(a) && str(a.courseId) && cents(a.amountCents)))),
    registrations: r => str(r.studentId) && str(r.studentName) && strings(r.courseIds) && strings(r.paymentIds)
      && cents(r.expectedCents) && cents(r.amountEnclosedCents),
    attendance: r => str(r.courseId) && isISODate(r.sessionDate) && strings(r.presentStudentIds) && strings(r.rosterStudentIds)
      && cents(r.doorRevenueCents) && cents(r.donationsCents) && typeof r.doorCount === 'number',
    batches: r => str(r.label) && strings(r.paymentIds) && (r.status === 'open' || r.status === 'reconciled'),
    contacts: r => str(r.name) && str(r.email) && str(r.phone),
    reminderLog: r => strings(r.courseIds) && typeof r.sentAt === 'number',
  };
  for (const name of COLLECTIONS) {
    const seen = new Set<string>();
    let bad = 0;
    let dupes = 0;
    for (const r of value[name] as unknown[]) {
      if (!isObj(r) || !str(r.id) || r.id === '' || !rules[name](r)) { bad++; continue; }
      if (seen.has(r.id)) dupes++;
      seen.add(r.id);
    }
    if (bad) problems.push(`${bad} record${bad === 1 ? '' : 's'} in "${name}" ${bad === 1 ? 'is' : 'are'} incomplete or damaged.`);
    if (dupes) problems.push(`${dupes} record${dupes === 1 ? '' : 's'} in "${name}" share an id with another record.`);
  }
  return problems;
}

/**
 * Cross-reference checks on a loaded database: records that point at
 * something that is not there. These do not block loading, but they are
 * reported so a person can look into them.
 */
export function integrityWarnings(db: Db): string[] {
  const w: string[] = [];
  const students = new Set(db.students.map(s => s.id));
  const courses = new Set(db.courses.map(c => c.id));
  const payments = new Map(db.payments.map(p => [p.id, p]));
  const batches = new Map(db.batches.map(b => [b.id, b]));
  const n = (count: number, text: string) => { if (count) w.push(`${count} ${text}`); };

  n(db.enrollments.filter(e => !students.has(e.studentId) || !courses.has(e.courseId)).length,
    'enrollment(s) refer to a person or offering that no longer exists.');
  const active = new Set<string>();
  let doubled = 0;
  for (const e of db.enrollments) {
    if (e.status !== 'enrolled') continue;
    const key = `${e.studentId}\u0000${e.courseId}`;
    if (active.has(key)) doubled++;
    active.add(key);
  }
  n(doubled, 'duplicate enrollment(s): the same person is enrolled twice in one offering.');
  n(db.payments.filter(p => p.studentId && !students.has(p.studentId)).length,
    'payment(s) are linked to a person who is no longer in the directory.');
  n(db.payments.filter(p => (p.courseId && !courses.has(p.courseId))
    || p.allocations?.some(a => !courses.has(a.courseId))).length,
    'payment(s) are linked to an offering that no longer exists.');
  n(db.payments.filter(p => p.batchId && !batches.get(p.batchId)?.paymentIds.includes(p.id)).length,
    'payment(s) point to a deposit batch that does not list them.');
  n(db.batches.reduce((c, b) => c + b.paymentIds.filter(id => payments.get(id)?.batchId !== b.id).length, 0),
    'deposit batch line(s) refer to a payment that is missing or belongs to another batch.');
  n(db.attendance.filter(a => !courses.has(a.courseId)).length,
    'attendance record(s) refer to an offering that no longer exists.');
  const external = new Set<string>();
  let repeated = 0;
  for (const p of db.payments) {
    if (!p.externalId || p.voided) continue;
    if (external.has(p.externalId)) repeated++;
    external.add(p.externalId);
  }
  n(repeated, 'imported payment(s) appear more than once.');
  return w;
}
