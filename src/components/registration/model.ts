import type { RegistrationPaymentMethod } from '../../domain/types';

/** The wizard's screens, in order. */
export type Step = 'welcome' | 'personal' | 'contact' | 'courses' | 'review' | 'success';

/** Steps a person can jump back to from the review screen. */
export type EditableStep = 'personal' | 'contact' | 'courses';

/** What the progress indicator counts ("Step 2 of 5"). The welcome screen is not a step. */
export const PROGRESS_STEPS: { id: Exclude<Step, 'welcome'>; label: string }[] = [
  { id: 'personal', label: 'About you' },
  { id: 'contact', label: 'Contact' },
  { id: 'courses', label: 'Classes' },
  { id: 'review', label: 'Review' },
  { id: 'success', label: 'Done' },
];

/** Everything typed into the wizard. Text boxes hold the text exactly as typed. */
export interface FormData {
  firstName: string;
  lastName: string;
  /** ISO date from the date box, or '' when not given. */
  dob: string;
  email: string;
  phone: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  courseIds: string[];
  /* ---- staff entry of a paper form only ---- */
  /** '' until the registrar has said how (or whether) the form was paid. */
  paymentMethod: RegistrationPaymentMethod | '';
  /** Amount enclosed, as typed. Converted with parseMoney; never assumed to be 0. */
  amountText: string;
  checkNumber: string;
  /** ISO date the money was received. */
  paymentDate: string;
  /** What to do with money beyond the fees. */
  overpayment: 'credit' | 'donation';
}

export type SetField = <K extends keyof FormData>(key: K, value: FormData[K]) => void;

export const US_STATES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA',
  'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ',
  'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT',
  'VA', 'WA', 'WV', 'WI', 'WY',
];

/** A new, empty form. The state starts at the organisation's default (when one is set). */
export function blankForm(defaultState: string, today: string): FormData {
  return {
    firstName: '',
    lastName: '',
    dob: '',
    email: '',
    phone: '',
    street: '',
    city: '',
    state: defaultState.trim().toUpperCase(),
    zip: '',
    courseIds: [],
    paymentMethod: '',
    amountText: '',
    checkNumber: '',
    paymentDate: today,
    overpayment: 'credit',
  };
}

/** "Tuesday · 6:00 PM – 8:00 PM", leaving out whichever part is not set. */
export function courseWhen(c: { day: string; time: string }): string {
  return [c.day, c.time].map(x => x.trim()).filter(Boolean).join(' · ');
}

/** "1 class" / "3 classes". */
export function classCount(n: number): string {
  return `${n} ${n === 1 ? 'class' : 'classes'}`;
}

/** A phone number as a `tel:` address, or null when the text holds no usable number. */
export function telHref(phone: string): string | null {
  const dialable = phone.replace(/[^\d+]/g, '');
  return dialable.replace(/\D/g, '').length >= 7 ? `tel:${dialable}` : null;
}
