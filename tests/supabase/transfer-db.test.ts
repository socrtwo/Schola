// @vitest-environment node
/**
 * Moving a school's data INTO Supabase, and back out, against a real
 * PostgreSQL + PostgREST with Schola's migrations: switchStorage() from the
 * browser modes (demonstration data, entries made by the no-sign-in user),
 * restoreBackup() including the roll-back after a failure part way, and
 * createBackup() from Supabase restored into memory and IndexedDB.
 *
 * Signing in goes through SupabaseAuth and supabase-js against a small
 * stand-in for Supabase's sign-in service (FakeSupabaseServices in
 * ./support.ts), so the database sees real signed-in users; Supabase's own
 * sign-in and file services are not tested here. Skipped (with a message)
 * when no database is configured. Fictional names only.
 */
import { createLocalPublicApi } from '../../src/core/registration';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordAudit } from '../../src/core/audit';
import { OPEN_ACCESS_USER_ID, OpenAccessAuth } from '../../src/core/auth';
import { collectionsChecksum, type BackupCollections, type BackupFile } from '../../src/core/backup';
import { DomainError, StorageError, ValidationError } from '../../src/core/errors';
import { MemoryStore } from '../../src/core/memoryStore';
import type { AppUser, BaseRecord, CollectionName, NewRecord, Person } from '../../src/core/model';
import { COLLECTIONS } from '../../src/core/model';
import type { DataStore, StorageConfig } from '../../src/core/store';
import { createBackup, restoreBackup } from '../../src/storage/backup';
import { IndexedDbStore } from '../../src/storage/browser/IndexedDbStore';
import { loadDemoData } from '../../src/storage/demo';
import { loadStorageConfig, type ConnectorModule } from '../../src/storage/registry';
import { SupabaseAuth } from '../../src/storage/supabase/auth';
import { TABLE_SPECS } from '../../src/storage/supabase/fields';
import { connector as supabaseConnector } from '../../src/storage/supabase';
import { SupabasePublicApi } from '../../src/storage/supabase/publicApi';
import { SupabaseStore } from '../../src/storage/supabase/store';
import { countAllRecords, switchStorage, TARGET_SIGN_IN_MESSAGE } from '../../src/storage/switch';
import {
  FakeSupabaseServices, HAS_POSTGREST, MemoryStorage, NO_POSTGREST_MESSAGE, anonToken, makeHarnessClient, makeTestClient, sql, wipeDatabase,
} from './support';

const TODAY = '2026-12-20';
const TABLES = Object.values(TABLE_SPECS).map(s => s.table);
const TARGET: StorageConfig = {
  kind: 'supabase', supabase: { url: 'https://schola.test', anonKey: 'harness-anon-key' }, chosenAt: '2026-12-20T12:00:00.000Z',
};
const ADMIN = { email: 'head.admin@example.org', password: 'a long harness password' };

/** The Supabase connector, opening stores in the test harness. */
function harnessConnector(services: FakeSupabaseServices): ConnectorModule {
  return {
    ...supabaseConnector,
    testConnection: undefined,
    createStore: () => new SupabaseStore(makeHarnessClient(services), { realtime: false, pollIntervalMs: 0, label: 'Supabase (test harness)' }),
  };
}

/** A Supabase store with this person signed in through SupabaseAuth. */
async function signedIn(services: FakeSupabaseServices, email = ADMIN.email, password = ADMIN.password): Promise<SupabaseStore> {
  const store = harnessConnector(services).createStore(TARGET) as SupabaseStore;
  await store.open();
  const auth = supabaseConnector.createAuth(TARGET, store);
  await auth.signIn(email, password);
  return store;
}

/** The demonstration school in memory, used without sign-in, with a local lock account and a file. */
async function demoSource(): Promise<MemoryStore> {
  const s = new MemoryStore();
  await loadDemoData(s, { today: TODAY });
  const nobody = new OpenAccessAuth().current();
  expect(await recordAudit(s, nobody, { action: 'import', summary: 'Loaded the demonstration data (no sign-in set up)' })).toBe(true);
  const payment = (await s.collection('payments').list())[0];
  await s.collection('payments').update(payment.id, { recordedByUserId: nobody.userId });
  const registration = (await s.collection('registrations').list())[0];
  await s.collection('registrations').update(registration.id, { enteredByUserId: nobody.userId });
  const published = (await s.collection('offerings').list()).find(o => o.status === 'published')!;
  await s.collection('sessions').insert({ offeringId: published.id, date: '2099-01-05', held: false, walkInCount: 0, recordedByUserId: null, calledOffReason: 'Snow' });
  await s.collection('users').insert({
    email: 'pat.local@example.org', displayName: 'Pat Local', roles: ['registrar'], active: true, presenterId: null, lastSignInAt: null,
  } as NewRecord<AppUser>);
  await s.blobs.put('cover.jpg', new Blob([new Uint8Array([255, 216, 255, 224, 1, 2, 3])], { type: 'image/jpeg' }));
  return s;
}

