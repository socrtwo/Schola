/**
 * Registering by finding yourself in the school's own list of people
 * (DirectoryRules in model.ts). Pure functions; public_find_people(),
 * public_person_places() and submit_public_registration() in Supabase must
 * give the same answers.
 *
 * Anyone can use the public pages, so what a search returns is limited to
 * what lets people recognise themselves: contact details are partly hidden,
 * and the unit is shown in full only to someone who searched by it.
 */
import { DomainError } from './errors';
import type { Cents, DirectoryRules, Enrollment, ID, Offering, OfferingKind, Person, RegistrationPass, Settings, Term } from './model';
import { formatNumber, validatePattern } from './numbering';
import { personName, personSortKey, phoneKeys } from './people';
import type { FindPersonQuery, FoundPerson, HeldPlace, PublicDirectory, PublicOffering } from './publicRegistration';
import { compareOfferingNumbers, priceFor } from './registration';
import type { FieldErrors } from './settingsRules';
import { normalizeEmail, normalizeName } from './text';

export const DEFAULT_DIRECTORY: DirectoryRules = {
  enabled: false, allowNew: true, personLabel: 'Resident', buildings: [], phoneCheck: false, studentNumberPattern: '', passes: [],
};

export function directoryRules(s: Pick<Settings, 'directory'> | null | undefined): DirectoryRules {
  return { ...DEFAULT_DIRECTORY, ...(s?.directory ?? {}) };
}

export function toPublicDirectory(s: Pick<Settings, 'directory'>): PublicDirectory | null {
  if (!s.directory?.enabled) return null;
  const { enabled: _on, studentNumberPattern: _pattern, ...rest } = s.directory;
  return rest;
}

// ─────────────────────────────────────────────────────────────────────────────
// Finding a person
// ─────────────────────────────────────────────────────────────────────────────

/** The most people one search shows. */
export const FOUND_LIMIT = 20;

export const LOOKUP_OFF = 'Finding yourself in the list is turned off. Please use the registration form or contact the office.';
export const PERSON_GONE = 'That person is no longer in the list. Please search again.';
export const PHONE_CHECK_FAILED =
  'Those are not the last four digits of a phone number we have for this person. Please check them, or contact the office.';

const t = (s: string | undefined) => (s ?? '').trim();

/** Field messages; empty when there is enough to search for. */
export function findProblems(q: FindPersonQuery): FieldErrors {
  const first = t(q.firstName), last = t(q.lastName), building = t(q.building), unit = t(q.unit);
  const e: FieldErrors = {};
  if (!first && !last && !building && !unit) {
    e.query = 'Enter your first and last name, or choose your building and enter your unit.';
    return e;
  }
  if (first && !last) e.lastName = 'Enter the last name too.';
  if (last && !first) e.firstName = 'Enter the first name too.';
  if (building && !unit) e.unit = 'Enter the unit too.';
  if (unit && !building) e.building = 'Choose the building too.';
  return e;
}

/** "pat@example.org" → "p•••@e•••.org". */
export function maskEmail(email: string | undefined): string | null {
  const e = normalizeEmail(email ?? '');
  const at = e.lastIndexOf('@');
  if (at < 1) return null;
  const domain = e.slice(at + 1);
  const dot = domain.lastIndexOf('.');
  return `${e.slice(0, 1)}•••@${domain.slice(0, 1)}•••${dot > 0 ? domain.slice(dot) : ''}`;
}

/** "(555) 555-0142" → "•••-•••-••42"; only that there is one while the school asks for the last digits. */
export function maskPhone(phone: string | undefined, phoneCheck: boolean): string | null {
  const [key] = phoneKeys({ phone });
  if (!key) return null;
  return phoneCheck ? 'on file' : `•••-•••-••${key.slice(-2)}`;
}

/** "111" → "••1". */
export function maskUnit(unit: string | undefined): string | null {
  const u = t(unit);
  if (!u) return null;
  const letters = [...u];
  return letters.length === 1 ? '•' : '•'.repeat(letters.length - 1) + letters[letters.length - 1];
}

export function toFoundPerson(p: Person, opts: { showUnit: boolean; phoneCheck: boolean }): FoundPerson {
  return {
    personId: p.id,
    name: personName(p),
    studentNumber: t(p.studentNumber) || null,
    email: maskEmail(p.email),
    phone: maskPhone(p.phone, opts.phoneCheck),
    cellPhone: maskPhone(p.cellPhone, opts.phoneCheck),
    building: t(p.building) || null,
    unit: opts.showUnit ? t(p.unit) || null : maskUnit(p.unit),
  };
}

