/** The council's rules as pure functions: bookings, funds and budget, announcements, website, rooms, accounts. */
import { describe, expect, it } from 'vitest';
import { approvalState } from '../../src/core/access';
import { announcements, shortText, spokenDate, spokenTime } from '../../src/core/announcements';
import type { SignedInUser } from '../../src/core/auth';
import {
  followUps, mayEditBooking, missingForCatalog, missingForReserving, offeringFromBooking, presenterFromBooking, sortBookings, usesOfDate,
} from '../../src/core/bookings';
import { ConflictError } from '../../src/core/errors';
import {
  MOVED_WITHIN_BOOKS, NO_ACCOUNT, budgetRows, councilReport, donationsToThank, financeRules, fiscalYearLabel, fiscalYearOf, fiscalYearRange,
  fundOfExpense, fundOfPayment,
} from '../../src/core/finance';
import { moveItem, nextOrder, putItem, removeItem } from '../../src/core/lists';
import type { Booking, Expense, FinanceRules, Offering, Payment, SessionLog, Settings, SitePage, Venue, Video } from '../../src/core/model';
import { ROLES, ROLE_INFO, accountChangeProblem, can, permissionsFor, type Role } from '../../src/core/roles';
import { describeSetup, roomUses } from '../../src/core/rooms';
import { groupPositions, meetingsOn, pageProblems, safeWebAddress, slugFor, toPublicSite } from '../../src/core/site';
import { defaultSettings } from '../../src/core/defaults';
import { offering } from '../helpers/factories';

