import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StorageError } from '../../src/core/errors';
import { MemoryStore } from '../../src/core/memoryStore';
import type { DataStore } from '../../src/core/store';
import Batches from '../../src/pages/admin/Batches';
import { addToBatch, closeBatch, removeFromBatch } from '../../src/pages/admin/batches/batchActions';
import { person } from '../helpers/factories';
import { renderWithSchool } from '../helpers/renderWithSchool';
import { failing } from './failing';
import { batch, payment } from './fixtures';

afterEach(cleanup);

async function seed(s: DataStore) {
  await s.collection('people').insert({ ...person({ firstName: 'Ann', lastName: 'Lee' }), id: 'p-ann' });
  await s.collection('people').insert({ ...person({ firstName: 'Bo', lastName: 'Park' }), id: 'p-bo' });
  await s.collection('payments').insert({ ...payment({ personId: 'p-ann', amountCents: 8500, checkNumber: '1042', receivedOn: '2026-08-02' }), id: 'chk' });
  await s.collection('payments').insert({ ...payment({ personId: 'p-bo', method: 'cash', checkNumber: undefined, amountCents: 2000, receivedOn: '2026-08-03' }), id: 'cash' });
  await s.collection('payments').insert({ ...payment({ personId: 'p-bo', method: 'card', checkNumber: undefined, amountCents: 4000 }), id: 'card' });
  await s.collection('batches').insert({ ...batch({ label: 'August deposit' }), id: 'b1' });
}

