// @vitest-environment node
/**
 * The database functions that repeat Schola's TypeScript rules give the same
 * answers as the TypeScript: meeting dates, registration windows, "same
 * person", and the text helpers they rest on. Needs a database with the
 * migrations (see tests/supabase/support.ts); skipped otherwise.
 */
import { describe, expect, it } from 'vitest';
import { registrationWindow } from '../../src/core/deadlines';
import { maskEmail, maskPhone, maskUnit } from '../../src/core/directory';
import type { Offering, Person, RegistrationRules, Schedule, Settings, Term } from '../../src/core/model';
import { phoneKey, samePerson } from '../../src/core/people';
import { formatShortDate, sessionDates } from '../../src/core/schedule';
import { isISODate, isValidEmail, normalizeEmail, normalizeName, phoneDigits } from '../../src/core/text';
import { HAS_DB, NO_DB_MESSAGE, sqlJson } from './support';

const q = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
const t = (v: string) => `'${v.replace(/'/g, "''")}'`;

/** Evaluates `expr(x)` in SQL for each input, in one round trip. */
function sqlMap<I, O>(inputs: I[], expr: (input: I) => string): O[] {
  const rows = inputs.map((inp, i) => `select ${i} as i, to_jsonb(${expr(inp)}) as v`).join(' union all ');
  return sqlJson<{ i: number; v: O }>(`select to_jsonb(x) from (${rows}) x order by i`).map(r => r.v);
}

const schedules: Schedule[] = [
  { kind: 'tba' } as Schedule,
  { kind: 'tba', never: true } as Schedule,
  { kind: 'single', date: '2026-03-04', start: '10:00', end: '12:00' } as Schedule,
  { kind: 'dates', dates: ['2026-05-02', '2026-04-01', '2026-05-02', '2026-01-31'] } as Schedule,
  { kind: 'weekly', firstDate: '2026-01-05', everyNWeeks: 1, count: 6, until: null, skipDates: ['2026-01-19'], start: '18:30', end: null } as Schedule,
  { kind: 'weekly', firstDate: '2026-02-24', everyNWeeks: 2, count: null, until: '2026-06-01', skipDates: [], start: '18:30', end: null } as Schedule,
  { kind: 'weekly', firstDate: '2026-12-28', everyNWeeks: 0, count: 3, until: null, skipDates: [], start: '18:30', end: null } as Schedule,
  { kind: 'weekly', firstDate: '2026-01-01', everyNWeeks: 1, count: null, until: null, skipDates: [], start: '18:30', end: null } as Schedule,
  { kind: 'monthly', firstDate: '2026-01-14', ordinal: 2, count: 14, until: null, skipDates: ['2026-03-11'], start: '18:30', end: null } as Schedule,
  { kind: 'monthly', firstDate: '2026-01-30', ordinal: -1, count: null, until: '2026-12-31', skipDates: [], start: '18:30', end: null } as Schedule,
  { kind: 'monthly', firstDate: '2028-02-29', ordinal: 4, count: 5, until: null, skipDates: [], start: '18:30', end: null } as Schedule,
];

const RULES: RegistrationRules = {
  deadlineMode: 'none', daysBeforeFirstSession: 0, allowLateRegistration: true, lateFeeCents: 1500,
  waitlistEnabled: true, walkInsAllowed: true, publicFormEnabled: true, requireBirthDate: false, requireAddress: false,
} as RegistrationRules;