const base = (id: string) => ({ id, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', version: 1 });
const TODAY = '2026-12-25';

const booking = (over: Partial<Booking> = {}): Booking => ({
  ...base('b1'), termId: null, title: 'Lighthouses', kind: 'lecture', category: 'History', date: '2027-02-10', start: '14:00', end: '15:30', venueId: 'v1',
  presenterId: null, presenterName: 'Walter Finch', presenterEmail: 'walter@example.org', abstract: 'Who kept the lights.', bio: 'Photographer.', honorariumCents: 5000,
  honorariumAuthorizedOn: '2026-12-01', honorariumAuthorizedBy: 'Chair', hostId: null, bookedByUserId: 'u1', bookedByName: 'Member', status: 'tentative',
  decidedOn: null, offeringId: null, ...over,
});
const off = (id: string, over: Partial<Offering> = {}): Offering => ({ ...base(id), ...offering(), ...over }) as Offering;
const user = (...roles: Role[]): SignedInUser => ({ userId: 'u1', email: 'u1@example.org', displayName: 'U', roles, presenterId: null });

describe('bookings', () => {
  it('names what is missing before a date is reserved and before the catalog', () => {
    expect(missingForReserving(booking())).toEqual([]);
    expect(missingForReserving(booking({ presenterEmail: '', presenterName: ' ', date: null }))).toEqual(['the presenter’s name', 'the presenter’s email or phone', 'the date']);
    expect(missingForCatalog(booking())).toEqual([]);
    expect(missingForCatalog(booking({ honorariumAuthorizedOn: null, abstract: '' }))).toEqual(['the description for the catalog', 'the authorization of the presenter’s pay']);
    expect(missingForCatalog(booking({ honorariumAuthorizedOn: null, honorariumCents: 0 }))).toEqual([]);
  });

  it('lets members change their own bookings until they are accepted, and the program chair any', () => {
    expect(mayEditBooking(user('curriculum'), booking())).toBe(true);
    expect(mayEditBooking(user('curriculum'), booking({ bookedByUserId: 'u2' }))).toBe(false);
    expect(mayEditBooking(user('program-chair'), booking({ bookedByUserId: 'u2' }))).toBe(true);
    expect(mayEditBooking(user('program-chair'), booking({ status: 'accepted' }))).toBe(false);
    expect(mayEditBooking(user('information-manager'), booking())).toBe(false);
    expect(mayEditBooking(null, booking())).toBe(false);
  });

  it('takes the authorization back when the pay changes, and the reservation when a member moves the date', () => {
    const b = booking();
    expect(followUps(b, b, false)).toEqual({});
    expect(followUps(b, { ...b, honorariumCents: 9000 }, true)).toEqual({ honorariumAuthorizedOn: null, honorariumAuthorizedBy: undefined });
    expect(followUps(b, { ...b, date: '2027-02-11' }, false)).toEqual({ status: 'proposed' });
    expect(followUps(b, { ...b, date: '2027-02-11' }, true)).toEqual({});
  });

  it('shows what is already on a day, each accepted booking once', () => {
    const o = off('o1', { title: 'Accepted one', status: 'draft', schedule: { kind: 'single', date: '2027-02-10', start: '10:00', end: null } });
    const other = off('o2', { title: 'Course', schedule: { kind: 'single', date: '2027-02-10', start: '09:00', end: null } });
    const list = usesOfDate('2027-02-10', [
      booking({ id: 'a', offeringId: 'o1', status: 'accepted', start: '10:00', title: 'Accepted one' }), booking({ id: 'x', status: 'declined' }), booking({ id: 'me' }),
    ], [o, other, off('o3', { status: 'cancelled', schedule: { kind: 'single', date: '2027-02-10', start: null, end: null } })], 'me');
    expect(list.map(u => u.label)).toEqual(['Course', 'Accepted one (Walter Finch)']);
  });

  it('puts bookings without a date first and becomes a draft offering without a number', () => {
    expect(sortBookings([booking({ id: 'a' }), booking({ id: 'b', date: null })]).map(b => b.id)).toEqual(['b', 'a']);
    expect(offeringFromBooking(booking(), 'p1', [])).toMatchObject({
      number: '', title: 'Lighthouses', status: 'draft', presenterIds: ['p1'], presenterFeeCents: 5000, feeCents: 0, venueId: 'v1',
      schedule: { kind: 'single', date: '2027-02-10', start: '14:00', end: '15:30' },
    });
    expect(presenterFromBooking(booking())).toMatchObject({ name: 'Walter Finch', email: 'walter@example.org', defaultFeeCents: 5000 });
  });
});

const RULES: FinanceRules = {
  ...financeRules(null), fiscalYearStartMonth: 1, donationFund: 'awards', thankFromCents: 2500,
  funds: [{ key: 'program', label: 'Program', openingCents: 100000, openingOn: '2026-01-01' }, { key: 'awards', label: 'Awards' }, { key: 'endowment', label: 'Endowment', account: 'Endowment account' }],
  accountByMethod: { card: 'Operations account', check: 'Checking account' },
  budget: [{ id: 'l1', year: 2026, fund: 'program', direction: 'income', kind: 'registration', amountCents: 50000 }, { id: 'l2', year: 2026, fund: 'program', direction: 'expense', kind: 'printing', amountCents: 10000 }],
  transfers: [{ id: 't1', on: '2026-06-01', from: 'program', to: 'awards', amountCents: 3000 }],
};
const pay = (id: string, over: Partial<Payment>): Payment => ({
  ...base(id), registrationId: null, personId: 'p', offeringId: null, termId: null, kind: 'registration', method: 'check', amountCents: 8500,
  receivedOn: '2026-03-01', batchId: null, recordedByUserId: null, ...over,
}) as Payment;
const cost = (id: string, over: Partial<Expense>): Expense => ({
  ...base(id), kind: 'printing', payee: 'Printer', amountCents: 2000, offeringId: null, termId: null, presenterId: null, paidOn: '2026-04-01', method: 'check', ...over,
}) as unknown as Expense;

describe('funds, budget and the treasurer’s report', () => {
  it('knows the fiscal year', () => {
    expect(fiscalYearOf('2026-06-30', 7)).toBe(2025);
    expect(fiscalYearOf('2026-07-01', 7)).toBe(2026);
    expect(fiscalYearRange(2026, 7)).toEqual({ from: '2026-07-01', to: '2027-06-30' });
    expect(fiscalYearRange(2027, 3)).toEqual({ from: '2027-03-01', to: '2028-02-29' });
    expect([fiscalYearLabel(2026, 1), fiscalYearLabel(2026, 7), fiscalYearLabel(2099, 7)]).toEqual(['2026', '2026–27', '2099–00']);
  });

  it('puts money in its fund: its own, the donation fund, or the first', () => {
    expect(fundOfPayment(pay('1', {}), RULES)).toBe('program');
    expect(fundOfPayment(pay('1', { kind: 'donation' }), RULES)).toBe('awards');
    expect(fundOfPayment(pay('1', { kind: 'donation', fund: 'endowment' }), RULES)).toBe('endowment');
    expect(fundOfPayment(pay('1', { fund: 'gone' }), RULES)).toBe('program');
    expect(fundOfExpense(cost('1', { fund: 'awards' }), RULES)).toBe('awards');
    expect(financeRules({ finance: { ...RULES, funds: [] } }).funds).toHaveLength(1);
  });

  it('adds up each fund, its balance, the accounts and the unpaid bills', () => {
    const r = councilReport({
      rules: RULES, from: '2026-03-01', to: '2026-12-31',
      payments: [
        pay('jan', { receivedOn: '2026-01-15', amountCents: 1000 }), pay('a', {}), pay('refund', { amountCents: -500, method: 'card' }),
        pay('gift', { kind: 'donation', amountCents: 5000, fund: 'endowment', method: 'cash' }), pay('cash', { method: 'cash', amountCents: 700 }),
      ],
      expenses: [cost('x', {}), cost('late', { paidOn: '2027-01-02', amountCents: 900 }), cost('open', { paidOn: null, amountCents: 100, voucherDate: '2026-12-01' })],
    });
    const [program, awards, endowment] = r.funds;
    expect(program).toMatchObject({ incomeCents: 8700, expenseCents: 2000, transfersCents: -3000, netCents: 3700, balanceCents: 100000 + 1000 + 8700 - 2000 - 3000 });
    expect(awards).toMatchObject({ incomeCents: 0, transfersCents: 3000, balanceCents: null });
    expect(endowment).toMatchObject({ incomeCents: 5000, balanceCents: null });
    expect(r.incomeCents).toBe(13700);
    expect(r.unpaid.map(e => e.id)).toEqual(['late', 'open']);
    expect(r.unpaidCents).toBe(1000);
    expect(r.accounts).toEqual([
      { account: 'Checking account', cents: 8500, count: 1 }, { account: 'Endowment account', cents: 5000, count: 1 },
      { account: NO_ACCOUNT, cents: 700, count: 1 }, { account: 'Operations account', cents: -500, count: 1 },
    ]);
  });

  it('an overpayment given to the school moves between funds without new money', () => {
    const r = councilReport({
      rules: RULES, from: '2026-01-01', to: '2026-12-31', expenses: [],
      payments: [
        pay('paid', { amountCents: 10000 }), pay('out', { amountCents: -1500, method: 'other', reference: MOVED_WITHIN_BOOKS }),
        pay('in', { amountCents: 1500, kind: 'donation', method: 'other', reference: MOVED_WITHIN_BOOKS }),
      ],
    });
    expect(r.incomeCents).toBe(10000);
    expect(r.funds.map(f => f.incomeCents)).toEqual([8500, 1500, 0]);
    expect(r.accounts).toEqual([{ account: 'Checking account', cents: 10000, count: 1 }]);
  });

  it('compares the budget with what really happened so far', () => {
    const rows = budgetRows({ rules: RULES, year: 2026, to: '2026-03-31', payments: [pay('a', {}), pay('later', { receivedOn: '2026-05-01' })], expenses: [cost('x', {})] });
    expect(rows.map(r => [r.line.kind, r.actualCents, r.differenceCents])).toEqual([['registration', 8500, -41500], ['printing', 0, -10000]]);
    expect(budgetRows({ rules: RULES, year: 2025, payments: [], expenses: [] })).toEqual([]);
  });

  it('lists donations to thank for: large enough, not thanked, not taken back', () => {
    const d = (id: string, over: Partial<Payment> = {}) => pay(id, { kind: 'donation', amountCents: 2500, ...over });
    const list = [d('a'), d('new', { receivedOn: '2026-05-01' }), d('small', { amountCents: 2499 }), d('done', { thankedOn: '2026-04-01' }), d('wrong'), d('undo', { amountCents: -2500, reversesPaymentId: 'wrong' }), pay('no', {})];
    expect(donationsToThank(list, RULES).map(p => p.id)).toEqual(['new', 'a']);
    expect(donationsToThank(list, { ...RULES, thankFromCents: null })).toEqual([]);
  });
});

describe('announcements to read aloud', () => {
  it('says times and dates in words', () => {
    expect(['12:00', '00:00', '10:30', '16:00', '19:00', '12:15', null].map(spokenTime)).toEqual([
      'noon', 'midnight', '10:30 in the morning', '4 o’clock in the afternoon', '7 o’clock in the evening', '12:15 in the afternoon', '',
    ]);
    expect(spokenDate('2026-12-25', TODAY)).toBe('today, Friday, December 25');
    expect(spokenDate('2026-12-26', TODAY)).toBe('Saturday, December 26');
  });

  it('shortens at the end of a sentence', () => {
    expect(shortText('One. Two is longer. Three goes on and on.', 22)).toBe('One. Two is longer.');
    expect(shortText('# A   *bold* word')).toBe('A bold word');
    expect(shortText('no sentence ends anywhere here', 12)).toBe('no sentence…');
  });

  it('invites to each meeting in order, and says what is called off', () => {
    const o = off('o', { title: 'Harp', description: 'Bring a friend.', presenterIds: ['p1', 'p2'], venueId: 'v', doorPriceCents: 0, schedule: { kind: 'single', date: '2026-12-26', start: '19:00', end: null } });
    const input = {
      offerings: [o, off('early', { schedule: { kind: 'single', date: '2026-12-26', start: '09:00', end: null } })],
      presenters: [{ id: 'p1', name: 'Ada' }, { id: 'p2', name: 'Bo' }] as never, venues: [{ id: 'v', name: 'Hall', room: 'Room 2' }] as never,
      org: { name: 'Example School' } as never, from: TODAY, to: '2026-12-31', today: TODAY, startingFrom: '17:00', sessions: [] as SessionLog[],
    };
    expect(announcements(input).map(a => a.text)).toEqual([
      'Example School invites you to “Harp” with Ada and Bo, Saturday, December 26, at 7 o’clock in the evening, in Hall, Room 2. Bring a friend. Admission is free.',
    ]);
    expect(announcements({ ...input, startingFrom: null })).toHaveLength(2);
    const log = { ...base('s'), offeringId: 'o', date: '2026-12-26', held: false, walkInCount: 0, calledOffReason: 'Snow.' } as SessionLog;
    expect(announcements({ ...input, sessions: [log] })[0]).toMatchObject({
      calledOff: true, text: 'Please note: “Harp”, planned for Saturday, December 26, at 7 o’clock in the evening, has been called off (Snow).',
    });
  });
});

describe('the public website', () => {
  const page = (id: string, over: Partial<SitePage> = {}): SitePage => ({ id, slug: id, title: id, body: 'Text', inMenu: true, published: true, order: 1, ...over });

  it('makes and checks page addresses', () => {
    expect(slugFor('  How to Apply: Été 2027! ')).toBe('how-to-apply-ete-2027');
    expect(pageProblems(page('a'), [page('a')])).toEqual({});
    expect(pageProblems(page('b', { slug: 'a' }), [page('a')])).toEqual({ slug: 'Another page already has this address.' });
    expect(Object.keys(pageProblems(page('c', { slug: 'No Good', title: ' ', body: '' }), []))).toEqual(['title', 'body', 'slug']);
  });

  it('only ever links to web addresses', () => {
    expect(safeWebAddress('https://example.org/a')).toBe('https://example.org/a');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'example.org', '', undefined]) expect(safeWebAddress(bad)).toBeNull();
  });

  it('shows what is published and nothing private', () => {
    const settings = {
      ...base('settings'), ...defaultSettings(), sitePages: [page('b', { order: 2 }), page('a'), page('draft', { published: false })],
      positions: [{ id: 'x', title: 'President', group: 'Officers', duties: 'Leads', holder: '', published: true, order: 1 }, { id: 'y', title: 'Hidden', group: '', duties: '', published: false, order: 2 }],
      awardsProgram: { name: 'Awards', qualifications: '', amountCents: null, published: false } as never, finance: RULES,
    } as Settings;
    const session = (id: string, offeringId: string, date: string, over: Partial<SessionLog> = {}): SessionLog => (
      { ...base(id), offeringId, date, held: false, walkInCount: 0, recordedByUserId: null, notes: 'internal', ...over });
    const site = toPublicSite({
      settings, terms: [{ id: 't', name: 'Fall 2026' }] as never, today: TODAY,
      venues: [{ ...base('v'), name: 'Hall', room: '2', street: '1 Example Way', city: 'Springfield', active: true, notes: 'key under mat' },
        { ...base('w'), name: 'No address', active: true }, { ...base('z'), name: 'Closed', street: 'x', active: false }] as unknown as Venue[],
      videos: [{ ...base('m'), title: 'Shown', url: 'https://example.org', recordedOn: '2026-01-01', termId: 't', offeringId: null, permissionOnFile: true, published: true },
        { ...base('n'), title: 'Hidden', url: 'https://example.org', recordedOn: null, termId: null, offeringId: null, permissionOnFile: false, published: false }] as unknown as Video[],
      offerings: [off('o', { schedule: { kind: 'single', date: '2026-12-26', start: '19:00', end: null } }), off('d', { status: 'draft' })],
      sessions: [session('1', 'o', '2026-12-26', { calledOffReason: 'Snow' }), session('2', 'o', '2026-12-01'), session('3', 'd', '2026-12-26'), session('4', 'o', '2026-12-27', { held: true })],
    });
    expect(site.pages.map(p => p.slug)).toEqual(['a', 'b']);
    expect(site.positions).toEqual([{ title: 'President', group: 'Officers', duties: 'Leads' }]);
    expect(site.venues).toEqual([{ name: 'Hall, 2', address: '1 Example Way, Springfield' }]);
    expect(site.videos).toEqual([{ id: 'm', title: 'Shown', url: 'https://example.org', recordedOn: '2026-01-01', termName: 'Fall 2026' }]);
    expect(site.calledOff).toEqual([{ offeringId: 'o', number: '101', title: 'Painting for Beginners', date: '2026-12-26', start: '19:00', reason: 'Snow' }]);
    expect(site.awards).toBeNull();
    expect(JSON.stringify(site)).not.toMatch(/internal|under mat|Hidden|openingCents/);
  });

  it('groups positions and finds the meetings of a day', () => {
    expect(groupPositions([{ group: 'B' }, { group: ' ' }, { group: 'B' }]).map(g => [g.group, g.positions.length])).toEqual([['B', 2], ['Officers', 1]]);
    expect(meetingsOn([off('a'), off('b', { status: 'draft' })], '2026-09-15').map(o => o.id)).toEqual(['a']);
    expect(meetingsOn([off('a')], '2026-09-16')).toEqual([]);
  });
});

