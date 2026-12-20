import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StorageError } from '../../src/core/errors';
import type { Role } from '../../src/core/roles';
import HostsVenues from '../../src/pages/admin/HostsVenues';
import { renderAs } from './render';
import { seedProgram, type ProgramSeed } from './seed';

afterEach(cleanup);

async function open(roles: Role[] = ['program-chair']) {
  const out = await renderAs<ProgramSeed>(<HostsVenues />, { roles, seed: seedProgram });
  if (roles.includes('program-chair')) await screen.findByText('Example Public Library');
  return out;
}

describe('Hosts and venues', () => {
  it('adds a host and records it', async () => {
    const user = userEvent.setup();
    const { store } = await open();
    await user.click(screen.getByRole('button', { name: /Add a host/ }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Name'), 'Riverside Garden Club');
    await user.type(within(dialog).getByLabelText('Contact person (optional)'), 'Jo Example');
    await user.type(within(dialog).getByLabelText('Phone (optional)'), '555-0130');
    await user.click(within(dialog).getByRole('button', { name: 'Add host' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Riverside Garden Club')).toBeTruthy();
    const saved = (await store.collection('hosts').list()).find(h => h.name === 'Riverside Garden Club');
    expect(saved).toMatchObject({ kind: 'organization', contactName: 'Jo Example', phone: '555-0130', active: true });
    expect((await store.collection('audit').list()).map(a => a.summary)).toContain('Added host Riverside Garden Club.');
  });

  it('adds a venue on the second tab, checking the capacity', async () => {
    const user = userEvent.setup();
    const { store } = await open();
    await user.click(screen.getByRole('tab', { name: /Venues/ }));
    expect(screen.getByText('Community Hall, Room A')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Add a venue/ }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Name'), 'Community Hall');
    await user.type(within(dialog).getByLabelText('Room (optional)'), 'Room B');
    await user.type(within(dialog).getByLabelText('How many people it holds (optional)'), 'lots');
    await user.click(within(dialog).getByRole('button', { name: 'Add venue' }));
    expect(within(dialog).getByText(/Enter how many people the room holds/)).toBeTruthy();
    await user.clear(within(dialog).getByLabelText('How many people it holds (optional)'));
    await user.type(within(dialog).getByLabelText('How many people it holds (optional)'), '45');
    await user.type(within(dialog).getByLabelText('Accessibility (optional)'), 'Step-free entrance.');
    await user.click(within(dialog).getByRole('button', { name: 'Add venue' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const saved = (await store.collection('venues').list()).find(v => v.room === 'Room B');
    expect(saved).toMatchObject({ name: 'Community Hall', capacity: 45, accessibilityNotes: 'Step-free entrance.' });
    expect((await store.collection('audit').list()).some(a => a.action === 'create' && a.collection === 'venues')).toBe(true);
  });

  it('will not delete a venue an offering uses', async () => {
    const user = userEvent.setup();
    const { store, seeded } = await open();
    await user.click(screen.getByRole('tab', { name: /Venues/ }));
    await user.click(screen.getByRole('button', { name: 'Delete Community Hall, Room A' }));
    await user.click(screen.getByRole('button', { name: 'Yes, delete' }));
    expect(await screen.findByText(/cannot be deleted because 1 offering uses it/)).toBeTruthy();
    expect(await store.collection('venues').get(seeded.roomA.id)).not.toBeNull();
  });

  it('keeps edits and offers to reload when the host was changed elsewhere; reports storage failures', async () => {
    const user = userEvent.setup();
    const { store, seeded } = await open();
    await user.click(screen.getByRole('button', { name: 'Edit Example Public Library' }));
    const dialog = screen.getByRole('dialog');
    await store.collection('hosts').update(seeded.library.id, { contactName: 'Alex Example' });
    await user.type(within(dialog).getByLabelText('Notes (optional)'), 'Closed Mondays.');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await within(dialog).findByText('Someone else changed this record while you were editing.')).toBeTruthy();
    expect((within(dialog).getByLabelText('Notes (optional)') as HTMLTextAreaElement).value).toBe('Closed Mondays.');
    await user.click(within(dialog).getByRole('button', { name: /Load their version/ }));
    await waitFor(() => expect((within(dialog).getByLabelText('Contact person (optional)') as HTMLInputElement).value).toBe('Alex Example'));

    vi.spyOn(store.collection('hosts'), 'update').mockRejectedValue(new StorageError('unavailable', 'blocked'));
    await user.type(within(dialog).getByLabelText('Notes (optional)'), 'Closed Mondays.');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await within(dialog).findByText(/not letting Schola store data/)).toBeTruthy();
  });

  it('tells people without permission that they cannot manage hosts or venues', async () => {
    await open(['registrar']);
    expect(await screen.findByText(/not allowed to manage hosts or venues/)).toBeTruthy();
  });
});
