/** The council's screens, each through the browser's eyes: what a role sees, does, and what is saved. Fictional people only. */
import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppUser, Booking, NewRecord, Payment } from '../../src/core/model';
import { SETTINGS_ID } from '../../src/core/model';
import { addDays } from '../../src/core/schedule';
import type { DataStore } from '../../src/core/store';
import { localISODate } from '../../src/core/text';
import AccessApprovals from '../../src/pages/admin/AccessApprovals';
import Announcements from '../../src/pages/admin/Announcements';
import Awards from '../../src/pages/admin/Awards';
import Bookings from '../../src/pages/admin/Bookings';
import CallOff from '../../src/pages/admin/CallOff';
import Records from '../../src/pages/admin/Records';
import RoomSetups from '../../src/pages/admin/RoomSetups';
import ThankDonors from '../../src/pages/admin/ThankDonors';
import TreasurersReport from '../../src/pages/admin/TreasurersReport';
import Website from '../../src/pages/admin/Website';
import { PosterStatus } from '../../src/pages/admin/posters/PosterStatus';
import { useQuery } from '../../src/core/react';
import { offering, person, presenter } from '../helpers/factories';
import { renderWithSchool } from '../helpers/renderWithSchool';
import { GuardedStore } from '../helpers/standInOnline';

const today = localISODate();
const user = userEvent.setup();
const audits = async (s: DataStore) => (await s.collection('audit').list()).map(a => a.summary);
const single = (date: string, start: string | null = '10:00') => ({ kind: 'single' as const, date, start, end: null });
/** Buttons carry the record's name for screen readers; jsdom drops the space before that hidden part. */
const named = (name: string) => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s*')}$`);
const press = async (name: string | RegExp, at: HTMLElement = document.body) => (
  user.click(await within(at).findByRole('button', { name: typeof name === 'string' ? named(name) : name })));

const newBooking = (over: Partial<NewRecord<Booking>> = {}): NewRecord<Booking> => ({
  termId: null, title: 'Lighthouses', kind: 'lecture', category: 'History', date: addDays(today, 60), start: '14:00', end: null, venueId: null, presenterId: null,
  presenterName: 'Walter Finch', presenterEmail: 'walter@example.org', abstract: 'Who kept the lights.', bio: 'Photographer.', honorariumCents: 5000, honorariumAuthorizedOn: null,
  hostId: null, bookedByUserId: 'someone', bookedByName: 'Member', status: 'proposed', decidedOn: null, offeringId: null, ...over,
});

afterEach(cleanup);

