import { DomainError } from '../domain/errors';
import {
  fullName, genId, isISODate, isValidEmail, normalizeEmail, normalizeName, phoneDigits, sortKey,
} from '../domain/text';
import type { Db, RecordSource, Student } from '../domain/types';

/** What is known about a person when looking for them in the directory. */
export interface PersonKey {
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  dob?: string;
}

export interface StudentMatches {
  /**
   * Same name AND a second identifier in common (email, phone or date of
   * birth), with no conflicting date of birth. Safe to treat as the same
   * person only when there is exactly one.
   */
  strong: { student: Student; basis: 'email' | 'phone' | 'dob' }[];
  /** Everyone who merely shares the name. Never enough, on its own, to merge. */
  sameName: Student[];
}

/**
 * Find directory records that might be this person.
 *
 * A shared name is never treated as proof of identity: two people called
 * "Pat Smith" stay two records unless email, phone or date of birth also
 * agree. A date of birth that is known on both sides and differs rules the
 * match out (a father and son with one name and one phone number).
 */
export function findStudentMatches(db: Db, who: PersonKey): StudentMatches {
  const name = normalizeName(fullName(who));
  const email = normalizeEmail(who.email ?? '');
  const phone = phoneDigits(who.phone ?? '');
  const dob = who.dob && isISODate(who.dob) ? who.dob : '';
  const sameName = name ? db.students.filter(s => normalizeName(fullName(s)) === name) : [];
  const strong: StudentMatches['strong'] = [];
  for (const s of sameName) {
    if (dob && s.dob && s.dob !== dob) continue;
    if (email && normalizeEmail(s.email) === email) strong.push({ student: s, basis: 'email' });
    else if (phone.length >= 7 && phoneDigits(s.phone) === phone) strong.push({ student: s, basis: 'phone' });
    else if (dob && s.dob === dob) strong.push({ student: s, basis: 'dob' });
  }
  return { strong, sameName };
}

export interface StudentInput {
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  dob?: string;
  gender?: string;
  education?: string;
  notes?: string;
}

const clean = (v: string | undefined): string => String(v ?? '').trim().replace(/\s+/g, ' ');
const optional = (v: string | undefined): string | undefined => clean(v) || undefined;

function validated(input: StudentInput): Omit<Student, 'id' | 'source' | 'createdAt' | 'updatedAt' | 'demo'> {
  const firstName = clean(input.firstName);
  const lastName = clean(input.lastName);
  if (!firstName && !lastName) throw new DomainError('name-required', 'Enter at least a first or last name.');
  const email = clean(input.email);
  if (email && !isValidEmail(email)) throw new DomainError('bad-email', 'That email address does not look right.');
  const dob = optional(input.dob);
  if (dob && !isISODate(dob)) throw new DomainError('bad-dob', 'The date of birth is not a real date.');
  return {
    firstName, lastName, email, phone: clean(input.phone),
    street: optional(input.street), city: optional(input.city), state: optional(input.state),
    zip: optional(input.zip), dob, gender: optional(input.gender), education: optional(input.education),
    notes: optional(input.notes),
  };
}

export function addStudent(db: Db, input: StudentInput, source: RecordSource = 'manual', now = Date.now()): Student {
  const student: Student = { id: genId('stu-'), ...validated(input), source, createdAt: now, updatedAt: now };
  db.students.push(student);
  return student;
}

export function updateStudent(db: Db, id: string, input: StudentInput): Student {
  const i = db.students.findIndex(s => s.id === id);
  if (i < 0) throw new DomainError('not-found', 'That person is no longer in the directory.');
  db.students[i] = { ...db.students[i], ...validated(input), updatedAt: Date.now() };
  return db.students[i];
}

/** What is attached to a directory record. Used to explain why a delete is refused. */
export function studentUsage(db: Db, id: string) {
  return {
    enrollments: db.enrollments.filter(e => e.studentId === id && e.status === 'enrolled').length,
    payments: db.payments.filter(p => p.studentId === id).length,
    registrations: db.registrations.filter(r => r.studentId === id).length,
    attendanceMarks: db.attendance.filter(a => a.presentStudentIds.includes(id)).length,
  };
}

/** Remove a person who has no history. People with payments or attendance cannot be deleted. */
export function deleteStudent(db: Db, id: string): void {
  const u = studentUsage(db, id);
  if (u.payments || u.registrations || u.attendanceMarks || u.enrollments) {
    throw new DomainError('student-in-use',
      'This person has enrollments, payments, registrations or attendance on record, so they cannot be deleted. ' +
      'Cancel their enrollments instead, or merge the record into a duplicate.');
  }
  db.students = db.students.filter(s => s.id !== id);
  db.enrollments = db.enrollments.filter(e => e.studentId !== id);
}

/**
 * Merge a duplicate record into the one being kept. Everything that pointed at
 * the duplicate (enrollments, payments, registrations, attendance) is moved.
 * Where both were enrolled in the same offering only one enrollment survives,
 * so the seat and the fee are not counted twice.
 */
export function mergeStudents(db: Db, keepId: string, duplicateId: string): Student {
  if (keepId === duplicateId) throw new DomainError('same-record', 'Choose two different records to merge.');
  const keep = db.students.find(s => s.id === keepId);
  const dup = db.students.find(s => s.id === duplicateId);
  if (!keep || !dup) throw new DomainError('not-found', 'One of those records no longer exists.');

  // Fill blanks on the kept record from the duplicate; never overwrite.
  const fill = <K extends keyof Student>(k: K) => { if (!keep[k] && dup[k]) keep[k] = dup[k]; };
  (['email', 'phone', 'street', 'city', 'state', 'zip', 'dob', 'gender', 'education', 'notes'] as const).forEach(fill);
  keep.updatedAt = Date.now();

  const keptCourses = new Set(
    db.enrollments.filter(e => e.studentId === keepId && e.status === 'enrolled').map(e => e.courseId));
  const dropped = new Set<string>();
  for (const e of db.enrollments) {
    if (e.studentId !== duplicateId) continue;
    if (e.status === 'enrolled' && keptCourses.has(e.courseId)) dropped.add(e.id);
    else { e.studentId = keepId; if (e.status === 'enrolled') keptCourses.add(e.courseId); }
  }
  db.enrollments = db.enrollments.filter(e => !dropped.has(e.id));
  for (const p of db.payments) if (p.studentId === duplicateId) p.studentId = keepId;
  for (const r of db.registrations) if (r.studentId === duplicateId) r.studentId = keepId;
  for (const a of db.attendance) {
    const swap = (ids: string[]) => [...new Set(ids.map(x => (x === duplicateId ? keepId : x)))];
    a.presentStudentIds = swap(a.presentStudentIds);
    a.rosterStudentIds = swap(a.rosterStudentIds);
  }
  db.students = db.students.filter(s => s.id !== duplicateId);
  return keep;
}

/** Groups of directory records that share a name, for a registrar to review. */
export function possibleDuplicates(db: Db): Student[][] {
  const groups = new Map<string, Student[]>();
  for (const s of db.students) {
    const key = normalizeName(fullName(s));
    if (!key) continue;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  return [...groups.values()].filter(g => g.length > 1);
}

export function sortedStudents(db: Db): Student[] {
  return [...db.students].sort((a, b) => sortKey(a).localeCompare(sortKey(b)) || a.id.localeCompare(b.id));
}

export function studentById(db: Db, id: string | undefined): Student | undefined {
  return id ? db.students.find(s => s.id === id) : undefined;
}
