import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConflictError, StorageError, describeError } from '../../src/core/errors';
import type { DataStore } from '../../src/core/store';
import { connector } from '../../src/storage/browser';
import { IndexedDbStore } from '../../src/storage/browser/IndexedDbStore';
import { runDataStoreConformance, samplePerson, sampleTerm } from '../conformance/dataStore';

let counter = 0;
const freshName = () => `schola2-test-${Date.now()}-${++counter}`;

runDataStoreConformance('IndexedDbStore', async () => new IndexedDbStore({ name: freshName() }));

describe('IndexedDbStore', () => {
  const opened: DataStore[] = [];
  async function openStore(opts: ConstructorParameters<typeof IndexedDbStore>[0] = {}): Promise<IndexedDbStore> {
    const s = new IndexedDbStore({ name: freshName(), ...opts });
    await s.open();
    opened.push(s);
    return s;
  }
  afterEach(async () => {
    for (const s of opened.splice(0)) await s.close();
  });

  it('describes itself as this browser, with transactions and attachments', async () => {
    const s = await openStore();
    expect(s.kind).toBe('browser');
    expect(s.label).toBe('This browser on this device');
    expect(s.capabilities).toEqual({
      multiUser: false, enforcesPermissions: false, realtime: false, publicRegistration: false,
      scheduledJobs: false, attachments: true, transactions: true, offline: true,
    });
  });

  it('uses the database name schola2 by default and keeps data between connections', async () => {
    const a = new IndexedDbStore();
    expect(a.dbName).toBe('schola2');
    const name = freshName();
    const first = new IndexedDbStore({ name });
    await first.open();
    const p = await first.collection('people').insert(samplePerson());
    await first.close();
    const second = await openStore({ name });
    expect(await second.collection('people').get(p.id)).toEqual(p);
  });

  it('a transaction writes several collections together', async () => {
    const s = await openStore();
    let personId = '';
    await s.transaction!(async tx => {
      const p = await tx.collection('people').insert(samplePerson());
      personId = p.id;
      await tx.collection('terms').insert(sampleTerm());
      // Reads inside the transaction see its own changes.
      expect(await tx.collection('people').count()).toBe(1);
      expect((await tx.collection('people').get(p.id))?.firstName).toBe('Ada');
    });
    expect(await s.collection('people').get(personId)).not.toBeNull();
    expect(await s.collection('terms').count()).toBe(1);
  });

  it('rolls back every change when the work fails part way', async () => {
    const s = await openStore();
    const keep = await s.collection('people').insert(samplePerson({ firstName: 'Keep' }));
    await expect(s.transaction!(async tx => {
      await tx.collection('people').insert(samplePerson({ firstName: 'New' }));
      await tx.collection('people').update(keep.id, { notes: 'changed' });
      await tx.collection('terms').insert(sampleTerm());
      throw new Error('stop here');
    })).rejects.toThrow('stop here');
    expect(await s.collection('people').count()).toBe(1);
    expect((await s.collection('people').get(keep.id))?.notes).toBeUndefined();
    expect(await s.collection('terms').count()).toBe(0);
  });

  it('a conflict inside a transaction undoes the whole transaction', async () => {
    const s = await openStore();
    const p = await s.collection('people').insert(samplePerson());
    await s.collection('people').update(p.id, { notes: 'someone else' });
    await expect(s.transaction!(async tx => {
      await tx.collection('terms').insert(sampleTerm());
      await tx.collection('people').update(p.id, { notes: 'mine' }, { expectedVersion: 1 });
    })).rejects.toBeInstanceOf(ConflictError);
    expect(await s.collection('terms').count()).toBe(0);
    expect((await s.collection('people').get(p.id))?.notes).toBe('someone else');
  });

  it('refuses a transaction whose record was changed by another tab before it was written', async () => {
    const name = freshName();
    const tabA = await openStore({ name });
    const tabB = await openStore({ name });
    const p = await tabA.collection('people').insert(samplePerson());
    await expect(tabA.transaction!(async tx => {
      await tx.collection('people').update(p.id, { notes: 'tab A' });
      // Tab B saves a change to the same record while tab A is still working.
      await tabB.collection('people').update(p.id, { notes: 'tab B' });
      await tx.collection('terms').insert(sampleTerm());
    })).rejects.toBeInstanceOf(ConflictError);
    expect((await tabA.collection('people').get(p.id))?.notes).toBe('tab B');
    expect(await tabA.collection('terms').count()).toBe(0);
  });

  it('restore-style replace (clear then putMany) inside a transaction', async () => {
    const s = await openStore();
    await s.collection('people').insert(samplePerson({ firstName: 'Old' }));
    const a = await s.collection('people').insert(samplePerson({ firstName: 'A' }));
    await s.transaction!(async tx => {
      await tx.collection('people').clear();
      expect(await tx.collection('people').count()).toBe(0);
      expect(await tx.collection('people').get(a.id)).toBeNull();
      await tx.collection('people').putMany([{ ...a, firstName: 'Restored', version: 5 }]);
    });
    const all = await s.collection('people').list();
    expect(all.map(p => [p.firstName, p.version])).toEqual([['Restored', 5]]);
  });

  it('a finished transaction cannot be used again', async () => {
    const s = await openStore();
    let leaked: DataStore | null = null;
    await s.transaction!(async tx => { leaked = tx; });
    await expect(leaked!.collection('people').insert(samplePerson())).rejects.toThrow(/already finished/);
    expect(await s.collection('people').count()).toBe(0);
  });

  it('update with an undefined key removes that field, and never touches id, createdAt or version', async () => {
    const s = await openStore();
    const p = await s.collection('people').insert(samplePerson({ notes: 'Prefers morning classes.' }));
    const updated = await s.collection('people').update(p.id, {
      notes: undefined, firstName: 'Adele', id: 'other', version: 99, createdAt: '2000-01-01T00:00:00.000Z',
    } as never);
    expect('notes' in updated).toBe(false);
    expect(updated.firstName).toBe('Adele');
    expect(updated.id).toBe(p.id);
    expect(updated.version).toBe(2);
    expect(updated.createdAt).toBe(p.createdAt);
    // The field is gone from the stored record too, not kept with the value undefined.
    const stored = await s.collection('people').get(p.id);
    expect(stored && 'notes' in stored).toBe(false);
    expect(stored?.lastName).toBe('Example');
    // The same inside a transaction, and after reopening the database.
    await s.collection('people').update(p.id, { notes: 'Back again.' });
    await s.transaction!(async tx => { await tx.collection('people').update(p.id, { notes: undefined }); });
    const again = new IndexedDbStore({ name: s.dbName });
    await again.open();
    opened.push(again);
    const reread = await again.collection('people').get(p.id);
    expect(reread && 'notes' in reread).toBe(false);
    expect(reread?.version).toBe(4);
  });

  it('stores attachments and reads them back', async () => {
    const s = await openStore();
    await s.blobs.put('pic-1', new Blob(['hello'], { type: 'text/plain' }));
    const back = await s.blobs.get('pic-1');
    expect(back?.type).toBe('text/plain');
    expect(await back?.text()).toBe('hello');
    expect(await s.blobs.keys()).toEqual(['pic-1']);
    await s.blobs.remove('pic-1');
    expect(await s.blobs.get('pic-1')).toBeNull();
    expect(await s.blobs.keys()).toEqual([]);
  });

  it('attachments written in a transaction are rolled back with it', async () => {
    const s = await openStore();
    await expect(s.transaction!(async tx => {
      await tx.blobs!.put('pic-2', new Blob(['x']));
      expect(await tx.blobs!.keys()).toEqual(['pic-2']);
      throw new Error('no');
    })).rejects.toThrow('no');
    expect(await s.blobs.keys()).toEqual([]);
  });

  describe('when the device refuses to store data', () => {
    it('storage full: nothing is saved and the error says so', async () => {
      const s = await openStore();
      const before = await s.collection('people').insert(samplePerson({ firstName: 'Before' }));
      vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      });
      const err = await s.collection('people').insert(samplePerson({ firstName: 'After' })).catch(e => e);
      expect(err).toBeInstanceOf(StorageError);
      expect((err as StorageError).code).toBe('write-failed');
      expect(describeError(err)).toMatch(/Nothing was saved/);
      vi.restoreAllMocks();
      const all = await s.collection('people').list();
      expect(all.map(p => p.id)).toEqual([before.id]);
    });

    it('storage full part way through a transaction: none of it is kept', async () => {
      const s = await openStore();
      const original = IDBObjectStore.prototype.put;
      let calls = 0;
      vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
        calls += 1;
        if (calls === 2) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        return original.apply(this, args);
      });
      await expect(s.transaction!(async tx => {
        await tx.collection('people').insert(samplePerson());
        await tx.collection('terms').insert(sampleTerm());
      })).rejects.toBeInstanceOf(StorageError);
      vi.restoreAllMocks();
      expect(calls).toBe(2);
      expect(await s.collection('people').count()).toBe(0);
      expect(await s.collection('terms').count()).toBe(0);
    });

    it('the browser aborting the write is reported, with nothing saved', async () => {
      const s = await openStore();
      const original = IDBObjectStore.prototype.put;
      vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
        const req = original.apply(this, args);
        this.transaction.abort();
        return req;
      });
      await expect(s.collection('people').insert(samplePerson())).rejects.toBeInstanceOf(StorageError);
      vi.restoreAllMocks();
      expect(await s.collection('people').count()).toBe(0);
    });

    it('private browsing (IndexedDB refuses to open) is reported as unavailable', async () => {
      const factory = {
        open() { throw new DOMException('A mutation operation was attempted on a database that did not allow mutations.', 'InvalidStateError'); },
      } as unknown as IDBFactory;
      const s = new IndexedDbStore({ name: freshName(), factory });
      const err = await s.open().catch(e => e);
      expect(err).toBeInstanceOf(StorageError);
      expect((err as StorageError).code).toBe('unavailable');
      expect(describeError(err)).toMatch(/private browsing/);
      expect((await s.health()).ok).toBe(false);
    });

    it('an open request that fails is reported as unavailable', async () => {
      const req: Record<string, unknown> = {};
      const factory = {
        open() {
          setTimeout(() => {
            req.error = new DOMException('Open failed', 'UnknownError');
            (req.onerror as () => void)();
          });
          return req;
        },
      } as unknown as IDBFactory;
      const err = await new IndexedDbStore({ name: freshName(), factory }).open().catch(e => e);
      expect((err as StorageError).code).toBe('unavailable');
    });

    it('another tab blocking the database gives a plain message', async () => {
      const req: Record<string, unknown> = {};
      const factory = {
        open() { setTimeout(() => (req.onblocked as () => void)()); return req; },
      } as unknown as IDBFactory;
      const err = await new IndexedDbStore({ name: freshName(), factory }).open().catch(e => e);
      expect(err).toBeInstanceOf(StorageError);
      expect((err as StorageError).message).toMatch(/Close the other Schola tabs/);
    });

    it('no IndexedDB at all: the connector says it is not available', () => {
      const saved = globalThis.indexedDB;
      // @ts-expect-error simulating a browser without IndexedDB
      delete globalThis.indexedDB;
      try {
        expect(connector.available()).toBe(false);
      } finally {
        globalThis.indexedDB = saved;
      }
      expect(connector.available()).toBe(true);
    });
  });

  it('asks the browser to keep the data and reports it in health()', async () => {
    const persist = vi.fn(async () => true);
    let granted = false;
    const persisted = vi.fn(async () => granted);
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: { persist: async () => { granted = await persist(); return granted; }, persisted, estimate: async () => ({ usage: 5 * 1024 * 1024, quota: 500 * 1024 * 1024 }) },
    });
    try {
      const s = await openStore();
      await new Promise(r => setTimeout(r, 0));
      expect(persist).toHaveBeenCalled();
      const h = await s.health();
      expect(h.ok).toBe(true);
      expect(h.detail).toMatch(/agreed to keep/);
      expect(h.detail).toMatch(/5 MB of the 500 MB/);
    } finally {
      Object.defineProperty(navigator, 'storage', { configurable: true, value: undefined });
    }
  });

  it('health() says when the browser may clear the data', async () => {
    Object.defineProperty(navigator, 'storage', {
      configurable: true, value: { persist: async () => false, persisted: async () => false },
    });
    try {
      const s = await openStore();
      expect((await s.health()).detail).toMatch(/may clear this data/);
    } finally {
      Object.defineProperty(navigator, 'storage', { configurable: true, value: undefined });
    }
  });

  it('tells other tabs about changes through BroadcastChannel', async () => {
    const name = freshName();
    const tabA = await openStore({ name });
    const tabB = await openStore({ name });
    let seen = 0;
    tabB.subscribe('people', () => { seen++; });
    await tabA.collection('people').insert(samplePerson());
    await vi.waitFor(() => expect(seen).toBeGreaterThan(0));
  });

  it('createStore from the connector gives an IndexedDbStore', () => {
    const s = connector.createStore({ kind: 'browser', chosenAt: '2026-12-20T00:00:00.000Z' });
    expect(s).toBeInstanceOf(IndexedDbStore);
    expect(connector.title).toBe('This browser on this device');
  });
});
