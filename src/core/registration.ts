/**
 * Registration service: applies the registration rules in docs/ARCHITECTURE.md
 * ("Registration rules") for staff entry (paper, phone, door) and for the
 * public pages in modes without a server (browser, file, memory).
 *
 * This file is the reference implementation: the Supabase function must give
 * the same answers. The rules, in the order they are checked for each offering:
 *
 *  - the offering must exist and be offered: registrationWindow() decides
 *    open / late / closed / not yet open / ended / not offered (rule 1);
 *  - the same person cannot hold two non-cancelled enrollments in one offering (rule 5);
 *  - capacity counts only 'enrolled' rows; null = no limit; when full, the
 *    person is waitlisted (next position) if the school keeps waitlists AND the
 *    person agreed to be waitlisted, otherwise that offering is refused (rule 4);
 *  - price: memberFeeCents when the person is a member and it is set, else feeCents (rule 3).
 *
 * The person (rule 2) is an existing record only when samePerson() matches
 * (same name AND same email or phone), or when staff picked the record
 * themselves. A name match alone never attaches a registration to anyone.
 *
 * The late fee (rule 1) is added once per registration, and only when at
 * least one offering the person is actually enrolled in (not waitlisted) was
 * registered for after its deadline.
 *
 * Records (rule 6): one registrations row, one enrollments row per enrolled
 * or waitlisted offering, a payments row when money came with it, and the
 * person when new. All of it inside store.transaction when the store has one;
 * otherwise every row already written is removed again on failure.
 */
import type { SignedInUser } from './auth';
import { recordAudit } from './audit';
import { listedForVisitors, registrationWindow, type RegistrationWindow } from './deadlines';
import { checkedPerson, directoryRules, findPeople, findProblems, heldPlaces, LOOKUP_OFF, toPublicDirectory } from './directory';
import { DomainError, NotFoundError, StorageError, ValidationError } from './errors';
import { confirmationCode as makeConfirmationCode, nowISO } from './ids';
import { formatCents } from './money';
import type {
  AttachmentMeta, Catalog, Cents, CollectionName, CustomFieldDef, CustomValues, Enrollment, Host, ID, ISODate, MemberStatus,
  NewRecord, Offering, Payment, PaymentMethod, Person, Presenter, Registration, RegistrationSource,
  Settings, Term, Venue,
} from './model';
import { SETTINGS_ID } from './model';
import { personName, samePerson } from './people';
import type {
  OfferingOutcome, PublicCatalogFile, PublicOffering, PublicRegistrationApi, PublicRegistrationInput,
  PublicRegistrationResult, PublicSchoolInfo,
} from './publicRegistration';
import { toPublicSite } from './site';
import type { DataStore } from './store';
import { byTermTime } from './termOrder';
import { isISODate, isValidEmail, localISODate, normalizeName, phoneDigits } from './text';

// ─────────────────────────────────────────────────────────────────────────────
// Input
// ─────────────────────────────────────────────────────────────────────────────

/** How staff identified the person. The public pages always use 'match'. */
export type PersonChoice =
  /** Use samePerson() against the people on file; create a new person when nothing matches. */
  | { kind: 'match' }
  /** Staff picked this existing record. */
  | { kind: 'existing'; personId: ID }
  /** Staff decided this is someone not on file yet. */
  | { kind: 'new' };

export interface RegistrationInput extends PublicRegistrationInput {
  /** Default { kind: 'match' }. Only staff screens pass anything else. */
  person?: PersonChoice;
  /** Notes on the registration (staff). */
  notes?: string;
}

export interface PaymentInput {
  method: PaymentMethod;
  amountCents: Cents;
  /** Default: the registration day. */
  receivedOn?: ISODate;
  checkNumber?: string;
  reference?: string;
  notes?: string;
}

export interface SubmitOptions {
  source: RegistrationSource;
  /** The staff member entering it; null or missing for the public. */
  enteredBy?: SignedInUser | null;
  /** Money that came with the registration (paper form, phone, door). */
  payment?: PaymentInput | null;
  /** Default: today on this device (localISODate()). */
  today?: ISODate;
}

// ─────────────────────────────────────────────────────────────────────────────
// Validation
// ─────────────────────────────────────────────────────────────────────────────

/** Field names used in ValidationError.fields; custom fields use `custom.<key>`. */
export type RegistrationField =
  | 'firstName' | 'lastName' | 'email' | 'phone' | 'contact' | 'street' | 'city' | 'state' | 'zip'
  | 'birthDate' | 'emergencyContactPhone' | 'offeringIds' | 'person' | 'payment';

const EARLIEST_BIRTH_DATE = '1900-01-01';

/** Custom fields asked on the registration form, in their order. */
export function registrationFormFields(settings: Pick<Settings, 'customFields'>): CustomFieldDef[] {
  return settings.customFields
    .filter(f => f.onRegistrationForm && (f.entity === 'person' || f.entity === 'registration' || f.entity === 'enrollment'))
    .sort((a, b) => a.order - b.order);
}

/**
 * Checks what was typed. The public form follows settings.registration.require*
 * and needs an email or a phone number (to confirm the registration and to
 * recognise the person next time). Staff entering a paper form are not held to
 * those: a mailed form may be incomplete, and staff can follow up.
 * Returns field messages; empty when everything is acceptable.
 */
