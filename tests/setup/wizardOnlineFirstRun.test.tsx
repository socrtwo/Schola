/**
 * First run in an online mode (Supabase): nobody is signed in, and the server
 * refuses every read and write until someone is. The wizard must still run,
 * must not write anything about the school before the administrator step, and
 * must save everything after it as that administrator.
 *
 * The store here is a memory store that refuses everything while nobody is
 * signed in, as the database does for the anonymous role.
 */
import { EMPTY_SITE } from '../../src/core/site';
import { cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/pages/setup/appEnv', () => ({
  reloadApp: () => {},
  today: () => '2026-12-20',
  now: () => '2026-12-20T17:00:00.000Z',
}));

import { usePublicSchool } from '../../src/app/schoolStatus';
import type { AuthProvider, SignedInUser } from '../../src/core/auth';
import { DomainError, PermissionError } from '../../src/core/errors';
import { COLLECTIONS, SETTINGS_ID, type CollectionName, type RecordTypes } from '../../src/core/model';
import type { PublicRegistrationApi, PublicSchoolInfo } from '../../src/core/publicRegistration';
import { SchoolProvider } from '../../src/core/react';
import type { Collection } from '../../src/core/store';
import SetupWizard from '../../src/pages/setup/SetupWizard';
import { ToastProvider } from '../../src/ui';
import { GuardedStore } from '../helpers/standInOnline';

const ADMIN_ID = '3f2e1d0c-9b8a-4c7d-8e6f-5a4b3c2d1e0f';
const WRITES = new Set(['insert', 'update', 'remove', 'putMany', 'clear']);

/** Refuses every read and write while nobody is signed in, like the database for the anonymous role. */
class OnlineStore extends GuardedStore {
  who: () => SignedInUser | null = () => null;
  /** Writes tried while nobody was signed in (all refused). */
  refusedWrites: string[] = [];
  constructor() {
    super();
    Object.defineProperty(this, 'kind', { value: 'supabase' });
    Object.defineProperty(this, 'label', { value: 'Supabase (online)' });
  }
  override collection<K extends CollectionName>(name: K): Collection<RecordTypes[K]> {
    const inner = super.collection(name);
    const store = this;
    return new Proxy(inner, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);
        if (typeof value !== 'function') return value;
        return (...args: unknown[]) => {
          if (!store.who()) {
            if (WRITES.has(String(prop))) store.refusedWrites.push(`${name}.${String(prop)}`);
            return Promise.reject(new PermissionError('Sign in first.'));
          }
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      },
    });
  }
  /** After a sign-in the screens read again (as SupabaseStore.accountChanged does). */
  accountChanged(): void {
    const emit = (this as unknown as { emit(n: CollectionName): void }).emit.bind(this);
    for (const n of COLLECTIONS) emit(n);
  }
}

/** The online sign-in: creating the first administrator signs them in; refused once one exists. */
class OnlineAuth implements AuthProvider {
  readonly enforced = true;
  readonly methods = ['password'] as const;
  user: SignedInUser | null = null;
  private listeners = new Set<(u: SignedInUser | null) => void>();
  /** Like Supabase's "Confirm email". */
  confirmEmail = false;
  constructor(private store: OnlineStore, public adminExists = false) {
    store.who = () => this.user;
  }
  current() { return this.user; }
  onChange(l: (u: SignedInUser | null) => void) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  async signIn(): Promise<SignedInUser> { throw new DomainError('sign-in-failed', 'That email address and password did not match.'); }
  async signOut() { this.user = null; this.listeners.forEach(l => l(null)); }
  async createFirstAdmin(input: { email: string; displayName: string; password: string }): Promise<SignedInUser> {
    if (this.adminExists) throw new DomainError('admin-exists', 'Schola already has an administrator. Sign in, or ask the administrator to add you.');
    if (this.confirmEmail) throw new DomainError('confirm-email', `Supabase has sent an email to ${input.email} to confirm the address.`);
    this.user = { userId: ADMIN_ID, email: input.email, displayName: input.displayName, roles: ['admin'], presenterId: null };
    await this.store.collection('users').putMany([{
      id: ADMIN_ID, email: input.email, displayName: input.displayName, roles: ['admin'], active: true, presenterId: null, lastSignInAt: null,
      createdAt: '2026-12-20T17:00:00.000Z', updatedAt: '2026-12-20T17:00:00.000Z', version: 1,
    }]);
    this.adminExists = true;
    this.listeners.forEach(l => l(this.user));
    this.store.accountChanged();
    return this.user;
  }
}

