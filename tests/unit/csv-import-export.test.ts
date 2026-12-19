import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DomainError } from '../../src/domain/errors';
import { parseMoney, sumCents } from '../../src/domain/money';
import { neutralizeCell, parseCSV, toCSV } from '../../src/io/csv';
import {
  attendanceCsv, balancesCsv, batchCsv, coursesCsv, paymentsCsv, registrationsCsv, rosterCsv, studentsCsv,
} from '../../src/io/exports';
import {
  importContactsCsv, importLedgerCsv, importPaymentsCsv, importSquareCsv, importStudentsCsv, matchCourse, parseDate,
} from '../../src/io/importers';
import { ledgerTotals, reconcile } from '../../src/reports/finance';
import { saveSession } from '../../src/store/attendance';
import { createBatch } from '../../src/store/batches';
import { buildDemoDb } from '../../src/store/demo';
import { enroll } from '../../src/store/enrollments';
import { addPayment, voidPayment } from '../../src/store/payments';
import { submitRegistration } from '../../src/store/registrations';
import { possibleDuplicates } from '../../src/store/students';
import { blankDb, course, student } from '../helpers/fixtures';

const sample = (name: string): string => readFileSync(resolve(__dirname, '../../samples', name), 'utf8');

describe('CSV writing', () => {
  it('neutralises spreadsheet formulas in text but leaves numbers alone', () => {
    for (const evil of ['=HYPERLINK("http://x","y")', '+1+1', '-2+3', '@SUM(A1)', '\t=1', '\r=1']) {
      expect(neutralizeCell(evil).startsWith("'"), evil).toBe(true);
    }
    expect(neutralizeCell('-12.50')).toBe('-12.50');
    expect(neutralizeCell('85.00')).toBe('85.00');
    expect(neutralizeCell(-5)).toBe('-5');
    expect(neutralizeCell('Pat Smith')).toBe('Pat Smith');
    expect(neutralizeCell(undefined)).toBe('');
  });

  it('quotes commas, quotes and line breaks and uses CRLF', () => {
    const text = toCSV([['Name', 'Note'], ['Smith, Pat', 'said "hi"\nthen left']]);
    expect(text).toBe('Name,Note\r\n"Smith, Pat","said ""hi""\nthen left"\r\n');
  });

  it('round-trips awkward text, including neutralised cells', () => {
    const rows = [['Name', 'Notes'], ['=cmd|calc', 'a, "b"\nc'], ["O'Brien", '-dash start'], ['Ünïcödé 日本', '']];
    const back = parseCSV(`\uFEFF${toCSV(rows)}`);
    expect(back.headers).toEqual(['Name', 'Notes']);
    expect(back.rows.map(r => [r.name, r.notes])).toEqual(rows.slice(1));
  });

  it('a name typed as a formula cannot execute in an exported file', () => {
    const db = blankDb();
    student(db, '=1+1', '@evil', { notes: '+SUM(A1:A9)' });
    const text = toCSV(studentsCsv(db));
    expect(text).toContain("'=1+1");
    expect(text).toContain("'@evil");
    expect(text).toContain("'+SUM(A1:A9)");
    expect(/(^|,)[=+@]/m.test(text.split('\r\n').slice(1).join('\r\n'))).toBe(false);
  });
});

