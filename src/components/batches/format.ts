import { formatCents } from '../../domain/money';
import { formatPhone, fullName, normalizeName } from '../../domain/text';
import type { Cents, CheckBatch, Db, Payment } from '../../domain/types';

export interface PayerInfo {
  /** Name as written on the check or receipt (or the directory name when none was written). */
  name: string;
  /** A second detail, so two payers with the same name are not confused. '' when there is none. */
  detail: string;
}

/** Who a ledger entry came from, with a second identifying detail next to the name. */
export function payerInfo(db: Db, p: Payment): PayerInfo {
  const student = p.studentId ? db.students.find(s => s.id === p.studentId) : undefined;
  const written = p.payerName.trim();
  const name = written || (student ? fullName(student) : '') || 'Payer not recorded';
  if (!student) return { name, detail: '' };
  const contact = student.email.trim() || formatPhone(student.phone) || (student.city ?? '').trim();
  // A check can be written by someone other than the person it pays for (a spouse, a daughter).
  const forSomeoneElse = written !== '' && fullName(student) !== '' && normalizeName(written) !== normalizeName(fullName(student));
  return { name, detail: forSomeoneElse ? [`for ${fullName(student)}`, contact].filter(Boolean).join(', ') : contact };
}

/** What the money is for, beyond its category: the description as entered, or the class it belongs to. */
export function purposeOf(db: Db, p: Payment): string {
  const described = p.description.trim();
  if (described) return described;
  const ids = p.allocations && p.allocations.length > 0 ? p.allocations.map(a => a.courseId) : p.courseId ? [p.courseId] : [];
  return ids.map(id => db.courses.find(c => c.id === id)?.title ?? '').filter(Boolean).join(', ');
}

/** "Check 1042", "Check (number not recorded)" or "Cash". */
export function tenderLabel(p: Payment): string {
  if (p.method !== 'Check') return p.method;
  return p.checkNumber ? `Check ${p.checkNumber}` : 'Check (number not recorded)';
}

/** "check 1042", "check with no number" or "cash", for reading a line aloud. */
export function tenderWords(p: Payment): string {
  if (p.method !== 'Check') return p.method.toLowerCase();
  return p.checkNumber ? `check ${p.checkNumber}` : 'check with no number';
}

/**
 * One paper check can be recorded on two ledger lines (a registration check
 * that covers the fee and a donation). Lines with the same payer and the same
 * check number are the same piece of paper. null = cash, or no number to go by.
 */
export function checkKey(p: Payment): string | null {
  const number = (p.checkNumber ?? '').trim();
  if (p.method !== 'Check' || number === '') return null;
  return `${p.studentId ? `id:${p.studentId}` : `name:${normalizeName(p.payerName)}`}\u0000${number}`;
}

/**
 * For each line that shares its check with an earlier line: the number
 * (1-based) of that earlier line.
 */
export function sameCheckAs(payments: Payment[]): Map<string, number> {
  const first = new Map<string, number>();
  const out = new Map<string, number>();
  payments.forEach((p, i) => {
    const key = checkKey(p);
    if (key === null) return;
    const earlier = first.get(key);
    if (earlier === undefined) first.set(key, i + 1); else out.set(p.id, earlier);
  });
  return out;
}

/** "2 checks", or "2 checks on 3 lines" when a check is recorded on more than one ledger line. */
export function checksText(payments: Payment[]): string {
  const lines = payments.filter(p => p.method === 'Check');
  const papers = lines.length - sameCheckAs(lines).size;
  const text = countOf(papers, 'check', 'checks');
  return papers === lines.length ? text : `${text} on ${lines.length} lines`;
}

/** The difference between the bank deposit and the batch total, in words. */
export function varianceWords(varianceCents: Cents): string {
  if (varianceCents === 0) return 'Matches the batch total';
  return varianceCents < 0 ? `Short by ${formatCents(-varianceCents)}` : `Over by ${formatCents(varianceCents)}`;
}

/** "Sep 2, 2025, 3:14 PM" for a time stamp. */
export function dateTime(ms: number): string {
  return new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function countOf(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export const statusWord = (batch: CheckBatch): string => (batch.status === 'reconciled' ? 'Reconciled' : 'Open');

/**
 * True for a batch that was reconciled and then reopened: the store keeps the
 * deposit date, amount and note that were entered, but they are no longer
 * confirmed.
 */
export const wasReopened = (batch: CheckBatch): boolean =>
  batch.status === 'open' && batch.depositAmountCents !== undefined;
