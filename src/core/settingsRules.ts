/**
 * Checks on what people type in the setup wizard, Settings and Terms screens.
 * Pure functions: each returns a map of field name → message safe to show
 * (empty when everything is fine). Screens show the message next to the field.
 */
import { DAILY_LIMIT } from './mail/types';
import type {
  CommunicationSettings, CustomFieldDef, ISODate, MembershipRules, NumberingSeries, OfferingKind,
  OrgProfile, PolicyPage, RegistrationRules, Term, TermSystem,
} from './model';
import { validatePattern } from './numbering';
import { inOneYear } from './termOrder';
import { isISODate, isValidEmail } from './text';
import { patternNeedsTerm } from './termTemplates';

export type FieldErrors = Record<string, string>;

export function hasErrors(errors: FieldErrors): boolean {
  return Object.keys(errors).length > 0;
}

const blank = (s: string | undefined | null) => !s || !s.trim();

export function validateOrg(org: OrgProfile): FieldErrors {
  const e: FieldErrors = {};
  if (blank(org.name)) e.name = 'Enter the name of your school or program.';
  if (!blank(org.email) && !isValidEmail(org.email!)) e.email = 'Enter an email address like office@example.org, or leave it empty.';
  if (!blank(org.website) && !/^https?:\/\/\S+\.\S+/i.test(org.website!.trim())) {
    e.website = 'Enter the full address, starting with https://, or leave it empty.';
  }
  return e;
}

/** Plain date check for an optional date box ('' and null mean "no date"). */
function dateProblem(value: ISODate | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null;
  return isISODate(value) ? null : 'Enter a real date.';
}

type TermFields = Pick<Term, 'name' | 'code' | 'sequence' | 'startDate' | 'endDate' | 'registrationOpens' | 'registrationCloses'>;

/** A term as typed, checked against the school's other terms (`others` must not include it). */
export function validateTerm(t: TermFields, others: readonly (Pick<Term, 'name' | 'code' | 'sequence'> & Partial<Pick<Term, 'startDate'>>)[] = []): FieldErrors {
  const e: FieldErrors = {};
  if (blank(t.name)) e.name = 'Enter a name, for example Fall 2026.';
  else if (others.some(o => o.name.trim().toLowerCase() === t.name.trim().toLowerCase())) e.name = 'Another term already has this name.';
  if (blank(t.code)) e.code = 'Enter a short code, for example F26 or 1.';
  else if (/\s/.test(t.code.trim())) e.code = 'Use letters and digits without spaces.';
  else if (others.some(o => o.code.trim().toLowerCase() === t.code.trim().toLowerCase())) e.code = 'Another term already uses this code.';
  if (!Number.isInteger(t.sequence) || t.sequence < 1) e.sequence = 'Enter a whole number, 1 or more.';
  else {
    // The same number every year is fine; twice in one year would give two offerings the same number.
    const same = others.filter(o => o.sequence === t.sequence).map(o => inOneYear(o, t));
    if (same.includes(true)) e.sequence = 'Another term of the same year already has this number.';
    else if (same.includes(null)) e.sequence = 'Another term already has this number. Enter the first day of both terms if they are in different years.';
  }
  for (const k of ['startDate', 'endDate', 'registrationOpens', 'registrationCloses'] as const) {
    const p = dateProblem(t[k]);
    if (p) e[k] = p;
  }
  if (!e.startDate && !e.endDate && t.startDate && t.endDate && t.endDate < t.startDate) {
    e.endDate = 'The last day must be on or after the first day.';
  }
  if (!e.registrationOpens && !e.registrationCloses && t.registrationOpens && t.registrationCloses && t.registrationCloses < t.registrationOpens) {
    e.registrationCloses = 'Registration must close on or after the day it opens.';
  }
  return e;
}

type SeriesFields = Pick<NumberingSeries, 'name' | 'pattern' | 'start' | 'end' | 'perTerm'>;

export function validateSeries(s: SeriesFields, termSystem: TermSystem): FieldErrors {
  const e: FieldErrors = {};
  if (blank(s.name)) e.name = 'Enter a name, for example Courses.';
  const p = validatePattern(s.pattern);
  if (p) e.pattern = p;
  else if (termSystem === 'none' && patternNeedsTerm(s.pattern)) {
    e.pattern = 'Your school does not use terms, so {term.seq}, {term.code}, {yyyy} and {yy} would print as nothing. Type the text itself instead.';
  }
  if (!Number.isInteger(s.start) || s.start < 0) e.start = 'Enter a whole number, 0 or more.';
  if (s.end !== null && (!Number.isInteger(s.end) || s.end < 0)) e.end = 'Enter a whole number, or leave it empty for no limit.';
  else if (s.end !== null && !e.start && s.end < s.start) e.end = 'The last number must be no smaller than the first.';
  if (termSystem === 'none' && s.perTerm) e.perTerm = 'Your school does not use terms, so numbers cannot start again each term.';
  return e;
}

export function validateRegistrationRules(r: RegistrationRules, termSystem: TermSystem): FieldErrors {
  const e: FieldErrors = {};
  if (r.deadlineMode === 'term' && termSystem === 'none') {
    e.deadlineMode = 'Your school does not use terms, so deadlines cannot come from terms. Choose another option.';
  }
  if (!Number.isInteger(r.daysBeforeFirstSession) || r.daysBeforeFirstSession < 0 || r.daysBeforeFirstSession > 365) {
    e.daysBeforeFirstSession = 'Enter a whole number of days from 0 to 365.';
  }
  if (!Number.isInteger(r.lateFeeCents) || r.lateFeeCents < 0) e.lateFeeCents = 'Enter an amount such as 10.00, or 0 for no late fee.';
  return e;
}