export function validateRegistrationInput(
  input: RegistrationInput, settings: Pick<Settings, 'registration' | 'customFields'>,
  /** `known`: the person is in the school's list, so nothing about them is asked again. */
  opts: { staff: boolean; known?: boolean; today: ISODate },
): Record<string, string> {
  const errors: Record<string, string> = {};
  const staff = opts.staff || !!opts.known;
  const t = (s: string | undefined) => (s ?? '').trim();
  if (!t(input.firstName)) errors.firstName = staff ? 'Enter the first name.' : 'Please enter your first name.';
  if (!t(input.lastName)) errors.lastName = staff ? 'Enter the last name.' : 'Please enter your last name.';
  const email = t(input.email);
  const phone = t(input.phone);
  if (email && !isValidEmail(email)) {
    errors.email = 'That email address does not look right. It should look like name@example.org.';
  }
  if (phone) {
    const digits = phoneDigits(phone).length;
    if (digits < 7) errors.phone = 'That phone number looks too short. Please include the area code.';
    else if (digits > 15) errors.phone = 'That phone number is too long. Please check it.';
  }
  const emergency = t(input.emergencyContactPhone);
  if (emergency && phoneDigits(emergency).length < 7) {
    errors.emergencyContactPhone = 'That phone number looks too short. Please include the area code.';
  }
  if (!staff && !email && !phone) {
    errors.contact = 'Please give an email address or a phone number, so that we can confirm your registration.';
  }
  const rules = settings.registration;
  if (!staff && rules.requireAddress) {
    if (!t(input.street)) errors.street = 'Please enter your street address.';
    if (!t(input.city)) errors.city = 'Please enter your city or town.';
    if (!t(input.state)) errors.state = 'Please enter your state.';
    if (!t(input.zip)) errors.zip = 'Please enter your ZIP code.';
  }
  const zip = t(input.zip);
  if (zip && !/^\d{5}(-?\d{4})?$/.test(zip)) errors.zip = 'A ZIP code has 5 digits, for example 12345.';
  const birth = input.birthDate ?? '';
  if (birth) {
    if (!isISODate(birth)) errors.birthDate = 'That date does not exist. Please check the month, day and year.';
    else if (birth >= opts.today) errors.birthDate = 'The date of birth must be in the past.';
    else if (birth < EARLIEST_BIRTH_DATE) errors.birthDate = 'Please check the year of birth.';
  } else if (!staff && rules.requireBirthDate) {
    errors.birthDate = 'Please enter your date of birth.';
  }
  if (!opts.staff) {
    for (const f of registrationFormFields(settings)) {
      if (!f.required || (opts.known && f.entity === 'person')) continue;
      const v = input.custom?.[f.key];
      const empty = v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
      if (empty) errors[`custom.${f.key}`] = `Please answer “${f.label}”.`;
    }
  }
  if (!input.offeringIds || input.offeringIds.length === 0) {
    errors.offeringIds = opts.staff ? 'Choose at least one offering.' : 'Please choose at least one class or event.';
  }
  return errors;
}

// ─────────────────────────────────────────────────────────────────────────────
// Planning (pure)
// ─────────────────────────────────────────────────────────────────────────────

export type RefusalCode =
  | 'not-found' | 'not-offered' | 'not-yet-open' | 'closed' | 'ended' | 'already-enrolled'
  | 'already-waitlisted' | 'full' | 'full-waitlist-declined';

export type OfferingDecision =
  | { offeringId: ID; result: 'enrolled'; priceCents: Cents; late: boolean }
  | { offeringId: ID; result: 'waitlisted'; position: number; priceCents: Cents; late: boolean }
  | { offeringId: ID; result: 'refused'; code: RefusalCode; reason: string };

export type PersonMatch =
  | { kind: 'existing'; person: Person; how: 'same-person' | 'chosen' }
  | { kind: 'new' };

export interface PlanContext {
  settings: Settings;
  terms: readonly Term[];
  /** At least the offerings asked for. */
  offerings: readonly Offering[];
  /** People on file (merged records are ignored). */
  people: readonly Person[];
  /** At least every enrollment in the offerings asked for. */
  enrollments: readonly Enrollment[];
  today: ISODate;
}

export interface RegistrationPlan {
  person: PersonMatch;
  isMember: boolean;
  decisions: OfferingDecision[];
  /** Added once when any enrolled offering was registered for late; else 0. */
  lateFeeCents: Cents;
  /** Sum of the enrolled prices. */
  enrolledCents: Cents;
  /** enrolledCents + lateFeeCents. */
  totalCents: Cents;
  /** The term the registration belongs to. */
  termId: ID | null;
  /** At least one offering is enrolled or waitlisted. */
  anyAccepted: boolean;
}

/** 'member' and 'honorary' count as members for member prices. */
export function isMemberStatus(status: MemberStatus | undefined): boolean {
  return status === 'member' || status === 'honorary';
}

/** The price this person pays for this offering (rule 3). */
export function priceFor(offering: Pick<Offering, 'feeCents' | 'memberFeeCents'>, isMember: boolean): Cents {
  return isMember && offering.memberFeeCents !== null && offering.memberFeeCents !== undefined
    ? offering.memberFeeCents
    : offering.feeCents;
}

/** Enrollments with status 'enrolled' in an offering (capacity counts only these). */
export function enrolledCount(offeringId: ID, enrollments: readonly Enrollment[]): number {
  return enrollments.filter(e => e.offeringId === offeringId && e.status === 'enrolled').length;
}

/** Places left (never negative), or null for no limit. */
export function spotsLeft(offering: Pick<Offering, 'id' | 'capacity'>, enrollments: readonly Enrollment[]): number | null {
  if (offering.capacity === null || offering.capacity === undefined) return null;
  return Math.max(0, offering.capacity - enrolledCount(offering.id, enrollments));
}

/** The next waitlist position in an offering: one after the highest current waitlisted position. */
export function nextWaitlistPosition(offeringId: ID, enrollments: readonly Enrollment[]): number {
  let max = 0;
  for (const e of enrollments) {
    if (e.offeringId === offeringId && e.status === 'waitlisted') max = Math.max(max, e.waitlistPosition ?? 0);
  }
  return max + 1;
}

/** Waitlisted enrollments of an offering, first in line first. */
export function waitlistOrder(offeringId: ID, enrollments: readonly Enrollment[]): Enrollment[] {
  return enrollments
    .filter(e => e.offeringId === offeringId && e.status === 'waitlisted')
    .sort((a, b) => (a.waitlistPosition ?? Number.MAX_SAFE_INTEGER) - (b.waitlistPosition ?? Number.MAX_SAFE_INTEGER)
      || (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0)
      || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * The existing person this input names, by samePerson() only. When several
 * records match (duplicates already on file), the oldest is used. Merged
 * records are skipped.
 */
export function findSamePerson(
  input: Pick<PublicRegistrationInput, 'firstName' | 'lastName' | 'email' | 'phone'>,
  people: readonly Person[],
): Person | null {
  const matches = people
    .filter(p => !p.mergedIntoId && samePerson(p, input))
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1));
  return matches[0] ?? null;
}

