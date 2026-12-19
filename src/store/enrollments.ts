import { DomainError } from '../domain/errors';
import { genId, sortKey } from '../domain/text';
import type { Course, Db, Enrollment, Student } from '../domain/types';

export function courseById(db: Db, id: string | undefined): Course | undefined {
  return id ? db.courses.find(c => c.id === id) : undefined;
}

/** Offerings that accept registrations, in catalog order. */
export function activeCourses(db: Db): Course[] {
  return db.courses.filter(c => !c.archived);
}

export function activeEnrollments(db: Db, courseId: string): Enrollment[] {
  return db.enrollments.filter(e => e.courseId === courseId && e.status === 'enrolled');
}

export function enrolledCount(db: Db, courseId: string): number {
  return activeEnrollments(db, courseId).length;
}

/** Seats left; never negative (an over-full class reports 0). */
export function seatsLeft(db: Db, course: Course): number {
  return Math.max(0, course.capacity - enrolledCount(db, course.id));
}

export function isEnrolled(db: Db, studentId: string, courseId: string): boolean {
  return db.enrollments.some(e => e.studentId === studentId && e.courseId === courseId && e.status === 'enrolled');
}

export function enrollmentsOf(db: Db, studentId: string): Enrollment[] {
  return db.enrollments.filter(e => e.studentId === studentId && e.status === 'enrolled');
}

export interface EnrollOptions {
  registrationId?: string;
  /** Staff override: seat the person even though the class is at capacity. */
  allowOverCapacity?: boolean;
  now?: number;
}

/**
 * Enroll one person in one offering. Refuses a second enrollment of the same
 * person in the same offering, and refuses a full class unless overridden.
 */
export function enroll(db: Db, studentId: string, courseId: string, opts: EnrollOptions = {}): Enrollment {
  const course = courseById(db, courseId);
  if (!course) throw new DomainError('course-not-found', 'That offering no longer exists.');
  if (!db.students.some(s => s.id === studentId)) {
    throw new DomainError('student-not-found', 'That person is no longer in the directory.');
  }
  if (course.archived) throw new DomainError('course-archived', `"${course.title}" is archived and not accepting registrations.`);
  if (isEnrolled(db, studentId, courseId)) {
    throw new DomainError('already-enrolled', `Already enrolled in "${course.title}".`, { courseId });
  }
  if (!opts.allowOverCapacity && enrolledCount(db, courseId) >= course.capacity) {
    throw new DomainError('course-full', `"${course.title}" is full.`, { courseId });
  }
  const e: Enrollment = {
    id: genId('enr-'), studentId, courseId, status: 'enrolled', feeCents: course.feeCents,
    registrationId: opts.registrationId, enrolledAt: opts.now ?? Date.now(),
  };
  db.enrollments.push(e);
  return e;
}

/** Cancel an enrollment. The record is kept (with its date) so history stays intact. */
export function cancelEnrollment(db: Db, enrollmentId: string, now = Date.now()): void {
  const e = db.enrollments.find(x => x.id === enrollmentId);
  if (!e) throw new DomainError('not-found', 'That enrollment no longer exists.');
  if (e.status === 'cancelled') return;
  e.status = 'cancelled';
  e.cancelledAt = now;
}

export interface RosterRow {
  student: Student;
  enrollment: Enrollment;
}

/** Everyone enrolled in an offering, sorted by last name then first name. */
export function rosterFor(db: Db, courseId: string): RosterRow[] {
  const byId = new Map(db.students.map(s => [s.id, s]));
  const rows: RosterRow[] = [];
  for (const enrollment of activeEnrollments(db, courseId)) {
    const student = byId.get(enrollment.studentId);
    if (student) rows.push({ student, enrollment });
  }
  return rows.sort((a, b) =>
    sortKey(a.student).localeCompare(sortKey(b.student)) || a.student.id.localeCompare(b.student.id));
}
