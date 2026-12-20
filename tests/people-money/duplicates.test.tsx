import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { StorageError } from '../../src/core/errors';
import { MemoryStore } from '../../src/core/memoryStore';
import type { DataStore } from '../../src/core/store';
import People from '../../src/pages/admin/People';
import { offering, person } from '../helpers/factories';
import { renderWithSchool } from '../helpers/renderWithSchool';
import { failing } from './failing';
import { enrollment, payment, registration } from './fixtures';

afterEach(cleanup);

async function makePair(s: DataStore) {
  const a = await s.collection('people').insert({ ...person({ firstName: 'Ann', lastName: 'Lee', email: 'ann@example.org', phone: '', city: 'Springfield' }), id: 'p-a' });
  const b = await s.collection('people').insert({ ...person({ firstName: 'Ann', lastName: 'Lee', email: 'ann.lee@example.org', phone: '555-0122', city: '' }), id: 'p-b' });
  const r = await s.collection('registrations').insert(registration(b.id));
  await s.collection('payments').insert(payment({ personId: b.id, registrationId: r.id }));
  return { a, b };
}
const seedPair = async (s: DataStore): Promise<void> => { await makePair(s); };

describe('Possible duplicates', () => {
  it('is reached from the list and offers each pair for comparison', async () => {
    const user = userEvent.setup();
    await renderWithSchool(<People />, { roles: ['registrar'], seed: seedPair });
    await user.click(await screen.findByRole('button', { name: 'Review possible duplicates' }));
    expect(await screen.findByRole('heading', { name: 'Possible duplicates', level: 1 })).toBeInTheDocument();
    expect(screen.getByText(/Same name, but no email or phone in common/)).toBeInTheDocument();
  });

  it('remembers "these are different people" so the pair is not suggested again', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<People />, { roles: ['registrar'], route: '/?view=duplicates', seed: seedPair });
    await user.click(await screen.findByRole('button', { name: /^Compare/ }));
    await user.click(screen.getByRole('button', { name: 'These are different people' }));
    await user.click(screen.getByRole('button', { name: 'They are different people' }));
    expect(await screen.findByText('No possible duplicates')).toBeInTheDocument();
    expect((await store.collection('people').get('p-a'))!.notDuplicateOfIds).toEqual(['p-b']);
    expect((await store.collection('people').get('p-b'))!.notDuplicateOfIds).toEqual(['p-a']);
    expect((await store.collection('audit').list())[0].summary).toMatch(/different people/);
  });

  it('merges with the values staff chose, and hides the other record', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<People />, { roles: ['registrar'], route: '/?view=duplicates', seed: seedPair });
    await user.click(await screen.findByRole('button', { name: /^Compare/ }));
    const dialog = screen.getByRole('dialog');
    const emailRow = within(dialog).getByRole('row', { name: /^Email/ });
    await user.click(within(emailRow).getByRole('radio', { name: /Record B/ }));
    await user.click(within(dialog).getByRole('radio', { name: /Keep Record A/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Merge…' }));
    const confirm = screen.getByRole('dialog', { name: 'Merge these two records?' });
    expect(confirm).toHaveTextContent(/1 registration, 0 places in\s+offerings, 1 payment/);
    await user.click(within(confirm).getByRole('button', { name: 'Merge records' }));
    expect(await screen.findByText(/Merged. One record remains for Ann Lee/)).toBeInTheDocument();
    const kept = (await store.collection('people').get('p-a'))!;
    expect(kept).toMatchObject({ email: 'ann.lee@example.org', phone: '555-0122', city: 'Springfield', mergedIntoId: null });
    expect((await store.collection('people').get('p-b'))!.mergedIntoId).toBe('p-a');
    expect((await store.collection('registrations').list())[0].personId).toBe('p-a');
    expect((await store.collection('payments').list())[0].personId).toBe('p-a');
    expect(await screen.findByText('No possible duplicates')).toBeInTheDocument();
  });

  it('asks which place to keep when both are in the same offering', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<People />, {
      roles: ['registrar'], route: '/?view=duplicates',
      seed: async s => {
        const { a, b } = await makePair(s);
        const o = await s.collection('offerings').insert(offering({ title: 'Local History' }));
        await s.collection('enrollments').insert({ ...enrollment(a.id, o.id), id: 'e-a' });
        await s.collection('enrollments').insert({ ...enrollment(b.id, o.id), id: 'e-b' });
      },
    });
    await user.click(await screen.findByRole('button', { name: /^Compare/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Choose which place to keep in Local History/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Merge…' })).toBeDisabled();
    await user.click(within(dialog).getByRole('radio', { name: 'Keep the place of Record A' }));
    await user.click(within(dialog).getByRole('button', { name: 'Merge…' }));
    await user.click(screen.getByRole('button', { name: 'Merge records' }));
    await screen.findByText(/Merged/);
    expect((await store.collection('enrollments').get('e-a'))!.status).toBe('enrolled');
    expect((await store.collection('enrollments').get('e-b'))).toMatchObject({ status: 'cancelled', personId: 'p-a' });
  });

  it('shows why nothing was changed when the merge fails', async () => {
    const user = userEvent.setup();
    const inner = new MemoryStore();
    const store = failing(inner, 'payments', 'update', new StorageError('write-failed', 'quota'));
    await renderWithSchool(<People />, { roles: ['registrar'], route: '/?view=duplicates', store, seed: seedPair });
    await user.click(await screen.findByRole('button', { name: /^Compare/ }));
    await user.click(screen.getByRole('button', { name: 'Merge…' }));
    await user.click(screen.getByRole('button', { name: 'Merge records' }));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/storage is full or refused the change/);
    expect((await inner.collection('people').get('p-b'))!.mergedIntoId).toBeNull();
    expect((await inner.collection('registrations').list())[0].personId).toBe('p-b');
  });

  it('is not available without people.merge', async () => {
    await renderWithSchool(<People />, { roles: ['assistant-registrar'], route: '/?view=duplicates', seed: seedPair });
    expect(await screen.findByText(/not allowed to review or merge/)).toBeInTheDocument();
    cleanup();
    await renderWithSchool(<People />, { roles: ['assistant-registrar'], seed: seedPair });
    await screen.findByText('2 people in the directory.');
    expect(screen.queryByRole('button', { name: 'Review possible duplicates' })).not.toBeInTheDocument();
  });
});

