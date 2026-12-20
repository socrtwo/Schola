/**
 * The "Move the data somewhere else" form when the new place checks who is
 * signed in (the online database): it asks for an administrator account there
 * (or creates the project's first administrator), never keeps the password,
 * and says plainly that staff accounts are not copied.
 */
import 'fake-indexeddb/auto';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SignedInUser } from '../../src/core/auth';
import type { DataStore } from '../../src/core/store';
import DataStorage from '../../src/pages/admin/DataStorage';
import type { ConnectorModule } from '../../src/storage/registry';
import { loadStorageConfig } from '../../src/storage/registry';
import { person } from '../helpers/factories';
import { renderWithSchool } from '../helpers/renderWithSchool';
import { GuardedStore, StandInAuth } from '../helpers/standInOnline';

const OWNER: SignedInUser = {
  userId: '5c1d2e3f-4a5b-4c6d-9e8f-1a2b3c4d5e6f', email: 'owner@example.org', displayName: 'Robin Owner', roles: ['admin'], presenterId: null,
};

async function seedSchool(store: DataStore): Promise<void> {
  await store.collection('people').insert(person({ firstName: 'Lee', lastName: 'Example', email: 'lee.one@example.org' }));
  await store.collection('users').insert({
    email: 'pat.local@example.org', displayName: 'Pat Local', roles: ['registrar'], active: true, presenterId: null, lastSignInAt: null,
  });
}

function onlineChoice(target: GuardedStore, auth: StandInAuth, needsFirstAdmin: boolean): ConnectorModule {
  return {
    kind: 'supabase',
    title: 'Your school’s online database',
    available: () => true,
    createStore: () => target,
    createAuth: () => auth,
    createPublicApi: () => null,
    testConnection: async () => ({
      ok: true,
      message: needsFirstAdmin ? 'Connected. Next, create the first administrator account.' : 'Connected.',
      needsFirstAdmin,
    }),
  };
}

async function fillProject(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('radio', { name: /Your school’s online database/ }));
  await user.type(screen.getByLabelText(/Project address/), 'https://school-example.example.org');
  await user.type(screen.getByLabelText(/Public \(anon\) key/), 'public-example-key');
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); });

describe('Moving the data into the online database', () => {
  it('a new project: creates its first administrator there, copies everything but the staff accounts, and says so', async () => {
    const target = new GuardedStore();
    const auth = new StandInAuth();
    const reload = vi.fn();
    const user = userEvent.setup();
    await renderWithSchool(
      <DataStorage reload={reload} reloadDelayMs={10} loadSwitchChoices={async () => [onlineChoice(target, auth, true)]} />,
      { seed: seedSchool },
    );
    await fillProject(user);
    expect(screen.getByText('Your administrator account in that project')).toBeTruthy();
    expect(screen.getAllByText(/Staff accounts are not copied there/).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Test the connection' }));
    expect(await screen.findByText('The connection works')).toBeTruthy();
    // The project has no administrator yet, so the form switches to creating one.
    expect((screen.getByRole('radio', { name: /The project is new/ }) as HTMLInputElement).checked).toBe(true);

    // Nothing is tried until the account details are complete.
    await user.click(screen.getByRole('button', { name: 'Move the data…' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByLabelText(/^Your name/).getAttribute('aria-invalid')).toBe('true');

    await user.type(screen.getByLabelText(/^Your name/), 'Robin Owner');
    await user.type(screen.getByLabelText(/^Email address/), 'owner@example.org');
    await user.type(screen.getByLabelText(/^Password/), 'first admin example phrase');
    await user.type(screen.getByLabelText(/^Type the password again/), 'first admin example phrase');
    await user.click(screen.getByRole('button', { name: 'Move the data…' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Staff accounts are not copied there/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Copy, check and switch' }));

    expect(await screen.findByText('Moved and checked')).toBeTruthy();
    expect(screen.getByText(/add the other staff on the Users & roles page/)).toBeTruthy();
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(auth.firstAdminInputs).toEqual([{ email: 'owner@example.org', displayName: 'Robin Owner', password: 'first admin example phrase' }]);
    expect(auth.current()?.displayName).toBe('Robin Owner');
    expect(await target.collection('people').count()).toBe(1);
    expect(await target.collection('users').count()).toBe(0); // the local account was not copied
    expect(loadStorageConfig()?.kind).toBe('supabase');
    // The password is not kept anywhere on the device.
    expect(JSON.stringify({ ...localStorage })).not.toContain('first admin example phrase');
  });

  it('a wrong password: says why, copies nothing, clears the password and keeps the current choice', async () => {
    const target = new GuardedStore();
    const auth = new StandInAuth([{ email: OWNER.email, password: 'the right phrase', user: OWNER }]);
    const reload = vi.fn();
    const user = userEvent.setup();
    await renderWithSchool(
      <DataStorage reload={reload} reloadDelayMs={10} loadSwitchChoices={async () => [onlineChoice(target, auth, false)]} />,
      { seed: seedSchool },
    );
    await fillProject(user);
    expect((screen.getByRole('radio', { name: /already exists in that project/ }) as HTMLInputElement).checked).toBe(true);
    await user.type(screen.getByLabelText(/^Email address/), OWNER.email);
    await user.type(screen.getByLabelText(/^Password/), 'a wrong phrase');
    await user.click(screen.getByRole('button', { name: 'Move the data…' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Copy, check and switch' }));

    expect(await screen.findByText('The data was not moved')).toBeTruthy();
    expect(screen.getByText(/did not match/)).toBeTruthy();
    expect((screen.getByLabelText(/^Password/) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/^Email address/) as HTMLInputElement).value).toBe(OWNER.email);
    expect(await target.collection('people').count()).toBe(0);
    expect(loadStorageConfig()).toBeNull();
    await new Promise(r => setTimeout(r, 30));
    expect(reload).not.toHaveBeenCalled();

    // The right password then moves the data, signed in as that administrator.
    await user.type(screen.getByLabelText(/^Password/), 'the right phrase');
    await user.click(screen.getByRole('button', { name: 'Move the data…' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Copy, check and switch' }));
    expect(await screen.findByText('Moved and checked')).toBeTruthy();
    const moved = await target.collection('audit').list({ where: { action: 'switch-storage' } });
    expect(moved.map(a => a.userId)).toEqual([OWNER.userId]);
  });

  it('a mode without server sign-in (this browser) does not ask for an account', async () => {
    await renderWithSchool(<DataStorage />, { seed: seedSchool });
    await userEvent.setup().click(await screen.findByRole('radio', { name: /This browser on this device/ }));
    expect(screen.queryByText('Your administrator account in that project')).toBeNull();
  });
});
