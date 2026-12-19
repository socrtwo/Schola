import { DomainError } from '../domain/errors';
import { genId, isISODate } from '../domain/text';
import { OFFERING_FORMATS, type Cents, type Course, type Db, type OfferingFormat } from '../domain/types';

export interface CourseInput {
  code?: string;
  title: string;
  instructor?: string;
  day?: string;
  time?: string;
  location?: string;
  capacity: number;
  term?: string;
  category?: string;
  feeCents: Cents;
  doorPriceCents?: Cents;
  description?: string;
  imageUrl?: string;
  format?: OfferingFormat;
  weeks?: number;
  startDate?: string;
}

const t = (v: string | undefined): string => String(v ?? '').trim();

/** Only http(s) pictures (or pictures embedded as data) are accepted for an offering. */
export function isSafeImageUrl(url: string): boolean {
  return url === '' || /^https:\/\//i.test(url) || /^http:\/\//i.test(url) || /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(url);
}

function validated(db: Db, input: CourseInput, selfId?: string) {
  const title = t(input.title);
  if (!title) throw new DomainError('title-required', 'Enter a title for the offering.');
  const code = t(input.code);
  if (code && db.courses.some(c => c.id !== selfId && c.code.toLowerCase() === code.toLowerCase())) {
    throw new DomainError('code-in-use', `Another offering already uses the code "${code}".`);
  }
  if (!Number.isSafeInteger(input.capacity) || input.capacity < 1 || input.capacity > 100000) {
    throw new DomainError('bad-capacity', 'Capacity must be a whole number of at least 1.');
  }
  const feeCents = input.feeCents;
  const doorPriceCents = input.doorPriceCents ?? 0;
  if (!Number.isSafeInteger(feeCents) || feeCents < 0 || !Number.isSafeInteger(doorPriceCents) || doorPriceCents < 0) {
    throw new DomainError('bad-amount', 'Fees must be amounts of zero or more.');
  }
  const weeks = input.weeks ?? 1;
  if (!Number.isSafeInteger(weeks) || weeks < 1 || weeks > 104) {
    throw new DomainError('bad-weeks', 'Number of weeks must be between 1 and 104.');
  }
  const startDate = t(input.startDate);
  if (startDate && !isISODate(startDate)) throw new DomainError('bad-date', 'The start date is not a real date.');
  const imageUrl = t(input.imageUrl);
  if (!isSafeImageUrl(imageUrl)) throw new DomainError('bad-image', 'The picture address must start with https://');
  const format = input.format ?? 'course';
  if (!OFFERING_FORMATS.includes(format)) throw new DomainError('bad-format', 'Choose a format.');
  return {
    code, title, instructor: t(input.instructor), day: t(input.day), time: t(input.time),
    location: t(input.location), capacity: input.capacity, term: t(input.term), category: t(input.category),
    feeCents, doorPriceCents, description: t(input.description), imageUrl: imageUrl || undefined,
    format, weeks, startDate,
  };
}

export function addCourse(db: Db, input: CourseInput, now = Date.now()): Course {
  const course: Course = { id: genId('crs-'), ...validated(db, input), createdAt: now, updatedAt: now };
  db.courses.push(course);
  return course;
}

/**
 * Edit an offering. Changing the fee affects new enrollments only: people
 * already enrolled keep the fee they were charged.
 */
export function updateCourse(db: Db, id: string, input: CourseInput): Course {
  const i = db.courses.findIndex(c => c.id === id);
  if (i < 0) throw new DomainError('not-found', 'That offering no longer exists.');
  db.courses[i] = { ...db.courses[i], ...validated(db, input, id), updatedAt: Date.now() };
  return db.courses[i];
}

export function setCourseArchived(db: Db, id: string, archived: boolean): void {
  const c = db.courses.find(x => x.id === id);
  if (!c) throw new DomainError('not-found', 'That offering no longer exists.');
  c.archived = archived || undefined;
  c.updatedAt = Date.now();
}

export function courseUsage(db: Db, id: string) {
  return {
    enrollments: db.enrollments.filter(e => e.courseId === id).length,
    payments: db.payments.filter(p => p.courseId === id || p.allocations?.some(a => a.courseId === id)).length,
    sessions: db.attendance.filter(a => a.courseId === id).length,
    registrations: db.registrations.filter(r => r.courseIds.includes(id)).length,
  };
}

/** Delete an offering that has no history. Offerings with history are archived instead. */
export function deleteCourse(db: Db, id: string): void {
  const u = courseUsage(db, id);
  if (u.enrollments || u.payments || u.sessions || u.registrations) {
    throw new DomainError('course-in-use',
      'This offering has enrollments, payments or attendance on record, so it cannot be deleted. Archive it instead.');
  }
  db.courses = db.courses.filter(c => c.id !== id);
}
