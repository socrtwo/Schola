import { DomainError } from '../domain/errors';
import { parseMoney, sumCents } from '../domain/money';
import { sha256Hex } from '../domain/sha256';
import { fullName, isISODate, isRealDate, isValidEmail, normalizeName, splitName } from '../domain/text';
import {
  PAYMENT_CATEGORIES,
  type Cents, type Course, type Db, type Payment, type PaymentAllocation, type PaymentCategory,
  type PaymentMethod, type Student,
} from '../domain/types';
import { addContacts } from '../store/misc';
import { addPayment, findDuplicatePayments } from '../store/payments';
import { addStudent, findStudentMatches } from '../store/students';
import { parseCSV, pick } from './csv';

/**
 * File importers. Each works on the database value it is given, so a screen
 * can run one on a copy to show a preview, then run it again inside `mutate`
 * to apply it. Importing the same file twice never adds anything twice.
 */

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september',
  'october', 'november', 'december'];

/** Parse the date formats seen in exports: 2025-07-03, 7/3/2025, July 3, 2025. Returns ISO or null. */
export function parseDate(text: string): string | null {
  const s = text.trim();
  if (isISODate(s)) return s;
  let m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  let y = 0; let mo = 0; let d = 0;
  if (m) { mo = Number(m[1]); d = Number(m[2]); y = Number(m[3]); }
  else if ((m = /^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})$/.exec(s))) {
    mo = MONTHS.findIndex(name => name.startsWith(m![1].toLowerCase())) + 1;
    d = Number(m[2]); y = Number(m[3]);
  } else if ((m = /^(\d{4})-(\d{2})-(\d{2})[T ]/.exec(s))) {
    y = Number(m[1]); mo = Number(m[2]); d = Number(m[3]);
  } else return null;
  if (mo < 1 || !isRealDate(y, mo, d)) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/* ====================== People (directory export) ====================== */

export interface StudentImportResult {
  rows: number;
  added: number;
  /** Rows recognised as someone already in the directory. */
  matched: number;
  skipped: number;
  /** New records that share a name with another record, for a person to review. */
  possibleDuplicates: number;
  problems: string[];
}

const FILL: (keyof Student & ('email' | 'phone' | 'street' | 'city' | 'state' | 'zip' | 'dob' | 'gender' | 'education'))[] =
  ['email', 'phone', 'street', 'city', 'state', 'zip', 'dob', 'gender', 'education'];

/**
 * Import people from a directory export (see samples/directory-sample.csv) or
 * from Schola's own "Export people" file.
 *
 * A row is treated as a person already in the directory only when its Student
 * ID matches, when it is the very same row imported before, or when the name
 * AND an email, phone or date of birth agree with exactly one record. A name
 * alone never merges two people.
 */