describe('exports', () => {
  function setup() {
    const db = blankDb();
    const c1 = course(db, { code: 'ART-1', title: 'Art', feeCents: 8500 });
    const c2 = course(db, { code: 'BR-2', title: 'Bridge', feeCents: 9000 });
    const r = submitRegistration(db, { mode: 'paper', person: { firstName: 'Pat', lastName: 'Smith', email: 'pat@example.org' }, courseIds: [c1.id, c2.id], paymentMethod: 'check', checkNumber: '77', amountEnclosedCents: 10000 });
    const gone = addPayment(db, { date: '2025-09-03', amountCents: 5000, category: 'Donation', method: 'Cash', payerName: 'Mistake' });
    voidPayment(db, gone.id, 'entered in error');
    addPayment(db, { date: '2025-09-04', amountCents: -1500, category: 'Course Fee', method: 'Check', studentId: r.student.id, courseId: c2.id, description: 'Refund' });
    saveSession(db, { courseId: c1.id, sessionDate: '2025-09-02', presentStudentIds: [r.student.id], doorCount: 2, doorRevenueCents: 2000, donationsCents: 0 });
    return { db, c1, c2, r };
  }

  it('ledger export adds up to the ledger total', () => {
    const { db } = setup();
    const rows = paymentsCsv(db);
    const header = rows[0] as string[];
    const counted = header.indexOf('Counted Amount');
    const total = sumCents(rows.slice(1).map(r => parseMoney(String(r[counted]), { allowNegative: true })!));
    expect(total).toBe(ledgerTotals(db).totalCents);
    expect(total).toBe(10000 - 1500 + 2000);
    const voided = rows.find(r => r[header.indexOf('Status')] === 'Voided')!;
    expect(voided[header.indexOf('Amount')]).toBe('50.00');
    expect(voided[counted]).toBe('0.00');
    const split = rows.find(r => r[header.indexOf('Check Number')] === '77')!;
    expect(split[header.indexOf('Offering')]).toBe('ART-1: 85.00; BR-2: 15.00');
  });

  it('roster, balances, registrations, attendance and offerings exports carry stable ids and exact money', () => {
    const { db, c1, r } = setup();
    expect(rosterCsv(db, c1.id)).toEqual([
      ['Student ID', 'Last Name', 'First Name', 'Email', 'Phone', 'Street', 'City', 'State', 'Zip', 'Fee'],
      [r.student.id, 'Smith', 'Pat', 'pat@example.org', '', undefined, undefined, undefined, undefined, '85.00'],
    ]);
    const bal = balancesCsv(db);
    expect(bal[1].slice(6)).toEqual(['175.00', '85.00', '90.00', '0.00']);
    expect(registrationsCsv(db)[1]).toEqual(expect.arrayContaining([r.registration.id, 'Paper form', 'ART-1; BR-2', '175.00', '100.00', 'check', '77', 'Active']));
    expect(attendanceCsv(db)[1]).toEqual(['Art', 'ART-1', '2025-09-02', 1, 1, 2, '20.00', '0.00', undefined]);
    expect(coursesCsv(db)[1]).toEqual(expect.arrayContaining(['ART-1', 'Art', 1, '85.00', 'Active']));
  });

  it('a deposit report ends with a total equal to the batch', () => {
    const { db, r } = setup();
    const batch = createBatch(db, { preparedBy: 'Reg', paymentIds: [r.payments[0].id] });
    const rows = batchCsv(db, batch);
    expect(rows[rows.length - 1]).toEqual(['', '', '', '', '', '', 'TOTAL', '100.00']);
    expect(rows).toHaveLength(3);
  });
});

describe('date parsing', () => {
  it('reads the formats found in exports and rejects impossible dates', () => {
    expect(parseDate('2025-07-03')).toBe('2025-07-03');
    expect(parseDate('7/3/2025')).toBe('2025-07-03');
    expect(parseDate('July 3, 2025')).toBe('2025-07-03');
    expect(parseDate('Sept 14 1948')).toBe('1948-09-14');
    expect(parseDate('2025-07-03T16:17:56Z')).toBe('2025-07-03');
    expect(parseDate('July 09')).toBeNull();
    expect(parseDate('2/30/2025')).toBeNull();
    expect(parseDate('-')).toBeNull();
  });
});

