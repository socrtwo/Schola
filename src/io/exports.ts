import { centsToDecimal } from '../domain/money';
import { fullName } from '../domain/text';
import type { CheckBatch, Db, Payment } from '../domain/types';
import { studentBalances } from '../reports/finance';
import { presentCount, rosterCount } from '../store/attendance';
import { batchSummary } from '../store/batches';
import { rosterFor } from '../store/enrollments';
import { courseSplits, sortedPayments } from '../store/payments';
import { sortedStudents } from '../store/students';
import type { Cell } from './csv';

/**
 * CSV builders. Each returns plain rows (header first) so they can be tested
 * without a browser; the screens pass the result to `downloadCSV`.
 * Money is written as a plain decimal ("85.00") so spreadsheets can add it up.
 */

export function courseLabel(db: Db, courseId: string): string {
  const c = db.courses.find(x => x.id === courseId);
  return c ? (c.code || c.title) : courseId;
}

/** "GD-01" for one offering, "GD-01: 85.00; WM-02: 90.00" for a split. Read back by the ledger importer. */
export function offeringsCell(db: Db, p: Payment): string {
  if (p.allocations && p.allocations.length > 0) {
    return p.allocations.map(a => `${courseLabel(db, a.courseId)}: ${centsToDecimal(a.amountCents)}`).join('; ');
  }
  return p.courseId ? courseLabel(db, p.courseId) : '';
}

export const STUDENT_HEADERS = [
  'Student ID', 'First Name', 'Last Name', 'Email', 'Phone', 'Street', 'City', 'State', 'Zip',
  'Date of Birth', 'Gender', 'Education', 'Notes', 'Enrolled Offerings',
];

export function studentsCsv(db: Db): Cell[][] {
  return [STUDENT_HEADERS, ...sortedStudents(db).map(s => [
    s.id, s.firstName, s.lastName, s.email, s.phone, s.street, s.city, s.state, s.zip,
    s.dob, s.gender, s.education, s.notes,
    db.enrollments.filter(e => e.studentId === s.id && e.status === 'enrolled')
      .map(e => courseLabel(db, e.courseId)).join('; '),
  ])];
}

export const PAYMENT_HEADERS = [
  'Payment ID', 'Date', 'Payer', 'Student ID', 'Description', 'Category', 'Offering', 'Method',
  'Check Number', 'Amount', 'Status', 'Counted Amount', 'Void Reason', 'Deposit Batch', 'External ID',
];

export function paymentsCsv(db: Db, payments: Payment[] = sortedPayments(db)): Cell[][] {
  const batchLabel = new Map(db.batches.map(b => [b.id, b.label]));
  return [PAYMENT_HEADERS, ...payments.map(p => [
    p.id, p.date, p.payerName, p.studentId, p.description, p.category, offeringsCell(db, p), p.method,
    p.checkNumber, centsToDecimal(p.amountCents), p.voided ? 'Voided' : 'Recorded',
    centsToDecimal(p.voided ? 0 : p.amountCents), p.voidReason,
    p.batchId ? batchLabel.get(p.batchId) ?? p.batchId : '', p.externalId,
  ])];
}

export function rosterCsv(db: Db, courseId: string): Cell[][] {
  return [
    ['Student ID', 'Last Name', 'First Name', 'Email', 'Phone', 'Street', 'City', 'State', 'Zip', 'Fee'],
    ...rosterFor(db, courseId).map(({ student: s, enrollment: e }) => [
      s.id, s.lastName, s.firstName, s.email, s.phone, s.street, s.city, s.state, s.zip, centsToDecimal(e.feeCents),
    ]),
  ];
}

export function registrationsCsv(db: Db): Cell[][] {
  return [
    ['Registration ID', 'Recorded', 'Confirmation Code', 'Type', 'Student ID', 'Name', 'Email', 'Phone',
      'Offerings', 'Fees', 'Amount Enclosed', 'Payment Method', 'Check Number', 'Status'],
    ...[...db.registrations].sort((a, b) => a.recordedAt - b.recordedAt).map(r => [
      r.id, new Date(r.recordedAt).toISOString(), r.confirmationCode, r.mode === 'paper' ? 'Paper form' : 'Self-service',
      r.studentId, r.studentName, r.email, r.phone,
      r.courseIds.map(id => courseLabel(db, id)).join('; '),
      centsToDecimal(r.expectedCents), centsToDecimal(r.amountEnclosedCents),
      r.paymentMethod === 'none' ? '' : r.paymentMethod, r.checkNumber, r.cancelledAt ? 'Cancelled' : 'Active',
    ]),
  ];
}