describe('Import from CSV (screen)', () => {
  it('previews, lists problems, imports and points to the duplicate review', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<People />, {
      roles: ['admin'],
      seed: async s => { await s.collection('people').insert(person({ firstName: 'Ann', lastName: 'Lee', email: 'ann@example.org' })); },
    });
    await user.click(await screen.findByRole('button', { name: /Import from CSV/ }));
    const dialog = screen.getByRole('dialog', { name: 'Import people from a CSV file' });
    const csv = 'First Name,Last Name,Email\nAnn,Lee,other@example.org\nCy,Ng,cy@example.org\n,NoFirst,x@example.org\n';
    const file = new File([csv], 'people.csv', { type: 'text/csv' });
    fireEvent.change(within(dialog).getByLabelText('CSV file of people'), { target: { files: [file] } });
    expect(await within(dialog).findByText('What “people.csv” would do')).toBeInTheDocument();
    expect(within(dialog).getByText(/Line 4: No first and last name/)).toBeInTheDocument();
    expect(await store.collection('people').count()).toBe(1);
    await user.click(within(dialog).getByRole('button', { name: 'Import 2 people' }));
    expect(await within(dialog).findByText('Import finished')).toBeInTheDocument();
    expect(await store.collection('people').count()).toBe(3);
    expect((await store.collection('audit').list())[0]).toMatchObject({ action: 'import' });
    await user.click(within(dialog).getByRole('button', { name: 'Review possible duplicates' }));
    expect(await screen.findByRole('heading', { name: 'Possible duplicates', level: 1 })).toBeInTheDocument();
  });

  it('says nothing was imported when saving fails', async () => {
    const user = userEvent.setup();
    const inner = new MemoryStore();
    const store = failing(inner, 'people', 'insert', new StorageError('write-failed', 'quota'));
    await renderWithSchool(<People />, { roles: ['admin'], store });
    await user.click(await screen.findByRole('button', { name: /Import from CSV/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('CSV file of people'), {
      target: { files: [new File(['First Name,Last Name\nCy,Ng\n'], 'p.csv', { type: 'text/csv' })] },
    });
    await user.click(await within(dialog).findByRole('button', { name: 'Import 1 person' }));
    await waitFor(() => expect(within(dialog).getByText('Nothing was imported')).toBeInTheDocument());
    expect(await inner.collection('people').count()).toBe(0);
    expect(await inner.collection('audit').count()).toBe(0);
  });
});