describe('Deposit batches screen', () => {
  it('starts a batch, adds checks and cash, shows totals by method, closes it and locks it', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<Batches />, { roles: ['treasurer'], seed });
    expect(await screen.findByText('$105.00')).toBeInTheDocument(); // waiting: check + cash, not the card
    await user.click(screen.getByRole('button', { name: /Start a new batch/ }));
    const dialog = screen.getByRole('dialog', { name: 'Start a new deposit batch' });
    expect(within(dialog).getByLabelText('Prepared by')).toHaveValue('Test User');
    await user.clear(within(dialog).getByLabelText('Name of the batch'));
    await user.type(within(dialog).getByLabelText('Name of the batch'), 'Fall deposit 1');
    await user.click(within(dialog).getByRole('button', { name: 'Start batch' }));

    expect(await screen.findByRole('heading', { name: 'Deposit: Fall deposit 1' })).toBeInTheDocument();
    const add = screen.getByRole('region', { name: 'Add checks and cash' });
    expect(within(add).queryByText(/Card/)).not.toBeInTheDocument();
    await user.click(within(add).getByLabelText(/Choose all 2 payments waiting/));
    await user.click(within(add).getByRole('button', { name: 'Add 2 payments ($105.00)' }));
    await screen.findByText('Check 1042');
    const summary = screen.getByRole('article');
    expect(within(summary).getByText('Checks (1)').nextSibling).toHaveTextContent('$85.00');
    expect(within(summary).getByText('Cash (1)').nextSibling).toHaveTextContent('$20.00');
    expect(within(summary).getByText('Expected total').nextSibling).toHaveTextContent('$105.00');

    // A count that does not match needs a note.
    const close = screen.getByRole('form', { name: 'Count and close' });
    await user.type(within(close).getByLabelText('Total counted'), '100');
    expect(within(close).getByText('Short by $5.00')).toBeInTheDocument();
    await user.click(within(close).getByRole('button', { name: /Close the batch/ }));
    expect(within(close).getByText(/Explain the difference here/)).toBeInTheDocument();
    await user.type(within(close).getByLabelText(/^Note/), 'One $5 bill missing; recounted twice');
    await user.click(within(close).getByRole('button', { name: /Close the batch/ }));
    await user.click(screen.getByRole('button', { name: 'Close and lock' }));

    expect(await screen.findByText('This batch is closed')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Add checks and cash' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /out of this batch/ })).not.toBeInTheDocument();
    expect(within(screen.getByRole('article')).getByText('Short by $5.00')).toBeInTheDocument();
    const created = (await store.collection('batches').list({ where: { label: 'Fall deposit 1' } }))[0];
    expect(created).toMatchObject({ countedCents: 10000 });
    expect(created.depositedOn).not.toBeNull();
    expect(created.notes).toMatch(/One \$5 bill missing/);
    const audit = (await store.collection('audit').list()).map(a => a.summary);
    expect(audit.some(s => /Started deposit batch “Fall deposit 1”/.test(s))).toBe(true);
    expect(audit.some(s => /Added 2 payments \(\$105.00\)/.test(s))).toBe(true);
    expect(audit.some(s => /expected \$105.00, counted \$100.00 \(short by \$5.00\)/.test(s))).toBe(true);

    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    await user.click(screen.getByRole('button', { name: /Print deposit summary/ }));
    expect(print).toHaveBeenCalled();
  });

  it('takes a payment back out of an open batch', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<Batches />, {
      roles: ['treasurer'], route: '/?batch=b1',
      seed: async s => { await seed(s); await s.collection('payments').update('chk', { batchId: 'b1' }); },
    });
    await user.click(await screen.findByRole('button', { name: 'Take line 1, Ann Lee, $85.00, out of this batch' }));
    await waitFor(async () => expect((await store.collection('payments').get('chk'))!.batchId).toBeNull());
    expect(await screen.findByText('There is nothing in this batch yet.')).toBeInTheDocument();
  });

  it('shows the reason and changes nothing when adding fails', async () => {
    const user = userEvent.setup();
    const inner = new MemoryStore();
    await seed(inner);
    const store = failing(inner, 'payments', 'update', new StorageError('write-failed', 'quota'));
    await renderWithSchool(<Batches />, { roles: ['treasurer'], route: '/?batch=b1', store });
    const add = await screen.findByRole('region', { name: 'Add checks and cash' });
    await user.click(within(add).getByLabelText(/Choose all/));
    await user.click(within(add).getByRole('button', { name: /Add 2 payments/ }));
    expect(await screen.findByText(/storage is full or refused the change/)).toBeInTheDocument();
    expect((await inner.collection('payments').list()).every(p => p.batchId === null)).toBe(true);
  });

  it('closing needs a note when the count differs and a fresh count when the batch changed; a closed batch is locked', async () => {
    const s = new MemoryStore();
    await seed(s);
    await s.collection('payments').update('chk', { batchId: 'b1' });
    const b = (await s.collection('batches').get('b1'))!;
    await expect(closeBatch(s, null, 'b1', { countedCents: 8400, depositedOn: '2026-08-04', expectedCents: 8500, version: b.version }))
      .rejects.toMatchObject({ code: 'note-required' });
    await expect(closeBatch(s, null, 'b1', { countedCents: 8500, depositedOn: '2026-08-04', expectedCents: 9000, version: b.version }))
      .rejects.toMatchObject({ code: 'batch-changed' });
    await closeBatch(s, null, 'b1', { countedCents: 8500, depositedOn: '2026-08-04', expectedCents: 8500, version: b.version });
    const cash = (await s.collection('payments').get('cash'))!;
    await expect(addToBatch(s, null, 'b1', [cash])).rejects.toMatchObject({ code: 'batch-closed' });
    const chk = (await s.collection('payments').get('chk'))!;
    await expect(removeFromBatch(s, null, 'b1', chk)).rejects.toMatchObject({ code: 'batch-closed' });
  });

  it('refuses a card payment or one already in a batch', async () => {
    const s = new MemoryStore();
    await seed(s);
    await s.collection('batches').insert({ ...batch({ label: 'Other' }), id: 'b2' });
    const card = (await s.collection('payments').get('card'))!;
    await expect(addToBatch(s, null, 'b1', [card])).rejects.toMatchObject({ code: 'not-depositable' });
    const chk = (await s.collection('payments').get('chk'))!;
    await addToBatch(s, null, 'b2', [chk]);
    await expect(addToBatch(s, null, 'b1', [chk])).rejects.toMatchObject({ code: 'already-batched' });
  });
});
