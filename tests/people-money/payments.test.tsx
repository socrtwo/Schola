import '@testing-library/jest-dom/vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StorageError } from '../../src/core/errors';
import { MemoryStore } from '../../src/core/memoryStore';
import type { DataStore } from '../../src/core/store';
import { localISODate } from '../../src/core/text';
import Payments from '../../src/pages/admin/Payments';
import { recordPayment, reversePayment } from '../../src/pages/admin/payments/recordPayment';
import { offering, person, term } from '../helpers/factories';
import { renderWithSchool } from '../helpers/renderWithSchool';
import { failing } from './failing';
import { batch, enrollment, payment, registration } from './fixtures';

afterEach(cleanup);

async function seed(s: DataStore) {
  const t1 = await s.collection('terms').insert({ ...term({ name: 'Fall 2026' }), id: 't1' });
  await s.collection('terms').insert({ ...term({ name: 'Spring 2027', sequence: 2 }), id: 't2' });
  const ann = await s.collection('people').insert({ ...person({ firstName: 'Ann', lastName: 'Lee', email: 'ann@example.org', phone: '555-0101' }), id: 'p-ann' });
  await s.collection('people').insert({ ...person({ firstName: 'Bo', lastName: 'Park', email: 'bo@example.org', phone: '555-0102' }), id: 'p-bo' });
  const o = await s.collection('offerings').insert(offering({ title: 'Painting for Beginners', termId: t1.id }));
  const r = await s.collection('registrations').insert({ ...registration(ann.id, { termId: t1.id, totalCents: 17000, confirmationCode: 'K7Q-4MD' }), id: 'r-ann' });
  await s.collection('enrollments').insert(enrollment(ann.id, o.id, { registrationId: r.id }));
  await s.collection('payments').insert({ ...payment({ personId: ann.id, registrationId: r.id, termId: t1.id, amountCents: 8500, checkNumber: '1042', receivedOn: '2026-08-02' }), id: 'pay-1' });
  await s.collection('payments').insert({ ...payment({ personId: 'p-bo', method: 'cash', checkNumber: undefined, termId: 't2', amountCents: 2000, kind: 'donation', receivedOn: '2026-11-15' }), id: 'pay-2' });
  await s.collection('payments').insert({ ...payment({ personId: 'p-bo', method: 'card', checkNumber: undefined, reference: 'CH-88', termId: 't2', amountCents: 4000, kind: 'membership', receivedOn: '2026-11-20' }), id: 'pay-3' });
}

const statValue = (label: string) => within(screen.getByRole('group', { name: label })).getAllByText(/\$/)[0].textContent;