if (!HAS_DB) {
  describe('SQL repeats the TypeScript rules', () => {
    it.skip(NO_DB_MESSAGE, () => {});
  });
} else {
  describe('SQL repeats the TypeScript rules', () => {
    it('meeting dates (sessionDates)', () => {
      const got = sqlMap<Schedule, string[]>(schedules, s => `public.schola_session_dates(${q(s)})`);
      expect(got).toEqual(schedules.map(s => sessionDates(s)));
    });

    it('registration windows (registrationWindow), for many combinations', () => {
      const cases: { o: Partial<Offering>; term: Partial<Term> | null; rules: RegistrationRules; today: string }[] = [];
      const offerings: Partial<Offering>[] = [
        { status: 'published', schedule: schedules[3] },
        { status: 'published', schedule: schedules[1], registrationCloses: '2026-03-01' },
        { status: 'published', schedule: schedules[1], registrationCloses: null },
        { status: 'published', schedule: schedules[0] },
        { status: 'cancelled', schedule: schedules[1] },
        { status: 'draft', schedule: schedules[1] },
        { status: 'published', schedule: schedules[7] },
      ];
      const terms: (Partial<Term> | null)[] = [
        null,
        { registrationOpens: '2026-02-01', registrationCloses: '2026-02-20' },
        { registrationOpens: null, registrationCloses: null },
      ];
      const ruleSets: RegistrationRules[] = [
        RULES,
        { ...RULES, deadlineMode: 'term' },
        { ...RULES, deadlineMode: 'per-offering', daysBeforeFirstSession: 3 },
        { ...RULES, deadlineMode: 'per-offering', daysBeforeFirstSession: -2, allowLateRegistration: false },
        { ...RULES, deadlineMode: 'term', lateFeeCents: 0 },
      ];
      for (const o of offerings) for (const term of terms) for (const rules of ruleSets) {
        for (const today of ['2026-01-01', '2026-02-10', '2026-02-25', '2026-03-02', '2026-03-04', '2026-03-05', '2027-06-01']) {
          cases.push({ o, term, rules, today });
        }
      }
      const got = sqlMap<typeof cases[number], Record<string, unknown>>(cases,
        c => `public.schola_registration_window(${q(c.o)}, ${c.term ? q(c.term) : 'null'}, ${q(c.rules)}, ${t(c.today)})`);
      const expected = cases.map(c => registrationWindow(c.o as Offering, c.term as Term | null, { registration: c.rules } as Settings, c.today));
      expect(got).toEqual(expected);
    });

    it('same person (samePerson): same name and the same email or phone, never the name alone', () => {
      const people: Partial<Person>[] = [
        { firstName: 'Ann', lastName: 'Alpha', email: 'ann@example.org', phone: '(555) 010-0200' },
        { firstName: ' ann ', lastName: 'ALPHA', email: 'Ann@Example.org' },
        { firstName: 'Ann', lastName: 'Alpha', email: 'other@example.org' },
        { firstName: 'Ann', lastName: 'Alpha', phone: '+1 555.010.0200' },
        { firstName: 'Ann', lastName: 'Alpha', phone: '010-0200' },
        { firstName: 'Ann', lastName: 'Alpha' },
        { firstName: 'Anne', lastName: 'Alpha', email: 'ann@example.org' },
        { firstName: 'Zoë', lastName: 'Ölund', email: 'zoe@example.org' },
        { firstName: 'ZOË', lastName: 'ÖLUND', email: 'ZOE@example.org' },
        { firstName: '', lastName: '', email: 'x@example.org' },
        { firstName: 'Ann  Marie', lastName: 'Alpha', phone: '5550100200' },
        { firstName: 'Ann Marie', lastName: 'Alpha', phone: '555-010-0200 ext' },
        { firstName: 'Ann', lastName: 'Alpha', cellPhone: '555-010-0200' },
        { firstName: 'Ann', lastName: 'Alpha', phone: '555-010-0111', cellPhone: '555-010-0222' },
        { firstName: 'Ann', lastName: 'Alpha', phone: '555-010-0222' },
      ];
      const pairs: [Partial<Person>, Partial<Person>][] = [];
      for (const a of people) for (const b of people) pairs.push([a, b]);
      const got = sqlMap<typeof pairs[number], boolean>(pairs, ([a, b]) => `public.schola_same_person(${q(a)}, ${q(b)})`);
      expect(got).toEqual(pairs.map(([a, b]) => samePerson(a as Person, b as Person)));
    });

    it('text helpers: names, emails, phones, dates', () => {
      // Not 'İstanbul': JavaScript lower-cases the dotted capital I to "i" plus a combining dot, PostgreSQL to a plain "i".
      // Such names may match differently in the online form than in the app; that edge is documented, not hidden.
      const names = ['  Ann   Marie ', 'ÉMILE', 'o\'brien', 'Ann\tMarie', 'ﬁnn', 'ß', 'ŁUKASZ', 'Ἀθηνᾶ', 'ДМИТРИЙ'];
      expect(sqlMap<string, string>(names, n => `public.schola_normalize_name(${t(n)})`)).toEqual(names.map(normalizeName));
      const emails = [' Ann@Example.ORG ', 'a@b.co', 'not an email', 'a@b', 'a b@c.org', 'first.last+tag@sub.example.org'];
      expect(sqlMap<string, string>(emails, e => `public.schola_normalize_email(${t(e)})`)).toEqual(emails.map(normalizeEmail));
      expect(sqlMap<string, boolean>(emails, e => `public.schola_is_valid_email(${t(e)})`)).toEqual(emails.map(isValidEmail));
      const phones = ['(555) 010-0200', '+1 555 010 0200', '15550100200', '010-0200', '12', '+44 20 7946 0958', ''];
      expect(sqlMap<string, string>(phones, p => `public.schola_phone_digits(${t(p)})`)).toEqual(phones.map(phoneDigits));
      expect(sqlMap<string, string>(phones, p => `public.schola_phone_key(${t(p)})`)).toEqual(phones.map(phoneKey));
      expect(sqlMap<string, string | null>([...emails, '', '@x.org', 'a@b@c.org', 'a@.org'], e => `public.schola_mask_email(${t(e)})`))
        .toEqual([...emails, '', '@x.org', 'a@b@c.org', 'a@.org'].map(maskEmail));
      for (const check of [true, false]) {
        expect(sqlMap<string, string | null>(phones, p => `public.schola_mask_phone(${t(p)}, ${check})`)).toEqual(phones.map(p => maskPhone(p, check)));
      }
      const units = ['111', ' 12B ', '7', '', 'Ä1é'];
      expect(sqlMap<string, string | null>(units, u => `public.schola_mask_unit(${t(u)})`)).toEqual(units.map(maskUnit));
      const dates = ['2026-02-28', '2026-02-29', '2028-02-29', '2026-13-01', '0099-01-01', '2026-1-1', 'x'];
      expect(sqlMap<string, boolean>(dates, d => `public.schola_is_iso_date(${t(d)})`)).toEqual(dates.map(isISODate));
      const valid = dates.filter(isISODate);
      expect(sqlMap<string, string>(valid, d => `public.schola_short_date(${t(d)})`)).toEqual(valid.map(formatShortDate));
    });
  });
}
