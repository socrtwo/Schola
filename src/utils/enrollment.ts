import { students, type RegistrationRecord } from '../data/sampleData';
import { listRegistrations } from './registrations';

/** One person on a class roster, whichever source they came from. */
export interface RosterPerson {
  key: string;                       // stable id: "s-<studentId>" or "r-<normalized name>"
  name: string;
  email: string;
  phone: string;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  source: 'directory' | 'registration';
}

export const normalizeName = (name: string): string =>
  name.trim().replace(/\s+/g, ' ').toLowerCase();

const normalizeEmail = (email?: string): string => (email ?? '').trim().toLowerCase();

/** Last ten digits, so "(555) 010-1234" and "1-555-010-1234" compare equal. */
const normalizePhone = (phone?: string): string => (phone ?? '').replace(/\D/g, '').slice(-10);

interface PersonDetails {
  name: string;
  email?: string;
  phone?: string;
}

/**
 * Whether two records describe the same person. A shared name is never
 * enough: the name must match AND so must an email address or a phone
 * number. Two different people called "Pat Smith" stay two people; a
 * record with no email or phone is never merged into anyone else.
 */
export function samePerson(a: PersonDetails, b: PersonDetails): boolean {
  if (!normalizeName(a.name) || normalizeName(a.name) !== normalizeName(b.name)) return false;
  const ea = normalizeEmail(a.email);
  if (ea && ea === normalizeEmail(b.email)) return true;
  const pa = normalizePhone(a.phone);
  return pa.length >= 7 && pa === normalizePhone(b.phone);
}

/**
 * Everyone enrolled in a course: directory members plus anyone who signed up
 * through the registration flow (walk-in, online kiosk, or mailed-in paper
 * form). A registration from someone already on the roster (same name and
 * same email or phone) is not counted twice.
 *
 * Roster keys are stored in attendance records, so they must not change:
 * directory members are "s-<id>"; the first registrant with a given name is
 * "r-<normalized name>" (as before); a different person with the same name
 * gets "r-<normalized name>~<registration id>".
 */
export function rosterFor(
  courseId: string,
  regs: RegistrationRecord[] = listRegistrations(),
): RosterPerson[] {
  const people: RosterPerson[] = students
    .filter(s => s.enrolledCourses.includes(courseId))
    .map(s => ({
      key: `s-${s.id}`, name: s.name, email: s.email, phone: s.phone,
      street: s.street, city: s.city, state: s.state, zip: s.zip,
      source: 'directory' as const,
    }));
  const usedKeys = new Set(people.map(p => p.key));

  // Oldest first so the roster order, and each person's key, is stable as registrations arrive.
  for (const r of [...regs].sort((a, b) => a.recordedAt - b.recordedAt)) {
    if (!r.courseIds.includes(courseId)) continue;
    const norm = normalizeName(r.studentName);
    if (!norm) continue;
    const details = { name: r.studentName, email: r.email, phone: r.phone };
    if (people.some(p => samePerson(p, details))) continue;
    let key = `r-${norm}`;
    if (usedKeys.has(key)) key = `r-${norm}~${r.id}`;
    usedKeys.add(key);
    people.push({
      key, name: r.studentName.trim(), email: r.email, phone: r.phone,
      street: r.street, city: r.city, state: r.state, zip: r.zip,
      source: 'registration',
    });
  }
  return people;
}

/** Seats taken per course by registrants who are not already in the directory. */
export function extraEnrollmentCounts(
  regs: RegistrationRecord[] = listRegistrations(),
): Record<string, number> {
  const extra: Record<string, number> = {};
  const courseIds = new Set(regs.flatMap(r => r.courseIds));
  for (const cid of courseIds) {
    const added = rosterFor(cid, regs).filter(p => p.source === 'registration').length;
    if (added) extra[cid] = added;
  }
  return extra;
}

/**
 * Group registrations by person (same name and same email or phone), oldest
 * first. Used where registrations are totalled per person, such as balances.
 */
export function groupRegistrationsByPerson(regs: RegistrationRecord[]): RegistrationRecord[][] {
  const groups: RegistrationRecord[][] = [];
  for (const r of [...regs].sort((a, b) => a.recordedAt - b.recordedAt)) {
    if (!normalizeName(r.studentName)) continue;
    const details = { name: r.studentName, email: r.email, phone: r.phone };
    const group = groups.find(g => g.some(x => samePerson({ name: x.studentName, email: x.email, phone: x.phone }, details)));
    if (group) group.push(r); else groups.push([r]);
  }
  return groups;
}