describe('Payments list', () => {
  it('filters by term, method, dates and not yet deposited, with totals', async () => {
    const user = userEvent.setup();
    await renderWithSchool(<Payments />, { roles: ['treasurer'], seed: async s => { await seed(s); await s.collection('payments').insert(payment({ personId: 'p-bo', amountCents: 1000, checkNumber: '9', batchId: 'b-closed', receivedOn: '2026-08-01' })); await s.collection('batches').insert({ ...batch({ depositedOn: '2026-08-03' }), id: 'b-closed' }); } });
    await screen.findByText('Check 1042');
    expect(statValue('Total shown')).toBe('$155.00');
    await user.selectOptions(screen.getByLabelText('Term'), 't1');
    expect(statValue('Total shown')).toBe('$85.00');
    await user.selectOptions(screen.getByLabelText('Term'), '');
    await user.selectOptions(screen.getByLabelText('How paid'), 'cash');
    expect(statValue('Total shown')).toBe('$20.00');
    await user.selectOptions(screen.getByLabelText('How paid'), '');
    await user.type(screen.getByLabelText(/^From/), '2026-11-16');
    expect(statValue('Total shown')).toBe('$40.00');
    await user.clear(screen.getByLabelText(/^From/));
    await user.click(screen.getByLabelText('Only checks and cash not yet deposited'));
    expect(statValue('Total shown')).toBe('$105.00');
    expect(screen.queryByText('Deposited (Deposit 1)')).not.toBeInTheDocument();
  });

  it('read-only staff see no recording or correcting buttons', async () => {
    await renderWithSchool(<Payments />, { roles: ['reports'], seed });
    await screen.findByText('Check 1042');
    expect(screen.queryByRole('button', { name: 'Record a payment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Correct/ })).not.toBeInTheDocument();
  });
});

async function openForm(user: ReturnType<typeof userEvent.setup>, who = 'Ann') {
  await user.click(await screen.findByRole('button', { name: 'Record a payment' }));
  const dialog = screen.getByRole('dialog', { name: 'Record a payment' });
  await user.type(within(dialog).getByLabelText('Who paid'), who);
  await user.click(within(dialog).getByRole('button', { name: new RegExp(`^${who}`) }));
  return dialog;
}

describe('Recording a payment', () => {
  it('records a check against a registration, audits it and offers a receipt', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<Payments />, { roles: ['treasurer'], seed });
    const dialog = await openForm(user);
    await user.selectOptions(within(dialog).getByLabelText('Registration'), 'r-ann');
    await user.type(within(dialog).getByLabelText('Amount received'), '85');
    await user.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    expect(within(dialog).getByText('Enter the check number printed on the check.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Check number'), '1043');
    await user.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    expect(await screen.findByText('Payment recorded')).toBeInTheDocument();
    const saved = (await store.collection('payments').list({ where: { checkNumber: '1043' } }))[0];
    expect(saved).toMatchObject({ personId: 'p-ann', registrationId: 'r-ann', termId: 't1', amountCents: 8500, kind: 'registration', method: 'check', receivedOn: localISODate(), recordedByUserId: 'test-user', batchId: null });
    const audit = await store.collection('audit').list();
    expect(audit[0]).toMatchObject({ action: 'create', collection: 'payments', recordId: saved.id });

    await user.click(screen.getByRole('button', { name: /Print a receipt/ }));
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    expect(await screen.findByRole('heading', { name: 'Receipt' })).toBeInTheDocument();
    expect(screen.getByText('Registration K7Q-4MD')).toBeInTheDocument();
    expect(screen.getByText('101 Painting for Beginners')).toBeInTheDocument();
    expect(screen.getByText('Paid in full')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Print receipt/ }));
    expect(print).toHaveBeenCalled();
  });

  it('warns about a likely duplicate (same check number and amount) and records only when told to', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<Payments />, { roles: ['treasurer'], seed });
    const dialog = await openForm(user);
    await user.selectOptions(within(dialog).getByLabelText('Registration'), 'r-ann');
    await user.type(within(dialog).getByLabelText('Amount received'), '85.00');
    await user.type(within(dialog).getByLabelText('Check number'), '1042');
    await user.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    expect(await within(dialog).findByText('This looks like a payment already recorded')).toBeInTheDocument();
    expect(await store.collection('payments').count()).toBe(3);
    await user.click(within(dialog).getByRole('button', { name: 'Record it anyway' }));
    await screen.findByText('Payment recorded');
    expect(await store.collection('payments').count()).toBe(4);
  });

  it('keeps the input and shows the reason when the device refuses to save', async () => {
    const user = userEvent.setup();
    const inner = new MemoryStore();
    await seed(inner);
    const store = failing(inner, 'payments', 'insert', new StorageError('write-failed', 'quota'));
    await renderWithSchool(<Payments />, { roles: ['treasurer'], store });
    const dialog = await openForm(user, 'Bo');
    await user.selectOptions(within(dialog).getByLabelText('What it is for'), 'donation');
    await user.selectOptions(within(dialog).getByLabelText('How'), 'cash');
    await user.type(within(dialog).getByLabelText('Amount received'), '15');
    await user.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/storage is full or refused the change/);
    expect(within(dialog).getByLabelText('Amount received')).toHaveValue('15');
    expect(screen.queryByText('Payment recorded')).not.toBeInTheDocument();
    expect(await inner.collection('payments').count()).toBe(3);
  });

  it('records a refund as a negative entry, but never more than was paid', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<Payments />, { roles: ['treasurer'], seed });
    await user.click(await screen.findByRole('button', { name: 'Record a refund' }));
    const dialog = screen.getByRole('dialog', { name: 'Record a refund' });
    await user.type(within(dialog).getByLabelText('Person being refunded'), 'Ann');
    await user.click(within(dialog).getByRole('button', { name: /^Ann/ }));
    await user.selectOptions(within(dialog).getByLabelText('Registration'), 'r-ann');
    await user.type(within(dialog).getByLabelText('Amount refunded'), '90');
    await user.click(within(dialog).getByRole('button', { name: 'Record refund' }));
    expect(within(dialog).getByText('At most $85.00 has been paid on this registration.')).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText('Amount refunded'));
    await user.type(within(dialog).getByLabelText('Amount refunded'), '25');
    await user.click(within(dialog).getByRole('button', { name: 'Record refund' }));
    await screen.findByText('Refund recorded');
    const refund = (await store.collection('payments').list({ where: { kind: 'refund' } }))[0];
    expect(refund).toMatchObject({ amountCents: -2500, registrationId: 'r-ann', personId: 'p-ann' });
  });
});