export function importStudentsCsv(db: Db, text: string, now = Date.now()): StudentImportResult {
  const csv = parseCSV(text);
  const result: StudentImportResult = { rows: csv.rows.length, added: 0, matched: 0, skipped: 0, possibleDuplicates: 0, problems: [...csv.errors] };
  const keys = new Set(csv.headers.map(h => h.toLowerCase()));
  const hasName = ['first name', 'firstname', 'last name', 'lastname', 'name', 'full name', 'student name']
    .some(k => keys.has(k));
  if (!hasName) throw new DomainError('bad-file', 'This file has no name columns. Expected "First Name" and "Last Name" (or "Name").');

  const occurrences = new Map<string, number>();
  csv.rows.forEach((row, index) => {
    const line = index + 2;
    let firstName = pick(row, 'first name', 'firstname', 'first', 'given name');
    let lastName = pick(row, 'last name', 'lastname', 'last', 'surname', 'family name');
    if (!firstName && !lastName) {
      ({ firstName, lastName } = splitName(pick(row, 'name', 'full name', 'student name', 'student')));
    }
    if (!firstName && !lastName) { result.skipped++; result.problems.push(`Line ${line}: no name, skipped.`); return; }

    let email = pick(row, 'email', 'e-mail', 'email address');
    if (email && !isValidEmail(email)) { result.problems.push(`Line ${line}: "${email}" is not an email address; left blank.`); email = ''; }
    const phone = pick(row, 'cell phone number', 'cell phone', 'mobile', 'mobile phone', 'phone number', 'phone', 'telephone');
    const dobText = pick(row, 'date of birth', 'dob', 'birthdate', 'birth date', 'birthday');
    const dob = dobText ? parseDate(dobText) ?? undefined : undefined;
    const notes = [pick(row, 'notes', 'note'), dobText && !dob ? `Birthday: ${dobText}` : ''].filter(Boolean).join(' · ');
    const fields = {
      firstName, lastName, email, phone, dob,
      street: pick(row, 'street', 'address', 'street address', 'address 1'),
      city: pick(row, 'city', 'town'),
      state: pick(row, 'state', 'state/province', 'province'),
      zip: pick(row, 'zip', 'postal/zip code', 'zip code', 'postal code'),
      gender: pick(row, 'gender'),
      education: pick(row, 'education'),
      notes,
    };

    const print = sha256Hex(JSON.stringify(fields)).slice(0, 20);
    const nth = (occurrences.get(print) ?? 0) + 1;
    occurrences.set(print, nth);
    const importKey = `dir:${print}:${nth}`;

    const givenId = pick(row, 'student id');
    let existing = givenId ? db.students.find(s => s.id === givenId) : undefined;
    existing ??= db.students.find(s => s.importKey === importKey);
    if (!existing) {
      const { strong } = findStudentMatches(db, fields);
      if (strong.length === 1) existing = strong[0].student;
    }
    if (existing) {
      let changed = false;
      for (const k of FILL) {
        if (!existing[k] && fields[k]) { existing[k] = fields[k]; changed = true; }
      }
      if (changed) existing.updatedAt = now;
      result.matched++;
      return;
    }
    const others = findStudentMatches(db, fields).sameName.length;
    const student = addStudent(db, fields, 'import', now);
    student.importKey = importKey;
    if (givenId && !db.students.some(s => s.id === givenId)) student.id = givenId;
    result.added++;
    if (others > 0) result.possibleDuplicates++;
  });
  return result;
}

/* ====================== Payments ====================== */

export interface PaymentImportResult {
  kind: 'square-transactions' | 'square-items' | 'ledger';
  rows: number;
  added: number;
  /** Existing imported payments that gained offering details from this file. */
  enriched: number;
  skippedDuplicates: number;
  skippedOther: number;
  /** Added payments tied to a person because exactly one directory record has the payer's name. */
  linkedByName: number;
  /** Added payments left without a person: no one, or more than one person, has the payer's name. */
  unlinked: number;
  addedCents: Cents;
  problems: string[];
}

const blankPaymentResult = (kind: PaymentImportResult['kind'], rows: number): PaymentImportResult => ({
  kind, rows, added: 0, enriched: 0, skippedDuplicates: 0, skippedOther: 0, linkedByName: 0, unlinked: 0,
  addedCents: 0, problems: [],
});

/** Find an offering from a SKU / code or an item description such as "101 Introduction to Watercolor". */
export function matchCourse(db: Db, text: string, sku = ''): Course | undefined {
  const norm = (v: string) => v.trim().toLowerCase().replace(/\s+/g, ' ');
  const t = norm(text);
  const k = norm(sku);
  if (k) {
    const byCode = db.courses.filter(c => norm(c.code) === k);
    if (byCode.length === 1) return byCode[0];
  }
  if (!t) return undefined;
  const hits = db.courses.filter(c => {
    const code = norm(c.code);
    const title = norm(c.title);
    return (code && (t === code || t.startsWith(`${code} `) || t.startsWith(`${code}:`) || t.startsWith(`${code} -`)))
      || (title && (t === title || t.endsWith(` ${title}`)));
  });
  return hits.length === 1 ? hits[0] : undefined;
}

/** The one directory record with this name, or undefined when there is none or several. */
function uniqueByName(db: Db, name: string): Student | undefined {
  const key = normalizeName(name);
  if (!key) return undefined;
  const hits = db.students.filter(s => normalizeName(fullName(s)) === key);
  return hits.length === 1 ? hits[0] : undefined;
}

const money = (row: Record<string, string>, name: string): Cents => parseMoney(row[name] ?? '', { allowNegative: true }) ?? 0;

