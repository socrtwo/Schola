import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DomainError, StorageError } from '../../src/core/errors';
import { MemoryStore } from '../../src/core/memoryStore';
import type { DataStore, StorageConfig } from '../../src/core/store';
import { createBackup } from '../../src/storage/backup';
import { IndexedDbStore } from '../../src/storage/browser/IndexedDbStore';
import { loadDemoData } from '../../src/storage/demo';
import { connector as memoryConnector } from '../../src/storage/memory';
import { loadStorageConfig } from '../../src/storage/registry';
import { copyAll, countAllRecords, switchStorage } from '../../src/storage/switch';
import { person } from '../helpers/factories';

const TODAY = '2026-12-20';
let n = 0;
const idbName = () => `switch-test-${Date.now()}-${++n}`;
const browserConfig: StorageConfig = { kind: 'browser', chosenAt: '2026-12-20T00:00:00.000Z' };
const memoryConfig: StorageConfig = { kind: 'memory', chosenAt: '2026-12-20T00:00:00.000Z' };

async function demoMemory(): Promise<MemoryStore> {
  const s = new MemoryStore();
  await loadDemoData(s, { today: TODAY });
  await s.blobs.put('cover.jpg', new Blob([new Uint8Array([255, 216, 255, 224, 1, 2, 3])], { type: 'image/jpeg' }));
  return s;
}

const checksumOf = async (s: DataStore) => (await createBackup(s)).checksum;

