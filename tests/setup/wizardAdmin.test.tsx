import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/pages/setup/appEnv', () => ({
  reloadApp: () => {},
  today: () => '2026-12-20',
  now: () => '2026-12-20T17:00:00.000Z',
}));

import type { AuthProvider, SignedInUser } from '../../src/core/auth';
import { MemoryStore } from '../../src/core/memoryStore';
import { SETTINGS_ID } from '../../src/core/model';
import { SchoolProvider } from '../../src/core/react';
import type { DataStore } from '../../src/core/store';
import SetupWizard from '../../src/pages/setup/SetupWizard';
import { ToastProvider } from '../../src/ui';

/** A sign-in provider that can create the first administrator (like the local lock or Supabase). */
class FirstAdminAuth implements AuthProvider {
  readonly methods = ['password'] as const;
  private user: SignedInUser | null = null;
  private listeners = new Set<(u: SignedInUser | null) => void>();
  constructor(readonly enforced: boolean, private store: DataStore) {}
  current() { return this.user; }
  onChange(l: (u: SignedInUser | null) => void) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  async signIn(): Promise<SignedInUser> { throw new Error('not used'); }
  async signOut() { this.user = null; this.listeners.forEach(l => l(null)); }
  async createFirstAdmin(input: { email: string; displayName: string; password: string }): Promise<SignedInUser> {
    if (input.password.length < 8) throw new Error('too short');
    const u = await this.store.collection('users').insert({
      email: input.email, displayName: input.displayName, roles: ['admin'], active: true, presenterId: null, lastSignInAt: null,
    });
    this.user = { userId: u.id, email: u.email, displayName: u.displayName, roles: ['admin'], presenterId: null };
    this.listeners.forEach(l => l(this.user));
    return this.user;
  }
}

async function renderWizard(enforced: boolean) {
  const store = new MemoryStore();
  const auth = new FirstAdminAuth(enforced, store);
  render(
    <SchoolProvider store={store} auth={auth}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/setup']}>
          <Routes>
            <Route path="/setup" element={<SetupWizard />} />
            <Route path="/admin/dashboard" element={<h1>Dashboard page</h1>} />
            <Route path="/admin/settings" element={<h1>Settings page</h1>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </SchoolProvider>,
  );
  return { store, auth };
}

const next = () => userEvent.click(screen.getByRole('button', { name: /^(Next|Finish and open Settings)/ }));

async function fillAdmin(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Your name'), 'Pat Sample');
  await user.type(screen.getByLabelText('Email address'), 'pat@example.org');
  await user.type(screen.getByLabelText(/^Password/), 'a long passphrase');
  await user.type(screen.getByLabelText('Type the password again'), 'a long passphrase');
  await user.click(screen.getByRole('button', { name: 'Create the administrator account' }));
}

beforeEach(() => sessionStorage.clear());
afterEach(cleanup);

describe('setup wizard: the first administrator', () => {
  it('device lock: says plainly it is not security; may be skipped, or created', async () => {
    const { store } = await renderWizard(false);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Guide me step by step/ }));
    await screen.findByRole('heading', { level: 2, name: "Where to keep the school's records" });
    await next();
    await user.type(await screen.findByLabelText('Name of your school or program'), 'Example Learning');
    for (let i = 0; i < 5; i++) await next();
    await screen.findByRole('heading', { level: 2, name: 'The first administrator' });
    expect(screen.getByText('This is a lock for this device, not security')).toBeTruthy();

    await next();
    expect(screen.getByText(/Create the administrator account, or choose "Skip: no sign-in for now"/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Skip: no sign-in for now' }));
    await next();
    await screen.findByRole('heading', { level: 2, name: 'What to start with' });
    await next();
    expect(await screen.findByText('Skipped: no sign-in for now.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Change administrator' }));
    await screen.findByRole('heading', { level: 2, name: 'The first administrator' });
    await user.click(screen.getByRole('button', { name: 'Create the administrator account' }));
    expect(screen.getAllByText('Enter your name.').length).toBeGreaterThan(0);
    expect(await store.collection('users').count()).toBe(0);
    await fillAdmin(user);
    expect(await screen.findByText('The administrator account is ready')).toBeTruthy();
    expect(screen.getByText(/You are signed in as Pat Sample \(pat@example.org\)/)).toBeTruthy();
    const users = await store.collection('users').list();
    expect(users.map(u => [u.email, u.roles])).toEqual([['pat@example.org', ['admin']]]);
    expect((await store.collection('audit').list()).some(a => a.collection === 'users' && /pat@example.org/.test(a.summary))).toBe(true);
    expect(sessionStorage.getItem('schola:setup-wizard')).not.toMatch(/passphrase/);
  });

  it('online mode, manual setup: the administrator comes first, cannot be skipped, then the settings are saved', async () => {
    const { store } = await renderWizard(true);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /I will set it up myself/ }));
    await screen.findByRole('heading', { level: 2, name: 'The first administrator' });
    expect(screen.getByText(/Manual setup: create the administrator account first/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Skip: no sign-in for now' })).toBeNull();
    expect(screen.queryByText('This is a lock for this device, not security')).toBeNull();

    await next();
    expect(screen.getByText('Create the administrator account first. Without it nothing can be saved.')).toBeTruthy();
    expect(await store.collection('settings').get(SETTINGS_ID)).toBeNull();

    await fillAdmin(user);
    await screen.findByText('The administrator account is ready');
    await next();
    await screen.findByRole('heading', { name: 'Settings page' });
    expect((await store.collection('settings').get(SETTINGS_ID))!.setupMode).toBe('manual');
  });
});
