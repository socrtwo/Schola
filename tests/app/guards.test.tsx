import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import App from '../../src/app/App';
import { OpenAccessAuth, type AuthProvider, type SignedInUser } from '../../src/core/auth';
import { renderWithSchool } from '../helpers/renderWithSchool';
import { LocationProbe, renderShell } from './helpers';

const WAIT = { timeout: 5000 };
const location = () => screen.getByTestId('location').textContent;
/** Waits until the lazily loaded screen has replaced the loading message. */
const pageLoaded = () => waitFor(() => expect(screen.queryByText('Loading…')).toBeNull(), WAIT);

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
afterEach(cleanup);

function app() {
  return <><App /><LocationProbe /></>;
}

describe('route guards', () => {
  it('sends someone who is not signed in to the sign-in page, remembering where they were going', async () => {
    await renderWithSchool(app(), { roles: null, route: '/admin/people?tab=2' });
    expect(await screen.findByRole('heading', { name: 'Staff sign-in' }, WAIT)).toBeTruthy();
    expect(location()).toBe(`/signin?next=${encodeURIComponent('/admin/people?tab=2')}`);
  });

  it('shows the no-access page for a screen the roles do not allow', async () => {
    await renderWithSchool(app(), { roles: ['registrar'], route: '/admin/users' });
    expect(await screen.findByText("You don't have access to this page. Ask an administrator.", {}, WAIT)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Users and roles' })).toBeNull();
  });

  it('opens a permitted screen', async () => {
    await renderWithSchool(app(), { roles: ['admin'], route: '/admin/audit' });
    expect(await screen.findByRole('heading', { name: 'Audit trail' }, WAIT)).toBeTruthy();
  });

  it('takes #/admin to the dashboard', async () => {
    await renderWithSchool(app(), { roles: ['executive'], route: '/admin' });
    await waitFor(() => expect(location()).toBe('/admin/dashboard'), WAIT);
    await pageLoaded();
    expect(screen.queryByText(/don't have access/)).toBeNull();
  });

  it('tells someone without any role that they have no screens', async () => {
    await renderWithSchool(app(), { roles: [], route: '/admin' });
    expect(await screen.findByText(/no roles yet, so there are no editors' screens/, {}, WAIT)).toBeTruthy();
  });

  it('shows a not-found page for unknown addresses', async () => {
    await renderWithSchool(app(), { roles: ['admin'], route: '/admin/no-such-screen' });
    expect(await screen.findByText("We couldn't find that page", {}, WAIT)).toBeTruthy();
    cleanup();
    await renderWithSchool(app(), { roles: ['admin'], route: '/nowhere' });
    expect(await screen.findByText("We couldn't find that page", {}, WAIT)).toBeTruthy();
  });

  it('sends old 1.x addresses to their new place', async () => {
    await renderWithSchool(app(), { roles: ['admin'], route: '/students' });
    await screen.findByRole('navigation', { name: "Editors' menu" }, WAIT);
    expect(location()).toBe('/admin/people');
  });

  it('in open access (no lock) lets anyone in, without a sign-out button', async () => {
    await renderShell(<App />, { auth: () => new OpenAccessAuth(), route: '/admin/users' });
    expect(await screen.findByRole('heading', { name: 'Users and roles' }, WAIT)).toBeTruthy();
    expect(screen.getAllByText('No sign-in on this device').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Sign out/ })).toBeNull();
    expect(screen.queryByText('Sign-in on this device is a lock, not security.')).toBeNull();
  });
});

describe('the editors\' shell', () => {
  it('says the sign-in is a lock, not security, when a local lock is set', async () => {
    await renderWithSchool(app(), { roles: ['admin'], route: '/admin/audit' });
    await screen.findByRole('heading', { name: 'Audit trail' }, WAIT);
    expect(screen.getByText('Sign-in on this device is a lock, not security.')).toBeTruthy();
  });

  it('shows the school name, the signed-in person and their roles, and signs out', async () => {
    const { auth } = await renderWithSchool(app(), { roles: ['registrar', 'treasurer'], route: '/admin/dashboard' });
    await screen.findByRole('navigation', { name: "Editors' menu" }, WAIT);
    const header = screen.getByRole('banner');
    expect(within(header).getByText('Example Lifelong Learning')).toBeTruthy();
    expect(within(header).getByText('Signed in as Test User')).toBeTruthy();
    expect(within(header).getByText('Registrar, Treasurer')).toBeTruthy();
    fireEvent.click(within(header).getByRole('button', { name: /Sign out/ }));
    expect(await screen.findByRole('heading', { name: 'Staff sign-in' }, WAIT)).toBeTruthy();
    expect(auth.current()).toBeNull();
  });

  it('lists only the screens each role may open', async () => {
    for (const role of ['door-volunteer', 'treasurer', 'admin'] as const) {
      await renderWithSchool(app(), { roles: [role], route: '/admin/dashboard' });
      const nav = await screen.findByRole('navigation', { name: "Editors' menu" }, WAIT);
      const links = within(nav).getAllByRole('link').map(a => a.textContent);
      if (role === 'door-volunteer') {
        expect(links).toContain('Rosters & attendance');
        expect(links).not.toContain('Users & roles');
        expect(links).not.toContain('Payments');
        expect(within(nav).queryByText('Money')).toBeNull();
      }
      if (role === 'treasurer') {
        expect(links).toEqual(expect.arrayContaining(['Payments', 'Deposit batches', 'Expenses', 'Reports']));
        expect(links).not.toContain('Audit trail');
      }
      if (role === 'admin') expect(links).toEqual(expect.arrayContaining(['Users & roles', 'Audit trail', 'Settings']));
      cleanup();
    }
  });
});

describe('setup', () => {
  it('takes an administrator from the dashboard to setup once, then shows a banner instead', async () => {
    await renderWithSchool(app(), { roles: ['admin'], route: '/admin/dashboard', withSettings: false });
    await waitFor(() => expect(location()).toBe('/setup'), WAIT);
    cleanup();
    await renderWithSchool(app(), { roles: ['admin'], route: '/admin/dashboard', withSettings: false });
    expect(await screen.findByRole('link', { name: 'Finish setting up' }, WAIT)).toBeTruthy();
    await pageLoaded();
    expect(location()).toBe('/admin/dashboard');
  });

  it('tells other staff that an administrator must finish setup', async () => {
    await renderWithSchool(app(), { roles: ['registrar'], route: '/admin/dashboard', withSettings: false });
    expect(await screen.findByText(/An administrator needs to finish setting up/, {}, WAIT)).toBeTruthy();
    expect(location()).toBe('/admin/dashboard');
  });

  it('public pages say the school has not finished setting up', async () => {
    await renderWithSchool(app(), { roles: null, route: '/', withSettings: false });
    expect(await screen.findByText("This school hasn't finished setting up yet", {}, WAIT)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Staff sign-in/ })).toBeTruthy();
  });

  it('public pages show the school name and a staff sign-in link once set up', async () => {
    await renderWithSchool(app(), { roles: null, route: '/' });
    expect(await within(screen.getByRole('banner')).findByText('Example Lifelong Learning', {}, WAIT)).toBeTruthy();
    await pageLoaded();
    expect(screen.queryByText("This school hasn't finished setting up yet")).toBeNull();
    expect(screen.getByRole('link', { name: /Staff sign-in/ }).getAttribute('href')).toBe('/admin');
  });

  it('with server accounts, lets anyone at the device start setup before there is any account', async () => {
    const serverAuth: AuthProvider = {
      enforced: true, methods: ['password'], current: () => null, onChange: () => () => {},
      signIn: async (): Promise<SignedInUser> => { throw new Error('not used'); }, signOut: async () => {},
    };
    await renderShell(<App />, { auth: () => serverAuth, route: '/setup', settings: 'none' });
    await pageLoaded();
    expect(location()).toBe('/setup');
    expect(screen.queryByText(/don't have access/)).toBeNull();
  });

  it('asks for sign-in or permission for setup otherwise', async () => {
    // A local lock that is set always has an administrator, who signs in first.
    await renderWithSchool(app(), { roles: null, route: '/setup', withSettings: false });
    expect(await screen.findByRole('heading', { name: 'Staff sign-in' }, WAIT)).toBeTruthy();
    cleanup();
    await renderWithSchool(app(), { roles: null, route: '/setup' });
    expect(await screen.findByRole('heading', { name: 'Staff sign-in' }, WAIT)).toBeTruthy();
    cleanup();
    await renderWithSchool(app(), { roles: ['registrar'], route: '/setup' });
    expect(await screen.findByText("You don't have access to this page. Ask an administrator.", {}, WAIT)).toBeTruthy();
  });
});