describe('Booking grid', () => {
  it('a committee member proposes a booking and cannot decide', async () => {
    const { store } = await renderWithSchool(<Bookings />, { roles: ['curriculum'], seed: async s => { await s.collection('bookings').insert(newBooking({ title: 'Not mine' })); } });
    expect(await screen.findByText('Not mine')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Reserve|Authorize|Decline|Change|Accept)/ })).toBeNull();
    await press('Add a booking');
    await user.type(screen.getByLabelText(/^Presenter’s name/), 'Marta Lindqvist');
    await press('Add booking', screen.getByRole('dialog'));
    expect(await screen.findByText('Enter a title. A working title is fine.')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Title/), 'Bread');
    await press('Add booking', screen.getByRole('dialog'));
    await waitFor(async () => expect(await store.collection('bookings').count()).toBe(2));
    const made = (await store.collection('bookings').list()).find(b => b.title === 'Bread')!;
    expect(made).toMatchObject({ status: 'proposed', bookedByUserId: 'test-user', bookedByName: 'Test User', honorariumAuthorizedOn: null });
    expect(await screen.findByRole('button', { name: named('Withdraw Bread') })).toBeInTheDocument();
  });

  it('the program chair reserves, authorizes and accepts, which makes a draft offering', async () => {
    const { store } = await renderWithSchool(<Bookings />, { roles: ['program-chair'], seed: async s => { await s.collection('bookings').insert(newBooking()); } });
    await press('Reserve the date for Lighthouses');
    expect(await screen.findByText(/Still needed: the authorization/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Accept/ })).toBeNull();
    await press('Authorize pay for Lighthouses');
    await press('Accept Lighthouses');
    await press('Accept the booking');
    expect(await screen.findByRole('link', { name: 'Go to offerings' })).toBeInTheDocument();
    const [o] = await store.collection('offerings').list();
    const [p] = await store.collection('presenters').list();
    expect(o).toMatchObject({ title: 'Lighthouses', status: 'draft', presenterIds: [p.id], presenterFeeCents: 5000 });
    expect(p).toMatchObject({ name: 'Walter Finch', bio: 'Photographer.' });
    expect((await store.collection('bookings').list())[0]).toMatchObject({ status: 'accepted', offeringId: o.id, presenterId: p.id });
    expect(await audits(store)).toHaveLength(3);
  });

  it('asks whether a presenter with the same name is the same person', async () => {
    const { store } = await renderWithSchool(<Bookings />, {
      roles: ['program-chair'],
      seed: async s => {
        await s.collection('presenters').insert(presenter({ name: 'walter finch', email: 'other@example.org' }));
        await s.collection('bookings').insert(newBooking({ status: 'tentative', honorariumCents: 0 }));
      },
    });
    await press('Accept Lighthouses');
    await press('Accept the booking');
    expect(await screen.findByText('Choose who this presenter is.')).toBeInTheDocument();
    expect(await store.collection('offerings').count()).toBe(0);
    await user.selectOptions(screen.getByLabelText('Presenter'), 'new');
    await press('Accept the booking');
    await waitFor(async () => expect(await store.collection('presenters').count()).toBe(2));
  });
});

describe('Snow and emergencies', () => {
  const seed = async (s: DataStore) => {
    const a = await s.collection('offerings').insert(offering({ title: 'Harp', number: '101', schedule: single(today) }));
    const b = await s.collection('offerings').insert(offering({ title: 'Rocks', number: '102', schedule: single(today, '14:00') }));
    const p = await s.collection('people').insert(person({ firstName: 'Ann', lastName: 'Alpha', email: 'ann@example.org' }));
    const q = await s.collection('people').insert(person({ firstName: 'Ben', lastName: 'Beta', email: '', phone: '555-0102' }));
    for (const [x, o] of [[p, a], [q, a], [p, b]] as const) await s.collection('enrollments').insert({ personId: x.id, offeringId: o.id, registrationId: null, status: 'enrolled', priceCents: 0, waitlistPosition: null, custom: {} } as never);
  };

  it('goes to the next day with classes when nothing is planned', async () => {
    const later = addDays(today, 40);
    const next = async (s: DataStore) => { await s.collection('offerings').insert(offering({ title: 'Harp', schedule: single(later) })); };
    await renderWithSchool(<CallOff />, { roles: ['president'], seed: next });
    await press(/^Go to the next day with classes/);
    expect(await screen.findByLabelText(/Harp/)).toBeInTheDocument();
    cleanup();
    await renderWithSchool(<RoomSetups />, { roles: ['room-setup'], seed: next });
    await press(/^Go to the next meetings/);
    expect(await screen.findByRole('button', { name: named('Write down the setup for Harp') })).toBeInTheDocument();
    cleanup();
    await renderWithSchool(<CallOff />, { roles: ['president'] });
    expect(await screen.findByText(/^Nothing is planned for/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Go to the next/ })).toBeNull();
  });

  it('calls off the day’s classes together, lists whom to tell, and calls one back on', async () => {
    const { store } = await renderWithSchool(<CallOff />, { roles: ['president'], seed });
    await user.click(await screen.findByLabelText('All of them'));
    await user.type(screen.getByLabelText(/^Reason/), 'Snow');
    await press('Call off these 2 classes');
    await press('Yes, call off');
    const tell = await screen.findByRole('table', { name: 'People to tell' });
    expect(within(tell).getAllByRole('row')).toHaveLength(3);
    expect(screen.getByText(/1 has no email address: call them/)).toBeInTheDocument();
    expect((await store.collection('sessions').list()).map(x => [x.held, x.calledOffReason])).toEqual([[false, 'Snow'], [false, 'Snow']]);
    await press(/^It takes place after all: .*Rocks/);
    await press('Yes, it takes place');
    await waitFor(async () => expect(await store.collection('sessions').count()).toBe(1));
  });

  it('saves nothing when one of the classes was already held', async () => {
    const { store } = await renderWithSchool(<CallOff />, {
      roles: ['program-chair'],
      seed: async s => { await seed(s); const o = (await s.collection('offerings').list()).find(x => x.title === 'Rocks')!; await s.collection('sessions').insert({ offeringId: o.id, date: today, held: true, walkInCount: 4, recordedByUserId: null }); },
    });
    await user.click(await screen.findByLabelText('All of them'));
    await press('Call off these 2 classes');
    await press('Yes, call off');
    expect((await screen.findAllByText(/already has attendance recorded/)).length).toBeGreaterThan(0);
    expect((await store.collection('sessions').list()).map(x => x.held)).toEqual([true]);
  });

  it('does not show people’s details to a role without them', async () => {
    await renderWithSchool(<CallOff />, {
      roles: ['program-chair'],
      seed: async s => { await seed(s); const [o] = await s.collection('offerings').list(); await s.collection('sessions').insert({ offeringId: o.id, date: today, held: false, walkInCount: 0, recordedByUserId: null }); },
    });
    expect(await screen.findByText(/Ask the registrar to tell the people/)).toBeInTheDocument();
    expect(screen.queryByText(/ann@example.org/)).toBeNull();
  });
});

