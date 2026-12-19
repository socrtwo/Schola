import type { Db } from '../../src/domain/types';
import { addCourse, type CourseInput } from '../../src/store/courses';
import { emptyDb } from '../../src/store/demo';
import { addStudent, type StudentInput } from '../../src/store/students';

/** An empty "own data" database for a test to fill in. */
export function blankDb(): Db {
  return emptyDb('own', 'test', 1_700_000_000_000);
}

export function course(db: Db, over: Partial<CourseInput> = {}) {
  const n = db.courses.length + 1;
  return addCourse(db, {
    code: `C-${n}`, title: `Course ${n}`, capacity: 10, feeCents: 8500, doorPriceCents: 1000,
    weeks: 6, startDate: '2025-09-02', ...over,
  });
}

export function student(db: Db, firstName: string, lastName: string, over: Partial<StudentInput> = {}) {
  return addStudent(db, { firstName, lastName, ...over });
}