function without(collections: BackupCollections, skip: CollectionName[]): BackupCollections {
  const out: BackupCollections = {};
  for (const name of COLLECTIONS) if (!skip.includes(name)) (out as Record<string, unknown>)[name] = collections[name] ?? [];
  return out;
}
/** Checksum of everything except the staff accounts (which Supabase keeps for itself). */
const sumWithoutUsers = (c: BackupCollections) => collectionsChecksum(without(c, ['users']));

/** Rows in the Schola tables other than the accounts (what "the target holds data" counts). */
const dataRows = () => Number(sql(`select ${TABLES.filter(t => t !== 'app_users').map(t => `(select count(*) from public.${t})`).join(' + ')}`));

async function rejection(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('expected a refusal');
}

/** The backup file again, with changed records (counts and checksum made to match, as a real file would). */
function edited(file: BackupFile, change: (c: BackupCollections) => void): BackupFile {
  const collections = JSON.parse(JSON.stringify(file.collections)) as BackupCollections;
  change(collections);
  const counts: Partial<Record<CollectionName, number>> = {};
  for (const name of COLLECTIONS) counts[name] = collections[name]?.length ?? 0;
  return { ...file, collections, counts, checksum: collectionsChecksum(collections) };
}

if (!HAS_POSTGREST) {
  describe('Moving data into Supabase', () => {
    it.skip(NO_POSTGREST_MESSAGE, () => {});
  });
} else {
  beforeEach(() => {
    vi.stubGlobal('localStorage', new MemoryStorage());
    wipeDatabase(TABLES);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('switchStorage into Supabase (PostgreSQL + PostgREST)', () => {
    it('moves the demonstration school and the no-sign-in user\'s entries in, checked; staff accounts are left alone', async () => {
      const services = new FakeSupabaseServices();
      services.addAccount(['admin'], ADMIN.email, ADMIN.password);
      const source = await demoSource();
      const before = await createBackup(source);
      const steps: string[] = [];

      const report = await switchStorage(source, TARGET, {
        connector: harnessConnector(services),
        user: new OpenAccessAuth().current(),
        prepareTarget: async (_store, auth) => { await auth.signIn(ADMIN.email, ADMIN.password); },
        onProgress: m => steps.push(m),
      });

      expect(report.skipped).toEqual(['users']);
      expect(report.counts.users).toBeUndefined();
      for (const name of COLLECTIONS.filter(n => n !== 'users')) expect(report.counts[name]).toBe(before.counts[name]);
      expect(report.attachments).toBe(1);
      expect(report.checksum).toBe(sumWithoutUsers(before.collections));
      expect(steps).toContain('Signing in to the new storage…');
      expect(loadStorageConfig()).toMatchObject({ kind: 'supabase', supabase: TARGET.supabase });
      // Kept under a storage-safe object name ("cover.jpg" has a dot), read back as "cover.jpg" below.
      expect([...services.files.keys()]).toEqual(['Y292ZXIuanBn.b64']);

      // Read back independently, signed in again.
      const check = await signedIn(services);
      const after = await createBackup(check);
      const switchEntries = after.collections.audit!.filter(a => a.action === 'switch-storage');
      expect(switchEntries).toHaveLength(1);
      const adminRow = after.collections.users!;
      expect(adminRow.map(u => u.email)).toEqual([ADMIN.email]);
      expect(switchEntries[0].userId).toBe(adminRow[0].id);
      expect(switchEntries[0].summary).toMatch(/Not copied \(this place keeps its own\): users\./);
      const withoutSwitch = { ...after.collections, audit: after.collections.audit!.filter(a => a.action !== 'switch-storage') };
      expect(sumWithoutUsers(withoutSwitch)).toBe(sumWithoutUsers(before.collections));
      expect(after.attachments).toEqual(before.attachments);

      // The no-sign-in user's id is a real UUID column value, not something kept aside.
      expect(sql(`select count(*) from public.audit where user_id = '${OPEN_ACCESS_USER_ID}' and extra = '{}'::jsonb`)).toBe('1');
      expect(sql(`select count(*) from public.payments where recorded_by_user_id = '${OPEN_ACCESS_USER_ID}'`)).toBe('1');
      expect(sql(`select count(*) from public.registrations where entered_by_user_id = '${OPEN_ACCESS_USER_ID}'`)).toBe('1');
      expect(sql(`select count(*) from public.app_users where email = 'pat.local@example.org'`)).toBe('0');

      // Visitors see the same website from the database (public_site() in SQL) as from this device.
      const site = await createLocalPublicApi(source).site();
      expect(site.pages.length * site.positions.length * site.venues.length * site.videos.length * site.calledOff.length).toBeGreaterThan(0);
      expect(site.awards).not.toBeNull();
      expect(await new SupabasePublicApi(makeTestClient(anonToken())).site()).toEqual(site);

      // A second move into the same project is refused unless asked to replace; replacing keeps the administrator.
      const again = await rejection(switchStorage(source, TARGET, {
        connector: harnessConnector(services),
        prepareTarget: async (_store, auth) => { await auth.signIn(ADMIN.email, ADMIN.password); },
      }));
      expect(again).toBeInstanceOf(DomainError);
      expect((again as DomainError).code).toBe('target-has-data');
      const replaced = await switchStorage(source, TARGET, {
        connector: harnessConnector(services),
        replaceExisting: true,
        prepareTarget: async (_store, auth) => { await auth.signIn(ADMIN.email, ADMIN.password); },
      });
      expect(replaced.checksum).toBe(sumWithoutUsers(before.collections));
      expect(sql(`select string_agg(email, ',') from public.app_users`)).toBe(ADMIN.email);
    });

    it('a new project: the first administrator is created on the way in', async () => {
      const services = new FakeSupabaseServices();
      const source = await demoSource();
      const report = await switchStorage(source, TARGET, {
        connector: harnessConnector(services),
        prepareTarget: async (_store, auth) => {
          await auth.createFirstAdmin!({ email: 'fran.first@example.org', displayName: 'Fran First', password: 'another long password' });
        },
      });
      expect(report.skipped).toEqual(['users']);
      expect(sql(`select display_name || ' ' || roles::text || ' ' || active::text from public.app_users`)).toBe('Fran First ["admin"] true');
      expect(sql(`select count(*) from public.people`)).toBe(String(report.counts.people));
    });

    it('nothing is written there without an administrator signed in', async () => {
      const services = new FakeSupabaseServices();
      services.addAccount(['admin'], ADMIN.email, ADMIN.password);
      services.addAccount(['registrar'], 'rory.registrar@example.org', 'registrar password');
      const source = await demoSource();
      const attempt = (prepareTarget?: (s: DataStore, a: import('../../src/core/auth').AuthProvider) => Promise<void>) =>
        rejection(switchStorage(source, TARGET, { connector: harnessConnector(services), prepareTarget }));

      const nobody = await attempt();
      expect(nobody).toEqual(new DomainError('target-sign-in', TARGET_SIGN_IN_MESSAGE));
      const wrong = await attempt(async (_s, auth) => { await auth.signIn(ADMIN.email, 'not the password'); });
      expect(wrong).toBeInstanceOf(DomainError);
      expect((wrong as DomainError).code).toBe('sign-in-failed');
      const registrar = await attempt(async (_s, auth) => { await auth.signIn('rory.registrar@example.org', 'registrar password'); });
      expect((registrar as DomainError).code).toBe('target-sign-in');
      const firstAgain = await attempt(async (_s, auth) => {
        await auth.createFirstAdmin!({ email: 'late.comer@example.org', displayName: 'Late Comer', password: 'late comer password' });
      });
      expect((firstAgain as DomainError).code).toBe('admin-exists');

      expect(dataRows()).toBe(0);
      expect(loadStorageConfig()).toBeNull();
      expect(services.files.size).toBe(0);
    });

    it('with "Confirm email" on, creating the first administrator stops before anything is written', async () => {
      const services = new FakeSupabaseServices();
      services.confirmEmail = true;
      const e = await rejection(switchStorage(await demoSource(), TARGET, {
        connector: harnessConnector(services),
        prepareTarget: async (_store, auth) => {
          await auth.createFirstAdmin!({ email: 'cam.confirm@example.org', displayName: 'Cam Confirm', password: 'confirm me later' });
        },
      }));
      expect((e as DomainError).code).toBe('confirm-email');
      expect(dataRows()).toBe(0);
      expect(sql('select count(*) from public.app_users')).toBe('0');
      // After confirming, signing in makes them the administrator (the sign-up asked for it).
      const store = await signedIn(services, 'cam.confirm@example.org', 'confirm me later');
      expect((await store.collection('users').list()).map(u => [u.displayName, u.roles])).toEqual([['Cam Confirm', ['admin']]]);
    });
  });

  describe('restoreBackup into Supabase', () => {
    it('restores a backup file, keeps the signed-in administrator, and leaves the file\'s staff accounts out', async () => {
      const services = new FakeSupabaseServices();
      services.addAccount(['admin'], ADMIN.email, ADMIN.password);
      const store = await signedIn(services);
      await store.collection('people').insert({
        firstName: 'Earlier', lastName: 'Record', email: 'earlier.record@example.org', phone: '', birthDate: null,
        memberStatus: 'non-member', memberSince: null, contactPrefs: { email: true, sms: false, mail: false }, mergedIntoId: null, custom: {},
      } as unknown as NewRecord<Person>);
      const file = await createBackup(await demoSource());

      const report = await restoreBackup(store, file);
      expect(report.skipped).toEqual(['users']);
      expect(report.checksum).toBe(sumWithoutUsers(file.collections));
      const after = await createBackup(store);
      expect(sumWithoutUsers(after.collections)).toBe(sumWithoutUsers(file.collections));
      expect(after.collections.users!.map(u => u.email)).toEqual([ADMIN.email]);
      expect(after.attachments).toEqual(file.attachments);
    });

    it('a record Supabase cannot take part way through: everything that was there before is put back', async () => {
      const services = new FakeSupabaseServices();
      services.addAccount(['admin'], ADMIN.email, ADMIN.password);
      const store = await signedIn(services);
      const good = await createBackup(await demoSource());
      await restoreBackup(store, good);
      const previous = await createBackup(store);

      // An expense with an id that is not a UUID: payments and everything before them are written first.
      const bad = edited(good, c => {
        const e = c.expenses![0];
        c.expenses!.push({ ...e, id: 'expense-1' });
      });
      const e = await rejection(restoreBackup(store, bad));
      expect(e).toBeInstanceOf(ValidationError);
      const now = await createBackup(store);
      expect(sumWithoutUsers(now.collections)).toBe(sumWithoutUsers(previous.collections));
      expect(now.collections.users).toEqual(previous.collections.users);
      expect(now.attachments).toEqual(previous.attachments);
    });

    it('the connection failing part way: everything that was there before is put back', async () => {
      const services = new FakeSupabaseServices();
      services.addAccount(['admin'], ADMIN.email, ADMIN.password);
      const store = await signedIn(services);
      await restoreBackup(store, await createBackup(await demoSource()));
      const previous = await createBackup(store);
      const other = new MemoryStore();
      await loadDemoData(other, { today: '2027-03-01' });
      const file = await createBackup(other);

      // The first write of payments fails as if the connection dropped; later writes (the roll-back) work.
      let failed = false;
      const flaky = new Proxy(store, {
        get(target, prop, receiver) {
          if (prop === 'collection') {
            return (name: CollectionName) => {
              const c = target.collection(name);
              if (name !== 'payments') return c;
              return new Proxy(c, {
                get(ct, p, r) {
                  if (p === 'putMany' && !failed) {
                    return async () => { failed = true; throw new StorageError('unavailable', 'The connection was lost (test).', 'supabase'); };
                  }
                  const v = Reflect.get(ct, p, r);
                  return typeof v === 'function' ? v.bind(ct) : v;
                },
              });
            };
          }
          const v = Reflect.get(target, prop, receiver);
          return typeof v === 'function' ? v.bind(target) : v;
        },
      }) as DataStore;

      const e = await rejection(restoreBackup(flaky, file));
      expect(failed).toBe(true);
      expect((e as StorageError).message).toBe('The connection was lost (test).');
      const now = await createBackup(store);
      expect(sumWithoutUsers(now.collections)).toBe(sumWithoutUsers(previous.collections));
      expect(now.collections.users).toEqual(previous.collections.users);
    });

    it('large collections: more rows than Supabase returns per request', async () => {
      const services = new FakeSupabaseServices();
      services.addAccount(['admin'], ADMIN.email, ADMIN.password);
      const store = await signedIn(services);
      const many = new MemoryStore();
      const people: Person[] = [];
      for (let i = 0; i < 2345; i++) {
        people.push({
          id: crypto.randomUUID(), version: 1, createdAt: '2026-01-02T03:04:05.006Z', updatedAt: '2026-01-02T03:04:05.006Z',
          firstName: `Person${i}`, lastName: 'Many', email: `p${i}@example.org`, phone: '', birthDate: null,
          memberStatus: 'non-member', memberSince: null, contactPrefs: { email: true, sms: false, mail: false }, mergedIntoId: null, custom: {},
          ...(i % 3 === 0 ? { notes: 'call first' } : {}),
        } as unknown as Person);
      }
      await many.collection('people').putMany(people);
      const file = await createBackup(many);
      const report = await restoreBackup(store, file);
      expect(report.counts.people).toBe(2345);
      expect(await countAllRecords(store, ['users'])).toBe(2345);
      expect(sumWithoutUsers((await createBackup(store)).collections)).toBe(sumWithoutUsers(file.collections));
    }, 30_000); // 2,345 rows out, in and out again: slow on a busy machine
  });

  describe('createBackup from Supabase', () => {
    it('restores into memory and into IndexedDB with the same checksum and files', async () => {
      const services = new FakeSupabaseServices();
      services.addAccount(['admin'], ADMIN.email, ADMIN.password);
      const store = await signedIn(services);
      await restoreBackup(store, await createBackup(await demoSource()));
      const fromSupabase = await createBackup(store);
      expect(fromSupabase.attachments).toHaveLength(1);

      const memory = new MemoryStore();
      const intoMemory = await restoreBackup(memory, fromSupabase);
      expect(intoMemory.skipped).toBeUndefined();
      expect(intoMemory.checksum).toBe(fromSupabase.checksum);
      expect((await createBackup(memory)).checksum).toBe(fromSupabase.checksum);

      const idb = new IndexedDbStore({ name: `transfer-test-${Date.now()}` });
      await idb.open();
      const intoIdb = await restoreBackup(idb, fromSupabase);
      expect(intoIdb.checksum).toBe(fromSupabase.checksum);
      const back = await createBackup(idb);
      expect(back.checksum).toBe(fromSupabase.checksum);
      expect(back.attachments).toEqual(fromSupabase.attachments);
      await idb.close();

      // And every record came back exactly (not only the same checksum): compare one of each kind.
      for (const name of COLLECTIONS) {
        const a = (fromSupabase.collections[name] ?? []) as BaseRecord[];
        const b = new Map(((back.collections[name] ?? []) as BaseRecord[]).map(r => [r.id, r]));
        for (const r of a.slice(0, 3)) expect(b.get(r.id)).toEqual(r);
      }
    });
  });

  describe('SupabaseAuth through the stand-in sign-in service', () => {
    it('signs in, reads only what the roles allow, and signs out', async () => {
      const services = new FakeSupabaseServices();
      services.addAccount(['admin'], ADMIN.email, ADMIN.password);
      services.addAccount(['door-volunteer'], 'dana.door@example.org', 'door volunteer password');
      const store = harnessConnector(services).createStore(TARGET) as SupabaseStore;
      const auth = supabaseConnector.createAuth(TARGET, store) as SupabaseAuth;
      const seen: (string | null)[] = [];
      auth.onChange(u => seen.push(u?.email ?? null));
      const reads: number[] = [];
      const stop = store.subscribe('users', () => reads.push(1));

      const anon = await rejection(store.collection('users').list());
      expect(anon).toBeDefined();
      const user = await auth.signIn('dana.door@example.org', 'door volunteer password');
      expect(user.roles).toEqual(['door-volunteer']);
      expect((await store.collection('users').list()).map(u => u.email)).toEqual(['dana.door@example.org']);
      await auth.signOut();
      expect(auth.current()).toBeNull();
      expect(seen).toEqual(['dana.door@example.org', null]);
      // The store told the screens to read again when the account changed.
      expect(reads.length).toBeGreaterThanOrEqual(2);
      stop();
    });
  });
}
