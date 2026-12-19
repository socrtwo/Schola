import { DomainError } from '../domain/errors';
import { allocateSequential, sumCents } from '../domain/money';
import { fullName, genId, isISODate, isValidEmail, localISODate, normalizeName } from '../domain/text';
import type {
  Cents, Db, Payment, Registration, RegistrationPaymentMethod, Student,
} from '../domain/types';
import { courseById, enrolledCount, isEnrolled } from './enrollments';
import { addPayment, findDuplicatePayments } from './payments';
import { addStudent, findStudentMatches } from './students';

export interface RegistrationPerson {
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  dob?: string;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
}

export interface RegistrationInput {
  mode: 'online' | 'paper';
  person: RegistrationPerson;
  courseIds: string[];
  /**
   * Staff decision about who this is. Omit to decide automatically: an existing
   * record is reused only when the name AND an email, phone or date of birth
   * match exactly one person; otherwise a new record is created.
   */
  studentChoice?: { kind: 'existing'; studentId: string } | { kind: 'new' };
  paymentMethod: RegistrationPaymentMethod;
  amountEnclosedCents: Cents;
  checkNumber?: string;
  /** Money beyond the fees due: keep it as a credit (default) or record it as a donation. */
  overpayment?: 'credit' | 'donation';
  /** Staff override to seat someone in a full class. */
  allowOverCapacity?: boolean;
  /** Staff confirmed a second payment that looks like one already recorded. */
  allowDuplicatePayment?: boolean;
  /** Date the money was received; defaults to today. */
  paymentDate?: string;
}

export interface RegistrationResult {
  registration: Registration;
  student: Student;
  studentCreated: boolean;
  enrolledCourseIds: string[];
  alreadyEnrolledCourseIds: string[];
  payments: Payment[];
  /** Other directory records with the same name: possible duplicates for staff to review. */
  sameNameOthers: Student[];
  /** Fees still owed for this registration after the enclosed money (0 when paid or overpaid). */
  balanceDueCents: Cents;
  /** Money beyond the fees (kept as credit or recorded as a donation). */
  overpaidCents: Cents;
}

