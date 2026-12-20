import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { BACKUP_FORMAT_VERSION, collectionsChecksum, type BackupFile } from '../../src/core/backup';
import { StorageError, ValidationError } from '../../src/core/errors';
import { MemoryStore } from '../../src/core/memoryStore';
import { COLLECTIONS } from '../../src/core/model';
import type { DataStore } from '../../src/core/store';
import {
  backupFileName, backupToText, base64ToBytes, bytesToBase64, createBackup, parseBackup, restoreBackup,
} from '../../src/storage/backup';
import { IndexedDbStore } from '../../src/storage/browser/IndexedDbStore';
import { buildDemoData, loadDemoData } from '../../src/storage/demo';
import { person } from '../helpers/factories';

const TODAY = '2026-12-20';
let n = 0;
const idbName = () => `backup-test-${Date.now()}-${++n}`;

async function demoStore(store: DataStore = new MemoryStore()): Promise<DataStore> {
  await store.open();
  await loadDemoData(store, { today: TODAY });
  await store.blobs!.put('logo.png', new Blob([new Uint8Array([137, 80, 78, 71, 0, 1, 2, 255])], { type: 'image/png' }));
  await store.blobs!.put('notes.txt', new Blob(['Bring a sketchbook.'], { type: 'text/plain' }));
  return store;
}

async function storeChecksum(store: DataStore): Promise<string> {
  return (await createBackup(store)).checksum;
}

describe('base64', () => {
  it('round-trips bytes of every length', () => {
    for (let len = 0; len < 10; len++) {
      const bytes = Uint8Array.from({ length: len }, (_, i) => (i * 73 + 11) % 256);
      expect(Array.from(base64ToBytes(bytesToBase64(bytes)))).toEqual(Array.from(bytes));
    }
    expect(bytesToBase64(new TextEncoder().encode('Schola'))).toBe(btoa('Schola'));
  });
});

describe('createBackup', () => {
  it('holds every collection in order, counts, a checksum and attachments', async () => {
    const store = await demoStore();
    const file = await createBackup(store, { appVersion: '2.0.0-test' });
    expect(file.format).toBe('schola-backup');
    expect(file.formatVersion).toBe(BACKUP_FORMAT_VERSION);
    expect(file.appVersion).toBe('2.0.0-test');
    expect(file.source).toEqual({ kind: 'memory', label: store.label });
    expect(Object.keys(file.collections)).toEqual([...COLLECTIONS]);
    expect(file.counts.people).toBe(40);
    expect(file.counts.audit).toBe(1);
    expect(file.checksum).toBe(collectionsChecksum(file.collections));
    expect(file.attachments!.map(a => a.key)).toEqual(['logo.png', 'notes.txt']);
    expect(file.attachments![1]).toEqual({ key: 'notes.txt', mimeType: 'text/plain', base64: btoa('Bring a sketchbook.') });
  });

  it('names files by the local date', () => {
    expect(backupFileName(new Date(2026, 11, 20, 23, 30))).toBe('schola-backup-2026-12-20.json');
  });
});

describe('parseBackup', () => {
  async function goodText(): Promise<string> {
    return backupToText(await createBackup(await demoStore()));
  }
  const reason = (text: string) => {
    try { parseBackup(text); return null; } catch (e) { expect(e).toBeInstanceOf(ValidationError); return (e as Error).message; }
  };

  it('accepts a good file', async () => {
    const parsed = parseBackup(await goodText());
    expect(parsed.counts.offerings).toBe(34);
  });

  it('refuses files that are not Schola backups, in plain words', async () => {
    expect(reason('not json at all')).toMatch(/not a Schola backup/);
    expect(reason('{"hello": 1}')).toMatch(/not a Schola backup/);
    expect(reason(JSON.stringify({ ...JSON.parse(await goodText()), formatVersion: 3 }))).toMatch(/newer version of Schola/);
    expect(reason(JSON.stringify({ ...JSON.parse(await goodText()), formatVersion: 1 }))).toMatch(/older version/);
  });

  it('refuses unknown collections, wrong counts and a wrong checksum', async () => {
    const good = JSON.parse(await goodText()) as BackupFile & { collections: Record<string, unknown> };
    expect(reason(JSON.stringify({ ...good, collections: { ...good.collections, students: [] } }))).toMatch(/does not know \("students"\)/);
    expect(reason(JSON.stringify({ ...good, counts: { ...good.counts, people: 39 } }))).toMatch(/should hold 39 people but holds 40/);
    const tampered = structuredClone(good);
    tampered.collections.people![0].firstName = 'Changed';
    expect(reason(JSON.stringify(tampered))).toMatch(/checksum does not match/);
    const dup = structuredClone(good);
    dup.collections.people!.push(dup.collections.people![0]);
    dup.counts.people = 41;
    expect(reason(JSON.stringify(dup))).toMatch(/same people record twice/);
    expect(reason(JSON.stringify({ ...good, attachments: [{ key: 'x', mimeType: 'text/plain', base64: '***' }] }))).toMatch(/attached files cannot be read/);
  });
});