/** Everyone matching all of what was given, exactly (capitals and spaces aside), by name. */
export function findPeople(q: FindPersonQuery, people: readonly Person[], rules: Pick<DirectoryRules, 'phoneCheck'>): FoundPerson[] {
  const name = normalizeName(`${t(q.firstName)} ${t(q.lastName)}`);
  const building = normalizeName(q.building ?? '');
  const unit = normalizeName(q.unit ?? '');
  return people
    .filter(p => !p.mergedIntoId && !p.unlisted
      && (!name || normalizeName(personName(p)) === name)
      && (!building || normalizeName(p.building ?? '') === building)
      && (!unit || normalizeName(p.unit ?? '') === unit))
    .sort((a, b) => { const [x, y] = [personSortKey(a), personSortKey(b)]; return x < y ? -1 : x > y ? 1 : a.id < b.id ? -1 : 1; })
    .slice(0, FOUND_LIMIT)
    .map(p => toFoundPerson(p, { showUnit: !!unit, phoneCheck: rules.phoneCheck }));
}

/** The last four digits belong to one of the person's phone numbers. */
export function phoneCheckPasses(p: Pick<Person, 'phone' | 'cellPhone'>, given: string | undefined): boolean {
  const digits = (given ?? '').replace(/\D/g, '');
  return digits.length === 4 && phoneKeys(p).some(k => k.endsWith(digits));
}

/** The person, once the school's checks are passed; throws DomainError. */
export function checkedPerson(
  settings: Pick<Settings, 'directory'>, person: Person | null | undefined, phoneCheck: string | undefined,
): Person {
  const rules = directoryRules(settings);
  if (!rules.enabled) throw new DomainError('lookup-off', LOOKUP_OFF);
  if (!person || person.mergedIntoId || person.unlisted) throw new DomainError('person-not-found', PERSON_GONE);
  if (rules.phoneCheck && !phoneCheckPasses(person, phoneCheck)) throw new DomainError('phone-check', PHONE_CHECK_FAILED);
  return person;
}

export const sortPlaces = (places: readonly HeldPlace[]): HeldPlace[] =>
  [...places].sort((a, b) => compareOfferingNumbers(a.number, b.number) || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0));

/** What someone already has a place in: published offerings of terms that are not archived, in catalog order. */
export function heldPlaces(personId: ID, enrollments: readonly Enrollment[], offerings: readonly Offering[], terms: readonly Term[]): HeldPlace[] {
  const byId = new Map(offerings.map(o => [o.id, o]));
  const archived = new Set(terms.filter(x => x.status === 'archived').map(x => x.id));
  return sortPlaces(enrollments
    .flatMap((e): HeldPlace[] => {
      const o = byId.get(e.offeringId);
      if (e.personId !== personId || e.status === 'cancelled' || !o || o.status !== 'published' || (o.termId && archived.has(o.termId))) return [];
      return [{
        offeringId: o.id, number: o.number, title: o.title, termId: o.termId, schedule: o.schedule,
        status: e.status, position: e.status === 'waitlisted' ? e.waitlistPosition : null,
      }];
    }));
}

// ─────────────────────────────────────────────────────────────────────────────
// The registration list
// ─────────────────────────────────────────────────────────────────────────────

/** 'full' = no place and no waitlist; 'waitlist' = no place, but there is a waitlist. */
export type RowState = 'open' | 'waitlist' | 'full' | 'closed' | 'held';

export interface ListRow {
  offering: PublicOffering;
  state: RowState;
  held: HeldPlace | null;
  highlight: boolean;
}

export interface RegistrationList {
  /** Offerings that meet once, e.g. evening lectures and performances. */
  events: ListRow[];
  /** Offerings that meet more than once. */
  classes: ListRow[];
}

