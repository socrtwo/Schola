import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { StorageError } from '../../src/core/errors';
import { MemoryStore } from '../../src/core/memoryStore';
import type { DataStore } from '../../src/core/store';
import Expenses from '../../src/pages/admin/Expenses';
import { deleteExpense } from '../../src/pages/admin/expenses/expenseActions';
import { offering, presenter, term } from '../helpers/factories';
import { renderWithSchool } from '../helpers/renderWithSchool';
import { failing } from './failing';
import { enrollment, expense } from './fixtures';

afterEach(cleanup);

async function seed(s: DataStore) {
  await s.collection('terms').insert({ ...term(), id: 't1' });
  await s.collection('presenters').insert({ ...presenter({ name: 'Dr. Robin Example', taxFormOnFile: false, defaultFeeCents: 25000 }), id: 'pr1' });
  await s.collection('presenters').insert({ ...presenter({ name: 'Lee Sample', taxFormOnFile: true }), id: 'pr2' });
  await s.collection('offerings').insert({ ...offering({ title: 'Painting for Beginners', termId: 't1', presenterIds: ['pr1'], presenterFeeCents: 30000 }), id: 'o1' });
  await s.collection('offerings').insert({ ...offering({ title: 'Local History', number: '102', termId: 't1', presenterIds: ['pr2'] }), id: 'o2' });
  await s.collection('enrollments').insert(enrollment('p1', 'o1', { priceCents: 8500 }));
  await s.collection('enrollments').insert(enrollment('p2', 'o1', { priceCents: 8500 }));
  await s.collection('expenses').insert({ ...expense({ offeringId: 'o2', termId: 't1', presenterId: 'pr2', payee: 'Lee Sample', amountCents: 210000, paidOn: '2026-10-01', method: 'check', checkNumber: '501' }), id: 'x1' });
  await s.collection('expenses').insert({ ...expense({ offeringId: 'o1', termId: 't1', kind: 'materials', payee: 'Art Supply Co.', amountCents: 4500, paidOn: null }), id: 'x2' });
}