/** Ledger id for the money enclosed with a registration. Derived, so it can never be recorded twice. */
export const registrationPaymentId = (registrationId: string): string => `pay-${registrationId}`;

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function confirmationCode(db: Db): string {
  for (;;) {
    const bytes = new Uint8Array(6);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else bytes.forEach((_, i) => { bytes[i] = Math.floor(Math.random() * 256); });
    const code = Array.from(bytes, b => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
    if (!db.registrations.some(r => r.confirmationCode === code)) return code;
  }
}

const METHOD: Record<Exclude<RegistrationPaymentMethod, 'none'>, Payment['method']> = {
  cash: 'Cash', check: 'Check', card: 'Credit Card',
};

/**
 * Record a registration: find or create the person, enroll them, and put any
 * money enclosed on the ledger. Runs on a draft inside `mutate`, so if any
 * step is refused nothing at all is saved.
 */
export function submitRegistration(db: Db, input: RegistrationInput, now = Date.now()): RegistrationResult {
  const p = input.person;
  const firstName = (p.firstName ?? '').trim().replace(/\s+/g, ' ');
  const lastName = (p.lastName ?? '').trim().replace(/\s+/g, ' ');
  if (!firstName || !lastName) throw new DomainError('name-required', 'Enter both a first and a last name.');
  const email = (p.email ?? '').trim();
  if (email && !isValidEmail(email)) throw new DomainError('bad-email', 'That email address does not look right.');
  const dob = p.dob?.trim() || undefined;
  if (dob && !isISODate(dob)) throw new DomainError('bad-dob', 'The date of birth is not a real date.');

  const courseIds = [...new Set(input.courseIds)];
  if (courseIds.length === 0) throw new DomainError('no-courses', 'Choose at least one class.');
  const courses = courseIds.map(id => {
    const c = courseById(db, id);
    if (!c) throw new DomainError('course-not-found', 'One of the classes chosen no longer exists.');
    if (c.archived) throw new DomainError('course-archived', `"${c.title}" is not accepting registrations.`);
    return c;
  });

  const amount = input.amountEnclosedCents;
  if (!Number.isSafeInteger(amount) || amount < 0) throw new DomainError('bad-amount', 'The amount enclosed is not a valid amount.');
  if (amount > 0 && input.paymentMethod === 'none') {
    throw new DomainError('method-required', 'Choose how the enclosed money was paid (cash, check or card).');
  }
  if (input.mode === 'online' && amount > 0) {
    throw new DomainError('bad-amount', 'Self-service registrations do not record money. Staff record the payment when it arrives.');
  }
  const paymentDate = input.paymentDate ?? localISODate(new Date(now));
  if (!isISODate(paymentDate)) throw new DomainError('bad-date', 'The payment date is not a real date.');

  // Who is this? (Nothing is changed until every check below has passed.)
  const person = { firstName, lastName, email, phone: (p.phone ?? '').trim(), dob };
  const payerName = fullName({ firstName, lastName });
  let existing: Student | undefined;
  let studentMatch: Registration['studentMatch'] = 'new';
  if (input.studentChoice?.kind === 'existing') {
    const chosenId = input.studentChoice.studentId;
    existing = db.students.find(s => s.id === chosenId);
    if (!existing) throw new DomainError('student-not-found', 'The person selected is no longer in the directory.');
    studentMatch = 'manual';
  } else if (!input.studentChoice) {
    const { strong } = findStudentMatches(db, person);
    if (strong.length === 1) { existing = strong[0].student; studentMatch = strong[0].basis; }
  }

  // Which classes are new for this person?
  const has = (courseId: string): boolean => !!existing && isEnrolled(db, existing.id, courseId);
  const already = courses.filter(c => has(c.id));
  const fresh = courses.filter(c => !has(c.id));
  if (fresh.length === 0) {
    throw new DomainError('duplicate-registration',
      `${payerName} is already registered for ${courses.length === 1 ? 'this class' : 'every class selected'}.`,
      { studentId: existing?.id, courseIds: already.map(c => c.id) });
  }
  const full = fresh.filter(c => enrolledCount(db, c.id) >= c.capacity);
  if (full.length > 0 && !input.allowOverCapacity) {
    throw new DomainError('course-full',
      full.length === 1 ? `"${full[0].title}" is full.` : `These classes are full: ${full.map(c => c.title).join(', ')}.`,
      { courseIds: full.map(c => c.id) });
  }

  // Money enclosed: work out the split, and make sure it is not already on the ledger.
  const expectedCents = sumCents(fresh.map(c => c.feeCents));
  const { applied, remainderCents } = allocateSequential(amount, fresh.map(c => ({ key: c.id, dueCents: c.feeCents })));
  const appliedCents = amount - remainderCents;
  const method = input.paymentMethod === 'none' ? undefined : METHOD[input.paymentMethod];
  const asDonation = input.overpayment === 'donation' && remainderCents > 0;
  const feePortion = asDonation ? appliedCents : amount;
  if (amount > 0 && method && !input.allowDuplicatePayment) {
    const dup = findDuplicatePayments(db, {
      date: paymentDate, amountCents: feePortion > 0 ? feePortion : remainderCents,
      category: feePortion > 0 ? 'Course Fee' : 'Donation', method,
      checkNumber: input.checkNumber, studentId: existing?.id, payerName,
    });
    if (dup.exact.length > 0) {
      throw new DomainError('duplicate-payment',
        `Check #${(input.checkNumber ?? '').trim()} from ${payerName} for this amount is already recorded. ` +
        'Nothing was saved. If this really is a second payment, confirm and save again.',
        { duplicates: dup.exact.map(x => x.id) });
    }
  }

  // Every check has passed: make the changes.
  let student: Student;
  let studentCreated = false;
  if (existing) {
    student = existing;
    // Fill in blanks from the form; never overwrite what the directory already has.
    const fill = (key: 'email' | 'phone' | 'dob' | 'street' | 'city' | 'state' | 'zip', value: string | undefined) => {
      const v = (value ?? '').trim();
      if (v && !student[key]) student[key] = v;
    };
    fill('email', email); fill('phone', person.phone); fill('dob', dob);
    fill('street', p.street); fill('city', p.city); fill('state', p.state); fill('zip', p.zip);
    student.updatedAt = now;
  } else {
    student = addStudent(db, { ...person, street: p.street, city: p.city, state: p.state, zip: p.zip }, 'registration', now);
    studentCreated = true;
  }
  const studentId = student.id;

  const registrationId = genId('reg-');
  for (const c of fresh) {
    db.enrollments.push({
      id: genId('enr-'), studentId, courseId: c.id, status: 'enrolled',
      feeCents: c.feeCents, registrationId, enrolledAt: now,
    });
  }

  const payments: Payment[] = [];
  if (amount > 0 && method) {
    const label = `Registration – ${fresh.map(c => c.title).join(', ')}`;
    if (feePortion > 0) {
      payments.push(addPayment(db, {
        date: paymentDate, amountCents: feePortion, category: 'Course Fee', method,
        description: label, studentId, payerName,
        allocations: applied.map(a => ({ courseId: a.key, amountCents: a.amountCents })),
        checkNumber: input.checkNumber, matchBasis: 'registration',
      }, { id: registrationPaymentId(registrationId), registrationId, allowDuplicate: true, now }));
    }
    if (asDonation) {
      // Same physical check as the fee portion, recorded as its own ledger line.
      payments.push(addPayment(db, {
        date: paymentDate, amountCents: remainderCents, category: 'Donation', method,
        description: 'Donation enclosed with registration', studentId, payerName,
        checkNumber: input.checkNumber, matchBasis: 'registration',
      }, { id: `${registrationPaymentId(registrationId)}-don`, registrationId, allowDuplicate: true, now }));
    }
  }

  const registration: Registration = {
    id: registrationId, mode: input.mode, studentId,
    studentName: payerName, email, phone: person.phone, dob,
    street: p.street?.trim() || undefined, city: p.city?.trim() || undefined,
    state: p.state?.trim() || undefined, zip: p.zip?.trim() || undefined,
    courseIds: fresh.map(c => c.id),
    alreadyEnrolledCourseIds: already.length ? already.map(c => c.id) : undefined,
    expectedCents, amountEnclosedCents: amount,
    paymentMethod: input.mode === 'paper' ? input.paymentMethod : 'none',
    checkNumber: input.paymentMethod === 'check' ? input.checkNumber?.trim() || undefined : undefined,
    paymentIds: payments.map(x => x.id),
    confirmationCode: confirmationCode(db), confirmationSent: false,
    studentMatch, recordedAt: now,
  };
  db.registrations.push(registration);

  const nameKey = normalizeName(fullName(student));
  return {
    registration, student, studentCreated,
    enrolledCourseIds: fresh.map(c => c.id),
    alreadyEnrolledCourseIds: already.map(c => c.id),
    payments,
    sameNameOthers: db.students.filter(s => s.id !== studentId && normalizeName(fullName(s)) === nameKey),
    balanceDueCents: Math.max(0, expectedCents - amount),
    overpaidCents: remainderCents,
  };
}

/**
 * Cancel a registration: the enrollments it created are cancelled (freeing the
 * seats). Money already received stays on the ledger; record a refund
 * separately if it is returned.
 */
export function cancelRegistration(db: Db, id: string, now = Date.now()): { receivedCents: Cents } {
  const reg = db.registrations.find(r => r.id === id);
  if (!reg) throw new DomainError('not-found', 'That registration no longer exists.');
  if (!reg.cancelledAt) {
    reg.cancelledAt = now;
    for (const e of db.enrollments) {
      if (e.registrationId === id && e.status === 'enrolled') { e.status = 'cancelled'; e.cancelledAt = now; }
    }
  }
  const receivedCents = sumCents(db.payments
    .filter(p => p.registrationId === id && !p.voided).map(p => p.amountCents));
  return { receivedCents };
}

export function markConfirmationSent(db: Db, id: string): void {
  const reg = db.registrations.find(r => r.id === id);
  if (!reg) throw new DomainError('not-found', 'That registration no longer exists.');
  reg.confirmationSent = true;
}

/** Newest first. */
export function sortedRegistrations(db: Db): Registration[] {
  return [...db.registrations].sort((a, b) => b.recordedAt - a.recordedAt || b.id.localeCompare(a.id));
}
