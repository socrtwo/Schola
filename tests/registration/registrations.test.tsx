import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SignedInUser } from '../../src/core/auth';
import { MemoryStore } from '../../src/core/memoryStore';
import { submitRegistration, type SubmitResult } from '../../src/core/registration';
import type { DataStore } from '../../src/core/store';
import Registrations from '../../src/pages/admin/Registrations';
import { renderWithSchool } from '../helpers/renderWithSchool';
import { baseInput, fillSeats, FlakyStore, seedSchool, TODAY, type Seeded } from './helpers';

afterEach(cleanup);

const staff: SignedInUser = { userId: 'test-user', email: 'staff@example.org', displayName: 'Test User', roles: ['registrar'], presenterId: null };
let seeded: Seeded;
let pat: SubmitResult;
let avery: SubmitResult;
let blair: SubmitResult;

/** Painting (2 seats): one filler and Pat enrolled, Avery waitlisted. Blair registered on paper for History with a check. */
async function seed(s: DataStore) {
  seeded = await seedSchool(s);
  await s.collection('users').insert({ id: 'test-user', email: 'staff@example.org', displayName: 'Test User', roles: ['registrar'], active: true, presenterId: null, lastSignInAt: null });
  await fillSeats(s, seeded.painting.id, 1);
  pat = await submitRegistration(s, { ...baseInput, offeringIds: [seeded.painting.id] }, { source: 'online', today: TODAY });
  avery = await submitRegistration(s, { ...baseInput, firstName: 'Avery', lastName: 'Example', email: 'avery@example.org', phone: '555-0103', offeringIds: [seeded.painting.id] }, { source: 'online', today: TODAY });
  blair = await submitRegistration(s, { ...baseInput, firstName: 'Blair', lastName: 'Example', email: 'blair@example.org', phone: '555-0104', offeringIds: [seeded.history.id] },
    { source: 'paper', enteredBy: staff, today: TODAY, payment: { method: 'check', amountCents: 3000, checkNumber: '2001' } });
}

const rows = () => screen.getAllByRole('row').slice(1);

