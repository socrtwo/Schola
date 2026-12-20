import { describe, expect, it } from 'vitest';
import type { Enrollment, Offering, Person, Settings, Term } from '../../src/core/model';
import {
  findSamePerson, nextWaitlistPosition, planRegistration, priceFor, spotsLeft, validateRegistrationInput,
  waitlistOrder, type PlanContext, type RegistrationInput,
} from '../../src/core/registration';
import { offering as offeringFactory, person as personFactory, term as termFactory } from '../helpers/factories';
import { settingsWith, TODAY } from './helpers';

let seq = 0;
const rec = (id?: string) => ({ id: id ?? `id-${++seq}`, createdAt: `2026-01-01T00:00:${String(seq % 60).padStart(2, '0')}.000Z`, updatedAt: '', version: 1 });
const mkTerm = (over: Partial<Term> = {}): Term => ({ ...rec('term-1'), ...termFactory(), ...over } as Term);
const mkOffering = (over: Partial<Offering> = {}): Offering => ({ ...rec(), ...offeringFactory({ termId: 'term-1' }), ...over } as Offering);
const mkPerson = (over: Partial<Person> = {}): Person => ({ ...rec(), ...personFactory(), ...over } as Person);
const mkEnrollment = (over: Partial<Enrollment>): Enrollment => ({
  ...rec(), registrationId: null, personId: 'someone', offeringId: 'o', priceCents: 0, status: 'enrolled', waitlistPosition: null, custom: {}, ...over,
} as Enrollment);

function ctx(over: Partial<PlanContext> = {}): PlanContext {
  return {
    settings: settingsWith(), terms: [mkTerm()], offerings: [], people: [], enrollments: [], today: TODAY, ...over,
  };
}

const input = (over: Partial<RegistrationInput> = {}): RegistrationInput => ({
  firstName: 'Pat', lastName: 'Sample', email: 'pat@example.org', phone: '555-0101', offeringIds: [], acceptWaitlist: true, ...over,
});

describe('person (rule 2)', () => {
  const pat = mkPerson({ id: 'pat', firstName: 'Pat', lastName: 'Sample', email: 'pat@example.org', phone: '555-0101' });

  it('same name and same email is the existing person', () => {
    const plan = planRegistration(input({ phone: '' }), ctx({ people: [pat] }));
    expect(plan.person).toMatchObject({ kind: 'existing', how: 'same-person' });
    expect(plan.person.kind === 'existing' && plan.person.person.id).toBe('pat');
  });

  it('same name and same phone (typed differently) is the existing person', () => {
    const plan = planRegistration(input({ email: '', phone: '(555) 010-1' }), ctx({ people: [{ ...pat, phone: '5550101' }] }));
    expect(plan.person.kind).toBe('existing');
  });

  it('same name with a different email and phone is a new person', () => {
    const plan = planRegistration(input({ email: 'other@example.org', phone: '555-0199' }), ctx({ people: [pat] }));
    expect(plan.person.kind).toBe('new');
  });

  it('same name with no contact details at all is a new person', () => {
    expect(findSamePerson({ firstName: 'Pat', lastName: 'Sample' }, [pat])).toBeNull();
  });

  it('same email with a different name is a new person', () => {
    const plan = planRegistration(input({ firstName: 'Chris' }), ctx({ people: [pat] }));
    expect(plan.person.kind).toBe('new');
  });

  it('ignores merged records and picks the oldest of several matches', () => {
    const merged = { ...pat, id: 'merged', mergedIntoId: 'pat', createdAt: '2025-01-01T00:00:00.000Z' };
    const newer = { ...pat, id: 'newer', createdAt: '2026-06-01T00:00:00.000Z' };
    const older = { ...pat, id: 'older', createdAt: '2026-02-01T00:00:00.000Z' };
    expect(findSamePerson(pat, [newer, merged, older])?.id).toBe('older');
  });

  it('staff can pick a person, or say it is someone new even when contact details match', () => {
    const chosen = planRegistration(input({ person: { kind: 'existing', personId: 'pat' }, email: '' }), ctx({ people: [pat] }));
    expect(chosen.person).toMatchObject({ kind: 'existing', how: 'chosen' });
    const fresh = planRegistration(input({ person: { kind: 'new' } }), ctx({ people: [pat] }));
    expect(fresh.person.kind).toBe('new');
    expect(() => planRegistration(input({ person: { kind: 'existing', personId: 'gone' } }), ctx({ people: [pat] }))).toThrow(/no longer on file/);
  });
});