function termOf(offering: Offering, terms: readonly Term[]): Term | null {
  return offering.termId ? terms.find(t => t.id === offering.termId) ?? null : null;
}

function refusalForWindow(w: RegistrationWindow): { code: RefusalCode; reason: string } {
  switch (w.status) {
    case 'not-yet-open': return { code: 'not-yet-open', reason: w.message };
    case 'closed': return { code: 'closed', reason: w.message };
    case 'ended': return { code: 'ended', reason: w.message };
    default: return { code: 'not-offered', reason: w.message };
  }
}

/** Offering ids in the order given, without repeats or blanks. */
function uniqueIds(ids: readonly ID[]): ID[] {
  return [...new Set(ids.filter(id => typeof id === 'string' && id !== ''))];
}

/**
 * Decides, without writing anything, what a registration would do: who the
 * person is, what happens with each offering, the late fee and the total.
 */
export function planRegistration(input: RegistrationInput, ctx: PlanContext): RegistrationPlan {
  const choice = input.person ?? { kind: 'match' };
  let person: PersonMatch;
  if (choice.kind === 'existing') {
    const found = ctx.people.find(p => p.id === choice.personId);
    if (!found) throw new DomainError('person-not-found', 'That person is no longer on file. Search again or enter them as a new person.');
    person = { kind: 'existing', person: found, how: 'chosen' };
  } else if (choice.kind === 'new') {
    person = { kind: 'new' };
  } else {
    const found = findSamePerson(input, ctx.people);
    person = found ? { kind: 'existing', person: found, how: 'same-person' } : { kind: 'new' };
  }
  const isMember = input.isMember === true || (person.kind === 'existing' && isMemberStatus(person.person.memberStatus));
  const waitlistEnabled = ctx.settings.registration.waitlistEnabled;
  const mine = person.kind === 'existing'
    ? ctx.enrollments.filter(e => e.personId === person.person.id && e.status !== 'cancelled')
    : [];

  const decisions: OfferingDecision[] = [];
  for (const offeringId of uniqueIds(input.offeringIds ?? [])) {
    const offering = ctx.offerings.find(o => o.id === offeringId);
    if (!offering) {
      decisions.push({ offeringId, result: 'refused', code: 'not-found', reason: 'This offering is no longer available.' });
      continue;
    }
    const held = mine.find(e => e.offeringId === offeringId);
    if (held) {
      decisions.push(held.status === 'waitlisted'
        ? { offeringId, result: 'refused', code: 'already-waitlisted', reason: 'Already on the waitlist for this offering.' }
        : { offeringId, result: 'refused', code: 'already-enrolled', reason: 'Already registered for this offering.' });
      continue;
    }
    const window = registrationWindow(offering, termOf(offering, ctx.terms), ctx.settings, ctx.today);
    if (!window.canRegister) {
      decisions.push({ offeringId, result: 'refused', ...refusalForWindow(window) });
      continue;
    }
    const late = window.status === 'late';
    const priceCents = priceFor(offering, isMember);
    const left = spotsLeft(offering, ctx.enrollments);
    if (left === null || left > 0) {
      decisions.push({ offeringId, result: 'enrolled', priceCents, late });
    } else if (waitlistEnabled && input.acceptWaitlist) {
      decisions.push({ offeringId, result: 'waitlisted', position: nextWaitlistPosition(offeringId, ctx.enrollments), priceCents, late });
    } else if (waitlistEnabled) {
      decisions.push({
        offeringId, result: 'refused', code: 'full-waitlist-declined',
        reason: 'This offering is full. It was not added because joining the waitlist was not chosen.',
      });
    } else {
      decisions.push({ offeringId, result: 'refused', code: 'full', reason: 'This offering is full.' });
    }
  }

  const lateFeeCents = decisions.some(d => d.result === 'enrolled' && d.late)
    ? ctx.settings.registration.lateFeeCents
    : 0;
  const enrolledCents = decisions.reduce((sum, d) => sum + (d.result === 'enrolled' ? d.priceCents : 0), 0);
  const accepted = decisions.filter(d => d.result !== 'refused');
  const acceptedTerms = [...new Set(accepted
    .map(d => ctx.offerings.find(o => o.id === d.offeringId)?.termId ?? null))];
  const termId = acceptedTerms.length === 1 ? acceptedTerms[0]
    : acceptedTerms.includes(ctx.settings.currentTermId) ? ctx.settings.currentTermId
      : acceptedTerms.find(id => id !== null) ?? ctx.settings.currentTermId ?? null;
  return {
    person, isMember, decisions, lateFeeCents, enrolledCents,
    totalCents: enrolledCents + lateFeeCents, termId, anyAccepted: accepted.length > 0,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Writing
// ─────────────────────────────────────────────────────────────────────────────

export interface SubmitResult extends PublicRegistrationResult {
  registration: Registration;
  person: Person;
  personCreated: boolean;
  /** How an existing person was found; null when the person was created. */
  personMatchedBy: 'same-person' | 'chosen' | null;
  enrollments: Enrollment[];
  payment: Payment | null;
  plan: RegistrationPlan;
}

const ROLLBACK_MESSAGE =
  'The registration could not be finished, and Schola could not undo the part that was already written. '
  + 'Please check the Registrations and People screens for this person and remove any half-entered record before trying again.';

/** Undo log for stores without transactions. */
class UndoLog {
  private written: { collection: CollectionName; id: ID }[] = [];
  note(collection: CollectionName, id: ID) { this.written.push({ collection, id }); }
  /** Removes everything written, newest first. Returns false if anything could not be removed. */
  async undo(store: DataStore): Promise<boolean> {
    let ok = true;
    for (const w of [...this.written].reverse()) {
      try {
        await store.collection(w.collection).remove(w.id);
      } catch (err) {
        if (!(err instanceof NotFoundError)) ok = false;
      }
    }
    this.written = [];
    return ok;
  }
}

/** Runs `work` in a transaction when the store has one, else with an undo log. */
async function atomically<R>(store: DataStore, work: (s: DataStore, log: UndoLog | null) => Promise<R>): Promise<R> {
  if (typeof store.transaction === 'function') {
    return store.transaction(tx => work(tx, null));
  }
  const log = new UndoLog();
  try {
    return await work(store, log);
  } catch (err) {
    const undone = await log.undo(store);
    if (!undone) {
      const failure = new StorageError('write-failed', ROLLBACK_MESSAGE);
      failure.rollbackFailed = true;
      throw failure;
    }
    throw err;
  }
}

function clean(s: string | undefined): string | undefined {
  const v = (s ?? '').trim().replace(/\s+/g, ' ');
  return v === '' ? undefined : v;
}

function splitCustom(settings: Settings, custom: CustomValues | undefined) {
  const byEntity = { person: {} as CustomValues, registration: {} as CustomValues, enrollment: {} as CustomValues };
  if (!custom) return byEntity;
  for (const f of registrationFormFields(settings)) {
    if (!(f.key in custom)) continue;
    const v = custom[f.key];
    if (v === undefined) continue;
    byEntity[f.entity as keyof typeof byEntity][f.key] = typeof v === 'string' ? v.trim() : v;
  }
  return byEntity;
}

/**
 * Details given with this registration that differ from an existing person's
 * record. They are kept in the registration's notes for staff to review; the
 * person's record is never overwritten by a registration.
 */
function differences(person: Person, input: RegistrationInput): string[] {
  const out: string[] = [];
  const check = (label: string, given: string | undefined, onFile: string | undefined) => {
    const g = clean(given);
    if (g && normalizeName(g) !== normalizeName(onFile ?? '')) out.push(`${label}: ${g}`);
  };
  check('Email', input.email, person.email);
  if (clean(input.phone) && ![person.phone, person.cellPhone].some(p => phoneDigits(p ?? '') === phoneDigits(input.phone ?? ''))) out.push(`Phone: ${clean(input.phone)}`);
  check('Building', input.building, person.building);
  check('Unit', input.unit, person.unit);
  check('Street', input.street, person.street);
  check('City', input.city, person.city);
  check('State', input.state, person.state);
  check('ZIP', input.zip, person.zip);
  if (input.birthDate && input.birthDate !== person.birthDate) out.push(`Birth date: ${input.birthDate}`);
  check('Emergency contact', input.emergencyContactName, person.emergencyContactName);
  check('Emergency phone', input.emergencyContactPhone, person.emergencyContactPhone);
  check('Accessibility needs', input.accessibilityNeeds, person.accessibilityNeeds);
  if (input.isMember && !isMemberStatus(person.memberStatus)) out.push('Says they are a member');
  return out;
}

async function uniqueConfirmationCode(store: DataStore): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const code = makeConfirmationCode();
    const taken = await store.collection('registrations').count({ where: { confirmationCode: code } });
    if (taken === 0) return code;
  }
  throw new DomainError('code-unavailable', 'Could not make a new confirmation code. Please try again.');
}