describe('Registrations', () => {
  it('lists the current term, searches by name or code, and filters by source', async () => {
    const user = userEvent.setup();
    await renderWithSchool(<Registrations />, { roles: ['registrar'], seed });
    await screen.findByText(pat.confirmationCode);
    expect(rows()).toHaveLength(3);
    expect(screen.getByText('3 registrations')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Search'), 'blair');
    expect(rows()).toHaveLength(1);
    expect(within(rows()[0]).getByText('Paper form')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Search'));
    await user.type(screen.getByLabelText('Search'), avery.confirmationCode.toLowerCase());
    expect(rows()).toHaveLength(1);
    expect(within(rows()[0]).getByText('Avery Example')).toBeInTheDocument();
    expect(within(rows()[0]).getByText('1 waitlisted')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Search'));

    await user.selectOptions(screen.getByLabelText('Source'), 'online');
    expect(rows()).toHaveLength(2);
    await user.selectOptions(screen.getByLabelText('Status'), 'confirmed');
    expect(screen.getByText('No registrations match')).toBeInTheDocument();
  });

  it('shows places, amounts and payments, and prints a receipt', async () => {
    const user = userEvent.setup();
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    await renderWithSchool(<Registrations />, { roles: ['registrar'], seed });
    await user.click(await screen.findByRole('button', { name: new RegExp(`Open registration ${blair.confirmationCode}`) }));
    expect(screen.getByRole('heading', { name: `Registration ${blair.confirmationCode}` })).toBeInTheDocument();
    expect(screen.getByText(/entered by Test User/)).toBeInTheDocument();
    const money = screen.getByRole('heading', { name: 'Amounts' }).closest('section') as HTMLElement;
    expect(within(money).getByText('Charged when registered').nextSibling).toHaveTextContent('$40.00');
    expect(within(money).getByText('Payments recorded').nextSibling).toHaveTextContent('$30.00');
    expect(within(money).getByText('Still owed').nextSibling).toHaveTextContent('$10.00');
    expect(within(money).getByText(/by check #2001/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Print receipt/ }));
    expect(print).toHaveBeenCalled();
    expect(screen.getByTestId('receipt')).toHaveTextContent(`Confirmation code ${blair.confirmationCode}`);
    expect(screen.getByTestId('receipt')).toHaveTextContent('Please pay $10.00 by check payable to “Example Lifelong Learning”.');
  });

  it('cancelling a seat offers it to the first person waiting, and only moves them when staff say so', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<Registrations />, { roles: ['registrar'], seed });
    await user.click(await screen.findByRole('button', { name: new RegExp(`Open registration ${pat.confirmationCode}`) }));
    await user.click(await screen.findByRole('button', { name: /Cancel the place in 101 · Painting for Beginners/ }));
    const dialog = screen.getByRole('dialog', { name: 'Cancel this place?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel the place' }));

    expect(await screen.findByText('A place is free')).toBeInTheDocument();
    expect((await store.collection('enrollments').get(avery.enrollments[0].id))?.status).toBe('waitlisted');
    await user.click(screen.getByRole('button', { name: 'Give the place to Avery Example' }));
    await waitFor(async () => expect((await store.collection('enrollments').get(avery.enrollments[0].id))?.status).toBe('enrolled'));
    expect(await screen.findByText(/Avery Example now has a place .* Nothing was sent to them/)).toBeInTheDocument();
    const audit = await store.collection('audit').list({ where: { collection: 'enrollments' } });
    expect(audit.map(a => a.summary)).toEqual([
      'Cancelled the place of Pat Sample in 101 Painting for Beginners.',
      'Moved Avery Example in 101 Painting for Beginners from the waitlist to a place.',
    ]);
  });

  it('opens a registration from its address, saves notes and records a confirmation', async () => {
    const user = userEvent.setup();
    const store = new MemoryStore();
    await store.open();
    await seed(store);
    await renderWithSchool(<Registrations />, { roles: ['registrar'], store, withSettings: false, route: `/admin/registrations?registration=${pat.registrationId}` });
    expect(await screen.findByRole('heading', { name: `Registration ${pat.confirmationCode}` })).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Notes on this registration/), 'Prefers large print.');
    await user.click(screen.getByRole('button', { name: 'Save notes' }));
    await waitFor(async () => expect((await store.collection('registrations').get(pat.registrationId))?.notes).toBe('Prefers large print.'));
    expect(await screen.findByText('Notes saved.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Record as emailed now' }));
    await waitFor(async () => expect((await store.collection('registrations').get(pat.registrationId))?.confirmation.emailedAt).toBeTruthy());
    await user.click(screen.getByRole('button', { name: 'Mark as confirmed' }));
    await waitFor(async () => expect((await store.collection('registrations').get(pat.registrationId))?.status).toBe('confirmed'));
    const audit = await store.collection('audit').list({ where: { collection: 'registrations', action: 'update' } });
    expect(audit).toHaveLength(3);
  });

  it('read-only roles see everything but can change nothing', async () => {
    const user = userEvent.setup();
    await renderWithSchool(<Registrations />, { roles: ['executive'], seed });
    await user.click(await screen.findByRole('button', { name: new RegExp(`Open registration ${pat.confirmationCode}`) }));
    expect(screen.queryByRole('button', { name: /Cancel/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save notes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Record as/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Payments recorded')).not.toBeInTheDocument();
    expect(screen.queryByText('pat@example.org')).not.toBeInTheDocument();
  });

  it('says plainly when a change was not saved, and keeps the notes typed', async () => {
    const user = userEvent.setup();
    const flaky = new FlakyStore(new MemoryStore());
    await renderWithSchool(<Registrations />, { roles: ['registrar'], store: flaky, seed, route: '/' });
    await user.click(await screen.findByRole('button', { name: new RegExp(`Open registration ${pat.confirmationCode}`) }));
    flaky.failUpdates = true;
    await user.type(screen.getByLabelText(/Notes on this registration/), 'Call back Tuesday.');
    await user.click(screen.getByRole('button', { name: 'Save notes' }));
    const alerts = await screen.findAllByText(/Nothing was saved/);
    expect(alerts.length).toBeGreaterThan(0);
    expect(screen.getByLabelText(/Notes on this registration/)).toHaveValue('Call back Tuesday.');
    expect(screen.queryByText('Notes saved.')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Cancel the place in 101/ }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel the place' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByText('A place is free')).not.toBeInTheDocument();
    expect((await flaky.collection('enrollments').get(pat.enrollments[0].id))?.status).toBe('enrolled');
  });
});