export function registrationList(offerings: readonly PublicOffering[], kinds: readonly OfferingKind[], places: readonly HeldPlace[]): RegistrationList {
  const kindOf = new Map(kinds.map(k => [k.key, k]));
  const heldBy = new Map(places.map(p => [p.offeringId, p]));
  const rows = [...offerings]
    .sort((a, b) => compareOfferingNumbers(a.number, b.number) || a.title.localeCompare(b.title))
    .map((o): ListRow => {
      const held = heldBy.get(o.id) ?? null;
      const state: RowState = held ? 'held'
        : !o.window.canRegister ? 'closed'
          : o.spotsLeft === null || o.spotsLeft > 0 ? 'open'
            : o.waitlistAvailable ? 'waitlist' : 'full';
      return { offering: o, state, held, highlight: !!kindOf.get(o.kind)?.highlight };
    });
  const recurring = (r: ListRow) => kindOf.get(r.offering.kind)?.recurring ?? false;
  return { events: rows.filter(r => !recurring(r)), classes: rows.filter(recurring) };
}

export const canTick = (r: ListRow) => r.state === 'open' || r.state === 'waitlist';

/** The rows a pass ticks: its kinds, with a place left, that the person does not have yet. */
export function passRows(pass: Pick<RegistrationPass, 'kinds'>, rows: readonly ListRow[]): ListRow[] {
  return rows.filter(r => r.state === 'open' && pass.kinds.includes(r.offering.kind));
}

export function passFee(pass: Pick<RegistrationPass, 'kinds'>, rows: readonly ListRow[], isMember: boolean): Cents {
  return passRows(pass, rows).reduce((sum, r) => sum + priceFor(r.offering, isMember), 0);
}

/** "All evening performances (7)": a number in brackets at the end is always how many events there are this term. */
export const passTitle = (pass: Pick<RegistrationPass, 'title'>, events: number): string => pass.title.replace(/\(\d{1,3}\)\s*$/, `(${events})`);

/** A pass that covers some of the same kinds is ticked already, so this one would count them twice. */
export function passBlockedBy(pass: RegistrationPass, passes: readonly RegistrationPass[], ticked: readonly ID[]): RegistrationPass | null {
  return passes.find(p => p.id !== pass.id && ticked.includes(p.id) && p.kinds.some(k => pass.kinds.includes(k))) ?? null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Student IDs and the settings themselves
// ─────────────────────────────────────────────────────────────────────────────

/** The next `count` student IDs nobody has yet, after the highest one in use. */
export function nextStudentNumbers(pattern: string, people: readonly Pick<Person, 'studentNumber'>[], count: number): string[] {
  if (!pattern.trim() || validatePattern(pattern)) return [];
  const used = new Set(people.map(p => normalizeName(p.studentNumber ?? '')).filter(Boolean));
  const out: string[] = [];
  for (let n = 1; out.length < count && n < 1_000_000; n++) {
    const number = formatNumber({ pattern }, null, n);
    if (!used.has(normalizeName(number))) out.push(number);
  }
  return out;
}

export function studentNumberTaken(number: string, people: readonly Person[], exceptId?: ID): Person | null {
  const key = normalizeName(number);
  return key ? people.find(p => !p.mergedIntoId && p.id !== exceptId && normalizeName(p.studentNumber ?? '') === key) ?? null : null;
}

export function validateDirectory(d: DirectoryRules, kinds: readonly OfferingKind[]): FieldErrors {
  const e: FieldErrors = {};
  if (!d.personLabel.trim()) e.personLabel = 'Enter what you call the people on the list, for example Resident.';
  if (d.studentNumberPattern.trim()) {
    const p = validatePattern(d.studentNumberPattern);
    if (p) e.studentNumberPattern = p;
    else if (/\{(term|yy)/.test(d.studentNumberPattern)) e.studentNumberPattern = 'Use {n} or {n:0000} only: a student keeps the number in every term.';
  }
  const seen = new Set<string>();
  for (const b of d.buildings) {
    const k = normalizeName(b);
    if (seen.has(k)) e.buildings = `“${b}” is listed twice.`;
    seen.add(k);
  }
  d.passes.forEach((p, i) => {
    if (!p.number.trim()) e[`passes.${i}.number`] = 'Enter a number, for example 001.';
    else if (d.passes.some((x, j) => j < i && normalizeName(x.number) === normalizeName(p.number))) e[`passes.${i}.number`] = 'Another line has this number.';
    if (!p.title.trim()) e[`passes.${i}.title`] = 'Enter what it is called, for example All evening lectures.';
    if (!p.kinds.some(k => kinds.some(x => x.key === k))) e[`passes.${i}.kinds`] = 'Tick at least one kind of offering.';
  });
  return e;
}