function guessCategory(description: string, matched: boolean): PaymentCategory {
  if (matched) return 'Course Fee';
  const d = description.toLowerCase();
  if (d.includes('donat')) return 'Donation';
  if (d.includes('member')) return 'Membership';
  if (d.includes('material') || d.includes('supplies')) return 'Materials';
  return 'Other';
}

function record(
  db: Db, result: PaymentImportResult,
  input: Parameters<typeof addPayment>[1], customer: string, id?: string,
): Payment {
  const student = input.studentId ? undefined : uniqueByName(db, customer);
  const payment = addPayment(db, {
    ...input,
    studentId: input.studentId ?? student?.id,
    payerName: customer,
    matchBasis: input.studentId ? 'manual' : student ? 'name-unique' : undefined,
  }, { allowDuplicate: true, id });
  result.added++;
  result.addedCents += payment.amountCents;
  if (!input.studentId) { if (student) result.linkedByName++; else result.unlinked++; }
  return payment;
}

/**
 * Import a Square export: either the Transactions report or the Item Detail
 * report (see samples/). Each Square transaction becomes one ledger entry
 * keyed by its Transaction ID, so importing the same report again, or both
 * reports for the same period, cannot count money twice. The Item Detail
 * report adds the split between offerings to transactions already imported.
 */
export function importSquareCsv(db: Db, text: string): PaymentImportResult {
  const csv = parseCSV(text);
  const keys = new Set(csv.headers.map(h => h.toLowerCase()));
  if (!keys.has('transaction id')) {
    throw new DomainError('bad-file', 'This is not a Square export: there is no "Transaction ID" column.');
  }
  return keys.has('item') && keys.has('net sales') && !keys.has('total collected')
    ? importSquareItems(db, csv.rows)
    : importSquareTransactions(db, csv.rows, keys);
}

function importSquareTransactions(db: Db, rows: Record<string, string>[], keys: Set<string>): PaymentImportResult {
  if (!keys.has('total collected')) {
    throw new DomainError('bad-file', 'This Square file has no "Total Collected" column. Export the Transactions report as CSV.');
  }
  const result = blankPaymentResult('square-transactions', rows.length);
  rows.forEach((row, index) => {
    const line = index + 2;
    const txId = row['transaction id'];
    const date = parseDate(row.date ?? '');
    const status = (row['transaction status'] ?? '').toLowerCase();
    let amount = money(row, 'total collected');
    const isRefund = (row['event type'] ?? '').toLowerCase() === 'refund';
    if (!txId || !date) { result.skippedOther++; result.problems.push(`Line ${line}: no transaction id or date, skipped.`); return; }
    if (status && status !== 'complete') { result.skippedOther++; return; }
    if (amount === 0) { result.skippedOther++; return; }
    if (isRefund && amount > 0) amount = -amount;
    const externalId = isRefund ? `square:${txId}:refund:${row['payment id'] ?? ''}` : `square:${txId}`;

    const card = money(row, 'card'); const cash = money(row, 'cash'); const other = money(row, 'other tender');
    const used = [card, cash, other].filter(v => v !== 0).length;
    const method: PaymentMethod = used > 1 ? 'Other' : card !== 0 ? 'Credit Card' : cash !== 0 ? 'Cash'
      : other !== 0 && (row['other tender type'] ?? '').toLowerCase().includes('check') ? 'Check' : 'Other';

    const description = row.description ?? '';
    const course = matchCourse(db, description);
    const existing = db.payments.find(p => p.externalId === externalId);
    if (existing) {
      if (!existing.voided && existing.method === 'Other' && method !== 'Other') { existing.method = method; result.enriched++; }
      else result.skippedDuplicates++;
      return;
    }
    record(db, result, {
      date, amountCents: amount, category: guessCategory(description, !!course), method,
      description: description ? `Square: ${description}` : 'Square payment',
      courseId: course?.id, externalId,
    }, row['customer name'] ?? '');
  });
  return result;
}

