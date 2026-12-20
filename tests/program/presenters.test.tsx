import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StorageError } from '../../src/core/errors';
import type { Role } from '../../src/core/roles';
import Presenters from '../../src/pages/admin/Presenters';
import { presenter } from '../helpers/factories';
import { renderAs } from './render';
import { seedProgram, type ProgramSeed } from './seed';

afterEach(cleanup);

async function open(roles: Role[] = ['program-chair']) {
  const out = await renderAs<ProgramSeed>(<Presenters />, {
    roles,
    seed: async s => {
      const seed = await seedProgram(s);
      await s.collection('presenters').insert(presenter({ name: 'Former Presenter', active: false }));
      return seed;
    },
  });
  if (roles.includes('program-chair') || roles.includes('admin')) await screen.findByText('Dr. Robin Example');
  return out;
}

describe('Presenters', () => {
  it('lists active presenters with contact, usual fee, W-9 and their number of offerings', async () => {
    const user = userEvent.setup();
    await open();
    const row = screen.getByText('Dr. Robin Example').closest('tr') as HTMLElement;
    const cells = within(row).getAllByRole('cell').map(c => c.textContent);
    expect(cells.slice(1, 5)).toEqual(['robin@example.org555-0110', '$150.00', 'Not yet', '1']);
    expect(screen.queryByText('Former Presenter')).toBeNull();
    await user.click(screen.getByLabelText('Show presenters who are no longer active'));
    expect(screen.getByText('Former Presenter')).toBeTruthy();
  });

  it('adds a presenter with fee in cents and an audit entry', async () => {
    const user = userEvent.setup();
    const { store } = await open();
    await user.click(screen.getByRole('button', { name: /Add a presenter/ }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Name'), 'Morgan Example');
    await user.type(within(dialog).getByLabelText('Biography (optional)'), 'Former museum curator.');
    await user.type(within(dialog).getByLabelText('Email (optional)'), 'morgan@example.org');
    await user.type(within(dialog).getByLabelText('Usual fee (optional)'), '125.50');
    await user.click(within(dialog).getByLabelText('Tax form (W-9) received'));
    await user.click(within(dialog).getByRole('button', { name: 'Add presenter' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const saved = (await store.collection('presenters').list()).find(p => p.name === 'Morgan Example');
    expect(saved).toMatchObject({ bio: 'Former museum curator.', email: 'morgan@example.org', defaultFeeCents: 12550, taxFormOnFile: true, active: true });
    expect((await store.collection('audit').list()).map(a => a.summary)).toContain('Added presenter Morgan Example.');
  });

  it('refuses a missing name and a malformed email', async () => {
    const user = userEvent.setup();
    const { store } = await open();
    await user.click(screen.getByRole('button', { name: /Add a presenter/ }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Email (optional)'), 'not-an-email');
    await user.type(within(dialog).getByLabelText('Usual fee (optional)'), 'ten');
    await user.click(within(dialog).getByRole('button', { name: 'Add presenter' }));
    expect(within(dialog).getByText('Enter the presenter’s name.')).toBeTruthy();
    expect(within(dialog).getByText(/email address does not look right/)).toBeTruthy();
    expect(within(dialog).getByText(/not an amount of money/)).toBeTruthy();
    expect(await store.collection('presenters').count()).toBe(3);
  });

  it('shows their offerings and handles an edit made elsewhere', async () => {
    const user = userEvent.setup();
    const { store, seeded } = await open();
    await user.click(screen.getByRole('button', { name: 'Edit Lee Sample' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Their offerings')).toBeTruthy();
    expect(within(dialog).getByText(/101 Birds of the Valley/)).toBeTruthy();
    await store.collection('presenters').update(seeded.lee.id, { phone: '555-0199' });
    await user.type(within(dialog).getByLabelText('Biography (optional)'), ' Leads walks.');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await within(dialog).findByText('Someone else changed this presenter while you were editing.')).toBeTruthy();
    expect((within(dialog).getByLabelText('Biography (optional)') as HTMLTextAreaElement).value).toBe('Birdwatcher and author. Leads walks.');
    await user.click(within(dialog).getByRole('button', { name: /Load their version/ }));
    await waitFor(() => expect((within(dialog).getByLabelText('Phone (optional)') as HTMLInputElement).value).toBe('555-0199'));
  });

  it('will not delete a presenter who is on an offering, but deletes an unused one', async () => {
    const user = userEvent.setup();
    const { store } = await open(['admin']);
    await user.click(screen.getByRole('button', { name: 'Delete Lee Sample' }));
    await user.click(screen.getByRole('button', { name: 'Yes, delete' }));
    expect(await screen.findByText(/Lee Sample cannot be deleted because 1 offering lists them/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Keep them' }));
    await user.click(screen.getByLabelText('Show presenters who are no longer active'));
    await user.click(screen.getByRole('button', { name: 'Delete Former Presenter' }));
    await user.click(screen.getByRole('button', { name: 'Yes, delete' }));
    await waitFor(() => expect(screen.queryByText('Former Presenter')).toBeNull());
    expect((await store.collection('audit').list()).map(a => a.summary)).toContain('Deleted presenter Former Presenter.');
  });

  it('reports a failed save and keeps the form open', async () => {
    const user = userEvent.setup();
    const { store } = await open();
    vi.spyOn(store.collection('presenters'), 'insert').mockRejectedValue(new StorageError('write-failed', 'full'));
    await user.click(screen.getByRole('button', { name: /Add a presenter/ }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Name'), 'Morgan Example');
    await user.click(within(dialog).getByRole('button', { name: 'Add presenter' }));
    expect(await within(dialog).findByText('The presenter was not saved.')).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('tells people without permission that they cannot manage presenters', async () => {
    await open(['registrar']);
    expect(await screen.findByText(/not allowed to manage presenters/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Add a presenter/ })).toBeNull();
  });
});