describe('lists, rooms and accounts', () => {
  it('changes one entry of a list, and refuses when that entry changed meanwhile', () => {
    const [a, b] = [{ id: 'a', n: 1 }, { id: 'b', n: 1 }];
    expect(putItem([a, b], { id: 'a', n: 2 }, a)).toEqual([{ id: 'a', n: 2 }, b]);
    expect(putItem([a], b, null)).toEqual([a, b]);
    expect(() => putItem([{ id: 'a', n: 5 }], { id: 'a', n: 2 }, a)).toThrow(ConflictError);
    expect(() => putItem([b], { id: 'a', n: 2 }, a)).toThrow(ConflictError);
    expect(removeItem([a, b], 'a')).toEqual([b]);
    const list = [{ id: 'x', order: 1 }, { id: 'y', order: 5 }];
    expect(moveItem(list, 'y', -1)).toEqual([{ id: 'y', order: 1 }, { id: 'x', order: 2 }]);
    expect(moveItem(list, 'x', -1).map(i => i.id)).toEqual(['x', 'y']);
    expect(nextOrder(list)).toBe(6);
  });

  it('lists every meeting’s room with its setup', () => {
    const o = off('o', { venueId: 'v', schedule: { kind: 'single', date: TODAY, start: '10:00', end: '11:00' }, setup: { layout: 'rows', chairs: 40, tables: null, equipment: ['Microphone'], readyBy: null, status: 'asked' } });
    const [use] = roomUses([o], [{ id: 'v', name: 'Hall', room: '2' }] as never, [{ offeringId: 'o', date: TODAY, held: false }], TODAY, TODAY);
    expect(use).toMatchObject({ venueName: 'Hall, 2', start: '10:00', calledOff: true });
    expect(describeSetup(use.setup)).toBe('Rows of chairs; 40 chairs; Microphone');
    expect(roomUses([off('p', { schedule: { kind: 'single', date: TODAY, start: null, end: null } })], [], [], TODAY, TODAY)[0].venueName).toBe('No room chosen');
  });

  it('an approval holds only for the roles that were approved', () => {
    const accessApproval = { on: TODAY, by: 'President', roles: ['treasurer', 'registrar'] as Role[] };
    expect(approvalState({ roles: ['registrar'] })).toBe('none');
    expect(approvalState({ roles: ['registrar', 'treasurer'], accessApproval })).toBe('approved');
    expect(approvalState({ roles: ['registrar'], accessApproval })).toBe('changed');
  });

  it('nobody but an administrator can make or change administrators, or raise themselves', () => {
    const info = { userId: 'me', roles: ['information-manager'] as Role[] };
    expect(accountChangeProblem({ userId: 'me', roles: ['admin'] }, { id: 'x', roles: ['admin'] }, ['admin'])).toBeNull();
    expect(accountChangeProblem(info, { id: 'x', roles: ['registrar'] }, ['treasurer'])).toBeNull();
    expect(accountChangeProblem(info, { id: 'x', roles: ['admin'] }, null)).toMatch(/Only an administrator/);
    expect(accountChangeProblem(info, { id: 'x', roles: ['registrar'] }, ['registrar', 'admin'])).toMatch(/Only an administrator/);
    expect(accountChangeProblem(info, null, ['admin'])).toMatch(/Only an administrator/);
    expect(accountChangeProblem(info, { id: 'me', roles: info.roles }, ['treasurer'])).toMatch(/your own roles/);
    expect(accountChangeProblem(info, { id: 'me', roles: info.roles }, null)).toBeNull();
  });

  it('keeps duties apart: who decides is not who asks', () => {
    // The database relies on this: only administrators hold storage.manage.
    expect(ROLES.filter(r => ROLE_INFO[r].permissions.includes('storage.manage'))).toEqual(['admin']);
    expect(ROLES.filter(r => permissionsFor([r]).has('users.approve'))).toEqual(['admin', 'president']);
    for (const [role, never] of [
      ['information-manager', ['users.approve', 'payments.view', 'people.viewContact', 'finance.setup', 'storage.manage', 'awards.view']],
      ['curriculum', ['bookings.decide', 'offerings.edit']], ['publicity', ['posters.approve']], ['president', ['users.manage', 'payments.record']],
      ['secretary', ['awards.view', 'people.view']], ['treasurer', ['site.edit', 'records.edit']], ['awards', ['people.view', 'payments.view']],
    ] as const) for (const p of never) expect(can([role], p), `${role} ${p}`).toBe(false);
  });
});