describe('price (rule 3)', () => {
  const o = mkOffering({ id: 'o1', feeCents: 8500, memberFeeCents: 7000 });
  it('member price when the person is a member and a member price is set', () => {
    expect(priceFor(o, true)).toBe(7000);
    expect(priceFor(o, false)).toBe(8500);
    expect(priceFor({ ...o, memberFeeCents: null }, true)).toBe(8500);
  });
  it('a member on file pays the member price; so does someone who says they are a member', () => {
    const member = mkPerson({ id: 'm', memberStatus: 'member' });
    const onFile = planRegistration(input({ offeringIds: ['o1'] }), ctx({ offerings: [o], people: [member] }));
    expect(onFile.decisions[0]).toMatchObject({ result: 'enrolled', priceCents: 7000 });
    const honorary = planRegistration(input({ offeringIds: ['o1'] }), ctx({ offerings: [o], people: [{ ...member, memberStatus: 'honorary' }] }));
    expect(honorary.decisions[0]).toMatchObject({ priceCents: 7000 });
    const claims = planRegistration(input({ offeringIds: ['o1'], isMember: true }), ctx({ offerings: [o] }));
    expect(claims.decisions[0]).toMatchObject({ priceCents: 7000 });
    const not = planRegistration(input({ offeringIds: ['o1'] }), ctx({ offerings: [o] }));
    expect(not.decisions[0]).toMatchObject({ priceCents: 8500 });
    expect(not.totalCents).toBe(8500);
  });
});

describe('capacity and waitlist (rule 4)', () => {
  const o = mkOffering({ id: 'o1', capacity: 2 });
  const others = (n: number, status: Enrollment['status'] = 'enrolled') =>
    Array.from({ length: n }, (_, i) => mkEnrollment({ offeringId: 'o1', personId: `p${i}`, status }));

  it('the last seat is given; then the offering is full', () => {
    const lastSeat = planRegistration(input({ offeringIds: ['o1'] }), ctx({ offerings: [o], enrollments: others(1) }));
    expect(lastSeat.decisions[0].result).toBe('enrolled');
    const full = planRegistration(input({ offeringIds: ['o1'] }), ctx({ offerings: [o], enrollments: others(2) }));
    expect(full.decisions[0]).toMatchObject({ result: 'waitlisted', position: 1 });
    expect(full.totalCents).toBe(0);
  });

  it('counts only enrolled places: waitlisted and cancelled do not take seats', () => {
    const e = [...others(1), ...others(3, 'cancelled'), mkEnrollment({ offeringId: 'o1', status: 'waitlisted', waitlistPosition: 1 })];
    expect(spotsLeft(o, e)).toBe(1);
    expect(planRegistration(input({ offeringIds: ['o1'] }), ctx({ offerings: [o], enrollments: e })).decisions[0].result).toBe('enrolled');
  });

  it('no limit when capacity is null', () => {
    const open = { ...o, capacity: null };
    expect(spotsLeft(open, others(500))).toBeNull();
    expect(planRegistration(input({ offeringIds: ['o1'] }), ctx({ offerings: [open], enrollments: others(500) })).decisions[0].result).toBe('enrolled');
  });

  it('waitlist positions continue after the highest one in use', () => {
    const e = [...others(2), mkEnrollment({ offeringId: 'o1', status: 'waitlisted', waitlistPosition: 1 }), mkEnrollment({ offeringId: 'o1', status: 'waitlisted', waitlistPosition: 3 }),
      mkEnrollment({ offeringId: 'o1', status: 'cancelled', waitlistPosition: 9 })];
    expect(nextWaitlistPosition('o1', e)).toBe(4);
    expect(planRegistration(input({ offeringIds: ['o1'] }), ctx({ offerings: [o], enrollments: e })).decisions[0]).toMatchObject({ result: 'waitlisted', position: 4 });
  });

  it('waitlist order is by position, then by when they joined', () => {
    const a = mkEnrollment({ id: 'a', offeringId: 'o1', status: 'waitlisted', waitlistPosition: 2, createdAt: '2026-01-01T00:00:00.000Z' });
    const b = mkEnrollment({ id: 'b', offeringId: 'o1', status: 'waitlisted', waitlistPosition: 1, createdAt: '2026-02-01T00:00:00.000Z' });
    const c = mkEnrollment({ id: 'c', offeringId: 'o1', status: 'waitlisted', waitlistPosition: 2, createdAt: '2025-12-01T00:00:00.000Z' });
    expect(waitlistOrder('o1', [a, b, c]).map(e => e.id)).toEqual(['b', 'c', 'a']);
  });

  it('refuses a full offering when the person did not agree to the waitlist', () => {
    const plan = planRegistration(input({ offeringIds: ['o1'], acceptWaitlist: false }), ctx({ offerings: [o], enrollments: others(2) }));
    expect(plan.decisions[0]).toMatchObject({ result: 'refused', code: 'full-waitlist-declined' });
    expect(plan.anyAccepted).toBe(false);
  });

  it('refuses a full offering when the school keeps no waitlists', () => {
    const plan = planRegistration(input({ offeringIds: ['o1'] }), ctx({ settings: settingsWith({ waitlistEnabled: false }), offerings: [o], enrollments: others(2) }));
    expect(plan.decisions[0]).toMatchObject({ result: 'refused', code: 'full', reason: 'This offering is full.' });
  });
});