describe('importing people', () => {
  it('reads the sample directory export', () => {
    const db = blankDb();
    const r = importStudentsCsv(db, sample('directory-sample.csv'));
    expect(r).toMatchObject({ rows: 40, added: 40, matched: 0, skipped: 0 });
    const martin = db.students.find(s => s.firstName === 'Martin' && s.lastName === 'Abbott')!;
    expect(martin).toMatchObject({ email: 'mabbott@example.net', phone: '5551428061', city: 'Fairview', state: 'Ohio', zip: '43001', gender: 'Male', source: 'import' });
    expect(martin.street).toBe('276 Juniper Way, #451');
    expect(martin.dob).toBeUndefined();          // the export has no birth year
    expect(martin.notes).toBe('Birthday: July 09');
    expect(db.students.every(s => s.email !== '-' && s.phone !== '-')).toBe(true);
  });

  it('adds nothing when the same file is imported again', () => {
    const db = blankDb();
    importStudentsCsv(db, sample('directory-sample.csv'));
    const again = importStudentsCsv(db, sample('directory-sample.csv'));
    expect(again).toMatchObject({ added: 0, matched: 40 });
    expect(db.students).toHaveLength(40);
  });

  it('keeps two people with one name apart, even with no other details, and stays idempotent', () => {
    const db = blankDb();
    const file = 'First Name,Last Name,Email\nJohn,Smith,\nJohn,Smith,\nJohn,Smith,js@example.org\n';
    const first = importStudentsCsv(db, file);
    expect(first).toMatchObject({ added: 3, possibleDuplicates: 2 });
    expect(possibleDuplicates(db)[0]).toHaveLength(3);
    expect(importStudentsCsv(db, file)).toMatchObject({ added: 0, matched: 3 });
    expect(db.students).toHaveLength(3);
  });

  it('recognises an existing person by name plus email and fills only blanks', () => {
    const db = blankDb();
    const existing = student(db, 'Pat', 'Smith', { email: 'pat@example.org', phone: '555-555-0100' });
    const r = importStudentsCsv(db, 'Name,Email,Phone,City\nPat Smith,PAT@example.org,555-555-0999,Fairview\nPat Smith,other@example.org,,\n');
    expect(r).toMatchObject({ added: 1, matched: 1, possibleDuplicates: 1 });
    expect(db.students.find(s => s.id === existing.id)).toMatchObject({ phone: '555-555-0100', city: 'Fairview' });
  });

  it('round-trips Schola\'s own export by student id', () => {
    const src = buildDemoDb('test');
    const text = toCSV(studentsCsv(src));
    const same = importStudentsCsv(src, text);
    expect(same).toMatchObject({ added: 0, matched: 32 });
    const other = blankDb();
    expect(importStudentsCsv(other, text)).toMatchObject({ added: 32 });
    expect(other.students.map(s => s.id).sort()).toEqual(src.students.map(s => s.id).sort());
    expect(other.students.find(s => s.id === 'stu-demo-01')).toMatchObject({ dob: src.students[0].dob, email: src.students[0].email });
  });

  it('reports rows it cannot use and files that are not directories', () => {
    const db = blankDb();
    const r = importStudentsCsv(db, 'First Name,Last Name,Email\n,,nobody@example.org\nOk,Person,not-an-email\n');
    expect(r).toMatchObject({ added: 1, skipped: 1 });
    expect(r.problems).toHaveLength(2);
    expect(db.students[0].email).toBe('');
    expect(() => importStudentsCsv(db, 'Date,Amount\n2025-01-01,5\n')).toThrow(DomainError);
  });
});

