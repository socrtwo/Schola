import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../../src/core/defaults';
import {
  canTick, checkedPerson, DEFAULT_DIRECTORY, findPeople, findProblems, maskEmail, maskPhone, maskUnit, nextStudentNumbers, passBlockedBy,
  passFee, passRows, passTitle, registrationList, studentNumberTaken, toPublicDirectory, validateDirectory,
} from '../../src/core/directory';
import { MemoryStore } from '../../src/core/memoryStore';
import type { DirectoryRules, Person } from '../../src/core/model';
import type { PublicOffering } from '../../src/core/publicRegistration';
import { createLocalPublicApi } from '../../src/core/registration';
import { homeContent, toPublicSite } from '../../src/core/site';
import { offering, person } from '../helpers/factories';
import { fillSeats, seedSchool, settingsWith, TODAY } from './helpers';

const rec = (id: string, over: Partial<Person> = {}): Person => ({ createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '', version: 1, id, ...person(over) } as Person);
const RULES: DirectoryRules = {
  ...DEFAULT_DIRECTORY, enabled: true, buildings: ['Birch Hall'], studentNumberPattern: 'S{n:000}',
  passes: [
    { id: 'all', number: '001', title: 'All evening events', kinds: ['lecture', 'performance'] },
    { id: 'perf', number: '002', title: 'All performances', kinds: ['performance'] },
    { id: 'lect', number: '003', title: 'All lectures', kinds: ['lecture'] },
  ],
};
const KINDS = defaultSettings('2026-01-01T00:00:00.000Z').offeringKinds;

describe('finding yourself in the list', () => {
  const people = [
    rec('1', { firstName: 'Ann', lastName: 'Lee', email: 'ann@example.org', phone: '(555) 555-0142', cellPhone: '555-555-0177', building: 'Birch Hall', unit: '111', studentNumber: 'S001' }),
    rec('2', { firstName: 'Bo', lastName: 'Lee', building: 'birch hall ', unit: '111' }),
    rec('3', { firstName: 'Ann', lastName: 'Leeds', building: 'Birch Hall', unit: '112' }),
    rec('4', { firstName: 'Ann', lastName: 'Lee', building: 'Oak House', unit: '7', mergedIntoId: '1' }),
  ];

  it('needs a whole name, or a building and a unit', () => {
    expect(findProblems({}).query).toMatch(/first and last name, or choose your building/);
    expect(findProblems({ firstName: 'Ann' })).toEqual({ lastName: 'Enter the last name too.' });
    expect(findProblems({ building: 'Birch Hall' })).toEqual({ unit: 'Enter the unit too.' });
    expect(findProblems({ firstName: 'Ann', lastName: 'Lee' })).toEqual({});
  });

  it('matches the whole name or the whole unit, never a part of it, and leaves merged records out', () => {
    expect(findPeople({ firstName: ' ann', lastName: 'LEE' }, people, RULES).map(p => p.personId)).toEqual(['1']);
    expect(findPeople({ firstName: 'An', lastName: 'Lee' }, people, RULES)).toEqual([]);
    expect(findPeople({ building: 'Birch Hall', unit: '111' }, people, RULES).map(p => p.personId)).toEqual(['1', '2']);
    expect(findPeople({ building: 'Birch Hall', unit: '11' }, people, RULES)).toEqual([]);
  });

  it('never finds or registers somebody who asked to be left out', () => {
    const out = { ...people[0], unlisted: true };
    expect(findPeople({ firstName: 'Ann', lastName: 'Lee' }, [out], RULES)).toEqual([]);
    expect(findPeople({ building: 'Birch Hall', unit: '111' }, [out], RULES)).toEqual([]);
    expect(() => checkedPerson({ directory: RULES }, out, undefined)).toThrow(/no longer in the list/);
  });

  it('hides most of the contact details, and the unit unless it was searched for', () => {
    const byName = findPeople({ firstName: 'Ann', lastName: 'Lee' }, people, RULES)[0];
    expect(byName).toEqual({ personId: '1', name: 'Ann Lee', studentNumber: 'S001', email: 'a•••@e•••.org', phone: '•••-•••-••42', cellPhone: '•••-•••-••77', building: 'Birch Hall', unit: '••1' });
    expect(findPeople({ building: 'Birch Hall', unit: '111' }, people, RULES)[0].unit).toBe('111');
    // The last digits are the question then, so not even two of them are shown.
    expect(findPeople({ firstName: 'Ann', lastName: 'Lee' }, people, { phoneCheck: true })[0].phone).toBe('on file');
    expect(JSON.stringify(byName)).not.toMatch(/ann@|0142|0177|"111"/);
    expect([maskEmail(''), maskEmail('nonsense'), maskPhone('', false), maskUnit(''), maskUnit('A')]).toEqual([null, null, null, null, '•']);
  });

  it('asks for the last four digits of either phone when the school wants that', () => {
    const s = { directory: { ...RULES, phoneCheck: true } };
    expect(checkedPerson(s, people[0], '0177').id).toBe('1');
    expect(() => checkedPerson(s, people[0], '0143')).toThrow(/not the last four digits/);
    expect(() => checkedPerson(s, people[0], undefined)).toThrow(/not the last four digits/);
    expect(() => checkedPerson(s, people[1], '0000')).toThrow(/not the last four digits/);
    expect(() => checkedPerson({ directory: RULES }, people[3], undefined)).toThrow(/no longer in the list/);
    expect(() => checkedPerson({}, people[0], undefined)).toThrow(/turned off/);
  });
});