describe('Rooms, posters and announcements', () => {
  it('writes down what a room needs', async () => {
    const { store } = await renderWithSchool(<RoomSetups />, { roles: ['room-setup'], seed: async s => { await s.collection('offerings').insert(offering({ title: 'Harp', schedule: single(today) })); } });
    await press('Write down the setup for Harp');
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/^Chairs/), 'many');
    await press(/save/i, dialog);
    expect(await screen.findByText('Enter a whole number, or leave it blank.')).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText(/^Chairs/));
    await user.type(within(dialog).getByLabelText(/^Chairs/), '40');
    await user.click(within(dialog).getByLabelText('Microphone'));
    await user.type(within(dialog).getByLabelText(/^Other equipment/), 'Easel, Two lamps');
    await press(/save/i, dialog);
    await waitFor(async () => expect((await store.collection('offerings').list())[0].setup).toEqual({
      layout: 'rows', chairs: 40, tables: null, equipment: ['Microphone', 'Easel', 'Two lamps'], readyBy: null, status: 'planned',
    }));
  });

  function Poster({ mayAsk, mayApprove }: { mayAsk: boolean; mayApprove: boolean }) {
    const o = useQuery('offerings').data[0];
    return o ? <PosterStatus offering={o} mayAsk={mayAsk} mayApprove={mayApprove} /> : null;
  }
  const oneOffering = async (s: DataStore) => { await s.collection('offerings').insert(offering({ title: 'Harp' })); };

  it('publicity asks, and only an approver approves or asks for changes', async () => {
    const { unmount, store } = await renderWithSchool(<Poster mayAsk mayApprove={false} />, { roles: ['publicity'], seed: oneOffering });
    await press('Ask for approval of the poster for Harp');
    expect(await screen.findByText(/^Waiting for approval since/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
    unmount();
    await renderWithSchool(<Poster mayAsk={false} mayApprove />, { roles: ['program-chair'], store, withSettings: false });
    await press('Ask for changes to the poster for Harp');
    await press('Save');
    expect(await screen.findByText('Say what should change.')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^What should change/), 'The date is wrong');
    await press('Save');
    expect(await screen.findByText(/Changes wanted by Test User.*The date is wrong/)).toBeInTheDocument();
    await press('Approve the poster for Harp');
    expect(await screen.findByText(/^Approved by Test User/)).toBeInTheDocument();
  });

  it('gives a text to read aloud', async () => {
    await renderWithSchool(<Announcements />, { roles: ['publicity'], seed: async s => { await s.collection('offerings').insert(offering({ title: 'Harp', schedule: single(today, '19:00') })); } });
    // Once on the screen, once in large type for printing.
    expect(await screen.findAllByText(/Example Lifelong Learning invites you to “Harp”, today, .* at 7 o’clock in the evening/)).toHaveLength(2);
  });
});