describe('importing Square payments', () => {
  function catalog() {
    const db = blankDb();
    for (const [code, title] of [['101', 'Introduction to Watercolor Painting'], ['102', 'Great Books Discussion Group'],
      ['103', 'History of American Music'], ['104', 'Exploring World Geography'], ['105', 'Creative Writing Workshop'],
      ['106', 'Science in the News']]) {
      course(db, { code, title, capacity: 100 });
    }
    return db;
  }

  it('matches offerings by code or title, and never guesses between two', () => {
    const db = catalog();
    expect(matchCourse(db, '101 Introduction to Watercolor Painting')!.code).toBe('101');
    expect(matchCourse(db, 'whatever', '106')!.code).toBe('106');
    expect(matchCourse(db, 'Science in the News')!.code).toBe('106');
    expect(matchCourse(db, 'Unknown Class')).toBeUndefined();
    course(db, { code: 'X', title: 'Science in the News' });
    expect(matchCourse(db, 'Science in the News')).toBeUndefined();
  });

  it('imports the sample transactions report once, however often it is imported', () => {
    const db = catalog();
    const text = sample('transactions-sample.csv');
    const first = importSquareCsv(db, text);
    expect(first).toMatchObject({ kind: 'square-transactions', rows: 30, added: 30, skippedDuplicates: 0, unlinked: 30 });
    expect(first.addedCents).toBe(ledgerTotals(db).totalCents);
    expect(db.payments.every(p => p.externalId?.startsWith('square:') && p.category === 'Course Fee' && p.courseId)).toBe(true);
    expect(db.payments.some(p => p.method === 'Cash')).toBe(true);
    expect(db.payments.some(p => p.method === 'Credit Card')).toBe(true);
    const total = ledgerTotals(db).totalCents;

    const second = importSquareCsv(db, text);
    expect(second).toMatchObject({ added: 0, skippedDuplicates: 30 });
    expect(ledgerTotals(db).totalCents).toBe(total);
    expect(reconcile(db).ok).toBe(true);
  });

  it('importing the item report for the same transactions does not double the money', () => {
    const db = catalog();
    importSquareCsv(db, sample('transactions-sample.csv'));
    const total = ledgerTotals(db).totalCents;
    const items = importPaymentsCsv(db, sample('items-sample.csv'));
    expect(items).toMatchObject({ kind: 'square-items', added: 0 });
    expect(items.skippedDuplicates + items.enriched).toBe(30);
    expect(ledgerTotals(db).totalCents).toBe(total);
  });

  it('the item report alone produces the same total and offering split', () => {
    const viaTx = catalog();
    importSquareCsv(viaTx, sample('transactions-sample.csv'));
    const viaItems = catalog();
    const r = importSquareCsv(viaItems, sample('items-sample.csv'));
    expect(r).toMatchObject({ kind: 'square-items', added: 30 });
    expect(ledgerTotals(viaItems).totalCents).toBe(ledgerTotals(viaTx).totalCents);
    const byCourse = (db: typeof viaTx) => Object.fromEntries(db.courses.map(c =>
      [c.code, sumCents(db.payments.filter(p => p.courseId === c.id).map(p => p.amountCents))]));
    expect(byCourse(viaItems)).toEqual(byCourse(viaTx));
  });

  it('links a payer by name only when exactly one person has that name', () => {
    const db = catalog();
    const olive = student(db, 'Olive', 'Underhill');
    student(db, 'Theresa', 'Fenton', { email: 'a@example.org' });
    student(db, 'Theresa', 'Fenton', { email: 'b@example.org' });
    const r = importSquareCsv(db, sample('transactions-sample.csv'));
    const olivePays = db.payments.filter(p => p.payerName === 'Olive Underhill');
    expect(olivePays.length).toBeGreaterThan(0);
    expect(olivePays.every(p => p.studentId === olive.id && p.matchBasis === 'name-unique')).toBe(true);
    const theresa = db.payments.filter(p => p.payerName === 'Theresa Fenton');
    expect(theresa.length).toBeGreaterThan(0);
    expect(theresa.every(p => p.studentId === undefined)).toBe(true);
    expect(r.linkedByName).toBe(olivePays.length);
  });

  it('handles refunds, incomplete transactions and multi-item sales', () => {
    const db = catalog();
    const head = 'Date,Total Collected,Card,Cash,Other Tender,Other Tender Type,Transaction ID,Payment ID,Description,Event Type,Customer Name,Transaction Status\n';
    const r = importSquareCsv(db, head
      + '2025-07-03,$60.00,$60.00,$0.00,$0.00,,T1,P1,101 Introduction to Watercolor Painting,Payment,A Payer,Complete\n'
      + '2025-07-04,($60.00),($60.00),$0.00,$0.00,,T1,P2,101 Introduction to Watercolor Painting,Refund,A Payer,Complete\n'
      + '2025-07-05,$40.00,$0.00,$0.00,$40.00,Check,T2,P3,Annual membership,Payment,B Payer,Complete\n'
      + '2025-07-06,$99.00,$99.00,$0.00,$0.00,,T3,P4,106 Science in the News,Payment,C Payer,Failed\n');
    expect(r).toMatchObject({ added: 3, skippedOther: 1 });
    expect(ledgerTotals(db).totalCents).toBe(4000);
    expect(db.payments.find(p => p.externalId === 'square:T2')).toMatchObject({ method: 'Check', category: 'Membership' });
    expect(db.payments.find(p => p.amountCents === -6000)!.externalId).toBe('square:T1:refund:P2');

    const items = 'Date,Item,SKU,Net Sales,Tax,Transaction ID,Customer Name,Card Brand\n'
      + '2025-07-08,101 Introduction to Watercolor Painting,101,$60.00,$0.00,T9,D Payer,Visa\n'
      + '2025-07-08,106 Science in the News,106,$40.00,$0.00,T9,D Payer,Visa\n';
    expect(importSquareCsv(db, items)).toMatchObject({ added: 1 });
    const multi = db.payments.find(p => p.externalId === 'square:T9')!;
    expect(multi.amountCents).toBe(10000);
    expect(multi.allocations!.map(a => a.amountCents)).toEqual([6000, 4000]);
    expect(reconcile(db).ok).toBe(true);
  });

  it('rejects a file that is not a Square export', () => {
    expect(() => importSquareCsv(blankDb(), 'Name,Email\nA,b@example.org\n')).toThrow(DomainError);
  });
});