const SOURCE_WORDS: Record<RegistrationSource, string> = {
  online: 'online', paper: 'paper form', phone: 'phone', door: 'at the door', staff: 'staff entry', import: 'import',
};

/** "2 enrolled, 1 waitlisted, 1 refused" */
function outcomeSummary(decisions: readonly OfferingDecision[]): string {
  const n = (r: OfferingDecision['result']) => decisions.filter(d => d.result === r).length;
  return [`${n('enrolled')} enrolled`, n('waitlisted') ? `${n('waitlisted')} waitlisted` : '', n('refused') ? `${n('refused')} refused` : '']
    .filter(Boolean).join(', ');
}

/**
 * Saves a registration (rule 6). Throws ValidationError (field messages),
 * DomainError (e.g. nothing could be registered; `details` holds the outcomes)
 * or a storage error, in which case nothing was kept.
 */
export async function submitRegistration(store: DataStore, input: RegistrationInput, opts: SubmitOptions): Promise<SubmitResult> {
  const today = opts.today ?? localISODate();
  const staff = opts.source !== 'online';
  const settings = await store.collection('settings').get(SETTINGS_ID);
  if (!settings) throw new DomainError('not-set-up', 'Registration is not available yet: the school has not been set up.');
  if (opts.source === 'online' && !settings.registration.publicFormEnabled) {
    throw new DomainError('online-off', 'Online registration is turned off. Please use a paper form or contact the office.');
  }
  const known = input.person?.kind === 'existing';
  const fieldErrors = validateRegistrationInput(input, settings, { staff, known, today });
  const payment = opts.payment ?? null;
  if (payment) {
    if (!Number.isSafeInteger(payment.amountCents) || payment.amountCents < 0) fieldErrors.payment = 'Enter the amount received as a positive number, such as 85.00.';
    if (payment.receivedOn && !isISODate(payment.receivedOn)) fieldErrors.payment = 'Enter the date the money was received.';
  }
  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError('Some details need attention.', fieldErrors);
  }
  const offeringIds = uniqueIds(input.offeringIds);
  const user = opts.enteredBy ?? null;

  const result = await atomically(store, async (s, log) => {
    const [terms, offerings, people, enrollments] = await Promise.all([
      s.collection('terms').list(),
      s.collection('offerings').list({ where: { id: { in: offeringIds } } }),
      s.collection('people').list({ where: { mergedIntoId: null } }),
      s.collection('enrollments').list({ where: { offeringId: { in: offeringIds } } }),
    ]);
    const plan = planRegistration({ ...input, offeringIds }, { settings, terms, offerings, people, enrollments, today });
    if (!plan.anyAccepted) {
      const reasons = plan.decisions.map(d => (d.result === 'refused' ? d.reason : '')).filter(Boolean);
      const unique = [...new Set(reasons)];
      throw new DomainError(
        'nothing-registered',
        `Nothing was registered. ${unique.length === 1 ? unique[0] : 'None of the chosen offerings can be registered for right now.'}`,
        plan.decisions,
      );
    }
    const custom = splitCustom(settings, input.custom);
    const now = nowISO();

    let person: Person;
    if (plan.person.kind === 'existing') {
      person = plan.person.person;
    } else {
      const newPerson: NewRecord<Person> = {
        firstName: clean(input.firstName) ?? '',
        lastName: clean(input.lastName) ?? '',
        email: clean(input.email),
        phone: clean(input.phone),
        building: clean(input.building),
        unit: clean(input.unit),
        street: clean(input.street),
        city: clean(input.city),
        state: clean(input.state),
        zip: clean(input.zip),
        birthDate: input.birthDate || null,
        memberStatus: input.isMember ? 'member' : 'non-member',
        memberSince: null,
        emergencyContactName: clean(input.emergencyContactName),
        emergencyContactPhone: clean(input.emergencyContactPhone),
        accessibilityNeeds: clean(input.accessibilityNeeds),
        contactPrefs: input.contactPrefs ?? { email: !!clean(input.email), sms: false, mail: !!clean(input.street) },
        howHeard: clean(input.howHeard),
        mergedIntoId: null,
        custom: custom.person,
      };
      person = await s.collection('people').insert(newPerson);
      log?.note('people', person.id);
    }

    const noteParts = [clean(input.notes)];
    if (plan.person.kind === 'existing') {
      const diff = differences(plan.person.person, input);
      if (diff.length) noteParts.push(`Details given with this registration that differ from the person's record: ${diff.join('; ')}.`);
      if (Object.keys(custom.person).length) {
        noteParts.push(`Answers given: ${Object.entries(custom.person).map(([k, v]) => `${k} = ${String(v)}`).join('; ')}.`);
      }
    }
    if (plan.lateFeeCents > 0) noteParts.push(`Includes a late registration fee of ${formatCents(plan.lateFeeCents)}.`);
    const notes = noteParts.filter(Boolean).join('\n') || undefined;

    const registration = await s.collection('registrations').insert({
      personId: person.id,
      termId: plan.termId,
      source: opts.source,
      status: staff ? 'confirmed' : 'submitted',
      confirmationCode: await uniqueConfirmationCode(s),
      submittedAt: now,
      enteredByUserId: user?.userId ?? null,
      totalCents: plan.totalCents,
      confirmation: { emailedAt: null, textedAt: null, mailedAt: null, printedAt: null },
      notes,
      custom: custom.registration,
    });
    log?.note('registrations', registration.id);

    const written: Enrollment[] = [];
    for (const d of plan.decisions) {
      if (d.result === 'refused') continue;
      const e = await s.collection('enrollments').insert({
        registrationId: registration.id,
        personId: person.id,
        offeringId: d.offeringId,
        priceCents: d.priceCents,
        status: d.result,
        waitlistPosition: d.result === 'waitlisted' ? d.position : null,
        custom: { ...custom.enrollment },
      });
      log?.note('enrollments', e.id);
      written.push(e);
    }

    let paymentRow: Payment | null = null;
    if (payment && payment.amountCents > 0) {
      const enrolledIds = written.map(e => e.offeringId);
      paymentRow = await s.collection('payments').insert({
        personId: person.id,
        registrationId: registration.id,
        offeringId: enrolledIds.length === 1 ? enrolledIds[0] : null,
        termId: plan.termId,
        kind: 'registration',
        method: payment.method,
        amountCents: payment.amountCents,
        receivedOn: payment.receivedOn || today,
        checkNumber: clean(payment.checkNumber),
        reference: clean(payment.reference),
        batchId: null,
        recordedByUserId: user?.userId ?? null,
        notes: clean(payment.notes),
      });
      log?.note('payments', paymentRow.id);
    }

    return { plan, person, personCreated: plan.person.kind === 'new', registration, enrollments: written, payment: paymentRow };
  });

  // The audit trail is written after the change is kept, so it never describes something that was undone.
  const who = personName(result.person);
  const how = SOURCE_WORDS[opts.source];
  if (result.personCreated) {
    await recordAudit(store, user, {
      action: 'create', collection: 'people', recordId: result.person.id,
      summary: `Added ${who} from a registration (${how}).`,
    });
  }
  await recordAudit(store, user, {
    action: 'create', collection: 'registrations', recordId: result.registration.id,
    summary: `Registration ${result.registration.confirmationCode} for ${who} (${how}): ${outcomeSummary(result.plan.decisions)}.`,
  });
  if (result.payment) {
    await recordAudit(store, user, {
      action: 'create', collection: 'payments', recordId: result.payment.id,
      summary: `Payment of ${formatCents(result.payment.amountCents)} (${result.payment.method}) with registration ${result.registration.confirmationCode}.`,
    });
  }

  return {
    ...result,
    personMatchedBy: result.plan.person.kind === 'existing' ? result.plan.person.how : null,
    confirmationCode: result.registration.confirmationCode,
    registrationId: result.registration.id,
    outcomes: toOutcomes(result.plan.decisions),
    totalCents: result.plan.totalCents,
    lateFeeCents: result.plan.lateFeeCents,
  };
}