describe('no double enrollment (rule 5)', () => {
  const pat = mkPerson({ id: 'pat' });
  const o = mkOffering({ id: 'o1' });
  it('refuses an offering the person already holds, enrolled or waitlisted', () => {
    const enrolled = planRegistration(input({ offeringIds: ['o1'] }), ctx({ offerings: [o], people: [pat], enrollments: [mkEnrollment({ offeringId: 'o1', personId: 'pat' })] }));
    expect(enrolled.decisions[0]).toMatchObject({ result: 'refused', code: 'already-enrolled' });
    const waiting = planRegistration(input({ offeringIds: ['o1'] }), ctx({ offerings: [o], people: [pat], enrollments: [mkEnrollment({ offeringId: 'o1', personId: 'pat', status: 'waitlisted', waitlistPosition: 1 })] }));
    expect(waiting.decisions[0]).toMatchObject({ result: 'refused', code: 'already-waitlisted' });
  });
  it('a cancelled enrollment does not stop registering again', () => {
    const plan = planRegistration(input({ offeringIds: ['o1'] }), ctx({ offerings: [o], people: [pat], enrollments: [mkEnrollment({ offeringId: 'o1', personId: 'pat', status: 'cancelled' })] }));
    expect(plan.decisions[0].result).toBe('enrolled');
  });
  it('someone else with the same name but other contact details is not blocked', () => {
    const plan = planRegistration(input({ offeringIds: ['o1'], email: 'second.pat@example.org', phone: '555-0177' }),
      ctx({ offerings: [o], people: [pat], enrollments: [mkEnrollment({ offeringId: 'o1', personId: 'pat' })] }));
    expect(plan.person.kind).toBe('new');
    expect(plan.decisions[0].result).toBe('enrolled');
  });
  it('the same offering listed twice is counted once', () => {
    const plan = planRegistration(input({ offeringIds: ['o1', 'o1'] }), ctx({ offerings: [o] }));
    expect(plan.decisions).toHaveLength(1);
    expect(plan.totalCents).toBe(8500);
  });
});