async function deleteDb(name: string): Promise<void> {
  await new Promise<void>(resolve => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

beforeEach(async () => {
  localStorage.clear();
  await deleteDb('schola2');
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('copyAll', () => {
  it('memory → IndexedDB → memory gives identical records, attachments and checksums', async () => {
    const source = await demoMemory();
    const idb = new IndexedDbStore({ name: idbName() });
    await idb.open();
    const memoryChecksum = await checksumOf(source);
    const there = await copyAll(source, idb);
    expect(there.checksum).toBe(memoryChecksum);
    expect(there.attachments).toBe(1);
    expect(await checksumOf(idb)).toBe(memoryChecksum);

    const back = new MemoryStore();
    const again = await copyAll(idb, back);
    expect(again.checksum).toBe(memoryChecksum);
    expect(await checksumOf(back)).toBe(memoryChecksum);
    expect((await createBackup(back)).attachments).toEqual((await createBackup(source)).attachments);
    await idb.close();
  });

  it('never changes the source', async () => {
    const source = await demoMemory();
    const before = await checksumOf(source);
    const writes = vi.spyOn(source.collection('people'), 'putMany');
    await copyAll(source, new MemoryStore());
    expect(writes).not.toHaveBeenCalled();
    expect(await checksumOf(source)).toBe(before);
  });

  it('refuses to copy attachments into a store that cannot keep them', async () => {
    const source = await demoMemory();
    const noFiles = new MemoryStore();
    Object.defineProperty(noFiles, 'blobs', { value: undefined });
    await expect(copyAll(source, noFiles)).rejects.toBeInstanceOf(DomainError);
    expect(await countAllRecords(noFiles)).toBe(0);
  });
});

describe('switchStorage', () => {
  it('memory → this browser: copies, verifies, records the switch and saves the choice', async () => {
    const source = await demoMemory();
    const progress: string[] = [];
    const report = await switchStorage(source, browserConfig, {
      onProgress: m => progress.push(m),
      user: { userId: 'u1', email: 'admin@example.org', displayName: 'Office Admin', roles: ['admin'], presenterId: null },
    });
    expect(report.checksum).toBe(await checksumOf(source));
    expect(loadStorageConfig()?.kind).toBe('browser');
    expect(progress.join('\n')).toMatch(/checked/);

    // The data really is in the browser database the app will open after reloading.
    const reopened = new IndexedDbStore();
    await reopened.open();
    expect(await reopened.collection('people').count()).toBe(40);
    const audit = await reopened.collection('audit').list({ where: { action: 'switch-storage' } });
    expect(audit).toHaveLength(1);
    expect(audit[0].userName).toBe('Office Admin');
    await reopened.close();
    // The source is untouched (no switch entry was added to it).
    expect(await source.collection('audit').count({ where: { action: 'switch-storage' } })).toBe(0);
  });

  it('this browser → memory: round trip keeps the same checksum', async () => {
    const idb = new IndexedDbStore({ name: idbName() });
    await idb.open();
    await loadDemoData(idb, { today: TODAY });
    const expected = await checksumOf(idb);
    let created: DataStore | null = null;
    const report = await switchStorage(idb, memoryConfig, {
      connector: { ...memoryConnector, createStore: () => (created = new MemoryStore()) },
    });
    expect(report.checksum).toBe(expected);
    expect(loadStorageConfig()?.kind).toBe('memory');
    // The memory store got the copy plus the audit entry about the switch.
    expect(await created!.collection('people').count()).toBe(40);
    await idb.close();
  });

  it('refuses a target that already holds data, unless asked to replace it', async () => {
    const source = await demoMemory();
    const occupied = new IndexedDbStore();
    await occupied.open();
    await occupied.collection('people').insert(person({ firstName: 'Already', email: 'already@example.org' }));
    await occupied.close();

    const err = await switchStorage(source, browserConfig).catch(e => e);
    expect(err).toBeInstanceOf(DomainError);
    expect((err as DomainError).message).toMatch(/already holds Schola data \(1 record\)/);
    expect(loadStorageConfig()).toBeNull();

    await switchStorage(source, browserConfig, { replaceExisting: true });
    expect(loadStorageConfig()?.kind).toBe('browser');
    const check = new IndexedDbStore();
    await check.open();
    expect((await check.collection('people').list()).some(p => p.firstName === 'Already')).toBe(false);
    await check.close();
  });

  it('a failure part way through the copy leaves the saved choice unchanged and the new storage empty', async () => {
    const source = await demoMemory();
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    const err = await switchStorage(source, browserConfig).catch(e => e);
    vi.restoreAllMocks();
    expect(err).toBeInstanceOf(StorageError);
    expect(loadStorageConfig()).toBeNull();
    const check = new IndexedDbStore();
    await check.open();
    expect(await countAllRecords(check)).toBe(0);
    await check.close();
  });

  it('a verification failure leaves the saved choice unchanged', async () => {
    const source = await demoMemory();
    const target = new MemoryStore();
    const people = target.collection('people');
    const original = people.putMany.bind(people);
    vi.spyOn(people, 'putMany').mockImplementation(async rows => original(rows.slice(1)));
    const err = await switchStorage(source, browserConfig, { connector: { ...memoryConnector, createStore: () => target } })
      .catch(e => e);
    expect(err).toBeInstanceOf(StorageError);
    expect((err as StorageError).code).toBe('verify-failed');
    expect(loadStorageConfig()).toBeNull();
    expect(await countAllRecords(target)).toBe(0);
  });

  it('reports when the device refuses to remember the new choice', async () => {
    const source = await demoMemory();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    const err = await switchStorage(source, browserConfig).catch(e => e);
    expect(err).toBeInstanceOf(StorageError);
    expect((err as Error).message).toMatch(/refused to remember the new choice/);
    vi.restoreAllMocks();
    expect(loadStorageConfig()).toBeNull();
  });

  it('refuses to switch to the storage already in use, and to a connector that fails its connection test', async () => {
    const idb = new IndexedDbStore({ name: idbName() });
    await expect(switchStorage(idb, browserConfig)).rejects.toThrow(/already keeping its data there/);
    const failing = { ...memoryConnector, testConnection: async () => ({ ok: false, message: 'The project address was not found.' }) };
    const err = await switchStorage(new MemoryStore(), { kind: 'supabase', supabase: { url: 'https://example.org', anonKey: 'k' }, chosenAt: '' }, { connector: failing })
      .catch(e => e);
    expect(err).toBeInstanceOf(DomainError);
    expect((err as Error).message).toMatch(/project address was not found\. Nothing was changed/);
    expect(loadStorageConfig()).toBeNull();
  });
});
