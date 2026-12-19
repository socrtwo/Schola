import { sortKey } from '../domain/text';
import type { Cents, Course, Db, Student } from '../domain/types';
import { presentCount, rosterCount } from '../store/attendance';

export interface CourseAttendanceRow {
  course: Course;
  sessions: number;
  /** Total enrolled-attendee check-ins across all sessions. */
  presentTotal: number;
  /** Total roster places across all sessions (the denominator for the rate). */
  rosterTotal: number;
  /** presentTotal / rosterTotal, or null when nothing has been recorded. */
  rate: number | null;
  averagePresent: number;
  doorCount: number;
  doorRevenueCents: Cents;
  donationsCents: Cents;
  lastSessionDate?: string;
}

export function attendanceByCourse(db: Db): CourseAttendanceRow[] {
  return db.courses.map(course => {
    const sessions = db.attendance.filter(a => a.courseId === course.id);
    const presentTotal = sessions.reduce((n, a) => n + presentCount(a), 0);
    const rosterTotal = sessions.reduce((n, a) => n + rosterCount(a), 0);
    return {
      course, sessions: sessions.length, presentTotal, rosterTotal,
      rate: rosterTotal > 0 ? presentTotal / rosterTotal : null,
      averagePresent: sessions.length ? presentTotal / sessions.length : 0,
      doorCount: sessions.reduce((n, a) => n + a.doorCount, 0),
      doorRevenueCents: sessions.reduce((n, a) => n + a.doorRevenueCents, 0),
      donationsCents: sessions.reduce((n, a) => n + a.donationsCents, 0),
      lastSessionDate: sessions.map(a => a.sessionDate).sort().pop(),
    };
  });
}

export interface StudentAttendanceRow {
  student: Student;
  /** Sessions for which this person was on the roster and individual marks were recorded. */
  sessions: number;
  attended: number;
}

/** Individual attendance for one offering (only sessions that recorded who attended). */
export function attendanceByStudent(db: Db, courseId: string): StudentAttendanceRow[] {
  const rows = new Map<string, StudentAttendanceRow>();
  const byId = new Map(db.students.map(s => [s.id, s]));
  for (const a of db.attendance) {
    if (a.courseId !== courseId || !a.individualsRecorded) continue;
    const present = new Set(a.presentStudentIds);
    for (const id of new Set([...a.rosterStudentIds, ...a.presentStudentIds])) {
      const student = byId.get(id);
      if (!student) continue;
      const row = rows.get(id) ?? { student, sessions: 0, attended: 0 };
      row.sessions++;
      if (present.has(id)) row.attended++;
      rows.set(id, row);
    }
  }
  return [...rows.values()].sort((a, b) => sortKey(a.student).localeCompare(sortKey(b.student)));
}
