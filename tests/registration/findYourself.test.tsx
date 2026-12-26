import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_DIRECTORY } from '../../src/core/directory';
import { DomainError } from '../../src/core/errors';
import type { CustomFieldDef, DirectoryRules } from '../../src/core/model';
import type { PublicRegistrationApi } from '../../src/core/publicRegistration';
import { createLocalPublicApi } from '../../src/core/registration';
import type { DataStore } from '../../src/core/store';
import PublicRegister from '../../src/pages/public/PublicRegister';
import { IDLE_COUNTDOWN_MS, IDLE_WARNING_MS } from '../../src/pages/public/register/useInactivity';
import { offering, person } from '../helpers/factories';
import { renderWithSchool } from '../helpers/renderWithSchool';
import { fillSeats, seedSchool, settingsWith, TODAY, type Seeded } from './helpers';

const localApi = (s: DataStore) => createLocalPublicApi(s, { today: () => TODAY });
const lunch: CustomFieldDef = { key: 'lunch', label: 'Will you join us for lunch?', entity: 'registration', type: 'yesno', onRegistrationForm: true, required: true, order: 1 };
let seeded: Seeded;
/** The seeded school (101 course with 2 seats, 102 lecture) plus a concert, with Pat Sample and a neighbor in Birch Hall 5. */
const seedWith = (over: Partial<DirectoryRules> = {}, customFields: CustomFieldDef[] = []) => async (s: DataStore) => {
  seeded = await seedSchool(s, settingsWith({}, {
    customFields,
    directory: {
      ...DEFAULT_DIRECTORY, enabled: true, buildings: ['Birch Hall', 'Oak House'], instructions: '- Press Search', classesHeading: 'Day classes', classesNote: 'Waitlists are kept.',
      passes: [
        { id: 'all', number: '001', title: 'All evening events', kinds: ['lecture', 'performance'] }, { id: 'perf', number: '002', title: 'All performances', kinds: ['performance'] },
        { id: 'lect', number: '003', title: 'All lectures', kinds: ['lecture'] },
      ], ...over,
    },
  }));
  await s.collection('people').update(seeded.pat.id, { building: 'Birch Hall', unit: '5', studentNumber: 'S0007' });
  await s.collection('people').insert(person({ firstName: 'Robin', lastName: 'Sample', email: 'robin@example.org', phone: '555-0144', building: 'Birch Hall', unit: '5' }));
  await s.collection('offerings').insert(offering({ termId: seeded.term.id, number: '110', title: 'Harp by Candlelight', kind: 'performance', feeCents: 1500, memberFeeCents: null, schedule: { kind: 'single', date: '2026-10-01', start: '19:00', end: null } }));
};
type User = ReturnType<typeof userEvent.setup>;
const open = (seed = seedWith(), publicApi: (s: DataStore) => PublicRegistrationApi = localApi) => renderWithSchool(<PublicRegister />, { roles: null, publicApi, seed });
const press = (user: User, name: string | RegExp) => user.click(screen.getByRole('button', { name }));
async function findPat(user: User) {
  await user.type(await screen.findByLabelText('First name'), 'pat');
  await user.type(screen.getByLabelText('Last name'), 'sample');
  await press(user, 'Search');
  await user.click(await screen.findByRole('radio', { name: /Pat Sample/ }));
}
const row = (title: string) => screen.getByText(title, { selector: 'label' }).closest('tr') as HTMLElement;
const tick = (title: string) => within(row(title)).getByRole('checkbox');

