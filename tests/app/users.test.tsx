import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OpenAccessAuth, type AuthProvider } from '../../src/core/auth';
import { DomainError } from '../../src/core/errors';
import type { Role } from '../../src/core/roles';
import { ROLES } from '../../src/core/roles';
import type { DataStore } from '../../src/core/store';
import Users from '../../src/pages/admin/Users';
import { createLocalAuth, LocalPasswordAuth } from '../../src/storage/localAuth';
import { TestAuth } from '../helpers/renderWithSchool';
import { presenter } from '../helpers/factories';
import { renderShell } from './helpers';

const WAIT = { timeout: 3000 };
const named = (name: string) => screen.findByRole('heading', { name: new RegExp(`^${name}`), level: 3 }, WAIT);

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
afterEach(cleanup);

/** A local lock with Robin (administrator, signed in) and Bea (registrar). */
async function withLock(store: DataStore) {
  const auth = createLocalAuth(store) as LocalPasswordAuth;
  const robin = await auth.createFirstAdmin({ displayName: 'Robin Admin', email: 'robin@example.org', password: 'correct horse battery' });
  const bea = await auth.createUser({ displayName: 'Bea Sample', email: 'bea@example.org', roles: ['registrar'], initialPassword: 'registrar pass' });
  return { auth, robin, bea };
}

async function renderUsers(prepare: (store: DataStore) => Promise<AuthProvider>) {
  let made: AuthProvider | null = null;
  const { MemoryStore } = await import('../../src/core/memoryStore');
  const store = new MemoryStore();
  await store.open();
  made = await prepare(store);
  const r = await renderShell(<Users />, { store, auth: () => made!, route: '/admin/users' });
  await screen.findByRole('heading', { name: 'People who can sign in' }, WAIT);
  return r;
}

function card(name: string): HTMLElement {
  return screen.getByRole('heading', { name: new RegExp(`^${name}`), level: 3 }).closest('li') as HTMLElement;
}

