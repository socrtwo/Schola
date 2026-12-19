import { demoAddress, demoCourses, demoStudents, demoTransactions } from '../data/demoData';
import { dollarsToCents } from '../domain/money';
import { splitName } from '../domain/text';
import {
  DEFAULT_SETTINGS, SCHEMA_VERSION,
  type Course, type Db, type Enrollment, type Payment, type Settings, type Student,
} from '../domain/types';

/** Fixed timestamp for demo records so the demo data set is identical every time. */
const DEMO_EPOCH = Date.UTC(2025, 5, 1);

export const demoStudentId = (n: number): string => `stu-demo-${String(n).padStart(2, '0')}`;

export const DEMO_SETTINGS: Settings = {
  ...DEFAULT_SETTINGS,
  orgName: 'Schola Academy',
  orgTagline: 'Continuing Education',
  helpPhone: '(405) 555-0100',
  termLabel: 'Fall 2025',
  mailingAddress: 'Schola Academy\nAttn: Registrar\n123 Main Street\nAnytown, ST 00000',
  defaultState: 'OH',
};

export function emptyDb(dataset: 'demo' | 'own', appVersion: string, now = Date.now()): Db {
  return {
    meta: { schemaVersion: SCHEMA_VERSION, dataset, initializedAt: now, appVersionAtInit: appVersion },
    settings: { ...DEFAULT_SETTINGS },
    students: [], courses: [], enrollments: [], payments: [], registrations: [],
    attendance: [], batches: [], contacts: [], reminderLog: [],
  };
}

/** The built-in demonstration data set as a complete database. Every record is flagged `demo`. */
export function buildDemoDb(appVersion: string, now = Date.now()): Db {
  const db = emptyDb('demo', appVersion, now);
  db.settings = { ...DEMO_SETTINGS };

  db.courses = demoCourses.map((c): Course => ({
    id: c.id, code: c.id, title: c.title, instructor: c.instructor,
    day: c.day, time: c.time, location: c.location, capacity: c.capacity,
    term: c.semester, category: c.category,
    feeCents: dollarsToCents(c.fee), doorPriceCents: dollarsToCents(c.doorPrice),
    description: c.description, imageUrl: c.imageUrl,
    format: c.format, weeks: c.weeks, startDate: c.startDate,
    demo: true, createdAt: DEMO_EPOCH, updatedAt: DEMO_EPOCH,
  }));
  const feeOf = new Map(db.courses.map(c => [c.id, c.feeCents]));

  db.students = demoStudents.map((s): Student => {
    const { firstName, lastName } = splitName(s.name);
    const addr = demoAddress(s);
    return {
      id: demoStudentId(s.id), firstName, lastName, email: s.email, phone: s.phone,
      street: addr.street, city: s.city, state: s.state, zip: addr.zip,
      dob: s.dob, gender: s.gender === 'F' ? 'Female' : 'Male', education: s.education,
      demo: true, source: 'demo', createdAt: DEMO_EPOCH, updatedAt: DEMO_EPOCH,
    };
  });

  db.enrollments = demoStudents.flatMap(s => s.enrolledCourses.map((courseId): Enrollment => ({
    id: `enr-demo-${String(s.id).padStart(2, '0')}-${courseId}`,
    studentId: demoStudentId(s.id), courseId, status: 'enrolled',
    feeCents: feeOf.get(courseId) ?? 0,
    enrolledAt: DEMO_EPOCH, demo: true,
  })));

  db.payments = demoTransactions.map((t, i): Payment => ({
    id: `pay-demo-${String(i + 1).padStart(2, '0')}`,
    date: t.date, amountCents: dollarsToCents(t.amount),
    category: t.category, method: t.paymentMethod, description: t.description,
    studentId: demoStudentId(t.studentId), payerName: t.payerName,
    courseId: t.courseId, matchBasis: 'manual',
    demo: true, createdAt: DEMO_EPOCH, updatedAt: DEMO_EPOCH,
  }));

  return db;
}