/** Letters, digits and '_' only; starts with a letter. */
export function isValidKey(key: string): boolean {
  return /^[A-Za-z][A-Za-z0-9_]*$/.test(key);
}

/** A key made from a label ("Emergency contact" → "emergency_contact"), unique among `taken`. */
export function keyFromLabel(label: string, taken: Iterable<string> = []): string {
  const used = new Set(taken);
  let base = label.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase();
  if (!base) base = 'field';
  if (!/^[a-z]/.test(base)) base = `f_${base}`;
  let key = base;
  for (let i = 2; used.has(key); i++) key = `${base}_${i}`;
  return key;
}

/** Errors keyed "<index>.label" / "<index>.key", plus "list" for the whole list. */
export function validateOfferingKinds(kinds: readonly OfferingKind[]): FieldErrors {
  const e: FieldErrors = {};
  if (!kinds.length) e.list = 'Keep at least one kind of offering.';
  const seen = new Set<string>();
  kinds.forEach((k, i) => {
    if (blank(k.label)) e[`${i}.label`] = 'Enter a name for this kind.';
    if (!isValidKey(k.key)) e[`${i}.key`] = 'Use letters, digits and _ only, starting with a letter.';
    else if (seen.has(k.key)) e[`${i}.key`] = 'Two kinds have the same key.';
    seen.add(k.key);
  });
  return e;
}

/** Errors keyed "<index>" plus "list". */
export function validateCategories(categories: readonly string[]): FieldErrors {
  const e: FieldErrors = {};
  const seen = new Set<string>();
  categories.forEach((c, i) => {
    const k = c.trim().toLowerCase();
    if (!k) e[String(i)] = 'Enter a name or remove this subject.';
    else if (seen.has(k)) e[String(i)] = 'This subject is listed twice.';
    seen.add(k);
  });
  return e;
}

export function validateCustomField(def: CustomFieldDef, others: readonly CustomFieldDef[]): FieldErrors {
  const e: FieldErrors = {};
  if (blank(def.label)) e.label = 'Enter the question or name of the field.';
  if (!isValidKey(def.key)) e.key = 'Use letters, digits and _ only, starting with a letter.';
  else if (others.some(o => o.entity === def.entity && o.key === def.key)) e.key = 'Another field for the same records uses this key.';
  if (def.type === 'choice') {
    const opts = (def.options ?? []).map(o => o.trim()).filter(Boolean);
    if (opts.length < 2) e.options = 'List at least two choices, one per line.';
    else if (new Set(opts.map(o => o.toLowerCase())).size !== opts.length) e.options = 'A choice is listed twice.';
  }
  if (!Number.isInteger(def.order)) e.order = 'Enter a whole number.';
  return e;
}

export function validatePolicy(p: Pick<PolicyPage, 'title' | 'body'>): FieldErrors {
  const e: FieldErrors = {};
  if (blank(p.title)) e.title = 'Enter a title, for example Refunds.';
  if (blank(p.body)) e.body = 'Enter the text of the policy.';
  return e;
}

export function validateMembership(m: MembershipRules): FieldErrors {
  const e: FieldErrors = {};
  if (m.enabled && blank(m.label)) e.label = 'Enter what you call membership, for example Annual membership.';
  if (!Number.isInteger(m.feeCents) || m.feeCents < 0) e.feeCents = 'Enter an amount such as 25.00, or 0.';
  return e;
}

export function validateCommunications(c: CommunicationSettings): FieldErrors {
  const e: FieldErrors = {};
  if (!Number.isInteger(c.weeklyEmailDay) || c.weeklyEmailDay < 0 || c.weeklyEmailDay > 6) e.weeklyEmailDay = 'Choose a day.';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(c.weeklyEmailTime)) e.weeklyEmailTime = 'Enter a time such as 17:00.';
  if (!blank(c.replyTo) && !isValidEmail(c.replyTo!)) e.replyTo = 'Enter an email address like office@example.org, or leave it empty.';
  if (!blank(c.printerEmail) && !isValidEmail(c.printerEmail!)) e.printerEmail = 'Enter an email address like orders@example.org, or leave it empty.';
  const days = c.remindDaysBefore ?? 0;
  if (!Number.isInteger(days) || days < 0 || days > 14) e.remindDaysBefore = 'Choose how many days before.';
  const limit = c.dailyLimit ?? DAILY_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100_000) e.dailyLimit = `Enter a whole number, for example ${DAILY_LIMIT}.`;
  return e;
}

/** Supabase project address and public (anon) key as typed in the storage step. */
export function validateSupabaseInput(url: string, anonKey: string): FieldErrors {
  const e: FieldErrors = {};
  const u = url.trim();
  if (!u) e.url = 'Enter the Project URL from your Supabase project settings.';
  else if (!/^https:\/\/[^\s/]+\.[^\s/]+\/?$/i.test(u)) e.url = 'Enter the address exactly as Supabase shows it, for example https://abcdefgh.supabase.co';
  const k = anonKey.trim();
  if (!k) e.anonKey = 'Paste the publishable key from your Supabase project.';
  else if (/\s/.test(k) || k.length < 20) e.anonKey = 'That does not look like a complete key. Copy it again from Supabase.';
  return e;
}

/** At least 8 characters; the two boxes must match. */
export function validateNewAdmin(input: { displayName: string; email: string; password: string; confirm: string }): FieldErrors {
  const e: FieldErrors = {};
  if (blank(input.displayName)) e.displayName = 'Enter your name.';
  if (!isValidEmail(input.email)) e.email = 'Enter an email address like you@example.org.';
  if (input.password.length < 8) e.password = 'Use at least 8 characters.';
  else if (input.password !== input.confirm) e.confirm = 'The two passwords are not the same.';
  return e;
}