describe('Users and roles', () => {
  it('lists people with their roles and whether they are active', async () => {
    await renderUsers(async s => (await withLock(s)).auth);
    expect(await named('Bea Sample')).toBeTruthy();
    expect(within(card('Bea Sample')).getByText('Registrar')).toBeTruthy();
    expect(within(card('Bea Sample')).getByText('Active')).toBeTruthy();
    expect(within(card('Robin Admin')).getByText('(you)')).toBeTruthy();
  });

  it('changes roles with a checklist, saves through the sign-in provider and records it', async () => {
    const { store } = await renderUsers(async s => (await withLock(s)).auth);
    await named('Bea Sample');
    fireEvent.click(within(card('Bea Sample')).getByRole('button', { name: /Change roles/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Roles for Bea Sample' });
    // Every role is offered, with its description.
    expect(within(dialog).getAllByRole('checkbox')).toHaveLength(ROLES.length);
    expect(within(dialog).getByText(/Payments, deposit batches, expenses/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Treasurer' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save roles' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
    expect(await screen.findByText('Saved the roles for Bea Sample.')).toBeTruthy();

    const bea = (await store.collection('users').list()).find(u => u.email === 'bea@example.org')!;
    expect(bea.roles).toEqual(['registrar', 'treasurer']);
    const audit = await store.collection('audit').list();
    expect(audit.some(a => a.action === 'update' && a.recordId === bea.id && /Registrar → Registrar, Treasurer/.test(a.summary))).toBe(true);
    await waitFor(() => expect(within(card('Bea Sample')).getByText('Registrar, Treasurer')).toBeTruthy());
  });

  it('lets an administrator allow one catalog editor to change prices and dates, only together with that role', async () => {
    const { store } = await renderUsers(async s => (await withLock(s)).auth);
    await named('Bea Sample');
    fireEvent.click(within(card('Bea Sample')).getByRole('button', { name: /Change roles/ }));
    const dialog = await screen.findByRole('dialog');
    const editor = within(dialog).getByRole('checkbox', { name: 'Catalog editor' }) as HTMLInputElement;
    const extra = within(dialog).getByRole('checkbox', { name: 'Catalog prices and dates' }) as HTMLInputElement;
    expect(extra.disabled).toBe(true);
    expect(within(dialog).getByText(/Tick “Catalog editor” first/)).toBeTruthy();
    fireEvent.click(editor);
    expect([extra.disabled, extra.checked]).toEqual([false, false]); // off unless the administrator ticks it
    fireEvent.click(extra);
    fireEvent.click(editor); // taking the main role away takes the add-on away too
    expect([extra.disabled, extra.checked]).toEqual([true, false]);
    fireEvent.click(editor);
    expect(extra.checked).toBe(false);
    fireEvent.click(extra);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save roles' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
    const bea = (await store.collection('users').list()).find(u => u.email === 'bea@example.org')!;
    expect(bea.roles).toEqual(['registrar', 'catalog-editor', 'catalog-details']);
  });

  it('an information manager cannot change administrators, their own roles, or offer the administrator role', async () => {
    await renderUsers(async s => {
      const { auth } = await withLock(s);
      await auth.createUser({ displayName: 'Ina Info', email: 'ina@example.org', roles: ['information-manager'], initialPassword: 'information pass' });
      await auth.signIn('ina@example.org', 'information pass');
      return auth;
    });
    await named('Bea Sample');
    expect(within(card('Robin Admin')).queryAllByRole('button')).toHaveLength(0);
    expect(within(card('Robin Admin')).getByText(/Only an administrator can change an administrator/)).toBeTruthy();
    expect(within(card('Ina Info')).queryByRole('button', { name: /Change roles/ })).toBeNull();
    fireEvent.click(within(card('Bea Sample')).getByRole('button', { name: /Change roles/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Roles for Bea Sample' });
    expect(within(dialog).getAllByRole('checkbox')).toHaveLength(ROLES.length - 1);
    expect(within(dialog).queryByRole('checkbox', { name: 'Administrator' })).toBeNull();
  });

  it('links a presenter record for the presenter role', async () => {
    let presenterId = '';
    const { store } = await renderUsers(async s => {
      presenterId = (await s.collection('presenters').insert(presenter({ name: 'Dr. Robin Example' }))).id;
      return (await withLock(s)).auth;
    });
    await named('Bea Sample');
    fireEvent.click(within(card('Bea Sample')).getByRole('button', { name: /Change roles/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Presenter' }));
    fireEvent.change(within(dialog).getByLabelText(/Presenter record/), { target: { value: presenterId } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save roles' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
    const bea = (await store.collection('users').list()).find(u => u.email === 'bea@example.org')!;
    expect(bea.roles).toEqual(['registrar', 'presenter']);
    expect(bea.presenterId).toBe(presenterId);
    const audit = await store.collection('audit').list();
    expect(audit.some(a => /Linked Bea Sample to the presenter record Dr. Robin Example/.test(a.summary))).toBe(true);
  });

  it('will not remove the last administrator, and you cannot deactivate yourself', async () => {
    await renderUsers(async s => (await withLock(s)).auth);
    await named('Robin Admin');
    const robin = card('Robin Admin');
    expect((within(robin).getByRole('button', { name: /Deactivate/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(robin).getByText('You cannot deactivate yourself.')).toBeTruthy();

    fireEvent.click(within(robin).getByRole('button', { name: /Change roles/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Administrator' }));
    const warning = within(dialog).getByText(/only active administrator who can sign in on this device/);
    expect(warning.getAttribute('role')).toBe('alert');
    expect((within(dialog).getByRole('button', { name: 'Save roles' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('deactivates and reactivates someone after asking, and records both', async () => {
    const { store } = await renderUsers(async s => (await withLock(s)).auth);
    await named('Bea Sample');
    fireEvent.click(within(card('Bea Sample')).getByRole('button', { name: /Deactivate/ }));
    const confirm = await screen.findByRole('dialog', { name: 'Deactivate Bea Sample?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Deactivate' }));
    expect(await screen.findByText('Bea Sample can no longer sign in.', {}, WAIT)).toBeTruthy();
    await waitFor(() => expect(within(card('Bea Sample')).getByText('Deactivated')).toBeTruthy());
    fireEvent.click(within(card('Bea Sample')).getByRole('button', { name: /Reactivate/ }));
    await waitFor(() => expect(within(card('Bea Sample')).getByText('Active')).toBeTruthy(), WAIT);
    const summaries = (await store.collection('audit').list()).map(a => a.summary);
    expect(summaries.some(s => /^Deactivated Bea Sample/.test(s))).toBe(true);
    expect(summaries.some(s => /^Reactivated Bea Sample/.test(s))).toBe(true);
  });

  it('adds a person with roles and a first password, and records it', async () => {
    const { store } = await renderUsers(async s => (await withLock(s)).auth);
    fireEvent.click(screen.getByRole('button', { name: /Add a person/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a person who can sign in' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Casey Volunteer' } });
    fireEvent.change(within(dialog).getByLabelText(/Email address/), { target: { value: 'casey@example.org' } });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Door volunteer' }));
    fireEvent.change(within(dialog).getByLabelText(/^First password/), { target: { value: 'door duty 2026' } });
    fireEvent.change(within(dialog).getByLabelText('Type the first password again'), { target: { value: 'door duty 2026' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add this person' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
    const casey = (await store.collection('users').list()).find(u => u.email === 'casey@example.org');
    expect(casey?.roles).toEqual(['door-volunteer']);
    const audit = await store.collection('audit').list();
    expect(audit.some(a => a.action === 'create' && a.recordId === casey?.id && /Door volunteer/.test(a.summary))).toBe(true);
    expect(JSON.stringify(audit)).not.toContain('door duty 2026');
  });

  it('keeps the dialog open with the reason when the change is refused', async () => {
    class RefusingAuth extends TestAuth {
      async setRoles(_id: string, _roles: Role[]): Promise<void> { throw new DomainError('offline', 'The server could not be reached. Nothing was changed.'); }
      async setActive(): Promise<void> {}
      async createUser(): Promise<never> { throw new Error('not used'); }
    }
    const { store } = await renderUsers(async s => {
      await s.collection('users').insert({ email: 'bea@example.org', displayName: 'Bea Sample', roles: ['registrar'], active: true, presenterId: null, lastSignInAt: null });
      return new RefusingAuth({ userId: 'test-user', email: 'staff@example.org', displayName: 'Test User', roles: ['admin'], presenterId: null });
    });
    await named('Bea Sample');
    fireEvent.click(within(card('Bea Sample')).getByRole('button', { name: /Change roles/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Treasurer' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save roles' }));
    expect(await within(dialog).findByText('The server could not be reached. Nothing was changed.')).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect((within(dialog).getByRole('checkbox', { name: 'Treasurer' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByText(/Saved the roles/)).toBeNull();
    expect(await store.collection('audit').count()).toBe(0);
  });

  it('offers to turn on the sign-in lock when none is set', async () => {
    const { auth } = await renderUsers(async s => createLocalAuth(s));
    expect(screen.getByRole('heading', { name: /Turn on a sign-in lock/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Add a person/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Robin Admin' } });
    fireEvent.change(screen.getByLabelText('Your email address'), { target: { value: 'robin@example.org' } });
    fireEvent.change(screen.getByLabelText(/^Choose a password/), { target: { value: 'correct horse battery' } });
    fireEvent.change(screen.getByLabelText('Type the password again'), { target: { value: 'correct horse battery' } });
    fireEvent.click(screen.getByRole('button', { name: 'Turn on the sign-in lock' }));
    expect(await screen.findByText(/The sign-in lock is on/, {}, WAIT)).toBeTruthy();
    expect((auth as LocalPasswordAuth).lockSet).toBe(true);
    await waitFor(() => expect(screen.getByRole('button', { name: /Add a person/ })).toBeTruthy());
  });

  it('explains when the storage mode cannot manage accounts', async () => {
    await renderUsers(async () => new OpenAccessAuth());
    expect(screen.getByText('Accounts cannot be managed here')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Add a person/ })).toBeNull();
  });

  it('shows what each role can do, generated from the permission table', async () => {
    await renderUsers(async () => new OpenAccessAuth());
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('rowheader')).toHaveLength(ROLES.length);
    const treasurer = within(table).getByRole('rowheader', { name: 'Treasurer' }).closest('tr') as HTMLElement;
    expect(within(treasurer).getByText('Prepare bank deposits')).toBeTruthy();
    const presenterRow = within(table).getByRole('rowheader', { name: 'Presenter' }).closest('tr') as HTMLElement;
    expect(within(presenterRow).getByText('Only for their own offerings.')).toBeTruthy();
  });
});