describe('the registration list', () => {
  const open = { status: 'open', canRegister: true, closesOn: null, lateFeeCents: 0, message: '' } as PublicOffering['window'];
  const o = (id: string, kind: string, feeCents: number, over: Partial<PublicOffering> = {}): PublicOffering => ({
    id, number: id, title: `Title ${id}`, kind, feeCents, memberFeeCents: null, spotsLeft: 5, waitlistAvailable: false, window: open, termId: null, termName: null,
    schedule: { kind: 'single', date: '2026-10-01', start: '19:00', end: null }, presenterNames: [], presenterBios: [], ...over,
  } as unknown as PublicOffering);
  const offerings = [
    o('110', 'performance', 1500), o('102', 'lecture', 1000), o('103', 'lecture', 1000, { spotsLeft: 0, waitlistAvailable: true }),
    o('104', 'lecture', 1000, { spotsLeft: 0 }), o('105', 'lecture', 1000, { window: { ...open, canRegister: false } }), o('106', 'lecture', 1000), o('201', 'course', 8000),
  ];
  const list = registrationList(offerings, KINDS, [{ offeringId: '106', number: '106', title: '', termId: null, schedule: offerings[0].schedule, status: 'enrolled', position: null }]);
  const [all, perf, lect] = RULES.passes;

  it('puts what meets once before what meets more than once, in number order, and says what can be ticked', () => {
    expect(list.events.map(r => [r.offering.id, r.state])).toEqual([['102', 'open'], ['103', 'waitlist'], ['104', 'full'], ['105', 'closed'], ['106', 'held'], ['110', 'open']]);
    expect(list.classes.map(r => r.offering.id)).toEqual(['201']);
    expect(list.events.filter(canTick).map(r => r.offering.id)).toEqual(['102', '103', '110']);
    expect(list.events.filter(r => r.highlight).map(r => r.offering.id)).toEqual(['110']);
  });

  it('a line for all of a kind ticks only what has a place and is not held yet, at the price of those together', () => {
    expect(passRows(all, list.events).map(r => r.offering.id)).toEqual(['102', '110']);
    expect([passFee(all, list.events, false), passFee(perf, list.events, false), passFee(lect, list.events, false)]).toEqual([2500, 1500, 1000]);
  });

  it('001 rules out 002 and 003 and the other way round; 002 and 003 go together', () => {
    expect(passBlockedBy(perf, RULES.passes, ['all'])?.id).toBe('all');
    expect(passBlockedBy(all, RULES.passes, ['lect'])?.id).toBe('lect');
    expect(passBlockedBy(perf, RULES.passes, ['lect'])).toBeNull();
    expect(passBlockedBy(all, RULES.passes, ['all'])).toBeNull();
  });
});

describe('the number in the title of a line that ticks several events', () => {
  it('follows the term, and only a short number in brackets at the end is one', () => {
    expect(passTitle({ title: 'All evening performances (7)' }, 6)).toBe('All evening performances (6)');
    for (const title of ['All evening lectures', 'All (7) evenings', 'All of the season (2027)']) expect(passTitle({ title }, 6)).toBe(title);
  });
});

describe('student IDs and the settings', () => {
  it('gives the next free numbers and never one that is in use', () => {
    const people = [{ studentNumber: 'S001' }, { studentNumber: 's003' }, {}];
    expect(nextStudentNumbers('S{n:000}', people, 3)).toEqual(['S002', 'S004', 'S005']);
    expect(nextStudentNumbers('', people, 3)).toEqual([]);
    expect(nextStudentNumbers('no number', people, 3)).toEqual([]);
    expect(studentNumberTaken('s001', [rec('1', { studentNumber: 'S001' })])?.id).toBe('1');
    expect(studentNumberTaken('S001', [rec('1', { studentNumber: 'S001' })], '1')).toBeNull();
    expect(studentNumberTaken(' ', [rec('1', { studentNumber: '' })])).toBeNull();
  });

  it('checks the lines, the buildings and the pattern', () => {
    expect(validateDirectory(RULES, KINDS)).toEqual({});
    const bad = validateDirectory({ ...RULES, personLabel: ' ', buildings: ['Oak', 'oak '], studentNumberPattern: 'S{term}{n}', passes: [RULES.passes[0], { id: 'x', number: '001', title: '', kinds: ['gone'] }] }, KINDS);
    expect(Object.keys(bad).sort()).toEqual(['buildings', 'passes.1.kinds', 'passes.1.number', 'passes.1.title', 'personLabel', 'studentNumberPattern']);
  });

  it('the public gets the rules only while they are on, without the pattern', () => {
    expect(toPublicDirectory({ directory: { ...RULES, enabled: false } })).toBeNull();
    expect(toPublicDirectory({})).toBeNull();
    expect(toPublicDirectory({ directory: RULES })).not.toHaveProperty('studentNumberPattern');
  });
});