describe('restoreBackup', () => {
  it('replaces everything, verifies, and reports counts and checksum (memory)', async () => {
    const source = await demoStore();
    const file = parseBackup(backupToText(await createBackup(source)));
    const target = new MemoryStore();
    await target.collection('people').insert(person({ firstName: 'Old', email: 'old@example.org' }));
    await target.blobs.put('stale.bin', new Blob(['x']));
    const progress: string[] = [];
    const report = await restoreBackup(target, file, { onProgress: m => progress.push(m) });
    expect(report.checksum).toBe(file.checksum);
    expect(report.counts.people).toBe(40);
    expect(report.attachments).toBe(2);
    expect(await storeChecksum(target)).toBe(await storeChecksum(source));
    expect(await target.blobs.keys()).toEqual(expect.arrayContaining(['logo.png', 'notes.txt']));
    expect(await target.blobs.get('stale.bin')).toBeNull();
    expect(progress[progress.length - 1]).toMatch(/restored and checked/);
  });

  it('restores into IndexedDB inside one transaction, with identical records', async () => {
    const source = await demoStore();
    const file = await createBackup(source);
    const target = new IndexedDbStore({ name: idbName() });
    await target.open();
    try {
      await target.collection('people').insert(person());
      const report = await restoreBackup(target, file);
      expect(report.checksum).toBe(file.checksum);
      expect((await createBackup(target)).checksum).toBe(file.checksum);
      const logo = await target.blobs.get('logo.png');
      expect(Array.from(new Uint8Array(await logo!.arrayBuffer()))).toEqual([137, 80, 78, 71, 0, 1, 2, 255]);
    } finally {
      await target.close();
    }
  });

  it('when writing fails part way, the earlier data is put back and nothing is claimed', async () => {
    const target = new MemoryStore();
    const before = await target.collection('people').insert(person({ firstName: 'Before', email: 'before@example.org' }));
    const beforeChecksum = await storeChecksum(target);
    const file = await createBackup(await demoStore());
    const people = target.collection('people');
    const original = people.putMany.bind(people);
    let calls = 0;
    vi.spyOn(people, 'putMany').mockImplementation(async rows => {
      calls += 1;
      if (calls === 1) throw new StorageError('write-failed', 'full');
      return original(rows);
    });
    await expect(restoreBackup(target, file)).rejects.toBeInstanceOf(StorageError);
    expect(calls).toBe(2); // the failed write, then putting the earlier person back
    expect(await storeChecksum(target)).toBe(beforeChecksum);
    expect((await target.collection('people').list()).map(p => p.id)).toEqual([before.id]);
  });

  it('when the data read back does not match, it is rolled back and the error says so', async () => {
    const target = new MemoryStore();
    await target.collection('people').insert(person({ firstName: 'Before', email: 'before@example.org' }));
    const beforeChecksum = await storeChecksum(target);
    const file = await createBackup(await demoStore());
    const terms = target.collection('terms');
    const original = terms.putMany.bind(terms);
    let calls = 0;
    // A store that silently drops a record (a "successful" write that is not what was asked).
    vi.spyOn(terms, 'putMany').mockImplementation(async rows => {
      calls += 1;
      return original(calls === 1 ? rows.slice(1) : rows);
    });
    const err = await restoreBackup(target, file).catch(e => e);
    expect(err).toBeInstanceOf(StorageError);
    expect((err as StorageError).code).toBe('verify-failed');
    expect((err as StorageError).rollbackFailed).toBe(false);
    expect((err as Error).message).toMatch(/1 terms were found instead of 2/);
    expect((err as Error).message).toMatch(/put back/);
    expect(await storeChecksum(target)).toBe(beforeChecksum);
  });

  it('in IndexedDB, a failed transaction leaves the earlier data untouched', async () => {
    const target = new IndexedDbStore({ name: idbName() });
    await target.open();
    try {
      const before = await target.collection('people').insert(person());
      const file = await createBackup(await demoStore());
      vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      });
      const err = await restoreBackup(target, file).catch(e => e);
      vi.restoreAllMocks();
      expect(err).toBeInstanceOf(StorageError);
      expect((err as StorageError).rollbackFailed).toBe(false);
      expect((await target.collection('people').list()).map(p => p.id)).toEqual([before.id]);
      expect(await target.collection('offerings').count()).toBe(0);
    } finally {
      await target.close();
    }
  });

  it('when even the rollback fails, says so with rollbackFailed', async () => {
    const target = new MemoryStore();
    await target.collection('people').insert(person());
    const file = await createBackup(await demoStore());
    vi.spyOn(target.collection('people'), 'putMany').mockRejectedValue(new StorageError('write-failed', 'full'));
    const err = await restoreBackup(target, file).catch(e => e);
    expect(err).toBeInstanceOf(StorageError);
    expect((err as StorageError).rollbackFailed).toBe(true);
    expect((err as Error).message).toMatch(/also failed/);
  });

  it('refuses a file that fails the checks before touching anything', async () => {
    const target = new MemoryStore();
    await target.collection('people').insert(person());
    const file = await createBackup(await demoStore());
    const bad = { ...file, checksum: 'nope' };
    await expect(restoreBackup(target, bad)).rejects.toBeInstanceOf(ValidationError);
    expect(await target.collection('people').count()).toBe(1);
  });

  it('a demonstration backup restores to exactly the demonstration data', async () => {
    const d = buildDemoData({ today: TODAY });
    const target = new MemoryStore();
    const counts = Object.fromEntries(COLLECTIONS.map(c => [c, d[c]?.length ?? 0]));
    const file: BackupFile = {
      format: 'schola-backup', formatVersion: 2, createdAt: '2026-12-20T00:00:00.000Z', appVersion: 'test',
      source: { kind: 'memory', label: 'test' }, collections: d, counts, checksum: collectionsChecksum(d), attachments: [],
    };
    const report = await restoreBackup(target, file);
    expect(report.checksum).toBe(collectionsChecksum(d));
  });
});