export function toOutcomes(decisions: readonly OfferingDecision[]): OfferingOutcome[] {
  return decisions.map(d => (d.result === 'enrolled'
    ? { offeringId: d.offeringId, result: 'enrolled' as const, priceCents: d.priceCents }
    : d.result === 'waitlisted'
      ? { offeringId: d.offeringId, result: 'waitlisted' as const, position: d.position }
      : { offeringId: d.offeringId, result: 'refused' as const, reason: d.reason }));
}

// ─────────────────────────────────────────────────────────────────────────────
// Cancelling and the waitlist
// ─────────────────────────────────────────────────────────────────────────────

export interface CancelResult {
  cancelled: Enrollment;
  /** The place was a seat (not a waitlist entry), so it is free again. */
  freedSeat: boolean;
  /**
   * The first person on the waitlist, to offer the free place to. Nothing is
   * sent or changed automatically: staff decide (promoteFromWaitlist).
   */
  nextOnWaitlist: Enrollment | null;
}

async function describeEnrollment(store: DataStore, e: Enrollment): Promise<string> {
  const [p, o] = await Promise.all([
    store.collection('people').get(e.personId).catch(() => null),
    store.collection('offerings').get(e.offeringId).catch(() => null),
  ]);
  return `${p ? personName(p) : 'someone'} in ${o ? `${o.number} ${o.title}`.trim() : 'an offering'}`;
}

