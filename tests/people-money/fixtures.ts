/**
 * Record builders for the people and money tests. Fictional data only
 * (example.org, 555-01xx).
 */
import type {
  Attendance, DepositBatch, Enrollment, Expense, NewRecord, Payment, Registration,
} from '../../src/core/model';

export function registration(personId: string, over: Partial<NewRecord<Registration>> = {}): NewRecord<Registration> {
  return {
    personId, termId: null, source: 'staff', status: 'confirmed', confirmationCode: 'ABC-234',
    submittedAt: '2026-08-01T15:00:00.000Z', enteredByUserId: null, totalCents: 8500,
    confirmation: { emailedAt: null, textedAt: null, mailedAt: null, printedAt: null }, custom: {}, ...over,
  };
}

export function enrollment(personId: string, offeringId: string, over: Partial<NewRecord<Enrollment>> = {}): NewRecord<Enrollment> {
  return {
    registrationId: null, personId, offeringId, priceCents: 8500, status: 'enrolled', waitlistPosition: null, custom: {}, ...over,
  };
}

export function payment(over: Partial<NewRecord<Payment>> = {}): NewRecord<Payment> {
  return {
    personId: null, registrationId: null, offeringId: null, termId: null, kind: 'registration', method: 'check',
    amountCents: 8500, receivedOn: '2026-08-02', checkNumber: '1001', batchId: null, recordedByUserId: null, ...over,
  };
}

export function expense(over: Partial<NewRecord<Expense>> = {}): NewRecord<Expense> {
  return {
    offeringId: null, termId: null, presenterId: null, kind: 'presenter-fee', payee: 'Dr. Robin Example',
    amountCents: 30000, paidOn: '2026-10-01', ...over,
  };
}

export function batch(over: Partial<NewRecord<DepositBatch>> = {}): NewRecord<DepositBatch> {
  return { label: 'Deposit 1', preparedByName: 'Test User', preparedAt: '2026-08-03T15:00:00.000Z', depositedOn: null, ...over };
}

export function attendance(personId: string, offeringId: string, date: string, present = true): NewRecord<Attendance> {
  return { personId, offeringId, date, present };
}

/** A whole record (with BaseRecord fields) for pure-function tests. */
export function rec<T extends object>(id: string, fields: T): T & { id: string; createdAt: string; updatedAt: string; version: number } {
  return { ...fields, id, createdAt: `2026-01-01T00:00:${id.padStart(2, '0').slice(-2)}.000Z`, updatedAt: '2026-01-01T00:00:00.000Z', version: 1 };
}
