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

/**
 * Everyone enrolled in a course: directory members plus anyone who signed up
 * through the registration flow (walk-in, online kiosk, or mailed-in paper
 * form). A registrant already in the directory for that course is not doubled.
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
  const seen = new Set(people.map(p => normalizeName(p.name)));

  // Oldest first so the roster order is stable as registrations arrive.
  for (const r of [...regs].sort((a, b) => a.recordedAt - b.recordedAt)) {
    if (!r.courseIds.includes(courseId)) continue;
    const norm = normalizeName(r.studentName);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    people.push({
      key: `r-${norm}`, name: r.studentName.trim(), email: r.email, phone: r.phone,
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
  const perCourse = new Map<string, Set<string>>();
  for (const s of students) {
    for (const cid of s.enrolledCourses) {
      if (!perCourse.has(cid)) perCourse.set(cid, new Set());
      perCourse.get(cid)!.add(normalizeName(s.name));
    }
  }
  const extra: Record<string, number> = {};
  for (const r of regs) {
    const norm = normalizeName(r.studentName);
    if (!norm) continue;
    for (const cid of r.courseIds) {
      if (!perCourse.has(cid)) perCourse.set(cid, new Set());
      const set = perCourse.get(cid)!;
      if (set.has(norm)) continue;
      set.add(norm);
      extra[cid] = (extra[cid] ?? 0) + 1;
    }
  }
  return extra;
}