/** Cancels one enrollment. When it held a seat, reports who is first on the waitlist. */
export async function cancelEnrollment(
  store: DataStore, enrollmentId: ID, user: SignedInUser | null, opts: { expectedVersion?: number } = {},
): Promise<CancelResult> {
  const current = await store.collection('enrollments').get(enrollmentId);
  if (!current) throw new NotFoundError('enrollments', enrollmentId);
  if (current.status === 'cancelled') throw new DomainError('already-cancelled', 'This place was already cancelled.');
  const cancelled = await store.collection('enrollments').update(
    enrollmentId, { status: 'cancelled', waitlistPosition: null },
    { expectedVersion: opts.expectedVersion ?? current.version },
  );
  const freedSeat = current.status === 'enrolled';
  await recordAudit(store, user, {
    action: 'update', collection: 'enrollments', recordId: enrollmentId,
    summary: `Cancelled ${current.status === 'waitlisted' ? 'the waitlist place' : 'the place'} of ${await describeEnrollment(store, current)}.`,
  });
  let nextOnWaitlist: Enrollment | null = null;
  if (freedSeat) {
    const all = await store.collection('enrollments').list({ where: { offeringId: current.offeringId, status: 'waitlisted' } });
    nextOnWaitlist = waitlistOrder(current.offeringId, all)[0] ?? null;
  }
  return { cancelled, freedSeat, nextOnWaitlist };
}

/**
 * Gives a waitlisted person a seat. Refused when the offering is still full.
 * Nothing is sent to the person: staff tell them.
 */
export async function promoteFromWaitlist(store: DataStore, enrollmentId: ID, user: SignedInUser | null): Promise<Enrollment> {
  const e = await store.collection('enrollments').get(enrollmentId);
  if (!e) throw new NotFoundError('enrollments', enrollmentId);
  if (e.status !== 'waitlisted') throw new DomainError('not-waitlisted', 'This person is not on the waitlist any more.');
  const offering = await store.collection('offerings').get(e.offeringId);
  if (!offering) throw new NotFoundError('offerings', e.offeringId);
  const enrolled = await store.collection('enrollments').count({ where: { offeringId: e.offeringId, status: 'enrolled' } });
  if (offering.capacity !== null && enrolled >= offering.capacity) {
    throw new DomainError('full', 'There is no free place in this offering yet. Cancel a place first, or raise the capacity on the Offerings screen.');
  }
  const promoted = await store.collection('enrollments').update(
    enrollmentId, { status: 'enrolled', waitlistPosition: null }, { expectedVersion: e.version },
  );
  await recordAudit(store, user, {
    action: 'update', collection: 'enrollments', recordId: enrollmentId,
    summary: `Moved ${await describeEnrollment(store, e)} from the waitlist to a place.`,
  });
  return promoted;
}

export interface CancelRegistrationResult {
  registration: Registration;
  /** One entry per seat that became free and has someone waiting. */
  offers: { offeringId: ID; nextOnWaitlist: Enrollment }[];
}

/**
 * Cancels a whole registration and every place in it that is not already
 * cancelled. Payments are not touched (refunds are recorded on the Payments screen).
 */
export async function cancelRegistration(
  store: DataStore, registrationId: ID, user: SignedInUser | null, opts: { expectedVersion?: number } = {},
): Promise<CancelRegistrationResult> {
  const reg = await store.collection('registrations').get(registrationId);
  if (!reg) throw new NotFoundError('registrations', registrationId);
  if (reg.status === 'cancelled') throw new DomainError('already-cancelled', 'This registration was already cancelled.');
  const active = (await store.collection('enrollments').list({ where: { registrationId } })).filter(e => e.status !== 'cancelled');

  const work = async (s: DataStore, log: UndoLog | null) => {
    const updated = await s.collection('registrations').update(registrationId, { status: 'cancelled' }, { expectedVersion: opts.expectedVersion ?? reg.version });
    const undoReg = { status: reg.status };
    const restore: (() => Promise<unknown>)[] = [() => s.collection('registrations').update(registrationId, undoReg)];
    try {
      for (const e of active) {
        await s.collection('enrollments').update(e.id, { status: 'cancelled', waitlistPosition: null }, { expectedVersion: e.version });
        restore.push(() => s.collection('enrollments').update(e.id, { status: e.status, waitlistPosition: e.waitlistPosition }));
      }
    } catch (err) {
      if (log) {
        let ok = true;
        for (const r of restore.reverse()) { try { await r(); } catch { ok = false; } }
        if (!ok) {
          const failure = new StorageError('write-failed', ROLLBACK_MESSAGE);
          failure.rollbackFailed = true;
          throw failure;
        }
      }
      throw err;
    }
    return updated;
  };
  const registration = typeof store.transaction === 'function'
    ? await store.transaction(tx => work(tx, null))
    : await work(store, new UndoLog());

  const person = await store.collection('people').get(reg.personId).catch(() => null);
  await recordAudit(store, user, {
    action: 'update', collection: 'registrations', recordId: registrationId,
    summary: `Cancelled registration ${reg.confirmationCode}${person ? ` for ${personName(person)}` : ''} (${active.length} place${active.length === 1 ? '' : 's'}).`,
  });

  const offers: CancelRegistrationResult['offers'] = [];
  for (const offeringId of new Set(active.filter(e => e.status === 'enrolled').map(e => e.offeringId))) {
    const waiting = await store.collection('enrollments').list({ where: { offeringId, status: 'waitlisted' } });
    const next = waitlistOrder(offeringId, waiting)[0];
    if (next) offers.push({ offeringId, nextOnWaitlist: next });
  }
  return { registration, offers };
}