describe('window and late fee (rule 1)', () => {
  const lateSettings: Settings = settingsWith({ deadlineMode: 'term', allowLateRegistration: true, lateFeeCents: 1500 });
  const t = mkTerm({ registrationOpens: '2026-07-01', registrationCloses: '2026-08-01' });
  const a = mkOffering({ id: 'a', feeCents: 8500 });
  const b = mkOffering({ id: 'b', feeCents: 4000, capacity: null });

  it('not yet open', () => {
    const plan = planRegistration(input({ offeringIds: ['a'] }), ctx({ terms: [t], offerings: [a], today: '2026-06-30' }));
    expect(plan.decisions[0]).toMatchObject({ result: 'refused', code: 'not-yet-open', reason: 'Registration opens Jul 1, 2026.' });
  });

  it('closed when late registration is not allowed', () => {
    const s = settingsWith({ deadlineMode: 'term', allowLateRegistration: false });
    const plan = planRegistration(input({ offeringIds: ['a'] }), ctx({ settings: s, terms: [t], offerings: [a], today: '2026-08-02' }));
    expect(plan.decisions[0]).toMatchObject({ result: 'refused', code: 'closed', reason: 'Registration closed on Aug 1, 2026.' });
  });

  it('late: the late fee is added once per registration, not once per offering', () => {
    const plan = planRegistration(input({ offeringIds: ['a', 'b'] }), ctx({ settings: lateSettings, terms: [t], offerings: [a, b], today: '2026-08-02' }));
    expect(plan.decisions.map(d => d.result)).toEqual(['enrolled', 'enrolled']);
    expect(plan.lateFeeCents).toBe(1500);
    expect(plan.enrolledCents).toBe(12500);
    expect(plan.totalCents).toBe(14000);
  });

  it('on the closing day itself there is no late fee', () => {
    const plan = planRegistration(input({ offeringIds: ['a'] }), ctx({ settings: lateSettings, terms: [t], offerings: [a], today: '2026-08-01' }));
    expect(plan.lateFeeCents).toBe(0);
  });

  it('no late fee when the only late offering ends up on the waitlist', () => {
    const full = { ...a, capacity: 1 };
    const plan = planRegistration(input({ offeringIds: ['a'] }), ctx({
      settings: lateSettings, terms: [t], offerings: [full], today: '2026-08-02', enrollments: [mkEnrollment({ offeringId: 'a' })],
    }));
    expect(plan.decisions[0].result).toBe('waitlisted');
    expect(plan.lateFeeCents).toBe(0);
    expect(plan.totalCents).toBe(0);
  });

  it('ended, cancelled, draft and unknown offerings are refused with a plain reason', () => {
    const ended = mkOffering({ id: 'ended', schedule: { kind: 'single', date: '2026-08-01', start: null, end: null } });
    const cancelled = mkOffering({ id: 'cancelled', status: 'cancelled' });
    const draft = mkOffering({ id: 'draft', status: 'draft' });
    const plan = planRegistration(input({ offeringIds: ['ended', 'cancelled', 'draft', 'missing'] }), ctx({ offerings: [ended, cancelled, draft] }));
    expect(plan.decisions).toEqual([
      { offeringId: 'ended', result: 'refused', code: 'ended', reason: 'This offering has already taken place.' },
      { offeringId: 'cancelled', result: 'refused', code: 'not-offered', reason: 'This offering has been cancelled.' },
      { offeringId: 'draft', result: 'refused', code: 'not-offered', reason: 'This offering is not open for registration.' },
      { offeringId: 'missing', result: 'refused', code: 'not-found', reason: 'This offering is no longer available.' },
    ]);
    expect(plan.anyAccepted).toBe(false);
  });
});

describe('term of the registration', () => {
  it('is the term of the offerings, or the current term when they span several', () => {
    const s = settingsWith({}, { currentTermId: 't2' });
    const a = mkOffering({ id: 'a', termId: 't1' });
    const b = mkOffering({ id: 'b', termId: 't2' });
    expect(planRegistration(input({ offeringIds: ['a'] }), ctx({ settings: s, offerings: [a, b] })).termId).toBe('t1');
    expect(planRegistration(input({ offeringIds: ['a', 'b'] }), ctx({ settings: s, offerings: [a, b] })).termId).toBe('t2');
  });
});

describe('validation', () => {
  const s = settingsWith({ requireAddress: true, requireBirthDate: true }, {
    customFields: [
      { key: 'tshirt', label: 'T-shirt size', entity: 'person', type: 'choice', options: ['S', 'M', 'L'], required: true, onRegistrationForm: true, order: 1 },
      { key: 'internal', label: 'Internal', entity: 'person', type: 'text', required: true, order: 2 },
    ],
  });
  it('the public must give names, a way to reach them and what the school requires', () => {
    const errors = validateRegistrationInput({ firstName: ' ', lastName: '', offeringIds: [], acceptWaitlist: false }, s, { staff: false, today: TODAY });
    expect(Object.keys(errors).sort()).toEqual(['birthDate', 'city', 'contact', 'custom.tshirt', 'firstName', 'lastName', 'offeringIds', 'state', 'street', 'zip'].sort());
  });
  it('checks the email, phone, ZIP and birth date that were typed', () => {
    const errors = validateRegistrationInput({
      firstName: 'Pat', lastName: 'Sample', email: 'pat@', phone: '12', zip: '123', birthDate: '2030-01-01', offeringIds: ['x'], acceptWaitlist: false,
    }, settingsWith(), { staff: false, today: TODAY });
    expect(Object.keys(errors).sort()).toEqual(['birthDate', 'email', 'phone', 'zip']);
    expect(validateRegistrationInput({ firstName: 'Pat', lastName: 'Sample', birthDate: '1950-02-30', email: 'pat@example.org', offeringIds: ['x'], acceptWaitlist: false }, settingsWith(), { staff: false, today: TODAY }).birthDate)
      .toMatch(/does not exist/);
  });
  it('staff entering a paper form are not held to the public requirements', () => {
    const errors = validateRegistrationInput({ firstName: 'Pat', lastName: 'Sample', offeringIds: ['x'], acceptWaitlist: false }, s, { staff: true, today: TODAY });
    expect(errors).toEqual({});
  });
});