function importSquareItems(db: Db, rows: Record<string, string>[]): PaymentImportResult {
  const result = blankPaymentResult('square-items', rows.length);
  const groups = new Map<string, Record<string, string>[]>();
  for (const row of rows) {
    const txId = row['transaction id'];
    if (!txId) { result.skippedOther++; continue; }
    groups.set(txId, [...(groups.get(txId) ?? []), row]);
  }
  for (const [txId, items] of groups) {
    const date = parseDate(items[0].date ?? '');
    if (!date) { result.skippedOther++; result.problems.push(`Transaction ${txId}: no date, skipped.`); continue; }
    const parts = items.map(row => ({
      amountCents: money(row, 'net sales') + money(row, 'tax'),
      course: matchCourse(db, row.item ?? '', row.sku ?? ''),
      item: row.item ?? '',
    })).filter(p => p.amountCents !== 0);
    const total = sumCents(parts.map(p => p.amountCents));
    if (total === 0) { result.skippedOther++; continue; }
    const byCourse = new Map<string, Cents>();
    for (const p of parts) if (p.course) byCourse.set(p.course.id, (byCourse.get(p.course.id) ?? 0) + p.amountCents);
    const sameSign = [...byCourse.values()].every(v => Math.sign(v) === Math.sign(total));
    const allocations: PaymentAllocation[] | undefined = byCourse.size > 0 && sameSign
      ? [...byCourse].map(([courseId, amountCents]) => ({ courseId, amountCents })) : undefined;
    const single = allocations?.length === 1 && allocations[0].amountCents === total ? allocations[0].courseId : undefined;
    const unmatched = parts.filter(p => !p.course).map(p => p.item).filter(Boolean);
    if (unmatched.length) result.problems.push(`Transaction ${txId}: no offering matches "${unmatched.join('", "')}".`);

    const externalId = `square:${txId}`;
    const existing = db.payments.find(p => p.externalId === externalId);
    if (existing) {
      const bare = !existing.courseId && !(existing.allocations?.length);
      if (bare && !existing.voided && allocations && existing.amountCents === total) {
        if (single) existing.courseId = single; else existing.allocations = allocations;
        if (existing.category === 'Other') existing.category = 'Course Fee';
        result.enriched++;
      } else result.skippedDuplicates++;
      continue;
    }
    const description = parts.map(p => p.item).filter(Boolean).join(', ');
    record(db, result, {
      date, amountCents: total, category: guessCategory(description, byCourse.size > 0),
      method: items.some(r => (r['card brand'] ?? '') !== '') ? 'Credit Card' : 'Other',
      description: description ? `Square: ${description}` : 'Square payment',
      courseId: single, allocations: single ? undefined : allocations, externalId,
    }, items[0]['customer name'] ?? '');
  }
  return result;
}

const METHODS: Record<string, PaymentMethod> = {
  cash: 'Cash', check: 'Check', cheque: 'Check', 'credit card': 'Credit Card', card: 'Credit Card',
  credit: 'Credit Card', debit: 'Credit Card', other: 'Other',
};

/** Read an "Offering" cell: one code/title, or a split such as "GD-01: 85.00; WM-02: 90.00". */
function parseOfferings(db: Db, cell: string): { courseId?: string; allocations?: PaymentAllocation[]; unknown: string[] } {
  const unknown: string[] = [];
  const pieces = cell.split(';').map(p => p.trim()).filter(Boolean);
  if (pieces.length === 0) return { unknown };
  const split = pieces.map(p => /^(.*?):\s*(-?\$?[\d,]*\.?\d*)$/.exec(p));
  if (split.every(Boolean) && pieces.length >= 1 && split.some(m => m![2] !== '')) {
    const allocations: PaymentAllocation[] = [];
    for (const m of split) {
      const course = matchCourse(db, m![1], m![1]);
      const amountCents = parseMoney(m![2], { allowNegative: true });
      if (!course || amountCents === null || amountCents === 0) { unknown.push(m![1]); continue; }
      allocations.push({ courseId: course.id, amountCents });
    }
    return { allocations: allocations.length ? allocations : undefined, unknown };
  }
  if (pieces.length === 1) {
    const course = matchCourse(db, pieces[0], pieces[0]);
    if (course) return { courseId: course.id, unknown };
  }
  return { unknown: pieces };
}