export type ConfirmationChannel = 'emailed' | 'texted' | 'mailed' | 'printed';

/**
 * Staff changes to a registration record (notes, status, the confirmation
 * log), with the version the person saw and an audit entry. Throws
 * ConflictError when someone else changed it first.
 */
export async function updateRegistration(
  store: DataStore,
  reg: Pick<Registration, 'id' | 'version' | 'confirmationCode' | 'confirmation'>,
  change:
    | { kind: 'notes'; notes: string }
    | { kind: 'confirm' }
    | { kind: 'logged'; channel: ConfirmationChannel; at?: string },
  user: SignedInUser | null,
): Promise<Registration> {
  let patch: Partial<Registration>;
  let summary: string;
  switch (change.kind) {
    case 'notes':
      patch = { notes: change.notes.trim() || undefined };
      summary = `Changed the notes on registration ${reg.confirmationCode}.`;
      break;
    case 'confirm':
      patch = { status: 'confirmed' };
      summary = `Marked registration ${reg.confirmationCode} as confirmed.`;
      break;
    case 'logged': {
      const key = `${change.channel}At` as keyof Registration['confirmation'];
      patch = { confirmation: { ...reg.confirmation, [key]: change.at ?? nowISO() } };
      summary = `Recorded that the confirmation for ${reg.confirmationCode} was ${change.channel}.`;
      break;
    }
  }
  const updated = await store.collection('registrations').update(reg.id, patch, { expectedVersion: reg.version });
  await recordAudit(store, user, { action: 'update', collection: 'registrations', recordId: reg.id, summary });
  return updated;
}

// ─────────────────────────────────────────────────────────────────────────────
// Public API over a local store
// ─────────────────────────────────────────────────────────────────────────────

