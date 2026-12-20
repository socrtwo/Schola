/**
 * Moving data into, and restoring into, a place that checks every request
 * against the signed-in person (as Supabase does), without a database: the
 * target is a memory store that says it enforces permissions, and its sign-in
 * is a small stand-in. The same flows run against real PostgreSQL + PostgREST
 * in tests/supabase/transfer-db.test.ts when a database is available.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OPEN_ACCESS_USER_ID, type AuthProvider, type SignedInUser } from '../../src/core/auth';
import { recordAudit } from '../../src/core/audit';
import { DomainError, StorageError } from '../../src/core/errors';
import { MemoryStore } from '../../src/core/memoryStore';
import { collectionsChecksum } from '../../src/core/backup';
import { COLLECTIONS, type AppUser } from '../../src/core/model';
import type { Role } from '../../src/core/roles';
import type { DataStore, StorageConfig } from '../../src/core/store';
import { collectionsLeftAlone, createBackup, restoreBackup } from '../../src/storage/backup';
import { loadDemoData } from '../../src/storage/demo';
import { connector as memoryConnector } from '../../src/storage/memory';
import { loadStorageConfig } from '../../src/storage/registry';
import { TARGET_SIGN_IN_MESSAGE, countAllRecords, switchStorage } from '../../src/storage/switch';
import { signInToTarget } from '../../src/pages/admin/data/SwitchSection';
import { person } from '../helpers/factories';
import { GuardedStore, STAND_IN_FIRST_ADMIN_ID, StandInAuth } from '../helpers/standInOnline';

const TODAY = '2026-12-20';
const ADMIN_ID = STAND_IN_FIRST_ADMIN_ID;
const REGISTRAR_ID = '2b9e4f10-3c2d-4e5f-9a8b-7c6d5e4f3a2b';
const onlineConfig: StorageConfig = {
  kind: 'supabase', supabase: { url: 'https://school-example.example.org', anonKey: 'public-example-key' }, chosenAt: '2026-12-20T00:00:00.000Z',
};

function signedIn(userId: string, email: string, displayName: string, roles: Role[]): SignedInUser {
  return { userId, email, displayName, roles, presenterId: null };
}

const ADMIN = signedIn(ADMIN_ID, 'office.admin@example.org', 'Office Admin', ['admin']);
const REGISTRAR = signedIn(REGISTRAR_ID, 'front.desk@example.org', 'Front Desk', ['registrar']);

function accountRecord(u: SignedInUser): AppUser {
  return {
    id: u.userId, email: u.email, displayName: u.displayName, roles: u.roles, active: true, presenterId: null, lastSignInAt: null,
    createdAt: '2026-12-01T09:00:00.000Z', updatedAt: '2026-12-01T09:00:00.000Z', version: 1,
  };
}

/** The online project: its own administrator account is already there. */
async function onlineProject(): Promise<{ target: GuardedStore; auth: StandInAuth }> {
  const target = new GuardedStore();
  await target.collection('users').putMany([accountRecord(ADMIN), accountRecord(REGISTRAR)]);
  const auth = new StandInAuth([
    { email: ADMIN.email, password: 'admin example phrase', user: ADMIN },
    { email: REGISTRAR.email, password: 'desk example phrase', user: REGISTRAR },
  ]);
  return { target, auth };
}

/** Demo data used without sign-in, plus a local lock account that means nothing online. */
async function localSchool(): Promise<MemoryStore> {
  const s = new MemoryStore();
  await loadDemoData(s, { today: TODAY });
  const open = signedIn(OPEN_ACCESS_USER_ID, '', 'Administrator', ['admin']);
  await recordAudit(s, open, { action: 'export', summary: 'Downloaded a backup of the demonstration data.' });
  await s.collection('users').insert({
    email: 'pat.local@example.org', displayName: 'Pat Local', roles: ['registrar'], active: true, presenterId: null, lastSignInAt: null,
  });
  await s.blobs.put('cover.jpg', new Blob([new Uint8Array([255, 216, 255, 224, 1, 2, 3])], { type: 'image/jpeg' }));
  return s;
}