describe('Expenses list', () => {
  it('records a presenter fee for an offering, filling in the presenter and the planned fee', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<Expenses />, { roles: ['treasurer'], seed });
    await user.click(await screen.findByRole('button', { name: /Record an expense/ }));
    const dialog = screen.getByRole('dialog', { name: 'Record an expense' });
    await user.selectOptions(within(dialog).getByLabelText(/^Offering/), 'o1');
    expect(within(dialog).getByLabelText(/^Presenter/)).toHaveValue('pr1');
    expect(within(dialog).getByLabelText(/^Paid to/)).toHaveValue('Dr. Robin Example');
    expect(within(dialog).getByLabelText(/^Term/)).toHaveValue('t1');
    await user.click(within(dialog).getByRole('button', { name: 'Use the planned fee ($300.00)' }));
    await user.type(within(dialog).getByLabelText(/^Date paid/), '2026-11-02');
    await user.selectOptions(within(dialog).getByLabelText(/^How it was paid/), 'check');
    await user.click(within(dialog).getByRole('button', { name: 'Record expense' }));
    expect(within(dialog).getByText('Enter the number of the check written.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/^Check number/), '502');
    await user.click(within(dialog).getByRole('button', { name: 'Record expense' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const saved = (await store.collection('expenses').list({ where: { checkNumber: '502' } }))[0];
    expect(saved).toMatchObject({ offeringId: 'o1', presenterId: 'pr1', termId: 't1', kind: 'presenter-fee', payee: 'Dr. Robin Example', amountCents: 30000, paidOn: '2026-11-02', method: 'check' });
    expect((await store.collection('audit').list())[0]).toMatchObject({ action: 'create', collection: 'expenses', recordId: saved.id });
    expect(await screen.findByText('Check 502')).toBeInTheDocument();
  });

  it('changes an expense, asking to reload after someone else changed it', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<Expenses />, { roles: ['treasurer'], seed });
    await user.click(await screen.findByRole('button', { name: 'Change the $45.00 expense to Art Supply Co.' }));
    const dialog = screen.getByRole('dialog', { name: 'Change an expense' });
    await user.clear(within(dialog).getByLabelText(/^Amount/));
    await user.type(within(dialog).getByLabelText(/^Amount/), '50');
    await store.collection('expenses').update('x2', { notes: 'changed elsewhere' });
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/Someone else changed this record/);
    expect(within(dialog).getByLabelText(/^Amount/)).toHaveValue('50');
    await user.click(within(dialog).getByRole('button', { name: 'Load the latest version' }));
    await waitFor(() => expect(within(dialog).getByLabelText(/^Notes/)).toHaveValue('changed elsewhere'));
    await user.clear(within(dialog).getByLabelText(/^Amount/));
    await user.type(within(dialog).getByLabelText(/^Amount/), '50');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect((await store.collection('expenses').get('x2'))!.amountCents).toBe(5000);
    expect((await store.collection('audit').list())[0].summary).toMatch(/from \$45.00 materials .* to \$50.00 materials/);
  });

  it('removes only unpaid expenses, with an audit entry', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<Expenses />, { roles: ['treasurer'], seed });
    await screen.findByText('Art Supply Co.');
    expect(screen.queryByRole('button', { name: /Remove the unpaid \$2,100.00/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove the unpaid $45.00 expense to Art Supply Co.' }));
    await user.click(screen.getByRole('button', { name: 'Remove expense' }));
    await waitFor(async () => expect(await store.collection('expenses').get('x2')).toBeNull());
    expect((await store.collection('audit').list())[0]).toMatchObject({ action: 'delete', collection: 'expenses', recordId: 'x2' });
    const paid = (await store.collection('expenses').get('x1'))!;
    await expect(deleteExpense(store, null, paid)).rejects.toMatchObject({ code: 'paid' });
  });

  it('keeps the input and shows the reason when saving fails', async () => {
    const user = userEvent.setup();
    const inner = new MemoryStore();
    await seed(inner);
    const store = failing(inner, 'expenses', 'insert', new StorageError('write-failed', 'quota'));
    await renderWithSchool(<Expenses />, { roles: ['treasurer'], store });
    await user.click(await screen.findByRole('button', { name: /Record an expense/ }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/^Paid to/), 'Print Shop');
    await user.selectOptions(within(dialog).getByLabelText(/^What it is for/), 'printing');
    await user.type(within(dialog).getByLabelText(/^Amount/), '120');
    await user.click(within(dialog).getByRole('button', { name: 'Record expense' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/storage is full or refused the change/);
    expect(within(dialog).getByLabelText(/^Paid to/)).toHaveValue('Print Shop');
    expect(await inner.collection('expenses').count()).toBe(2);
  });

  it('is read-only without expenses.edit', async () => {
    await renderWithSchool(<Expenses />, { roles: ['program-chair'], seed });
    await screen.findByText('Art Supply Co.');
    expect(screen.queryByRole('button', { name: /Record an expense/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Change the/ })).not.toBeInTheDocument();
  });
});

describe('Expense summaries', () => {
  it('shows income against expenses per offering', async () => {
    const user = userEvent.setup();
    await renderWithSchool(<Expenses />, { roles: ['treasurer'], seed });
    await user.click(await screen.findByRole('tab', { name: /By offering/ }));
    const row = await screen.findByRole('row', { name: /101 Painting for Beginners/ });
    expect(within(row).getAllByRole('cell').map(c => c.textContent)).toEqual(['2', '$170.00', '$0.00', '$45.00', '$125.00']);
    const history = screen.getByRole('row', { name: /102 Local History/ });
    expect(within(history).getAllByRole('cell').map(c => c.textContent)).toEqual(['0', '$0.00', '$0.00', '$2,100.00', '-$2,100.00']);
  });

  it('totals presenter pay per calendar year, with the W-9 and threshold note', async () => {
    const user = userEvent.setup();
    await renderWithSchool(<Expenses />, {
      roles: ['treasurer'],
      seed: async s => {
        await seed(s);
        await s.collection('expenses').insert(expense({ presenterId: 'pr1', payee: 'Dr. Robin Example', amountCents: 199999, paidOn: '2026-03-01' }));
        await s.collection('expenses').insert(expense({ presenterId: 'pr1', payee: 'Dr. Robin Example', amountCents: 70000, paidOn: '2025-06-01' }));
      },
    });
    await user.click(await screen.findByRole('tab', { name: /Presenter totals/ }));
    await user.selectOptions(screen.getByLabelText('Calendar year'), '2026');
    expect(screen.getByText(/information, not tax advice/)).toBeInTheDocument();
    expect(screen.getByText(/For payments made in 2026 and later the threshold is \$2,000/)).toBeInTheDocument();
    const lee = screen.getByRole('row', { name: /Lee Sample/ });
    expect(within(lee).getByText('At or over $2,000.00: may need a 1099-NEC')).toBeInTheDocument();
    const robin = screen.getByRole('row', { name: /Dr. Robin Example/ });
    expect(within(robin).getByText('Under $2,000.00')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Calendar year'), '2025');
    const robin2025 = screen.getByRole('row', { name: /Dr. Robin Example/ });
    expect(within(robin2025).getByText('At or over $600.00 and no W-9 on file: ask for one')).toBeInTheDocument();
  });
});