/** Natural order for offering numbers: "2" before "10", "ART-2" before "ART-10". */
export function compareOfferingNumbers(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function venueAddress(v: Venue | undefined): string | null {
  if (!v) return null;
  const cityLine = [v.city, [v.state, v.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const parts = [v.street, cityLine].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

/** What the public may see about one offering. */
export function toPublicOffering(
  o: Offering,
  ctx: {
    settings: Settings; terms: readonly Term[]; presenters: readonly Presenter[]; hosts: readonly Host[];
    venues: readonly Venue[]; enrollments: readonly Enrollment[]; today: ISODate;
    /** The key of each kept file, by the id of its attachment. */
    files?: ReadonlyMap<ID, string>;
  },
): PublicOffering {
  const file = (id: ID | null | undefined) => (id ? ctx.files?.get(id) : undefined);
  const term = termOf(o, ctx.terms);
  const w = registrationWindow(o, term, ctx.settings, ctx.today);
  const presenters = o.presenterIds
    .map(id => ctx.presenters.find(p => p.id === id))
    .filter((p): p is Presenter => !!p);
  const venue = o.venueId ? ctx.venues.find(v => v.id === o.venueId) : undefined;
  const host = o.hostId ? ctx.hosts.find(h => h.id === o.hostId) : undefined;
  const left = spotsLeft(o, ctx.enrollments);
  return {
    id: o.id,
    termId: o.termId,
    termName: term?.name ?? null,
    number: o.number,
    title: o.title,
    subtitle: o.subtitle,
    description: o.description,
    catalogBlurb: o.catalogBlurb,
    kind: o.kind,
    category: o.category,
    presenterNames: presenters.map(p => p.name),
    presenterBios: presenters.map(p => ({ name: p.name, bio: p.bio, ...(p.photoUrl ? { photoUrl: p.photoUrl } : {}), ...(file(p.photoAttachmentId) ? { photoKey: file(p.photoAttachmentId) } : {}) })),
    hostName: host?.name ?? null,
    venueName: venue ? [venue.name, venue.room].filter(Boolean).join(', ') : null,
    venueAddress: venueAddress(venue),
    schedule: o.schedule,
    feeCents: o.feeCents,
    memberFeeCents: o.memberFeeCents,
    doorPriceCents: o.doorPriceCents,
    spotsLeft: left,
    waitlistAvailable: ctx.settings.registration.waitlistEnabled && left === 0,
    window: { status: w.status, canRegister: w.canRegister, closesOn: w.closesOn, lateFeeCents: w.lateFeeCents, message: w.message },
    ...(o.imageUrl ? { imageUrl: o.imageUrl } : {}),
    ...(file(o.imageAttachmentId) ? { imageKey: file(o.imageAttachmentId) } : {}),
    ...(o.topics?.length ? { topics: o.topics } : {}),
    ...(o.featured ? { featured: true } : {}),
  };
}

export function toPublicSchoolInfo(settings: Settings): PublicSchoolInfo {
  return {
    org: settings.org,
    offeringKinds: settings.offeringKinds,
    registration: settings.registration,
    formFields: registrationFormFields(settings),
    policies: settings.policies.filter(p => p.includeInCatalog).sort((a, b) => a.order - b.order),
    membershipLabel: settings.membership.enabled ? settings.membership.label || 'Membership' : null,
    currentTermId: settings.currentTermId ?? null,
    timezone: settings.timezone || null,
    directory: toPublicDirectory(settings),
  };
}

/** Finished catalogs that the school offers on its website, the newest first. */
export function publicCatalogs(catalogs: readonly Catalog[], terms: readonly Term[], files: readonly AttachmentMeta[]): PublicCatalogFile[] {
  return catalogs
    .flatMap(c => {
      const file = c.printed?.onWebsite ? files.find(f => f.id === c.printed!.attachmentId) : undefined;
      return file ? [{ on: c.printed!.on, name: c.name, termId: c.termId, termName: terms.find(t => t.id === c.termId)?.name ?? null, key: file.blobKey, fileName: file.name, size: file.size }] : [];
    })
    .sort((a, b) => b.on.localeCompare(a.on) || a.name.localeCompare(b.name))
    .map(({ on: _on, ...c }) => c);
}

/** Only the fields the public may send; anything else in the request is ignored. */
function publicInput(input: PublicRegistrationInput): RegistrationInput {
  return {
    firstName: String(input.firstName ?? ''),
    lastName: String(input.lastName ?? ''),
    email: input.email,
    phone: input.phone,
    building: input.building,
    unit: input.unit,
    street: input.street,
    city: input.city,
    state: input.state,
    zip: input.zip,
    birthDate: input.birthDate ?? null,
    isMember: input.isMember === true,
    emergencyContactName: input.emergencyContactName,
    emergencyContactPhone: input.emergencyContactPhone,
    accessibilityNeeds: input.accessibilityNeeds,
    contactPrefs: input.contactPrefs,
    offeringIds: Array.isArray(input.offeringIds) ? input.offeringIds.map(String) : [],
    acceptWaitlist: input.acceptWaitlist === true,
    custom: input.custom,
    howHeard: input.howHeard,
    person: { kind: 'match' },
  };
}

/** For someone found in the list: who they are comes from their record, whatever else was sent. */
function knownInput(input: PublicRegistrationInput, person: Person, settings: Settings): RegistrationInput {
  const theirs = new Set(settings.customFields.filter(f => f.entity === 'person').map(f => f.key));
  return {
    firstName: person.firstName,
    lastName: person.lastName,
    offeringIds: Array.isArray(input.offeringIds) ? input.offeringIds.map(String) : [],
    acceptWaitlist: input.acceptWaitlist === true,
    custom: Object.fromEntries(Object.entries(input.custom ?? {}).filter(([k]) => !theirs.has(k))),
    person: { kind: 'existing', personId: person.id },
  };
}

/** The public catalog/registration API over a local DataStore. */
export function createLocalPublicApi(store: DataStore, opts: { today?: () => ISODate } = {}): PublicRegistrationApi {
  const today = () => opts.today?.() ?? localISODate();
  const loadSettings = async () => {
    const settings = await store.collection('settings').get(SETTINGS_ID);
    if (!settings) throw new DomainError('not-set-up', 'Registration is not available yet: the school has not been set up.');
    return settings;
  };
  return {
    async schoolInfo() {
      const [settings, catalogs, terms, files] = await Promise.all([
        loadSettings(), store.collection('catalogs').list(), store.collection('terms').list(), store.collection('attachments').list(),
      ]);
      return {
        ...toPublicSchoolInfo(settings),
        logoKey: files.find(f => f.id === settings.org.logoAttachmentId)?.blobKey ?? null,
        catalogs: publicCatalogs(catalogs, terms, files),
      };
    },
    async openFile(key) {
      return (await store.blobs?.get(key)) ?? null;
    },
    async listOfferings() {
      const settings = await loadSettings();
      const [offerings, terms, presenters, hosts, venues, enrollments, attachments] = await Promise.all([
        store.collection('offerings').list({ where: { status: 'published' } }),
        store.collection('terms').list(),
        store.collection('presenters').list(),
        store.collection('hosts').list(),
        store.collection('venues').list(),
        store.collection('enrollments').list({ where: { status: 'enrolled' } }),
        store.collection('attachments').list(),
      ]);
      const ctx = { settings, terms, presenters, hosts, venues, enrollments, today: today(), files: new Map(attachments.map(a => [a.id, a.blobKey])) };
      const byTerm = byTermTime(terms);
      return listedForVisitors(offerings
        .filter(o => terms.find(t => t.id === o.termId)?.status !== 'archived')
        .map(o => ({ o, p: toPublicOffering(o, ctx) }))
        .sort((a, b) => byTerm(a.o.termId, b.o.termId)
          || (a.o.catalogOrder ?? Number.MAX_SAFE_INTEGER) - (b.o.catalogOrder ?? Number.MAX_SAFE_INTEGER)
          || compareOfferingNumbers(a.o.number, b.o.number)
          || a.o.title.localeCompare(b.o.title))
        .map(({ p }) => p));
    },
    async site() {
      const settings = await loadSettings();
      const [terms, venues, videos, offerings, sessions, attachments] = await Promise.all([
        store.collection('terms').list(),
        store.collection('venues').list(),
        store.collection('videos').list({ where: { published: true } }),
        store.collection('offerings').list({ where: { status: 'published' } }),
        store.collection('sessions').list({ where: { held: false } }),
        store.collection('attachments').list(),
      ]);
      return toPublicSite({ settings, terms, venues, videos, offerings, sessions, attachments, today: today() });
    },
    async findPeople(query) {
      const settings = await loadSettings();
      const rules = directoryRules(settings);
      if (!rules.enabled) throw new DomainError('lookup-off', LOOKUP_OFF);
      const problems = findProblems(query);
      if (Object.keys(problems).length > 0) throw new ValidationError(Object.values(problems)[0], problems);
      return findPeople(query, await store.collection('people').list({ where: { mergedIntoId: null } }), rules);
    },
    async personPlaces(personId, phoneCheck) {
      const settings = await loadSettings();
      const person = checkedPerson(settings, await store.collection('people').get(personId), phoneCheck);
      const [enrollments, offerings, terms] = await Promise.all([
        store.collection('enrollments').list({ where: { personId } }),
        store.collection('offerings').list({ where: { status: 'published' } }),
        store.collection('terms').list(),
      ]);
      return { isMember: isMemberStatus(person.memberStatus), places: heldPlaces(personId, enrollments, offerings, terms) };
    },
    async submit(input) {
      let given = publicInput(input);
      if (input.personId !== undefined) {
        const settings = await loadSettings();
        given = knownInput(input, checkedPerson(settings, await store.collection('people').get(String(input.personId)), input.phoneCheck), settings);
      }
      const r = await submitRegistration(store, given, { source: 'online', enteredBy: null, today: today() });
      return {
        confirmationCode: r.confirmationCode,
        registrationId: r.registrationId,
        outcomes: r.outcomes,
        totalCents: r.totalCents,
        lateFeeCents: r.lateFeeCents,
      };
    },
  };
}
