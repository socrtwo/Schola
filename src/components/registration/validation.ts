import { parseMoney } from '../../domain/money';
import { isISODate, isValidEmail, phoneDigits } from '../../domain/text';
import type { Cents, Course } from '../../domain/types';
import type { FormData } from './model';

/** One key per place a problem can be shown. */
export type FieldKey =
  | 'firstName' | 'lastName' | 'dob'
  | 'reach' | 'email' | 'phone' | 'zip'
  | 'courses'
  | 'identity' | 'paymentMethod' | 'amount' | 'paymentDate';

export type FormErrors = Partial<Record<FieldKey, string>>;

/** Fields in the order they appear on screen, so the first problem can be found. */
const FIELD_ORDER: FieldKey[] = [
  'firstName', 'lastName', 'dob',
  'reach', 'email', 'phone', 'zip',
  'courses',
  'identity', 'paymentMethod', 'amount', 'paymentDate',
];

/** The control that receives the keyboard when its field has a problem. */
const FIELD_SELECTOR: Record<FieldKey, string> = {
  firstName: '#reg-firstName',
  lastName: '#reg-lastName',
  dob: '#reg-dob',
  reach: '#reg-email',
  email: '#reg-email',
  phone: '#reg-phone',
  zip: '#reg-zip',
  courses: '#reg-courses input[type="checkbox"]:not(:disabled)',
  identity: '#reg-identity input[type="radio"]',
  paymentMethod: '#reg-payment input[type="radio"]',
  amount: 'input[name="reg-amount"]',
  paymentDate: 'input[name="reg-payment-date"]',
};

export const hasErrors = (errors: FormErrors): boolean => Object.values(errors).some(Boolean);

export const errorCount = (errors: FormErrors): number => Object.values(errors).filter(Boolean).length;

/** CSS selector of the first control with a problem, or null when there is none. */
export function firstInvalidSelector(errors: FormErrors): string | null {
  const key = FIELD_ORDER.find(k => errors[k]);
  return key ? FIELD_SELECTOR[key] : null;
}

const EARLIEST_BIRTH_DATE = '1900-01-01';

/**
 * Step 1. `dobIncomplete` is true when the date box holds a half-typed date
 * (the browser then reports an empty value, which must not pass as "not given").
 */
export function validatePersonal(data: FormData, isPaper: boolean, today: string, dobIncomplete = false): FormErrors {
  const errors: FormErrors = {};
  if (!data.firstName.trim()) {
    errors.firstName = isPaper ? 'Enter the first name written on the form.' : 'Please enter your first name.';
  }
  if (!data.lastName.trim()) {
    errors.lastName = isPaper ? 'Enter the last name written on the form.' : 'Please enter your last name.';
  }
  if (dobIncomplete) {
    errors.dob = 'That date is not complete. Enter the month, day and year, or clear the box.';
  } else if (data.dob) {
    if (!isISODate(data.dob)) errors.dob = 'That date does not exist. Please check the month and day.';
    else if (data.dob >= today) errors.dob = 'The date of birth must be a date in the past.';
    else if (data.dob < EARLIEST_BIRTH_DATE) errors.dob = 'Please check the year of birth.';
  }
  return errors;
}

/** Step 2. A paper form may have no contact details at all; a self-service one needs a way to reach the person. */
export function validateContact(data: FormData, isPaper: boolean): FormErrors {
  const errors: FormErrors = {};
  const email = data.email.trim();
  const phone = data.phone.trim();
  if (email && !isValidEmail(email)) {
    errors.email = 'That email address does not look right. It should look like name@example.org.';
  }
  if (phone) {
    const digits = phoneDigits(phone).length;
    if (isPaper && digits < 7) {
      errors.phone = 'That phone number looks incomplete. Enter at least 7 digits, or leave it blank.';
    } else if (!isPaper && digits < 10) {
      errors.phone = 'Please enter the full phone number with its area code (10 digits).';
    } else if (digits > 15) {
      errors.phone = 'That phone number is too long. Please check it.';
    }
  }
  if (!isPaper && !email && !phone) {
    errors.reach = 'Please enter an email address or a phone number, so that we can confirm your registration.';
  }
  const zip = data.zip.trim();
  if (zip && !/^\d{5}(-\d{4})?$/.test(zip)) {
    errors.zip = 'A ZIP code has 5 digits, for example 12345.';
  }
  return errors;
}

/** Step 3. `fullIds` are classes with no seats left right now. */
export function validateCourses(selected: Course[], fullIds: ReadonlySet<string>, isPaper: boolean): FormErrors {
  const errors: FormErrors = {};
  if (selected.length === 0) {
    errors.courses = isPaper ? 'Tick at least one class marked on the form.' : 'Please choose at least one class.';
    return errors;
  }
  // Staff may seat someone in a full class (they are asked to confirm on saving); the public may not.
  const full = selected.filter(c => fullIds.has(c.id));
  if (!isPaper && full.length > 0) {
    const names = full.map(c => `“${c.title}”`).join(' and ');
    errors.courses = `${names} ${full.length === 1 ? 'is' : 'are'} now full. Please untick ${full.length === 1 ? 'it' : 'them'} and choose another class.`;
  }
  return errors;
}

export interface AmountReading {
  /** Cents to record, or null while what was typed is not a valid amount. */
  amountCents: Cents | null;
  error?: string;
}

/**
 * The amount enclosed with a paper form. Text that is not money is an error:
 * it is never quietly treated as $0.
 */
export function readAmount(data: Pick<FormData, 'paymentMethod' | 'amountText'>): AmountReading {
  const method = data.paymentMethod;
  if (method === '' || method === 'none') return { amountCents: 0 };
  const text = data.amountText.trim();
  if (text === '') {
    // "Please call me to pay by card": nothing has been received yet.
    if (method === 'card') return { amountCents: 0 };
    return {
      amountCents: null,
      error: 'Enter the amount enclosed. If no money came with the form, choose “No payment enclosed”.',
    };
  }
  const cents = parseMoney(text);
  if (cents === null) {
    return { amountCents: null, error: `“${text}” is not an amount of money. Type a number such as 85 or 85.50.` };
  }
  if (cents === 0 && method !== 'card') {
    return {
      amountCents: null,
      error: 'The amount cannot be zero for a check or cash payment. If no money came with the form, choose “No payment enclosed”.',
    };
  }
  return { amountCents: cents };
}

/** The payment part of the review step (paper forms only). */
export function validatePayment(data: FormData, today: string): FormErrors {
  const errors: FormErrors = {};
  if (data.paymentMethod === '') {
    errors.paymentMethod = 'Choose how the form was paid, or choose “No payment enclosed”.';
    return errors;
  }
  const amount = readAmount(data);
  if (amount.error) errors.amount = amount.error;
  if (data.paymentMethod !== 'none' && (amount.amountCents ?? 0) > 0) {
    if (!isISODate(data.paymentDate)) errors.paymentDate = 'Enter the date the money was received.';
    else if (data.paymentDate > today) errors.paymentDate = 'The date received cannot be in the future.';
  }
  return errors;
}