describe('Correcting a payment', () => {
  it('adds an offsetting entry, leaves the original alone, takes it out of an open batch, then offers the right payment', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<Payments />, {
      roles: ['treasurer'],
      seed: async s => {
        await seed(s);
        await s.collection('batches').insert({ ...batch(), id: 'b-open' });
        await s.collection('payments').update('pay-1', { batchId: 'b-open' });
      },
    });
    const before = (await store.collection('payments').get('pay-1'))!;
    await user.click(await screen.findByRole('button', { name: /Correct the \$85.00 entry/ }));
    const dialog = screen.getByRole('dialog', { name: 'Correct a payment' });
    expect(within(dialog).getByText(/waiting in the deposit batch “Deposit 1”/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel it out and record the right payment' }));
    expect(within(dialog).getByText(/Say what was wrong/)).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('What was wrong'), 'typed $85 instead of $58');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel it out and record the right payment' }));

    const form = await screen.findByRole('dialog', { name: 'Record a payment' });
    expect(within(form).getByText('Ann Lee')).toBeInTheDocument();
    expect(within(form).getByLabelText('Registration')).toHaveValue('r-ann');
    expect(within(form).getByLabelText('Check number')).toHaveValue('1042');

    const all = await store.collection('payments').list();
    const reversal = all.find(p => p.reversesPaymentId === 'pay-1')!;
    expect(reversal).toMatchObject({ amountCents: -8500, kind: 'registration', registrationId: 'r-ann', batchId: null });
    expect(reversal.notes).toMatch(/typed \$85 instead of \$58/);
    const after = (await store.collection('payments').get('pay-1'))!;
    expect({ ...after, batchId: 'b-open', version: before.version, updatedAt: before.updatedAt }).toEqual(before);
    expect(after.batchId).toBeNull();
    expect((await store.collection('audit').list())[0].summary).toMatch(/offsetting entry of -\$85.00/);

    await user.click(within(form).getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Cancelled out by a correction')).toBeInTheDocument();
    expect(screen.getByText('Correcting entry')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Correct the \$85.00 entry/ })).not.toBeInTheDocument();
  });
});

describe('recordPayment and reversePayment', () => {
  it('refuses a refund without a registration, a correction of a correction, and a second correction', async () => {
    const s = new MemoryStore();
    await seed(s);
    await expect(recordPayment(s, null, { mode: 'refund', personId: 'p-ann', registrationId: null, kind: 'refund', method: 'cash', amountCents: 100, receivedOn: '2026-12-01' }))
      .rejects.toMatchObject({ code: 'needs-registration' });
    await expect(recordPayment(s, null, { mode: 'payment', personId: 'p-ann', registrationId: null, kind: 'registration', method: 'cash', amountCents: 100, receivedOn: '2026-12-01' }))
      .rejects.toMatchObject({ code: 'needs-registration' });
    const rev = await reversePayment(s, null, 'pay-2', 'wrong person', '2026-12-01');
    await expect(reversePayment(s, null, rev.id, 'again', '2026-12-01')).rejects.toMatchObject({ code: 'is-correction' });
    await expect(reversePayment(s, null, 'pay-2', 'again', '2026-12-01')).rejects.toMatchObject({ code: 'already-corrected' });
    await expect(reversePayment(s, null, 'pay-3', '  ', '2026-12-01')).rejects.toMatchObject({ code: 'reason-required' });
  });

  it('leaves a deposited payment in its closed batch when correcting it', async () => {
    const s = new MemoryStore();
    await seed(s);
    await s.collection('batches').insert({ ...batch({ depositedOn: '2026-08-03', countedCents: 8500 }), id: 'b-closed' });
    await s.collection('payments').update('pay-1', { batchId: 'b-closed' });
    const rev = await reversePayment(s, null, 'pay-1', 'bounced check', '2026-12-01');
    expect(rev.batchId).toBeNull();
    expect((await s.collection('payments').get('pay-1'))!.batchId).toBe('b-closed');
  });
});