/**
 * Import a ledger spreadsheet: Schola's own "Export ledger" file, or any CSV
 * with Date and Amount columns (plus Payer, Category, Method, Check Number,
 * Description, Offering). Rows already on the ledger are skipped.
 */
export function importLedgerCsv(db: Db, text: string): PaymentImportResult {
  const csv = parseCSV(text);
  const keys = new Set(csv.headers.map(h => h.toLowerCase()));
  if (!keys.has('date') || !keys.has('amount')) {
    throw new DomainError('bad-file', 'A ledger file needs at least "Date" and "Amount" columns.');
  }
  const result = blankPaymentResult('ledger', csv.rows.length);
  result.problems.push(...csv.errors);
  csv.rows.forEach((row, index) => {
    const line = index + 2;
    if ((row.status ?? '').toLowerCase() === 'voided') { result.skippedOther++; return; }
    const date = parseDate(row.date ?? '');
    const amountCents = parseMoney(row.amount ?? '', { allowNegative: true });
    if (!date || amountCents === null || amountCents === 0) {
      result.skippedOther++;
      result.problems.push(`Line ${line}: missing or invalid date or amount, skipped.`);
      return;
    }
    const id = pick(row, 'payment id');
    const externalId = pick(row, 'external id') || undefined;
    if ((id && db.payments.some(p => p.id === id)) || (externalId && db.payments.some(p => p.externalId === externalId))) {
      result.skippedDuplicates++;
      return;
    }
    const categoryText = pick(row, 'category').toLowerCase();
    const category = PAYMENT_CATEGORIES.find(c => c.toLowerCase() === categoryText) ?? 'Other';
    const method = METHODS[pick(row, 'method', 'payment method').toLowerCase()] ?? 'Other';
    const payer = pick(row, 'payer', 'name', 'student name', 'student', 'customer name');
    const givenStudent = pick(row, 'student id');
    const studentId = givenStudent && db.students.some(s => s.id === givenStudent) ? givenStudent : undefined;
    const offerings = parseOfferings(db, pick(row, 'offering', 'offerings', 'course'));
    if (offerings.unknown.length) result.problems.push(`Line ${line}: no offering matches "${offerings.unknown.join('", "')}".`);
    const checkNumber = pick(row, 'check number', 'check #', 'check no', 'check no.') || undefined;
    const candidate = {
      date, amountCents, category, method, checkNumber,
      studentId: studentId ?? uniqueByName(db, payer)?.id, payerName: payer,
      courseId: offerings.courseId, externalId,
    };
    const dup = findDuplicatePayments(db, candidate);
    if (dup.exact.length || dup.possible.length) { result.skippedDuplicates++; return; }
    try {
      record(db, result, {
        date, amountCents, category, method, checkNumber, description: pick(row, 'description', 'memo', 'notes'),
        studentId, courseId: offerings.courseId, allocations: offerings.allocations, externalId,
      }, payer, id || undefined);
    } catch (err) {
      result.skippedOther++;
      result.problems.push(`Line ${line}: ${err instanceof Error ? err.message : 'could not be imported'}`);
    }
  });
  return result;
}

/** Work out which importer a payments file needs from its column names. */
export function importPaymentsCsv(db: Db, text: string): PaymentImportResult {
  const keys = new Set(parseCSV(text).headers.map(h => h.toLowerCase()));
  return keys.has('transaction id') ? importSquareCsv(db, text) : importLedgerCsv(db, text);
}

/* ====================== Reminder contacts ====================== */

export function importContactsCsv(db: Db, text: string): { rows: number; added: number; skipped: number } {
  const csv = parseCSV(text);
  const inputs = csv.rows.map(row => ({
    name: pick(row, 'name', 'full name', 'contact') || fullName({
      firstName: pick(row, 'first name', 'firstname'), lastName: pick(row, 'last name', 'lastname'),
    }),
    email: pick(row, 'email', 'e-mail', 'email address'),
    phone: pick(row, 'phone', 'mobile', 'mobile phone', 'cell', 'cell phone number', 'phone number'),
    notes: pick(row, 'notes', 'note', 'memo'),
  }));
  return { rows: csv.rows.length, ...addContacts(db, inputs) };
}