/** Treasurer's deposit report for one batch, ending with a total line. */
export function batchCsv(db: Db, batch: CheckBatch): Cell[][] {
  const s = batchSummary(db, batch);
  return [
    ['Line', 'Date', 'Payer', 'Method', 'Check Number', 'Category', 'Description', 'Amount'],
    ...s.payments.map((p, i) => [
      i + 1, p.date, p.payerName, p.method, p.checkNumber, p.category, p.description, centsToDecimal(p.amountCents),
    ]),
    ['', '', '', '', '', '', 'TOTAL', centsToDecimal(s.totalCents)],
  ];
}

export function balancesCsv(db: Db): Cell[][] {
  return [
    ['Student ID', 'Last Name', 'First Name', 'Email', 'Phone', 'Offerings', 'Fees', 'Paid', 'Balance Due', 'Credit'],
    ...studentBalances(db).map(r => [
      r.student.id, r.student.lastName, r.student.firstName, r.student.email, r.student.phone,
      r.courses.map(c => c.course.code || c.course.title).join('; '),
      centsToDecimal(r.feesCents), centsToDecimal(r.paidCents),
      centsToDecimal(r.balanceCents), centsToDecimal(r.creditCents),
    ]),
  ];
}

export function attendanceCsv(db: Db): Cell[][] {
  const title = new Map(db.courses.map(c => [c.id, c]));
  return [
    ['Offering', 'Code', 'Date', 'Enrolled Present', 'On Roster', 'Door Count', 'Door Money', 'Donations', 'Notes'],
    ...[...db.attendance]
      .sort((a, b) => a.sessionDate.localeCompare(b.sessionDate) || a.courseId.localeCompare(b.courseId))
      .map(a => [
        title.get(a.courseId)?.title ?? a.courseId, title.get(a.courseId)?.code ?? '', a.sessionDate,
        presentCount(a), rosterCount(a), a.doorCount,
        centsToDecimal(a.doorRevenueCents), centsToDecimal(a.donationsCents), a.notes,
      ]),
  ];
}

/** Who attended which meeting, one line per person per session (only sessions with individual marks). */
export function attendanceDetailCsv(db: Db, courseId: string): Cell[][] {
  const byId = new Map(db.students.map(s => [s.id, s]));
  const rows: Cell[][] = [['Date', 'Student ID', 'Name', 'Present']];
  for (const a of db.attendance.filter(x => x.courseId === courseId && x.individualsRecorded)
    .sort((x, y) => x.sessionDate.localeCompare(y.sessionDate))) {
    const present = new Set(a.presentStudentIds);
    for (const id of a.rosterStudentIds) {
      const s = byId.get(id);
      if (s) rows.push([a.sessionDate, id, fullName(s), present.has(id) ? 'Yes' : 'No']);
    }
  }
  return rows;
}

export function coursesCsv(db: Db): Cell[][] {
  return [
    ['Code', 'Title', 'Instructor', 'Day', 'Time', 'Location', 'Term', 'Category', 'Format', 'Start Date', 'Weeks',
      'Capacity', 'Enrolled', 'Fee', 'Door Price', 'Status'],
    ...db.courses.map(c => [
      c.code, c.title, c.instructor, c.day, c.time, c.location, c.term, c.category, c.format, c.startDate, c.weeks,
      c.capacity, db.enrollments.filter(e => e.courseId === c.id && e.status === 'enrolled').length,
      centsToDecimal(c.feeCents), centsToDecimal(c.doorPriceCents), c.archived ? 'Archived' : 'Active',
    ]),
  ];
}

export function contactsCsv(db: Db): Cell[][] {
  return [['Name', 'Email', 'Phone', 'Notes'], ...db.contacts.map(c => [c.name, c.email, c.phone, c.notes])];
}

/** Amount of one payment that belongs to one offering (for per-offering exports). */
export function amountForCourse(p: Payment, courseId: string): number {
  return courseSplits(p).filter(x => x.courseId === courseId).reduce((n, x) => n + x.amountCents, 0);
}