describe('importing a ledger spreadsheet', () => {
  it('re-importing Schola\'s own ledger export adds nothing', () => {
    const db = buildDemoDb('test');
    const text = toCSV(paymentsCsv(db));
    expect(importLedgerCsv(db, text)).toMatchObject({ added: 0, skippedDuplicates: 30 });
    expect(ledgerTotals(db).totalCents).toBe(228000);
  });

  it('moves a ledger to another device with ids, people and offering splits intact', () => {
    const src = blankDb();
    const c1 = course(src, { code: 'ART-1', title: 'Art', feeCents: 8500 });
    const c2 = course(src, { code: 'BR-2', title: 'Bridge', feeCents: 9000 });
    const pat = student(src, 'Pat', 'Smith', { email: 'pat@example.org' });
    enroll(src, pat.id, c1.id);
    enroll(src, pat.id, c2.id);
    addPayment(src, { date: '2025-09-01', amountCents: 10000, category: 'Course Fee', method: 'Check', checkNumber: '5', studentId: pat.id });
    addPayment(src, { date: '2025-09-02', amountCents: 2500, category: 'Membership', method: 'Cash', payerName: 'Walk In' });
    const gone = addPayment(src, { date: '2025-09-03', amountCents: 999, category: 'Other', method: 'Cash', payerName: 'Oops' });
    voidPayment(src, gone.id, 'mistake');

    const dst = blankDb();
    course(dst, { code: 'ART-1', title: 'Art' });
    course(dst, { code: 'BR-2', title: 'Bridge' });
    importStudentsCsv(dst, toCSV(studentsCsv(src)));
    const r = importPaymentsCsv(dst, toCSV(paymentsCsv(src)));
    expect(r).toMatchObject({ kind: 'ledger', added: 2, skippedOther: 1 });
    expect(ledgerTotals(dst).totalCents).toBe(ledgerTotals(src).totalCents);
    const moved = dst.payments.find(p => p.checkNumber === '5')!;
    expect(moved.id).toBe(src.payments[0].id);
    expect(moved.studentId).toBe(pat.id);
    expect(moved.allocations!.map(a => a.amountCents)).toEqual([8500, 1500]);
    expect(moved.allocations!.map(a => dst.courses.find(c => c.id === a.courseId)!.code)).toEqual(['ART-1', 'BR-2']);
    expect(importPaymentsCsv(dst, toCSV(paymentsCsv(src))).added).toBe(0);
  });

  it('reads a plain spreadsheet and skips rows it cannot trust', () => {
    const db = blankDb();
    course(db, { code: 'ART-1', title: 'Art' });
    const r = importLedgerCsv(db, 'Date,Name,Amount,Category,Method,Check #,Course\n'
      + '9/1/2025,Pat Smith,$85.00,course fee,check,101,ART-1\n'
      + '9/1/2025,Pat Smith,$85.00,course fee,check,101,ART-1\n'
      + 'someday,Lee,10,donation,cash,,\n'
      + '9/2/2025,Lee,abc,donation,cash,,\n'
      + '9/3/2025,Lee,"1,250.50",Donation,Cash,,Nonexistent\n');
    expect(r).toMatchObject({ added: 2, skippedDuplicates: 1, skippedOther: 2 });
    expect(r.problems.join(' ')).toMatch(/Line 4/);
    expect(r.problems.join(' ')).toMatch(/Nonexistent/);
    expect(ledgerTotals(db).totalCents).toBe(8500 + 125050);
    expect(db.payments[0]).toMatchObject({ date: '2025-09-01', category: 'Course Fee', method: 'Check', checkNumber: '101' });
    expect(() => importLedgerCsv(db, 'Name\nX\n')).toThrow(DomainError);
  });
});

describe('importing reminder contacts', () => {
  it('skips blanks and people already on the list', () => {
    const db = blankDb();
    const file = 'Name,Email,Phone\nDoor Dan,dan@example.org,\n,,\nDoor Dan,DAN@example.org,\nNo Mail,,555-555-0177\nBad,not-an-email,\n';
    expect(importContactsCsv(db, file)).toEqual({ rows: 4, added: 2, skipped: 2 });
    expect(importContactsCsv(db, file)).toMatchObject({ added: 0 });
  });
});
