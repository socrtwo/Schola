import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StorageError } from '../../src/domain/errors';
import { SCHEMA_VERSION } from '../../src/domain/types';
import {
  getDb, getLoadIssues, getStatus, initialize, mutate, refresh, resetStoreForTests, storageKey, subscribe,
} from '../../src/store/db';
import { tryMutate } from '../../src/store/hooks';
import { commitRaw, NS, setStorageForTests, storageWorks } from '../../src/store/kv';
import { addStudent } from '../../src/store/students';
import { FlakyStorage } from '../helpers/storage';

describe('atomic commit', () => {
  it('writes every key or none', () => {
    const s = new FlakyStorage();
    setStorageForTests(s);
    commitRaw(new Map([['a', '1'], ['b', '2']]));
    s.failOnWrite = 2; // second key of the next commit fails
    expect(() => commitRaw(new Map([['a', 'NEW'], ['b', 'NEW'], ['c', 'NEW']]))).toThrow(StorageError);
    expect(s.snapshot()).toEqual({ a: '1', b: '2' });
  });

  it('detects a write that did not take, and rolls back', () => {
    const s = new FlakyStorage();
    setStorageForTests(s);
    commitRaw(new Map([['a', '1']]));
    s.dropWritesTo.add('b');
    let caught: unknown;
    try { commitRaw(new Map([['a', '2'], ['b', '2']])); } catch (e) { caught = e; }
    expect(caught).toBeInstanceOf(StorageError);
    expect((caught as StorageError).code).toBe('verify-failed');
    expect(s.getItem('a')).toBe('1');
  });

  it('removes keys given null and restores them on failure', () => {
    const s = new FlakyStorage();
    setStorageForTests(s);
    commitRaw(new Map([['a', '1'], ['b', '2']]));
    commitRaw(new Map<string, string | null>([['a', null]]));
    expect(s.getItem('a')).toBeNull();
    s.failOnWrite = 1;
    expect(() => commitRaw(new Map<string, string | null>([['b', null], ['c', 'x']]))).toThrow(StorageError);
    expect(s.snapshot()).toEqual({ b: '2' });
  });

  it('reports when storage does not work at all', () => {
    const s = new FlakyStorage();
    s.quotaChars = 0;
    setStorageForTests(s);
    expect(storageWorks()).toBe(false);
  });
});