describe('the public service on this device', () => {
  const school = async (over: Partial<DirectoryRules> = {}) => {
    const seeded = await seedSchool(new MemoryStore(), settingsWith({}, { directory: { ...RULES, ...over } }));
    return { ...seeded, api: createLocalPublicApi(seeded.store, { today: () => TODAY }) };
  };

  it('registers the person found, once for each offering, and never touches what is on file', async () => {
    const { store, api, pat, painting, history } = await school();
    const before = await store.collection('people').get(pat.id);
    const sent = { firstName: 'Mallory', lastName: 'Else', email: 'mallory@example.org', phone: '555-0199', isMember: true, personId: pat.id, offeringIds: [painting.id], acceptWaitlist: false };
    const first = await api.submit(sent);
    expect(first.totalCents).toBe(8500); // not the members' price somebody claimed
    const reg = (await store.collection('registrations').get(first.registrationId))!;
    expect(reg.personId).toBe(pat.id);
    expect(JSON.stringify(reg)).not.toMatch(/mallory/i);
    expect(await store.collection('people').get(pat.id)).toEqual(before);
    expect(await store.collection('people').count()).toBe(1);
    expect((await api.personPlaces(pat.id)).places).toMatchObject([{ offeringId: painting.id, number: '101', status: 'enrolled' }]);
    const second = await api.submit({ ...sent, offeringIds: [painting.id, history.id] });
    expect(second.outcomes.map(x => x.result).sort()).toEqual(['enrolled', 'refused']);
  });

  it('gives nothing away and saves nothing without the right digits', async () => {
    const { store, api, pat, painting } = await school({ phoneCheck: true });
    await expect(api.personPlaces(pat.id)).rejects.toThrow(/last four digits/);
    await expect(api.submit({ firstName: '', lastName: '', personId: pat.id, phoneCheck: '9999', offeringIds: [painting.id], acceptWaitlist: false })).rejects.toThrow(/last four digits/);
    expect(await store.collection('registrations').count()).toBe(0);
    expect((await api.personPlaces(pat.id, '0101')).places).toEqual([]);
  });

  it('is off unless the school turned it on', async () => {
    const { api, pat, painting } = await school({ enabled: false });
    expect((await api.schoolInfo()).directory).toBeNull();
    await expect(api.findPeople({ firstName: 'Pat', lastName: 'Sample' })).rejects.toThrow(/turned off/);
    await expect(api.submit({ firstName: 'Pat', lastName: 'Sample', personId: pat.id, offeringIds: [painting.id], acceptWaitlist: false })).rejects.toThrow(/turned off/);
  });

  it('a new person may give a building and unit', async () => {
    const { store, api, history } = await school();
    await api.submit({ firstName: 'New', lastName: 'Neighbor', email: 'new@example.org', building: 'Birch Hall', unit: '9', offeringIds: [history.id], acceptWaitlist: false });
    expect(await store.collection('people').list({ where: { lastName: 'Neighbor' } })).toMatchObject([{ building: 'Birch Hall', unit: '9' }]);
  });

  it('puts them on the waitlist when it is full and they agree', async () => {
    const { store, api, pat, painting } = await school();
    await fillSeats(store, painting.id, 2);
    const r = await api.submit({ firstName: '', lastName: '', personId: pat.id, offeringIds: [painting.id], acceptWaitlist: true });
    expect(r).toMatchObject({ totalCents: 0, outcomes: [{ result: 'waitlisted', position: 1 }] });
  });
});

describe('the first page of the website', () => {
  it('shows only what is published, in order, and the term only when asked to', () => {
    const base = settingsWith({}, { currentTermId: 't' });
    const site = (home: Parameters<typeof homeContent>[0]) => toPublicSite({
      settings: { ...base, ...home }, terms: [{ id: 't', name: 'Fall 2026' }], venues: [], videos: [], offerings: [offering()], sessions: [], today: TODAY,
    } as never).home;
    expect(site({})).toMatchObject({ news: [], links: [], picture: null, termName: null, donate: null });
    expect(site({ home: { ...homeContent(null), showTerm: true, footer: ' Small ', news: [
      { id: 'b', text: 'Second', published: true, order: 2 }, { id: 'a', text: 'First', published: true, order: 1 }, { id: 'c', text: 'Draft', published: false, order: 0 },
    ], donate: { published: true, label: 'Give', body: 'Thank you.' } } })).toMatchObject({
      news: ['First', 'Second'], termName: 'Fall 2026', footer: 'Small', donate: { label: 'Give', body: 'Thank you.', url: null },
    });
  });
});
