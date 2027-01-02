/**
 * The "your details" part of a registration as typed into a form, and how it
 * becomes a RegistrationInput. Text is kept exactly as typed until it is sent.
 */
import type { CustomFieldDef, CustomValue, CustomValues, ISODate, RegistrationRules } from '../../../core/model';
import { validateRegistrationInput, type RegistrationInput } from '../../../core/registration';

export interface DetailsDraft {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  building: string;
  unit: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  /** 'YYYY-MM-DD' from the date box, or ''. */
  birthDate: string;
  /** '' = not answered. */
  member: '' | 'yes' | 'no';
  emergencyContactName: string;
  emergencyContactPhone: string;
  accessibilityNeeds: string;
  contactEmail: boolean;
  /** The weekly email and other news. */
  contactNews: boolean;
  contactSms: boolean;
  contactMail: boolean;
  /** Custom answers as typed; yes/no questions hold 'yes' | 'no' | ''. */
  custom: Record<string, string>;
}

/** What staff start from: an email about the registration, but news only for whoever asked for it. */
export const blankStaffDetails = (): DetailsDraft => ({ ...blankDetails(), contactNews: false });

export function blankDetails(): DetailsDraft {
  return {
    firstName: '', lastName: '', email: '', phone: '', building: '', unit: '', street: '', city: '', state: '', zip: '', birthDate: '',
    member: '', emergencyContactName: '', emergencyContactPhone: '', accessibilityNeeds: '',
    contactEmail: true, contactNews: true, contactSms: false, contactMail: false, custom: {},
  };
}

/** True when anything has been typed (used to decide whether a privacy timeout is needed). */
export function detailsTouched(d: DetailsDraft): boolean {
  const blank = blankDetails();
  return (Object.keys(blank) as (keyof DetailsDraft)[]).some(k => k !== 'custom' && d[k] !== blank[k])
    || Object.values(d.custom).some(v => v.trim() !== '');
}

/** Where on the screen each problem is shown: the id of the control. */
export function detailsFieldId(prefix: string, key: string): string {
  if (key === 'contact') return `${prefix}-email`;
  if (key.startsWith('custom.')) return `${prefix}-custom-${key.slice(7)}`;
  return `${prefix}-${key}`;
}

/** The order of the fields on screen, so problems are listed top to bottom. */
export const DETAILS_ORDER = [
  'firstName', 'lastName', 'email', 'phone', 'contact', 'building', 'unit', 'street', 'city', 'state', 'zip', 'birthDate',
  'emergencyContactName', 'emergencyContactPhone', 'accessibilityNeeds',
];

function customValue(def: CustomFieldDef, typed: string | undefined): CustomValue | undefined {
  const t = (typed ?? '').trim();
  if (t === '') return undefined;
  switch (def.type) {
    case 'yesno': return t === 'yes' ? true : t === 'no' ? false : undefined;
    case 'number': {
      const n = Number(t);
      return Number.isFinite(n) ? n : t;
    }
    default: return t;
  }
}

export function customValues(fields: readonly CustomFieldDef[], typed: Record<string, string>): CustomValues {
  const out: CustomValues = {};
  for (const f of fields) {
    const v = customValue(f, typed[f.key]);
    if (v !== undefined) out[f.key] = v;
  }
  return out;
}

const opt = (s: string) => (s.trim() === '' ? undefined : s.trim());

export function detailsToInput(
  d: DetailsDraft, fields: readonly CustomFieldDef[], offeringIds: string[], acceptWaitlist: boolean,
): RegistrationInput {
  return {
    firstName: d.firstName.trim(),
    lastName: d.lastName.trim(),
    email: opt(d.email),
    phone: opt(d.phone),
    building: opt(d.building),
    unit: opt(d.unit),
    street: opt(d.street),
    city: opt(d.city),
    state: opt(d.state),
    zip: opt(d.zip),
    birthDate: d.birthDate || null,
    isMember: d.member === 'yes',
    emergencyContactName: opt(d.emergencyContactName),
    emergencyContactPhone: opt(d.emergencyContactPhone),
    accessibilityNeeds: opt(d.accessibilityNeeds),
    contactPrefs: { email: d.contactEmail, sms: d.contactSms, mail: d.contactMail, ...(d.contactNews ? {} : { weekly: false }) },
    offeringIds,
    acceptWaitlist,
    custom: customValues(fields, d.custom),
  };
}

/**
 * Field problems in the details (not the offerings). Uses the same rules as
 * the registration service, plus checks the service cannot make on typed
 * text (a number question answered with words).
 */
export function validateDetails(
  d: DetailsDraft,
  school: { registration: RegistrationRules; formFields: readonly CustomFieldDef[] },
  opts: { staff: boolean; known?: boolean; today: ISODate },
): Record<string, string> {
  const input = detailsToInput(d, school.formFields, ['placeholder'], false);
  const errors = validateRegistrationInput(input, { registration: school.registration, customFields: [...school.formFields] }, opts);
  delete errors.offeringIds;
  for (const f of school.formFields) {
    const t = (d.custom[f.key] ?? '').trim();
    if (f.type === 'number' && t !== '' && !Number.isFinite(Number(t))) errors[`custom.${f.key}`] = `“${f.label}” needs a number.`;
  }
  return errors;
}

/** Problems in screen order, with the id of the control each one belongs to. */
export function orderedProblems(errors: Record<string, string>, prefix: string, extraOrder: string[] = []): { id: string; key: string; message: string }[] {
  const order = [...DETAILS_ORDER, ...extraOrder];
  const rank = (k: string) => {
    const i = order.indexOf(k);
    return i >= 0 ? i : k.startsWith('custom.') ? DETAILS_ORDER.length : order.length + 1;
  };
  return Object.entries(errors)
    .filter(([, m]) => !!m)
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([key, message]) => ({ key, id: detailsFieldId(prefix, key), message }));
}