function connectorFor(target: DataStore, auth: AuthProvider) {
  return { ...memoryConnector, kind: 'supabase' as const, createStore: () => target, createAuth: () => auth };
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('collectionsLeftAlone', () => {
  it('is the staff accounts for a place that checks sign-in, and nothing otherwise', () => {
    expect(collectionsLeftAlone(new GuardedStore())).toEqual(['users']);
    expect(collectionsLeftAlone(new MemoryStore())).toEqual([]);
  });
});

describe('switchStorage into a place that checks who is signed in', () => {
  it('reads and writes nothing there until an administrator is signed in', async () => {
    const source = await localSchool();
    const { target, auth } = await onlineProject();
    const writes = vi.spyOn(target.collection('people'), 'putMany');
    const counts = vi.spyOn(target.collection('people'), 'count');

    const err = await switchStorage(source, onlineConfig, { connector: connectorFor(target, auth) }).catch(e => e);
    expect(err).toBeInstanceOf(DomainError);
    expect((err as DomainError).code).toBe('target-sign-in');
    expect((err as Error).message).toBe(TARGET_SIGN_IN_MESSAGE);
    expect(writes).not.toHaveBeenCalled();
    expect(counts).not.toHaveBeenCalled();
    expect(loadStorageConfig()).toBeNull();
  });

  it('refuses a signed-in person who may not manage storage, and signs them out again', async () => {
    const source = await localSchool();
    const { target, auth } = await onlineProject();
    const err = await switchStorage(source, onlineConfig, {
      connector: connectorFor(target, auth),
      prepareTarget: signInToTarget({ mode: 'existing', email: REGISTRAR.email, password: 'desk example phrase', displayName: '' }),
    }).catch(e => e);
    expect((err as DomainError).code).toBe('target-sign-in');
    expect(auth.current()).toBeNull();
    expect(auth.signOuts).toBe(1);
    expect(await target.collection('people').count()).toBe(0);
    expect(loadStorageConfig()).toBeNull();
  });

  it('a wrong password stops it before anything is copied', async () => {
    const source = await localSchool();
    const { target, auth } = await onlineProject();
    const err = await switchStorage(source, onlineConfig, {
      connector: connectorFor(target, auth),
      prepareTarget: signInToTarget({ mode: 'existing', email: ADMIN.email, password: 'not the password', displayName: '' }),
    }).catch(e => e);
    expect((err as DomainError).code).toBe('sign-in-failed');
    expect(await target.collection('people').count()).toBe(0);
    expect(loadStorageConfig()).toBeNull();
  });

  it('signed in as an administrator: copies everything but the staff accounts, checks it, and records who did it', async () => {
    const source = await localSchool();
    const { target, auth } = await onlineProject();
    const progress: string[] = [];
    const report = await switchStorage(source, onlineConfig, {
      connector: connectorFor(target, auth),
      onProgress: m => progress.push(m),
      user: signedIn(OPEN_ACCESS_USER_ID, '', 'Administrator', ['admin']),
      prepareTarget: signInToTarget({ mode: 'existing', email: ADMIN.email, password: 'admin example phrase', displayName: '' }),
    });

    expect(report.skipped).toEqual(['users']);
    expect(report.counts.users).toBeUndefined();
    expect(report.counts.people).toBe(40);
    expect(report.attachments).toBe(1);
    expect(progress).toContain('Signing in to the new storage…');
    // The project's own accounts are exactly as they were; the local lock account was not copied.
    expect((await target.collection('users').list()).map(u => u.displayName).sort()).toEqual(['Front Desk', 'Office Admin']);
    // Everything else matches the source, record for record.
    for (const name of ['people', 'payments', 'registrations', 'attendance'] as const) {
      expect(await target.collection(name).count()).toBe(await source.collection(name).count());
    }
    // The audit entries made without sign-in keep their (UUID) user id.
    const earlier = await target.collection('audit').list({ where: { action: 'export' } });
    expect(earlier.map(a => a.userId)).toEqual([OPEN_ACCESS_USER_ID]);
    // The move itself is recorded there by the administrator signed in there.
    const moved = await target.collection('audit').list({ where: { action: 'switch-storage' } });
    expect(moved).toHaveLength(1);
    expect(moved[0].userId).toBe(ADMIN_ID);
    expect(moved[0].summary).toMatch(/Not copied \(this place keeps its own\): users\./);
    // Schola restarts there signed in.
    expect(auth.current()?.userId).toBe(ADMIN_ID);
    expect(loadStorageConfig()?.kind).toBe('supabase');
  });

  it('the project’s own accounts do not count as data already there', async () => {
    const source = await localSchool();
    const { target, auth } = await onlineProject();
    expect(await countAllRecords(target)).toBe(2);
    expect(await countAllRecords(target, collectionsLeftAlone(target))).toBe(0);
    await target.collection('people').insert(person({ firstName: 'Already', email: 'already@example.org' }));
    const err = await switchStorage(source, onlineConfig, {
      connector: connectorFor(target, auth),
      prepareTarget: signInToTarget({ mode: 'existing', email: ADMIN.email, password: 'admin example phrase', displayName: '' }),
    }).catch(e => e);
    expect((err as DomainError).code).toBe('target-has-data');
    expect((err as Error).message).toMatch(/\(1 record\)/);
    expect(auth.current()).toBeNull(); // signed out again: Schola is not switching
  });

  it('a new project: creates its first administrator, then copies', async () => {
    const source = await localSchool();
    const target = new GuardedStore();
    const auth = new StandInAuth();
    const report = await switchStorage(source, onlineConfig, {
      connector: connectorFor(target, auth),
      prepareTarget: signInToTarget({ mode: 'first', email: 'new.admin@example.org', password: 'first admin phrase', displayName: 'New Admin' }),
    });
    expect(report.skipped).toEqual(['users']);
    expect(auth.current()?.displayName).toBe('New Admin');
    expect(await target.collection('people').count()).toBe(40);
  });

  it('a failure part way signs out of the new place and leaves the choice unchanged', async () => {
    const source = await localSchool();
    const { target, auth } = await onlineProject();
    vi.spyOn(target.collection('payments'), 'putMany').mockRejectedValue(new StorageError('unavailable', 'The connection was lost.'));
    const err = await switchStorage(source, onlineConfig, {
      connector: connectorFor(target, auth),
      prepareTarget: signInToTarget({ mode: 'existing', email: ADMIN.email, password: 'admin example phrase', displayName: '' }),
    }).catch(e => e);
    expect(err).toBeInstanceOf(StorageError);
    expect(auth.current()).toBeNull();
    expect(loadStorageConfig()).toBeNull();
    expect(await countAllRecords(target, ['users'])).toBe(0);
    expect(await target.collection('users').count()).toBe(2);
  });
});

describe('signInToTarget', () => {
  it('“the project is new” falls back to signing in when the same account was already created', async () => {
    const auth = new StandInAuth([{ email: ADMIN.email, password: 'admin example phrase', user: ADMIN }]);
    await signInToTarget({ mode: 'first', email: ADMIN.email, password: 'admin example phrase', displayName: 'Office Admin' })(null, auth);
    expect(auth.current()?.userId).toBe(ADMIN_ID);
  });

  it('when another administrator exists, says so (not “wrong password”)', async () => {
    const auth = new StandInAuth([{ email: ADMIN.email, password: 'admin example phrase', user: ADMIN }]);
    const err = await signInToTarget({ mode: 'first', email: 'someone.else@example.org', password: 'another phrase', displayName: 'Someone Else' })(null, auth)
      .catch(e => e);
    expect((err as DomainError).code).toBe('admin-exists');
    expect(auth.current()).toBeNull();
  });
});

describe('restoreBackup into a place that checks who is signed in', () => {
  it('leaves the staff accounts as they are and checks everything else', async () => {
    const source = await localSchool();
    const file = await createBackup(source);
    const { target } = await onlineProject();
    const report = await restoreBackup(target, file);
    expect(report.skipped).toEqual(['users']);
    expect(report.counts.users).toBeUndefined();
    expect(report.counts.people).toBe(40);
    expect((await target.collection('users').list()).map(u => u.displayName).sort()).toEqual(['Front Desk', 'Office Admin']);
    // The checksum is over the other collections, the same on both sides, and differs from the file's
    // (which includes the local account).
    const withoutAccounts = Object.fromEntries(COLLECTIONS.filter(c => c !== 'users').map(c => [c, file.collections[c] ?? []]));
    expect(report.checksum).toBe(await collectionsChecksum(withoutAccounts));
    expect(report.checksum).not.toBe(file.checksum);
  });

  it('when writing fails part way, the earlier data is put back and the accounts are never touched', async () => {
    const { target } = await onlineProject();
    await target.collection('people').insert(person({ firstName: 'Before', email: 'before@example.org' }));
    const before = await createBackup(target);
    const file = await createBackup(await localSchool());
    const usersCleared = vi.spyOn(target.collection('users'), 'clear');
    const usersWritten = vi.spyOn(target.collection('users'), 'putMany');
    const payments = target.collection('payments');
    const original = payments.putMany.bind(payments);
    let calls = 0;
    vi.spyOn(payments, 'putMany').mockImplementation(async rows => {
      calls += 1;
      if (calls === 1) throw new StorageError('write-failed', 'full');
      return original(rows);
    });
    await expect(restoreBackup(target, file)).rejects.toBeInstanceOf(StorageError);
    expect((await createBackup(target)).checksum).toBe(before.checksum);
    expect(usersCleared).not.toHaveBeenCalled();
    expect(usersWritten).not.toHaveBeenCalled();
  });
});
