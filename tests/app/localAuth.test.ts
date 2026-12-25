import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localLockOf } from '../../src/app/localLock';
import { DomainError, ValidationError } from '../../src/core/errors';
import { MemoryStore } from '../../src/core/memoryStore';
import type { DataStore } from '../../src/core/store';
import {
  createLocalAuth, hashPassword, LOCAL_CREDENTIALS_KEY, LocalPasswordAuth, PBKDF2_ITERATIONS, verifyPassword,
  type StoredCredential,
} from '../../src/storage/localAuth';
import { person } from '../helpers/factories';
import { SCHOOL_NAME, seedSettings } from './helpers';

const ADMIN = { displayName: 'Robin Admin', email: 'robin@example.org', password: 'correct horse battery' };

function credentials(): Record<string, StoredCredential> {
  return JSON.parse(localStorage.getItem(LOCAL_CREDENTIALS_KEY) ?? '{}');
}

async function setup(): Promise<{ store: DataStore; auth: LocalPasswordAuth }> {
  const store = new MemoryStore();
  await store.open();
  await seedSettings(store);
  return { store, auth: createLocalAuth(store) as LocalPasswordAuth };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('password hashing', () => {
  it('uses PBKDF2-SHA256 with at least 210,000 iterations and a random salt per password', async () => {
    const a = await hashPassword('same password here');
    const b = await hashPassword('same password here');
    expect(a.algorithm).toBe('PBKDF2-SHA256');
    expect(a.iterations).toBeGreaterThanOrEqual(210_000);
    expect(PBKDF2_ITERATIONS).toBeGreaterThanOrEqual(210_000);
    expect(atob(a.salt).length).toBe(16);
    expect(atob(a.hash).length).toBe(32);
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
    expect(JSON.stringify(a)).not.toContain('same password here');
  });

  it('never accepts fewer iterations than the minimum', async () => {
    expect((await hashPassword('another password', 1000)).iterations).toBe(PBKDF2_ITERATIONS);
  });

  it('verifies the right password and rejects a wrong one', async () => {
    const c = await hashPassword('Lighthouse 1957');
    expect(await verifyPassword('Lighthouse 1957', c)).toBe(true);
    expect(await verifyPassword('lighthouse 1957', c)).toBe(false);
    expect(await verifyPassword('', c)).toBe(false);
  });
});

describe('LocalPasswordAuth', () => {
  it('behaves like open access while no password is set', async () => {
    const { auth } = await setup();
    expect(auth.enforced).toBe(false);
    expect(auth.methods).toEqual(['none']);
    expect(auth.lockSet).toBe(false);
    expect(auth.current()).toMatchObject({ roles: ['admin'], displayName: 'Administrator' });
    expect(await auth.signIn('anyone@example.org', 'whatever')).toMatchObject({ roles: ['admin'] });
    expect(auth.notice).toMatch(/No sign-in is set up/);
    expect(localLockOf(auth)).not.toBeNull();
  });

  it('creates the first administrator: account in users, hash only in this device\'s storage, lock on, audit entry', async () => {
    const { store, auth } = await setup();
    const seen: unknown[] = [];
    auth.onChange(u => seen.push(u));
    const me = await auth.createFirstAdmin(ADMIN);

    const users = await store.collection('users').list();
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ email: ADMIN.email, displayName: ADMIN.displayName, roles: ['admin'], active: true });
    // No password material in the data model (and so not in backups or storage switches).
    const json = JSON.stringify(users);
    expect(json).not.toMatch(/hash|salt|password/i);
    expect(json).not.toContain(ADMIN.password);

    const creds = credentials();
    expect(Object.keys(creds)).toEqual([users[0].id]);
    expect(creds[users[0].id].hash).not.toContain(ADMIN.password);
    expect(localStorage.getItem(LOCAL_CREDENTIALS_KEY)).not.toContain(ADMIN.password);

    expect(auth.lockSet).toBe(true);
    expect(auth.methods).toEqual(['password']);
    expect(auth.notice).toMatch(/lock, not security/);
    expect(me.userId).toBe(users[0].id);
    expect(auth.current()?.userId).toBe(users[0].id);
    expect(seen.at(-1)).toMatchObject({ userId: users[0].id });

    const audit = await store.collection('audit').list();
    expect(audit.some(a => a.collection === 'users' && /turned on the sign-in lock/.test(a.summary))).toBe(true);
    expect(JSON.stringify(audit)).not.toContain(ADMIN.password);
  });

  it('refuses a second first administrator once one has a password', async () => {
    const { auth } = await setup();
    await auth.createFirstAdmin(ADMIN);
    await expect(auth.createFirstAdmin({ ...ADMIN, email: 'other@example.org' })).rejects.toBeInstanceOf(DomainError);
  });

  it('rejects short passwords', async () => {
    const { auth } = await setup();
    await expect(auth.createFirstAdmin({ ...ADMIN, password: 'short' })).rejects.toBeInstanceOf(ValidationError);
    expect(auth.lockSet).toBe(false);
  });

  it('signs in with the right password only, and signs out', async () => {
    const { auth } = await setup();
    await auth.createFirstAdmin(ADMIN);
    await auth.signOut();
    expect(auth.current()).toBeNull();

    await expect(auth.signIn(ADMIN.email, 'wrong password!')).rejects.toThrow(/don't match/);
    await expect(auth.signIn('nobody@example.org', ADMIN.password)).rejects.toThrow(/don't match/);
    expect(auth.current()).toBeNull();

    const u = await auth.signIn('  ROBIN@example.org ', ADMIN.password);
    expect(u.displayName).toBe(ADMIN.displayName);
    expect(auth.current()?.userId).toBe(u.userId);
  });

  it('keeps the sign-in across a reload in the same tab', async () => {
    const { store, auth } = await setup();
    await auth.createFirstAdmin(ADMIN);
    const again = new LocalPasswordAuth(store);
    expect(again.current()?.email).toBe(ADMIN.email);
  });

  it('follows changes to the signed-in account and drops the sign-in when it is deactivated', async () => {
    const { store, auth } = await setup();
    await auth.createFirstAdmin(ADMIN);
    const bea = await auth.createUser({ email: 'bea@example.org', displayName: 'Bea Sample', roles: ['registrar'], initialPassword: 'registrar pass' });
    await auth.signOut();
    await auth.signIn('bea@example.org', 'registrar pass');
    const off = auth.onChange(() => {});
    await store.collection('users').update(bea.id, { roles: ['registrar', 'treasurer'] });
    await vi.waitFor(() => expect(auth.current()?.roles).toEqual(['registrar', 'treasurer']));
    await store.collection('users').update(bea.id, { active: false });
    await vi.waitFor(() => expect(auth.current()).toBeNull());
    off();
  });

  it('adds people with a password only once the lock is on', async () => {
    const { auth } = await setup();
    await expect(auth.createUser({ email: 'bea@example.org', displayName: 'Bea Sample', roles: ['registrar'], initialPassword: 'registrar pass' }))
      .rejects.toThrow(/turn on the sign-in lock/i);
    await auth.createFirstAdmin(ADMIN);
    await expect(auth.createUser({ email: 'bea@example.org', displayName: 'Bea Sample', roles: ['registrar'] }))
      .rejects.toBeInstanceOf(ValidationError);
    const bea = await auth.createUser({ email: 'bea@example.org', displayName: 'Bea Sample', roles: ['registrar'], initialPassword: 'registrar pass' });
    expect(bea.roles).toEqual(['registrar']);
    await expect(auth.createUser({ email: 'BEA@example.org', displayName: 'Bea Again', roles: ['registrar'], initialPassword: 'registrar pass' }))
      .rejects.toThrow(/already has that email/);
    await auth.signOut();
    expect((await auth.signIn('bea@example.org', 'registrar pass')).roles).toEqual(['registrar']);
    // A registrar cannot manage accounts, even through the provider.
    await expect(auth.setRoles(bea.id, ['admin'])).rejects.toThrow(/Only an administrator/);
  });

  it('never removes or deactivates the last active administrator, nor lets you deactivate yourself', async () => {
    const { store, auth } = await setup();
    const robin = await auth.createFirstAdmin(ADMIN);
    await expect(auth.setRoles(robin.userId, ['registrar'])).rejects.toThrow(/only active administrator/);
    await expect(auth.setActive(robin.userId, false)).rejects.toThrow(/your own account/);

    const sam = await auth.createUser({ email: 'sam@example.org', displayName: 'Sam Example', roles: ['admin'], initialPassword: 'second admin' });
    // With another administrator who can sign in here, Robin may step down.
    await auth.setRoles(robin.userId, ['admin', 'treasurer']);
    await auth.setActive(sam.id, false);
    expect((await store.collection('users').get(sam.id))?.active).toBe(false);
    // Sam is deactivated, so Robin is the last active administrator again.
    await expect(auth.setRoles(robin.userId, ['treasurer'])).rejects.toThrow(/only active administrator/);
    await auth.setActive(sam.id, true);
    await auth.setRoles(robin.userId, ['treasurer']);
    expect(auth.current()?.roles).toEqual(['treasurer']);
  });

  it('someone who manages accounts without being an administrator cannot become one or touch one', async () => {
    const { store, auth } = await setup();
    const robin = await auth.createFirstAdmin(ADMIN);
    const info = await auth.createUser({ displayName: 'Ina Info', email: 'ina@example.org', roles: ['information-manager'], initialPassword: 'information pass' });
    const bea = await auth.createUser({ displayName: 'Bea', email: 'bea@example.org', roles: ['registrar'], initialPassword: 'registrar pass' });
    await auth.signIn('ina@example.org', 'information pass');
    await auth.setRoles(bea.id, ['registrar', 'publicity']);
    const before = credentials();
    for (const attempt of [
      () => auth.setRoles(info.id, ['admin']), () => auth.setRoles(info.id, ['information-manager', 'treasurer']), () => auth.setRoles(bea.id, ['admin']),
      () => auth.setRoles(robin.userId, ['registrar']), () => auth.setActive(robin.userId, false), () => auth.setPassword(robin.userId, 'a new password here'),
      () => auth.createUser({ displayName: 'X', email: 'x@example.org', roles: ['admin'], initialPassword: 'some long password' }),
    ]) await expect(attempt()).rejects.toThrow(/Nothing was changed/);
    expect(credentials()).toEqual(before);
    const users = await store.collection('users').list();
    expect(users.map(u => [u.displayName, u.roles, u.active]).sort()).toEqual([
      ['Bea', ['registrar', 'publicity'], true], ['Ina Info', ['information-manager'], true], ['Robin Admin', ['admin'], true],
    ]);
    await auth.setPassword(info.id, 'my own new password');
  });

  it('does not count an administrator without a password on this device', async () => {
    const { store, auth } = await setup();
    const robin = await auth.createFirstAdmin(ADMIN);
    await store.collection('users').insert({
      email: 'restored@example.org', displayName: 'Restored Admin', roles: ['admin'], active: true, presenterId: null, lastSignInAt: null,
    });
    await expect(auth.setRoles(robin.userId, ['registrar'])).rejects.toThrow(/who can sign in on this device/);
  });

  it('refuses sign-in for a deactivated account', async () => {
    const { auth } = await setup();
    await auth.createFirstAdmin(ADMIN);
    const bea = await auth.createUser({ email: 'bea@example.org', displayName: 'Bea Sample', roles: ['registrar'], initialPassword: 'registrar pass' });
    await auth.setActive(bea.id, false);
    await auth.signOut();
    await expect(auth.signIn('bea@example.org', 'registrar pass')).rejects.toThrow(/deactivated/);
  });

  it('lets an administrator set a new password for someone (recorded in the audit trail)', async () => {
    const { store, auth } = await setup();
    await auth.createFirstAdmin(ADMIN);
    const bea = await auth.createUser({ email: 'bea@example.org', displayName: 'Bea Sample', roles: ['registrar'], initialPassword: 'registrar pass' });
    await auth.setPassword(bea.id, 'a brand new one');
    await auth.signOut();
    await expect(auth.signIn('bea@example.org', 'registrar pass')).rejects.toThrow();
    await auth.signIn('bea@example.org', 'a brand new one');
    const audit = await store.collection('audit').list();
    expect(audit.some(a => /new sign-in password for Bea Sample/.test(a.summary))).toBe(true);
  });

  it('recovery removes only this device\'s passwords: school data, accounts and other settings stay', async () => {
    const { store, auth } = await setup();
    await auth.createFirstAdmin(ADMIN);
    await auth.createUser({ email: 'bea@example.org', displayName: 'Bea Sample', roles: ['registrar'], initialPassword: 'registrar pass' });
    await store.collection('people').insert(person());
    localStorage.setItem('schola:storage-config', JSON.stringify({ kind: 'browser', chosenAt: '2026-12-01T00:00:00.000Z' }));
    await auth.signOut();

    const before = {
      users: await store.collection('users').list(),
      people: await store.collection('people').list(),
      settings: await store.collection('settings').list(),
    };
    expect(await auth.recoveryPhrase()).toBe(SCHOOL_NAME);
    await expect(auth.removeLock('example lifelong learning')).rejects.toBeInstanceOf(ValidationError);
    expect(auth.lockSet).toBe(true);

    await auth.removeLock(SCHOOL_NAME);
    expect(auth.lockSet).toBe(false);
    expect(localStorage.getItem(LOCAL_CREDENTIALS_KEY)).toBeNull();
    expect(localStorage.getItem('schola:storage-config')).not.toBeNull();
    expect(auth.current()).toMatchObject({ roles: ['admin'] });

    expect(await store.collection('users').list()).toEqual(before.users);
    expect(await store.collection('people').list()).toEqual(before.people);
    expect(await store.collection('settings').list()).toEqual(before.settings);
    const audit = await store.collection('audit').list();
    expect(audit.some(a => /Removed the sign-in lock/.test(a.summary) && a.userId === null)).toBe(true);
  });

  it('uses a fixed phrase for recovery before the school has a name', async () => {
    const store = new MemoryStore();
    const auth = createLocalAuth(store) as LocalPasswordAuth;
    expect(await auth.recoveryPhrase()).toBe('remove the lock');
  });

  it('reports honestly when the device will not store the password', async () => {
    const { store, auth } = await setup();
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      if (key === LOCAL_CREDENTIALS_KEY) throw new DOMException('full', 'QuotaExceededError');
      return original.call(this, key, value);
    };
    try {
      await expect(auth.createFirstAdmin(ADMIN)).rejects.toThrow(/would not let Schola store the password/);
    } finally {
      Storage.prototype.setItem = original;
    }
    expect(auth.lockSet).toBe(false);
    // The half-made account was taken back.
    expect(await store.collection('users').list()).toHaveLength(0);
  });
});
