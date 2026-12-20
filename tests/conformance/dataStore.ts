/**
 * The storage contract as tests. Every connector runs this suite:
 *
 *   import { runDataStoreConformance } from '../conformance/dataStore';
 *   runDataStoreConformance('IndexedDbStore', async () => new IndexedDbStore(...));
 *
 * `makeStore` must return a new, empty, unopened store each time.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ConflictError, NotFoundError } from '../../src/core/errors';
import type { NewRecord, Person, Term } from '../../src/core/model';
import type { DataStore } from '../../src/core/store';

export function samplePerson(over: Partial<NewRecord<Person>> = {}): NewRecord<Person> {
  return {
    firstName: 'Ada', lastName: 'Example', email: 'ada@example.org', phone: '555-0100',
    birthDate: null, memberStatus: 'member', memberSince: null,
    contactPrefs: { email: true, sms: false, mail: true }, mergedIntoId: null, custom: {},
    ...over,
  };
}

export function sampleTerm(over: Partial<NewRecord<Term>> = {}): NewRecord<Term> {
  return {
    name: 'Fall 2026', code: '1', sequence: 1, startDate: '2026-09-01', endDate: '2026-12-15',
    registrationOpens: null, registrationCloses: null, status: 'open', ...over,
  };
}

export function runDataStoreConformance(name: string, makeStore: () => Promise<DataStore>): void {
  describe(`DataStore conformance: ${name}`, () => {
    let store: DataStore;
    beforeEach(async () => {
      store = await makeStore();
      await store.open();
    });
    afterEach(async () => {
      await store.close();
    });

    it('inserts with id, timestamps and version 1, and reads it back', async () => {
      const people = store.collection('people');
      const p = await people.insert(samplePerson());
      expect(p.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(p.version).toBe(1);
      expect(p.createdAt).toBe(p.updatedAt);
      expect(await people.get(p.id)).toEqual(p);
    });

    it('keeps a caller-supplied id and refuses a duplicate id', async () => {
      const people = store.collection('people');
      const id = '11111111-1111-4111-8111-111111111111';
      await people.insert({ ...samplePerson(), id });
      await expect(people.insert({ ...samplePerson(), id })).rejects.toBeInstanceOf(ConflictError);
    });

    it('returns null for a missing id', async () => {
      expect(await store.collection('people').get('00000000-0000-4000-8000-000000000000')).toBeNull();
    });

    it('update bumps version and updatedAt and keeps createdAt', async () => {
      const people = store.collection('people');
      const p = await people.insert(samplePerson());
      const u = await people.update(p.id, { lastName: 'Changed' });
      expect(u.version).toBe(2);
      expect(u.lastName).toBe('Changed');
      expect(u.firstName).toBe('Ada');
      expect(u.createdAt).toBe(p.createdAt);
      expect(u.updatedAt > p.updatedAt).toBe(true);
    });

    it('update with a key set to undefined removes that field', async () => {
      const people = store.collection('people');
      const p = await people.insert(samplePerson({ notes: 'Prefers the front row' }));
      const u = await people.update(p.id, { notes: undefined });
      expect('notes' in u).toBe(false);
      const again = await people.get(p.id);
      expect(again && 'notes' in again).toBe(false);
      expect(again?.email).toBe('ada@example.org');
    });

    it('update ignores attempts to change id, createdAt or version', async () => {
      const people = store.collection('people');
      const p = await people.insert(samplePerson());
      const u = await people.update(p.id, { id: 'x', createdAt: 'y', version: 99 } as never);
      expect(u.id).toBe(p.id);
      expect(u.createdAt).toBe(p.createdAt);
      expect(u.version).toBe(2);
    });

    it('refuses an update or delete with a stale expectedVersion', async () => {
      const people = store.collection('people');
      const p = await people.insert(samplePerson());
      await people.update(p.id, { notes: 'first' }, { expectedVersion: 1 });
      await expect(people.update(p.id, { notes: 'second' }, { expectedVersion: 1 }))
        .rejects.toBeInstanceOf(ConflictError);
      await expect(people.remove(p.id, { expectedVersion: 1 })).rejects.toBeInstanceOf(ConflictError);
      expect((await people.get(p.id))?.notes).toBe('first');
    });

    it('update and remove of a missing record throw NotFoundError', async () => {
      const people = store.collection('people');
      const missing = '00000000-0000-4000-8000-000000000000';
      await expect(people.update(missing, { notes: 'x' })).rejects.toBeInstanceOf(NotFoundError);
      await expect(people.remove(missing)).rejects.toBeInstanceOf(NotFoundError);
    });

    it('stores nested objects, arrays, nulls and custom fields intact', async () => {
      const people = store.collection('people');
      const p = await people.insert(samplePerson({
        custom: { shirt: 'L', veteran: true, years: 3, note: null },
        contactPrefs: { email: false, sms: true, mail: false },
      }));
      const back = await people.get(p.id);
      expect(back?.custom).toEqual({ shirt: 'L', veteran: true, years: 3, note: null });
      expect(back?.contactPrefs).toEqual({ email: false, sms: true, mail: false });
      expect(back?.birthDate).toBeNull();
    });

    it('returned records are copies: changing them does not change the store', async () => {
      const people = store.collection('people');
      const p = await people.insert(samplePerson());
      p.firstName = 'Mutated';
      p.custom.x = 1;
      const back = await people.get(p.id);
      expect(back?.firstName).toBe('Ada');
      expect(back?.custom).toEqual({});
    });

    it('filters with equality, in, ne, ranges and null', async () => {
      const terms = store.collection('terms');
      await terms.insert(sampleTerm({ name: 'A', sequence: 1, startDate: '2026-01-10', registrationCloses: null }));
      await terms.insert(sampleTerm({ name: 'B', sequence: 2, startDate: '2026-05-10', registrationCloses: '2026-05-01' }));
      await terms.insert(sampleTerm({ name: 'C', sequence: 3, startDate: '2026-09-10', registrationCloses: null, status: 'planning' }));
      const names = async (q: Parameters<typeof terms.list>[0]) => (await terms.list(q)).map(t => t.name).sort();
      expect(await names({ where: { sequence: 2 } })).toEqual(['B']);
      expect(await names({ where: { sequence: { in: [1, 3] } } })).toEqual(['A', 'C']);
      expect(await names({ where: { status: { ne: 'planning' } } })).toEqual(['A', 'B']);
      expect(await names({ where: { startDate: { gte: '2026-05-01', lte: '2026-12-31' } } })).toEqual(['B', 'C']);
      expect(await names({ where: { registrationCloses: null } })).toEqual(['A', 'C']);
      expect(await names({ where: { status: 'open', sequence: { gte: 2 } } })).toEqual(['B']);
    });

    it('orders, limits and offsets', async () => {
      const terms = store.collection('terms');
      for (const [n, s] of [['A', 3], ['B', 1], ['C', 2]] as const) await terms.insert(sampleTerm({ name: n, sequence: s }));
      expect((await terms.list({ orderBy: [{ field: 'sequence' }] })).map(t => t.name)).toEqual(['B', 'C', 'A']);
      expect((await terms.list({ orderBy: [{ field: 'sequence', dir: 'desc' }], limit: 2 })).map(t => t.name)).toEqual(['A', 'C']);
      expect((await terms.list({ orderBy: [{ field: 'name' }], offset: 1, limit: 1 })).map(t => t.name)).toEqual(['B']);
      expect(await terms.count({ where: { sequence: { gte: 2 } } })).toBe(2);
    });

    it('putMany writes records exactly, replacing same ids; clear empties', async () => {
      const people = store.collection('people');
      const a = await people.insert(samplePerson({ firstName: 'A' }));
      const exact = { ...a, firstName: 'Restored', version: 7, updatedAt: '2030-01-01T00:00:00.000Z' };
      const other = { ...a, id: '22222222-2222-4222-8222-222222222222', firstName: 'Other' };
      await people.putMany([exact, other]);
      expect(await people.get(a.id)).toEqual(exact);
      expect(await people.count()).toBe(2);
      await people.clear();
      expect(await people.count()).toBe(0);
    });

    it('collections are independent', async () => {
      await store.collection('people').insert(samplePerson());
      expect(await store.collection('terms').count()).toBe(0);
    });

    it('notifies subscribers after writes, and stops after unsubscribe', async () => {
      let calls = 0;
      const off = store.subscribe('people', () => { calls++; });
      const p = await store.collection('people').insert(samplePerson());
      await store.collection('people').update(p.id, { notes: 'n' });
      await new Promise(r => setTimeout(r, 20));
      expect(calls).toBeGreaterThanOrEqual(2);
      off();
      const before = calls;
      await store.collection('people').remove(p.id);
      await new Promise(r => setTimeout(r, 20));
      expect(calls).toBe(before);
    });

    it('reports health', async () => {
      expect((await store.health()).ok).toBe(true);
    });
  });
}