beforeEach(() => sessionStorage.clear());
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('registering by finding yourself in the list', () => {
  it('search, circle, confirm, list, payable details, confirmation', async () => {
    const user = userEvent.setup();
    const { store } = await open();
    expect(await screen.findByRole('heading', { name: 'Search resident for registration' })).toBeInTheDocument();
    await press(user, 'Search');
    expect(screen.getByRole('button', { name: 'Enter your first and last name, or choose your building and enter your unit.' })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Building'), 'Birch Hall');
    await user.type(screen.getByLabelText('Unit'), '5');
    await press(user, 'Search');
    expect(await screen.findByRole('heading', { name: 'Confirm resident' })).toHaveFocus();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(document.body.textContent).toContain('Email: p•••@e•••.org');
    expect(document.body.textContent).not.toMatch(/pat@example|555-0101/);
    await press(user, 'Confirm resident');
    expect(screen.getByText(/Click on the circle beside the right name first/)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /Pat Sample/ }));
    await press(user, 'Confirm resident');

    expect(await screen.findByRole('heading', { name: 'Resident confirmed' })).toBeInTheDocument();
    expect(screen.getByText('Not registered for anything in Fall 2026.')).toBeInTheDocument();
    await press(user, 'Go on to new registration');

    expect(screen.getByRole('heading', { name: 'Day classes' })).toBeInTheDocument();
    expect(screen.getByText('Waitlists are kept.')).toBeInTheDocument();
    await user.click(tick('All evening events'));
    expect([tick('Local History Walks'), tick('Harp by Candlelight')].every(c => (c as HTMLInputElement).checked)).toBe(true);
    expect(tick('All performances')).toBeDisabled();
    expect(row('All performances')).toHaveTextContent('001 is ticked');
    // Taking one event out leaves the others, and the line is no longer "all" of them.
    await user.click(tick('Harp by Candlelight'));
    expect(tick('All evening events')).not.toBeChecked();
    expect(tick('Local History Walks')).toBeChecked();
    await user.click(tick('Painting for Beginners'));
    expect(screen.getByText('2 ticked: $125.00')).toBeInTheDocument();
    await press(user, 'Show payable course details');

    expect(screen.getByRole('heading', { name: 'Payable course details' })).toBeInTheDocument();
    expect(screen.getByTestId('amount-due')).toHaveTextContent('$125.00');
    expect(await store.collection('registrations').count()).toBe(0);
    await press(user, 'Enroll and pay by check');
    expect(await screen.findByRole('heading', { name: 'You’re registered' })).toBeInTheDocument();
    const regs = await store.collection('registrations').list();
    expect(regs).toMatchObject([{ personId: seeded.pat.id, source: 'online', totalCents: 12500 }]);
    expect(screen.getByTestId('confirmation-code')).toHaveTextContent(regs[0].confirmationCode);
    expect(screen.getByText('Pat Sample, Student ID S0007')).toBeInTheDocument();
    expect(await store.collection('people').count()).toBe(2);

    // The next person starts from nothing, and sees what is taken already.
    await press(user, 'Register someone else');
    await findPat(user);
    await press(user, 'Confirm resident');
    expect(await screen.findByText(/101 · Painting for Beginners/)).toBeInTheDocument();
    await press(user, 'Go on to new registration');
    expect(tick('Painting for Beginners')).toBeDisabled();
    expect(row('Painting for Beginners')).toHaveTextContent('Registered');
  });

  it('asks for the last four digits when the school wants that', async () => {
    const user = userEvent.setup();
    const { store } = await open(seedWith({ phoneCheck: true }));
    await findPat(user);
    expect(document.body.textContent).toContain('Phone: on file');
    await press(user, 'Confirm resident');
    expect(screen.getByText('Enter the last four digits of the phone number.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Last four digits of the phone number'), '9999');
    await press(user, 'Confirm resident');
    expect(await screen.findByText(/not the last four digits of a phone number we have/)).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Last four digits of the phone number'));
    await user.type(screen.getByLabelText('Last four digits of the phone number'), '0101');
    await press(user, 'Confirm resident');
    await screen.findByRole('heading', { name: 'Resident confirmed' });
    await press(user, 'Go on to new registration');
    await user.click(tick('Local History Walks'));
    await press(user, 'Show payable course details');
    await press(user, 'Enroll and pay by check');
    await screen.findByRole('heading', { name: 'You’re registered' });
    expect(await store.collection('registrations').count()).toBe(1);
  });

  it('nobody found: search again, or the ordinary form when the school allows new people', async () => {
    const user = userEvent.setup();
    await open();
    await user.type(await screen.findByLabelText('First name'), 'No');
    await user.type(screen.getByLabelText('Last name'), 'Body');
    await press(user, 'Search');
    expect(await screen.findByRole('heading', { name: 'Nobody found' })).toBeInTheDocument();
    await press(user, 'Register as a new person');
    expect(await screen.findByRole('heading', { name: 'Your choices' })).toBeInTheDocument();
    await press(user, 'Back to the search');
    expect(await screen.findByRole('heading', { name: 'Search resident for registration' })).toBeInTheDocument();
    cleanup();
    await open(seedWith({ allowNew: false, personLabel: 'Student' }));
    expect(await screen.findByRole('heading', { name: 'Search student for registration' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Register as a new person' })).toBeNull();
  });

  it('asks the questions about the registration, and offers the waitlist for what is full', async () => {
    const user = userEvent.setup();
    const { store } = await open(async s => { await seedWith({}, [lunch, { ...lunch, key: 'shirt', label: 'Shirt size', entity: 'person', type: 'text' }])(s); await fillSeats(s, seeded.painting.id, 2); });
    await findPat(user);
    await press(user, 'Confirm resident');
    await screen.findByRole('heading', { name: 'Resident confirmed' });
    await press(user, 'Go on to new registration');
    expect(row('Painting for Beginners')).toHaveTextContent('Full: waitlist');
    await user.click(tick('Painting for Beginners'));
    await press(user, 'Show payable course details');
    expect(screen.queryByLabelText(/Shirt size/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Enroll' })).toBeDisabled();
    await user.click(screen.getByLabelText(/put me on the waitlist/));
    await press(user, 'Enroll');
    expect(screen.getAllByText(/Please answer “Will you join us for lunch\?”/).length).toBeGreaterThan(0);
    expect(await store.collection('registrations').count()).toBe(0);
    await user.click(within(screen.getByRole('group', { name: /Will you join us/ })).getByLabelText('No'));
    await press(user, 'Enroll');
    expect(await screen.findByText('Number 1 on the waitlist')).toBeInTheDocument();
    expect((await store.collection('registrations').list())[0].custom).toEqual({ lunch: false });
  });

  it('says that nothing was sent when saving fails, and keeps what was ticked', async () => {
    const user = userEvent.setup();
    await open(seedWith(), s => ({ ...localApi(s), submit: async () => { throw new DomainError('too-many', 'Too many registrations. Please try again later.'); } }));
    await findPat(user);
    await press(user, 'Confirm resident');
    await screen.findByRole('heading', { name: 'Resident confirmed' });
    await press(user, 'Go on to new registration');
    await press(user, 'Show payable course details');
    expect(screen.getByText('Tick at least one class or event first.')).toBeInTheDocument();
    await user.click(tick('Local History Walks'));
    await press(user, 'Show payable course details');
    await press(user, 'Enroll and pay by check');
    expect(await screen.findByText('The registration was not sent.')).toBeInTheDocument();
    expect(screen.getByText('Too many registrations. Please try again later.')).toBeInTheDocument();
    expect(screen.queryByText('You’re registered')).toBeNull();
    await press(user, 'Back to the list');
    expect(tick('Local History Walks')).toBeChecked();
  });

  it('clears the person when nobody answers for a while', async () => {
    const user = userEvent.setup();
    await open();
    await findPat(user);
    vi.useFakeTimers({ now: Date.now() + 2000 }); // input is counted once a second
    fireEvent.keyDown(window, { key: 'a' });
    await act(async () => { await vi.advanceTimersByTimeAsync(IDLE_WARNING_MS + 1000); });
    expect(screen.getByRole('dialog', { name: 'Are you still there?' })).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(IDLE_COUNTDOWN_MS + 1000); });
    expect(screen.queryByText('Pat Sample')).toBeNull();
    expect(screen.getByLabelText('First name')).toHaveValue('');
  });
});