describe('database lifecycle', () => {
  it('starts uninitialized and asks before creating anything', () => {
    expect(getStatus()).toBe('uninitialized');
    expect(localStorage.length).toBe(0);
    expect(() => mutate(db => { db.settings.orgName = 'X'; })).toThrow(StorageError);
    expect(localStorage.getItem(storageKey('meta'))).toBeNull();
  });

  it('can start empty or with the demonstration data', () => {
    initialize('own');
    expect(getStatus()).toBe('ready');
    expect(getDb().students).toHaveLength(0);
    expect(getDb().meta.dataset).toBe('own');

    localStorage.clear();
    resetStoreForTests();
    initialize('demo');
    expect(getDb().meta.dataset).toBe('demo');
    expect(getDb().students.length).toBeGreaterThan(0);
    expect(getDb().students.every(s => s.demo === true)).toBe(true);
    expect(getDb().payments.every(p => p.demo === true)).toBe(true);
  });

  it('persists changes and reloads them from storage', () => {
    initialize('own');
    mutate(db => { addStudent(db, { firstName: 'Ada', lastName: 'Lovelace' }); });
    resetStoreForTests(); // simulates closing and reopening the app
    expect(getStatus()).toBe('ready');
    expect(getDb().students.map(s => s.firstName)).toEqual(['Ada']);
    expect(getDb().meta.schemaVersion).toBe(SCHEMA_VERSION);
    expect(getDb().meta.lastChangeAt).toBeGreaterThan(0);
  });

  it('saves nothing when the change itself is refused', () => {
    initialize('own');
    const before = localStorage.getItem(storageKey('students'));
    expect(() => mutate(db => {
      addStudent(db, { firstName: 'Kept', lastName: 'Out' });
      throw new Error('validation failed');
    })).toThrow('validation failed');
    expect(localStorage.getItem(storageKey('students'))).toBe(before);
    expect(getDb().students).toHaveLength(0);
  });

  it('notifies subscribers only after a successful save', () => {
    initialize('own');
    const spy = vi.fn();
    subscribe(spy);
    mutate(db => { addStudent(db, { firstName: 'A', lastName: 'B' }); });
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('storage failure', () => {
  let s: FlakyStorage;
  beforeEach(() => {
    s = new FlakyStorage();
    setStorageForTests(s);
    initialize('own');
    mutate(db => { addStudent(db, { firstName: 'First', lastName: 'Saved' }); });
  });

  it('throws, keeps the stored data intact, and keeps the in-memory data intact', () => {
    const stored = s.snapshot();
    s.quotaChars = 10; // device is now full
    const events: Event[] = [];
    const onError = (e: Event) => events.push(e);
    window.addEventListener('schola:storage-error', onError);
    expect(() => mutate(db => { addStudent(db, { firstName: 'Second', lastName: 'Lost' }); })).toThrow(StorageError);
    window.removeEventListener('schola:storage-error', onError);

    expect(s.snapshot()).toEqual(stored);
    expect(getDb().students.map(x => x.firstName)).toEqual(['First']);
    expect(events).toHaveLength(1);
  });

  it('never reports success for a save that failed', () => {
    s.quotaChars = 10;
    const outcome = tryMutate(db => addStudent(db, { firstName: 'Second', lastName: 'Lost' }));
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error).toMatch(/Nothing was saved/);
  });

  it('recovers once space is available again', () => {
    s.quotaChars = 10;
    expect(tryMutate(db => addStudent(db, { firstName: 'Second', lastName: 'Try' })).ok).toBe(false);
    s.quotaChars = Infinity;
    expect(tryMutate(db => addStudent(db, { firstName: 'Second', lastName: 'Try' })).ok).toBe(true);
    resetStoreForTests();
    expect(getDb().students.map(x => x.firstName)).toEqual(['First', 'Second']);
  });

  it('reports storage that cannot be used at all', () => {
    resetStoreForTests();
    s.failReads = true;
    expect(getStatus()).toBe('unavailable');
    const outcome = tryMutate(db => addStudent(db, { firstName: 'No', lastName: 'Where' }));
    expect(outcome.ok).toBe(false);
  });
});

describe('damaged or foreign stored data', () => {
  it('keeps a copy of an unreadable list instead of silently discarding it', () => {
    initialize('own');
    mutate(db => { addStudent(db, { firstName: 'Ada', lastName: 'Lovelace' }); });
    localStorage.setItem(storageKey('students'), '[{"id":"stu-1","firstName":"Tru'); // cut off mid-write
    resetStoreForTests();

    expect(getStatus()).toBe('ready');
    expect(getDb().students).toEqual([]);
    const issues = getLoadIssues();
    expect(issues).toHaveLength(1);
    expect(issues[0].quarantinedAs).toBeTruthy();
    expect(localStorage.getItem(issues[0].quarantinedAs!)).toContain('"firstName":"Tru');
  });

  it('refuses to overwrite unreadable data it could not copy aside', () => {
    const s = new FlakyStorage();
    setStorageForTests(s);
    initialize('own');
    s.setItem(storageKey('students'), 'not json at all');
    // Room for the availability probe, but not for a quarantine copy.
    s.quotaChars = Object.entries(s.snapshot()).reduce((n, [k, v]) => n + k.length + v.length, 0) + 20;
    resetStoreForTests();
    expect(getLoadIssues()[0].quarantinedAs).toBeUndefined();
    s.quotaChars = Infinity;
    expect(() => mutate(db => { addStudent(db, { firstName: 'Over', lastName: 'Write' }); })).toThrow(StorageError);
    expect(s.getItem(storageKey('students'))).toBe('not json at all');
  });

  it('does not touch data written by a newer version', () => {
    localStorage.setItem(storageKey('meta'), JSON.stringify({ schemaVersion: SCHEMA_VERSION + 1, dataset: 'own', initializedAt: 1, appVersionAtInit: '9.0.0' }));
    localStorage.setItem(storageKey('students'), '[{"future":true}]');
    expect(getStatus()).toBe('too-new');
    expect(() => mutate(db => { db.students = []; })).toThrow(StorageError);
    expect(localStorage.getItem(storageKey('students'))).toBe('[{"future":true}]');
  });

  it('ignores non-record junk inside a list', () => {
    initialize('own');
    localStorage.setItem(storageKey('contacts'), JSON.stringify([null, 5, 'x', { id: 'c1', name: 'Ok', email: '', phone: '' }]));
    resetStoreForTests();
    expect(getDb().contacts).toHaveLength(1);
  });

  it('adopts changes made by another tab before writing', () => {
    initialize('own');
    mutate(db => { addStudent(db, { firstName: 'Tab', lastName: 'One' }); });
    // Another tab (for example the registration page) adds a person directly in storage.
    const other = JSON.parse(localStorage.getItem(storageKey('students'))!);
    other.push({ ...other[0], id: 'stu-other', firstName: 'Tab', lastName: 'Two' });
    localStorage.setItem(storageKey('students'), JSON.stringify(other));

    mutate(db => { addStudent(db, { firstName: 'Tab', lastName: 'Three' }); });
    expect(getDb().students.map(s => s.lastName).sort()).toEqual(['One', 'Three', 'Two']);
    refresh();
    expect(getDb().students).toHaveLength(3);
  });

  it('uses a namespace that cannot collide with keys from earlier versions', () => {
    expect(NS).toBe('schola.v2:');
    expect(storageKey('students').startsWith('schola:')).toBe(false);
  });
});
