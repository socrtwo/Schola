import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../src/app/App';
import { safeNext } from '../../src/app/guards';
import type { AuthProvider, SignedInUser } from '../../src/core/auth';
import type { DataStore } from '../../src/core/store';
import { createLocalAuth, LOCAL_CREDENTIALS_KEY, LocalPasswordAuth } from '../../src/storage/localAuth';
import { TestAuth } from '../helpers/renderWithSchool';
import { person } from '../helpers/factories';
import { renderShell, SCHOOL_NAME } from './helpers';

const WAIT = { timeout: 3000 };
const location = () => screen.getByTestId('location').textContent;

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
afterEach(cleanup);

async function lockedAuth(store: DataStore): Promise<LocalPasswordAuth> {
  const auth = createLocalAuth(store) as LocalPasswordAuth;
  await auth.createFirstAdmin({ displayName: 'Robin Admin', email: 'robin@example.org', password: 'correct horse battery' });
  await auth.signOut();
  return auth;
}

async function renderLocked(route: string) {
  const { MemoryStore } = await import('../../src/core/memoryStore');
  const store = new MemoryStore();
  await store.open();
  const auth = await lockedAuth(store);
  return renderShell(<App />, { store, auth: () => auth, route });
}

function fill(email: string, password: string) {
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('sign-in page', () => {
  it('only follows addresses inside the app after signing in', () => {
    expect(safeNext('/admin/people')).toBe('/admin/people');
    expect(safeNext('https://example.org/')).toBe('/admin');
    expect(safeNext('//example.org')).toBe('/admin');
    expect(safeNext(null)).toBe('/admin');
    expect(safeNext('/signin?next=/admin')).toBe('/admin');
  });

  it('with the lock on: says it is a lock, refuses a wrong password, then signs in and goes on', async () => {
    await renderLocked('/admin/users');
    expect(await screen.findByRole('heading', { name: 'Staff sign-in' }, WAIT)).toBeTruthy();
    expect(screen.getByText('Sign-in on this device is a lock, not security')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Google/ })).toBeNull();

    fill('robin@example.org', 'not the password');
    expect(await screen.findByText(/don't match an account on this device/, {}, WAIT)).toBeTruthy();
    expect((screen.getByLabelText('Email address') as HTMLInputElement).value).toBe('robin@example.org');

    fill('robin@example.org', 'correct horse battery');
    expect(await screen.findByRole('heading', { name: 'Users and roles' }, WAIT)).toBeTruthy();
    expect(location()).toBe('/admin/users');
  });

  it('asks for the missing fields in plain words', async () => {
    await renderLocked('/signin');
    await screen.findByRole('heading', { name: 'Staff sign-in' }, WAIT);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByText(/Enter your email address/)).toBeTruthy();
    expect(screen.getByText('Enter your password.')).toBeTruthy();
  });

  it('shows and hides the password', async () => {
    await renderLocked('/signin');
    await screen.findByRole('heading', { name: 'Staff sign-in' }, WAIT);
    const input = screen.getByLabelText('Password') as HTMLInputElement;
    expect(input.type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: /Show/ }));
    expect(input.type).toBe('text');
    fireEvent.click(screen.getByRole('button', { name: /Hide/ }));
    expect(input.type).toBe('password');
  });

  it('removes the lock on this device when the school\'s name is typed exactly, keeping every record', async () => {
    const { MemoryStore } = await import('../../src/core/memoryStore');
    const store = new MemoryStore();
    await store.open();
    const auth = await lockedAuth(store);
    await store.collection('people').insert(person());
    await renderShell(<App />, { store, auth: () => auth, route: '/signin?next=/admin/audit' });
    await screen.findByRole('heading', { name: 'Staff sign-in' }, WAIT);
    const usersBefore = await store.collection('users').list();
    const peopleBefore = await store.collection('people').list();

    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    expect(await screen.findByText(/there is no email reset/)).toBeTruthy();
    const confirm = await screen.findByLabelText(new RegExp(`type the school's name: ${SCHOOL_NAME}`), {}, WAIT);
    const button = screen.getByRole('button', { name: 'Remove the sign-in lock on this device' }) as HTMLButtonElement;
    fireEvent.change(confirm, { target: { value: 'example lifelong learning' } });
    expect(button.disabled).toBe(true);
    fireEvent.change(confirm, { target: { value: SCHOOL_NAME } });
    expect(button.disabled).toBe(false);
    fireEvent.click(button);

    expect(await screen.findByRole('heading', { name: 'Audit trail' }, WAIT)).toBeTruthy();
    expect(localStorage.getItem(LOCAL_CREDENTIALS_KEY)).toBeNull();
    expect(await store.collection('users').list()).toEqual(usersBefore);
    expect(await store.collection('people').list()).toEqual(peopleBefore);
    await waitFor(async () => {
      const audit = await store.collection('audit').list();
      expect(audit.some(a => /Removed the sign-in lock/.test(a.summary))).toBe(true);
    });
  });

  it('offers an emailed link where the mode can send one, and Google where offered', async () => {
    const requestPasswordReset = vi.fn(async () => {});
    const serverAuth: AuthProvider = {
      enforced: true,
      methods: ['password', 'google'],
      current: () => null,
      onChange: () => () => {},
      signIn: async (): Promise<SignedInUser> => { throw new Error('not used'); },
      signInWithGoogle: async (): Promise<SignedInUser> => { throw new Error('not used'); },
      signOut: async () => {},
      requestPasswordReset,
    };
    await renderShell(<App />, { auth: () => serverAuth, route: '/signin' });
    await screen.findByRole('heading', { name: 'Staff sign-in' }, WAIT);
    expect(screen.queryByText('Sign-in on this device is a lock, not security')).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    const form = await screen.findByRole('form', { name: 'Forgot your password?' });
    fireEvent.change(form.querySelector('input')!, { target: { value: 'robin@example.org' } });
    fireEvent.click(screen.getByRole('button', { name: 'Email me a link' }));
    expect(await screen.findByText('Check your email')).toBeTruthy();
    expect(requestPasswordReset).toHaveBeenCalledWith('robin@example.org');
  });

  it('in open access explains that no sign-in is needed', async () => {
    await renderShell(<App />, { auth: s => createLocalAuth(s), route: '/signin' });
    expect(await screen.findByRole('heading', { name: 'No sign-in is needed on this device' }, WAIT)).toBeTruthy();
  });
});

describe('reset-password page', () => {
  it('explains what to do where there are no reset links', async () => {
    await renderShell(<App />, { auth: s => createLocalAuth(s), route: '/reset-password' });
    expect(await screen.findByText(/Password-reset links only work/, {}, WAIT)).toBeTruthy();
  });

  it('sets the new password where the mode supports it, after checking both copies match', async () => {
    const completePasswordReset = vi.fn(async () => {});
    class ResetAuth extends TestAuth { completePasswordReset = completePasswordReset; }
    await renderShell(<App />, { auth: () => new ResetAuth(null), route: '/reset-password' });
    await screen.findByRole('heading', { name: 'Choose a new password' }, WAIT);
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'a long new password' } });
    fireEvent.change(screen.getByLabelText('Type the new password again'), { target: { value: 'a different one' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save my new password' }));
    expect(screen.getByText(/not the same/)).toBeTruthy();
    expect(completePasswordReset).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Type the new password again'), { target: { value: 'a long new password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save my new password' }));
    expect(await screen.findByText('Your new password is set')).toBeTruthy();
    expect(completePasswordReset).toHaveBeenCalledWith('a long new password');
  });
});