describe('Council records and awards', () => {
  it('the secretary adds minutes, and everyone else only reads', async () => {
    const { store, unmount } = await renderWithSchool(<Records />, { roles: ['secretary'] });
    await press('Add a record');
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/^Title/), 'September minutes');
    await press('Add record', dialog);
    expect(await screen.findByText('Enter the text, a web address, or where the paper is kept.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/^Web address/), 'javascript:alert(1)');
    await press('Add record', dialog);
    expect(await screen.findByText(/complete web address that starts with https/)).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText(/^Web address/));
    await user.type(within(dialog).getByLabelText(/^Text/), '# Decided{enter}- The catalog goes to print');
    await press('Add record', dialog);
    await waitFor(async () => expect(await store.collection('documents').count()).toBe(1));
    unmount();
    await renderWithSchool(<Records />, { roles: ['president'], store, withSettings: false });
    await press('Read September minutes');
    expect(within(screen.getByRole('dialog')).getByRole('heading', { name: 'Decided' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Add a record|Change|Delete)/ })).toBeNull();
  });

  it('an award needs an amount and a date to be approved, and cannot be overpaid', async () => {
    const { store } = await renderWithSchool(<Awards />, { roles: ['awards'] });
    await press('Add an application');
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/^Applicant’s name/), 'Nora Ellery');
    await user.type(within(dialog).getByLabelText(/^College/), 'Lakeside College');
    await user.selectOptions(within(dialog).getByLabelText(/^Status/), 'approved');
    await press('Add application', dialog);
    expect(await screen.findByText('Enter the amount the council approved.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/^Amount/), '1000');
    await user.type(within(dialog).getByLabelText(/^Approved by the council on/), today);
    await press('Add application', dialog);
    await press('Payments of the award of Nora Ellery');
    const pay = screen.getByRole('dialog');
    await user.clear(within(pay).getByLabelText(/^Amount/));
    await user.type(within(pay).getByLabelText(/^Amount/), '1500');
    await press('Record the payment', pay);
    expect(await screen.findByText('Only $1,000.00 of this award is left to pay.')).toBeInTheDocument();
    await user.clear(within(pay).getByLabelText(/^Amount/));
    await user.type(within(pay).getByLabelText(/^Amount/), '400');
    await press('Record the payment', pay);
    await waitFor(async () => expect((await store.collection('awards').list())[0].payouts).toMatchObject([{ amountCents: 40000, paidTo: 'Lakeside College' }]));
    // The audit trail is read by people who may not read applications.
    expect((await audits(store)).join(' ')).not.toMatch(/Nora/);
  });
});