/** What the public school information answers before anyone signs in. */
function publicApi(answer: 'not-set-up' | 'ready' | 'offline'): PublicRegistrationApi {
  return {
    schoolInfo: async () => {
      if (answer === 'ready') return { org: { name: 'Example Learning' } } as unknown as PublicSchoolInfo;
      if (answer === 'offline') throw new DomainError('offline', 'The online database did not answer.');
      throw new DomainError('not-set-up', 'This school is not set up yet.');
    },
    listOfferings: async () => [],
    submit: async () => { throw new Error('not used'); },
    site: async () => EMPTY_SITE,
    findPeople: async () => [],
    personPlaces: async () => { throw new Error('not used'); },
  };
}

function renderOnline(answer: 'not-set-up' | 'ready' | 'offline', opts: { adminExists?: boolean } = {}) {
  const store = new OnlineStore();
  const auth = new OnlineAuth(store, opts.adminExists);
  render(
    <SchoolProvider store={store} auth={auth} publicApi={publicApi(answer)}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/setup']}>
          <Routes>
            <Route path="/setup" element={<SetupWizard />} />
            <Route path="/signin" element={<h1>Sign-in page</h1>} />
            <Route path="/admin/dashboard" element={<h1>Dashboard page</h1>} />
            <Route path="/admin/settings" element={<h1>Settings page</h1>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </SchoolProvider>,
  );
  return { store, auth };
}

const next = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: /^(Next|Finish setup)/ }));

async function toAdminStep(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /Guide me step by step/ }));
  await screen.findByRole('heading', { level: 2, name: "Where to keep the school's records" });
  await next(user);
  await user.type(await screen.findByLabelText('Name of your school or program'), 'Example Learning');
  for (let i = 0; i < 5; i++) await next(user);
  await screen.findByRole('heading', { level: 2, name: 'The first administrator' });
}

beforeEach(() => sessionStorage.clear());
afterEach(cleanup);