describe('Money', () => {
  const gift = (over: Partial<NewRecord<Payment>> = {}): NewRecord<Payment> => ({
    registrationId: null, personId: null, offeringId: null, termId: null, kind: 'donation', method: 'check', amountCents: 5000, receivedOn: today, batchId: null, recordedByUserId: null, ...over,
  }) as NewRecord<Payment>;

  it('the president writes a thank-you letter and notes it', async () => {
    const { store } = await renderWithSchool(<ThankDonors />, {
      roles: ['president'],
      seed: async s => { const p = await s.collection('people').insert(person({ firstName: 'Ann', lastName: 'Alpha' })); await s.collection('payments').insert(gift({ personId: p.id })); await s.collection('payments').insert(gift({ amountCents: 500 })); },
    });
    await press('Write a letter to Ann Alpha');
    expect((screen.getByLabelText(/^The letter/) as HTMLTextAreaElement).value).toContain('Thank you for your gift of $50.00');
    await press('It is sent: mark as thanked');
    expect(await screen.findByText('Everyone has been thanked')).toBeInTheDocument();
    expect((await store.collection('payments').list()).find(p => p.amountCents === 5000)).toMatchObject({ thankedOn: today, thankedBy: 'Test User' });
  });

  it('the treasurer adds a fund, and files the report for the council', async () => {
    const { store } = await renderWithSchool(<TreasurersReport />, { roles: ['treasurer'], seed: async s => { await s.collection('payments').insert(gift({ kind: 'registration', amountCents: 8500 })); } });
    expect((await screen.findAllByText('$85.00')).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('tab', { name: 'Funds & accounts' }));
    await press('Add a fund');
    await user.type(within(screen.getByRole('dialog')).getByLabelText(/^Name/), 'Awards');
    await press('Save', screen.getByRole('dialog'));
    await waitFor(async () => expect((await store.collection('settings').get(SETTINGS_ID))!.finance!.funds.map(f => f.label)).toEqual(['Program of classes and events', 'Awards']));
    await user.click(screen.getByRole('tab', { name: 'Report' }));
    await press(/File it in the council/);
    await waitFor(async () => expect(await store.collection('documents').count()).toBe(1));
    const [doc] = await store.collection('documents').list();
    expect(doc).toMatchObject({ kind: 'report', status: 'final' });
    expect(doc.body).toContain('- In: Registration fee (1): $85.00');
  });

  it('says so instead of adding up to nothing for a role the server keeps payments from', async () => {
    const store = new GuardedStore();
    await renderWithSchool(<TreasurersReport />, { roles: ['executive'], store });
    expect(await screen.findByText('Read the filed reports instead')).toBeInTheDocument();
    expect(screen.queryByText('$0.00')).toBeNull();
  });
});

describe('Website and access', () => {
  it('a page appears on the website only when it is ticked', async () => {
    const { store } = await renderWithSchool(<Website />, { roles: ['information-manager'] });
    await user.click(await screen.findByRole('tab', { name: 'Pages' }));
    await press(/^Add starting pages/);
    await waitFor(async () => expect((await store.collection('settings').get(SETTINGS_ID))!.sitePages).toHaveLength(3));
    expect((await store.collection('settings').get(SETTINGS_ID))!.sitePages!.every(p => !p.published)).toBe(true);
    await press('Add a page');
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/^Title/), 'How to help');
    await user.type(within(dialog).getByLabelText(/^Text/), 'Call us.');
    await user.click(within(dialog).getByLabelText('Show it on the website'));
    await press('Save the page', dialog);
    expect(await screen.findByText(/On the website, in the menu · address: how-to-help/)).toBeInTheDocument();
  });

  it('the president approves an account, and a change of roles needs a new approval', async () => {
    const account = { email: 'ida@example.org', displayName: 'Ida', roles: ['secretary'], active: true, presenterId: null, lastSignInAt: null } as NewRecord<AppUser>;
    const { store } = await renderWithSchool(<AccessApprovals />, { roles: ['president'], seed: async s => { await s.collection('users').insert(account); await s.collection('users').insert({ ...account, displayName: 'Gone', active: false }); } });
    expect(await screen.findByRole('heading', { name: 'Waiting for approval (1)' })).toBeInTheDocument();
    await press('Approve the access of Ida');
    expect(await screen.findByRole('heading', { name: 'Approved (1)' })).toBeInTheDocument();
    const u = (await store.collection('users').list()).find(x => x.displayName === 'Ida')!;
    expect(u.accessApproval).toEqual({ roles: ['secretary'], on: today, by: 'Test User' });
    await store.collection('users').update(u.id, { roles: ['secretary', 'treasurer'] });
    expect(await screen.findByText(/The roles changed since/)).toBeInTheDocument();
  });
});