describe('setup wizard, first run in the online mode (nobody signed in yet)', () => {
  it('runs; writes nothing before the administrator step; saves everything after it as that administrator', async () => {
    const { store } = renderOnline('not-set-up');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Guide me step by step/ }));
    await screen.findByRole('heading', { level: 2, name: "Where to keep the school's records" });
    expect(screen.queryByText('Schola cannot read its settings')).toBeNull();
    // Nothing is known to be there yet, so going back to this device's browser is still allowed.
    expect((screen.getByLabelText("This device's browser") as HTMLInputElement).disabled).toBe(false);
    expect(screen.queryByText(/already has records or settings/)).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Back/ }));

    await toAdminStep(user);
    expect(screen.queryByRole('button', { name: 'Skip: no sign-in for now' })).toBeNull();
    await next(user);
    expect(screen.getByText('Create the administrator account first. Without it nothing can be saved.')).toBeTruthy();
    expect(store.refusedWrites).toEqual([]);

    await user.type(screen.getByLabelText('Your name'), 'Robin Owner');
    await user.type(screen.getByLabelText('Email address'), 'owner@example.org');
    await user.type(screen.getByLabelText(/^Password/), 'a long example phrase');
    await user.type(screen.getByLabelText('Type the password again'), 'a long example phrase');
    await user.click(screen.getByRole('button', { name: 'Create the administrator account' }));
    expect(await screen.findByText('The administrator account is ready')).toBeTruthy();
    expect(screen.getByText(/You are signed in as Robin Owner/)).toBeTruthy();

    await next(user);
    await screen.findByRole('heading', { level: 2, name: 'What to start with' });
    // Counted again now that someone is signed in: the school is empty, so the demonstration school is offered.
    await waitFor(() => expect((screen.getByLabelText(/Load the demonstration school/) as HTMLInputElement).disabled).toBe(false));
    await next(user);
    await screen.findByRole('heading', { level: 2, name: 'Check your answers and finish' });
    await next(user);
    await screen.findByRole('heading', { name: 'Dashboard page' });

    expect(store.refusedWrites).toEqual([]);
    const settings = await store.collection('settings').get(SETTINGS_ID);
    expect(settings?.org.name).toBe('Example Learning');
    expect(settings?.setupCompletedAt).toBe('2026-12-20T17:00:00.000Z');
    const audit = await store.collection('audit').list();
    expect(audit.length).toBeGreaterThan(1);
    expect(new Set(audit.map(a => a.userId))).toEqual(new Set([ADMIN_ID]));
    expect(sessionStorage.getItem('schola:setup-wizard')).toBeNull();
  });

  it('manual setup: the administrator comes first, then the standard settings are saved as them', async () => {
    const { store } = renderOnline('not-set-up');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /I will set it up myself/ }));
    await screen.findByRole('heading', { level: 2, name: 'The first administrator' });
    expect(store.refusedWrites).toEqual([]);
    await user.type(screen.getByLabelText('Your name'), 'Robin Owner');
    await user.type(screen.getByLabelText('Email address'), 'owner@example.org');
    await user.type(screen.getByLabelText(/^Password/), 'a long example phrase');
    await user.type(screen.getByLabelText('Type the password again'), 'a long example phrase');
    await user.click(screen.getByRole('button', { name: 'Create the administrator account' }));
    await screen.findByText('The administrator account is ready');
    expect(store.refusedWrites).toEqual([]);
    expect(await store.collection('settings').get(SETTINGS_ID)).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Finish and open Settings/ }));
    await screen.findByRole('heading', { name: 'Settings page' });
    expect(store.refusedWrites).toEqual([]);
    expect((await store.collection('settings').get(SETTINGS_ID))?.setupMode).toBe('manual');
    expect(new Set((await store.collection('audit').list()).map(a => a.userId))).toEqual(new Set([ADMIN_ID]));
  });

  it('when the email address must be confirmed first, says that one step is left (not that it failed)', async () => {
    const { auth, store } = renderOnline('not-set-up');
    auth.confirmEmail = true;
    const user = userEvent.setup();
    await toAdminStep(user);
    await user.type(screen.getByLabelText('Your name'), 'Head Admin');
    await user.type(screen.getByLabelText('Email address'), 'head.admin@example.org');
    await user.type(screen.getByLabelText(/^Password/), 'another example phrase');
    await user.type(screen.getByLabelText('Type the password again'), 'another example phrase');
    await user.click(screen.getByRole('button', { name: 'Create the administrator account' }));
    expect(await screen.findByText('One more step: confirm your email address')).toBeTruthy();
    expect(screen.getByText(/has sent an email to head\.admin@example\.org/)).toBeTruthy();
    expect(screen.queryByText('The account was not created')).toBeNull();
    expect(screen.queryByText(/Not saved/)).toBeNull();
    expect(screen.queryByText('The administrator account was created.')).toBeNull();
    expect(screen.getByRole('link', { name: 'I followed the link: sign in' }).getAttribute('href')).toBe('/signin?next=%2Fsetup');
    expect(store.refusedWrites).toEqual([]);
  });

  it('when the project already has an administrator, says so and offers to sign in (and come back here)', async () => {
    const { store } = renderOnline('not-set-up', { adminExists: true });
    const user = userEvent.setup();
    await toAdminStep(user);
    await user.type(screen.getByLabelText('Your name'), 'Someone Else');
    await user.type(screen.getByLabelText('Email address'), 'someone@example.org');
    await user.type(screen.getByLabelText(/^Password/), 'another example phrase');
    await user.type(screen.getByLabelText('Type the password again'), 'another example phrase');
    await user.click(screen.getByRole('button', { name: 'Create the administrator account' }));
    expect(await screen.findByText('The account was not created')).toBeTruthy();
    expect(screen.getAllByText(/already has an administrator/).length).toBeGreaterThan(0);
    const link = screen.getByRole('link', { name: 'Sign in instead' });
    expect(link.getAttribute('href')).toBe('/signin?next=%2Fsetup');
    expect(store.refusedWrites).toEqual([]);
  });

  it('when the school is already set up (say, on a new device), only offers to sign in', async () => {
    renderOnline('ready');
    expect(await screen.findByText('This school is already set up')).toBeTruthy();
    expect(screen.getByText(/Example Learning is already set up here\. Sign in with your own account/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/signin');
    expect(screen.queryByRole('button', { name: /Guide me step by step/ })).toBeNull();
  });

  it('when the online database does not answer, says so and can try again', async () => {
    renderOnline('offline');
    expect(await screen.findByText('Schola cannot tell whether the school is set up')).toBeTruthy();
    expect(screen.getByText(/did not answer/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Guide me step by step/ })).toBeNull();
  });
});

describe('usePublicSchool', () => {
  it('reads the online "not set up yet" answer as not set up (not as a failure)', async () => {
    const store = new OnlineStore();
    const auth = new OnlineAuth(store);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <SchoolProvider store={store} auth={auth} publicApi={publicApi('not-set-up')}>{children}</SchoolProvider>
    );
    const { result } = renderHook(() => usePublicSchool(), { wrapper });
    await waitFor(() => expect(result.current.state).toBe('not-set-up'));
  });
});
