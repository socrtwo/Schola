import { describe, expect, it } from 'vitest';
import type { SignedInUser } from '../../src/core/auth';
import { ConflictError, DomainError, PermissionError } from '../../src/core/errors';
import {
  defaultMergeChoices, duplicateCandidates, markDifferentPeople, markedDifferent, mergePeople, planMerge, runAllOrNothing,
} from '../../src/core/merge';
import { MemoryStore } from '../../src/core/memoryStore';
import type { CollectionName, Person } from '../../src/core/model';
import type { DataStore } from '../../src/core/store';
import { offering, person } from '../helpers/factories';
import { attendance, enrollment, payment, rec, registration } from './fixtures';

const staff: SignedInUser = { userId: 'u1', email: 'staff@example.org', displayName: 'Test User', roles: ['registrar'], presenterId: null };

async function open(): Promise<MemoryStore> {
  const s = new MemoryStore();
  await s.open();
  return s;
}

const P = (id: string, over: Partial<Person>) => rec(id, { ...person(), ...over }) as Person;

describe('duplicateCandidates', () => {
  it('pairs same name, same email or same phone; never merged or marked-different records', () => {
    const people = [
      P('1', { firstName: 'Ann', lastName: 'Lee', email: 'ann@example.org', phone: '555-0101' }),
      P('2', { firstName: 'ann', lastName: 'LEE ', email: 'ann.lee@example.org', phone: '555-0102' }),
      P('3', { firstName: 'Bo', lastName: 'Park', email: 'ann@example.org', phone: '555-0103' }),
      P('4', { firstName: 'Cy', lastName: 'Ng', email: 'cy@example.org', phone: '(555) 555-0104' }),
      P('5', { firstName: 'Di', lastName: 'Ng', email: 'di@example.org', phone: '555-555-0104' }),
      P('6', { firstName: 'Ann', lastName: 'Lee', email: 'gone@example.org', phone: '', mergedIntoId: '1' }),
      P('7', { firstName: 'Eve', lastName: 'Fox', email: 'eve@example.org', phone: '555-0107', notDuplicateOfIds: ['8'] }),
      P('8', { firstName: 'Eve', lastName: 'Fox', email: 'eve2@example.org', phone: '555-0108' }),
      P('9', { firstName: 'Ann', lastName: 'Lee', email: 'ANN@example.org', phone: '' }),
    ];
    const pairs = duplicateCandidates(people).map(p => `${p.a.id}-${p.b.id}:${p.reason}`);
    expect(pairs).toEqual([
      '1-9:same-name-and-contact',
      '1-2:same-name',
      '2-9:same-name',
      '1-3:same-email',
      '3-9:same-email',
      '4-5:same-phone',
    ]);
  });

  it('people who share nothing are never compared', () => {
    const people = Array.from({ length: 300 }, (_, i) => P(String(i), {
      firstName: `First${i}`, lastName: `Last${i}`, email: `p${i}@example.org`, phone: '',
    }));
    expect(duplicateCandidates(people)).toEqual([]);
  });
});

describe('markDifferentPeople', () => {
  it('records the decision on both records so the pair is not suggested again', async () => {
    const s = await open();
    const a = await s.collection('people').insert(person({ firstName: 'Ann', lastName: 'Lee', email: 'a@example.org' }));
    const b = await s.collection('people').insert(person({ firstName: 'Ann', lastName: 'Lee', email: 'b@example.org', phone: '555-0199' }));
    expect(duplicateCandidates(await s.collection('people').list())).toHaveLength(1);
    await markDifferentPeople(s, staff, a, b);
    const people = await s.collection('people').list();
    expect(duplicateCandidates(people)).toEqual([]);
    expect(markedDifferent(people[0], people[1])).toBe(true);
    const audit = await s.collection('audit').list();
    expect(audit[0].summary).toMatch(/different people/);
  });

  it('refuses when a record changed since it was shown', async () => {
    const s = await open();
    const a = await s.collection('people').insert(person({ firstName: 'Ann', lastName: 'Lee' }));
    const b = await s.collection('people').insert(person({ firstName: 'Ann', lastName: 'Lee', email: 'b@example.org' }));
    await s.collection('people').update(b.id, { notes: 'changed elsewhere' });
    await expect(markDifferentPeople(s, staff, a, b)).rejects.toBeInstanceOf(ConflictError);
    // Nothing kept: the first record was put back.
    expect((await s.collection('people').get(a.id))!.notDuplicateOfIds).toBeUndefined();
  });
});

async function twoPeople(s: DataStore) {
  const o1 = await s.collection('offerings').insert(offering({ title: 'Painting for Beginners' }));
  const o2 = await s.collection('offerings').insert(offering({ title: 'Local History', number: '102' }));
  const keep = await s.collection('people').insert(person({ firstName: 'Ann', lastName: 'Lee', email: 'ann@example.org', phone: '', city: '' }));
  const other = await s.collection('people').insert(person({
    firstName: 'Ann', lastName: 'Lee', email: 'ann.lee@example.org', phone: '555-0122', city: 'Springfield', custom: { shirt: 'L' },
  }));
  const r = await s.collection('registrations').insert(registration(other.id));
  const e = await s.collection('enrollments').insert(enrollment(other.id, o2.id, { registrationId: r.id }));
  const p = await s.collection('payments').insert(payment({ personId: other.id, registrationId: r.id }));
  const a1 = await s.collection('attendance').insert(attendance(other.id, o2.id, '2026-09-08'));
  return { o1, o2, keep, other, r, e, p, a1 };
}

describe('mergePeople', () => {
  it('moves everything to the kept record, applies the chosen values and hides the other', async () => {
    const s = await open();
    const { keep, other, r, e, p, a1 } = await twoPeople(s);
    const res = await mergePeople(s, staff, {
      keepId: keep.id, otherId: other.id, keepVersion: keep.version, otherVersion: other.version,
      choices: { email: 'other' },
    });
    expect(res.moved).toEqual({ registrations: 1, enrollments: 1, payments: 1, attendance: 1 });
    expect((await s.collection('registrations').get(r.id))!.personId).toBe(keep.id);
    expect((await s.collection('enrollments').get(e.id))!.personId).toBe(keep.id);
    expect((await s.collection('payments').get(p.id))!.personId).toBe(keep.id);
    expect((await s.collection('attendance').get(a1.id))!.personId).toBe(keep.id);
    const kept = (await s.collection('people').get(keep.id))!;
    expect(kept.email).toBe('ann.lee@example.org');
    expect(kept.phone).toBe('555-0122'); // blank on the kept record: filled in by default
    expect(kept.city).toBe('Springfield');
    expect(kept.custom).toEqual({ shirt: 'L' });
    const merged = (await s.collection('people').get(other.id))!;
    expect(merged.mergedIntoId).toBe(keep.id);
    expect(merged.email).toBe('ann.lee@example.org'); // the hidden record is kept as it was
    const audit = await s.collection('audit').list();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: 'update', collection: 'people', recordId: keep.id, userId: 'u1' });
    expect(audit[0].summary).toMatch(/Merged Ann Lee .* into Ann Lee: moved 1 registration/);
  });

  it('keeps the kept record\'s values unless told otherwise', async () => {
    const s = await open();
    const { keep, other } = await twoPeople(s);
    expect(defaultMergeChoices(keep, other)).toMatchObject({ email: 'keep', phone: 'other', city: 'other', firstName: 'keep' });
    await mergePeople(s, staff, { keepId: keep.id, otherId: other.id, choices: { phone: 'keep', city: 'keep' } });
    const kept = (await s.collection('people').get(keep.id))!;
    expect(kept).toMatchObject({ email: 'ann@example.org', phone: '', city: '' });
  });

  it('refuses when both hold a place in the same offering, until staff choose which to cancel', async () => {
    const s = await open();
    const { keep, other, o2, e } = await twoPeople(s);
    const mine = await s.collection('enrollments').insert(enrollment(keep.id, o2.id));
    expect((await planMerge(s, keep.id, other.id)).shared).toEqual([
      { offeringId: o2.id, keepEnrollmentId: mine.id, otherEnrollmentId: e.id },
    ]);
    const err = await mergePeople(s, staff, { keepId: keep.id, otherId: other.id }).catch(x => x);
    expect(err).toBeInstanceOf(DomainError);
    expect(err.code).toBe('shared-offering');
    expect(err.message).toMatch(/“Local History”/);
    // Nothing changed.
    expect((await s.collection('people').get(other.id))!.mergedIntoId).toBeNull();
    expect((await s.collection('enrollments').get(e.id))!.personId).toBe(other.id);

    await mergePeople(s, staff, { keepId: keep.id, otherId: other.id, cancelEnrollmentIds: [e.id] });
    const after = await s.collection('enrollments').list({ where: { personId: keep.id } });
    expect(after.map(x => [x.id, x.status]).sort()).toEqual([[e.id, 'cancelled'], [mine.id, 'enrolled']].sort());
  });

  it('combines attendance marks for the same meeting into one', async () => {
    const s = await open();
    const { keep, other, o2, e, a1 } = await twoPeople(s);
    await s.collection('enrollments').insert(enrollment(keep.id, o2.id));
    const mineAbsent = await s.collection('attendance').insert(attendance(keep.id, o2.id, '2026-09-08', false));
    await mergePeople(s, staff, { keepId: keep.id, otherId: other.id, cancelEnrollmentIds: [e.id] });
    const marks = await s.collection('attendance').list();
    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({ id: mineAbsent.id, personId: keep.id, present: true });
    expect(await s.collection('attendance').get(a1.id)).toBeNull();
  });

  it('refuses a stale version and changes nothing', async () => {
    const s = await open();
    const { keep, other, r } = await twoPeople(s);
    await s.collection('people').update(other.id, { notes: 'edited by someone else' });
    await expect(mergePeople(s, staff, { keepId: keep.id, otherId: other.id, otherVersion: other.version }))
      .rejects.toBeInstanceOf(ConflictError);
    expect((await s.collection('registrations').get(r.id))!.personId).toBe(other.id);
    expect(await s.collection('audit').count()).toBe(0);
  });

  it('refuses the same record twice, and a record already merged', async () => {
    const s = await open();
    const { keep, other } = await twoPeople(s);
    await expect(mergePeople(s, staff, { keepId: keep.id, otherId: keep.id })).rejects.toMatchObject({ code: 'same-record' });
    await mergePeople(s, staff, { keepId: keep.id, otherId: other.id });
    await expect(mergePeople(s, staff, { keepId: keep.id, otherId: other.id })).rejects.toMatchObject({ code: 'already-merged' });
  });

  it('re-points earlier merges and "different people" decisions to the kept record', async () => {
    const s = await open();
    const { keep, other } = await twoPeople(s);
    const older = await s.collection('people').insert(person({ firstName: 'Ann', lastName: 'Lee', mergedIntoId: other.id }));
    const stranger = await s.collection('people').insert(person({ firstName: 'Ann', lastName: 'Leigh', notDuplicateOfIds: [other.id] }));
    await mergePeople(s, staff, { keepId: keep.id, otherId: other.id });
    expect((await s.collection('people').get(older.id))!.mergedIntoId).toBe(keep.id);
    expect((await s.collection('people').get(stranger.id))!.notDuplicateOfIds).toEqual([keep.id]);
  });

  it('undoes every write when a later write fails (store without transactions)', async () => {
    const inner = await open();
    const { keep, other, r, e, p } = await twoPeople(inner);
    const before = await snapshot(inner);
    const failing = failOnUpdate(inner, 'attendance');
    const err = await mergePeople(failing, staff, { keepId: keep.id, otherId: other.id }).catch(x => x);
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe('disk full');
    expect(await snapshot(inner)).toEqual(before);
    expect((await inner.collection('registrations').get(r.id))!.personId).toBe(other.id);
    expect((await inner.collection('enrollments').get(e.id))!.version).toBe(1);
    expect((await inner.collection('payments').get(p.id))!.personId).toBe(other.id);
  });

  it('uses store.transaction when the store has one', async () => {
    const inner = await open();
    const { keep, other } = await twoPeople(inner);
    let used = 0;
    const tx: DataStore = Object.assign(Object.create(inner) as DataStore, {
      transaction: async <R,>(work: (t: DataStore) => Promise<R>) => { used++; return work(inner); },
    });
    await mergePeople(tx, staff, { keepId: keep.id, otherId: other.id });
    expect(used).toBe(1);
    expect((await inner.collection('people').get(other.id))!.mergedIntoId).toBe(keep.id);
  });

  it('undoes a change with an ordinary update when the account may not write whole records back', async () => {
    // On Supabase only administrators may put whole records back (putMany),
    // so a registrar's undo has to change the edited fields back instead.
    const inner = await open();
    const a = await inner.collection('people').insert(person({ firstName: 'Ann', notes: 'first note' }));
    const failing: DataStore = Object.assign(Object.create(inner) as DataStore, {
      collection: (n: CollectionName) => {
        const c = inner.collection(n);
        return n === 'people' ? Object.assign(Object.create(c), { putMany: async () => { throw new PermissionError(); } }) : c;
      },
    });
    const err = await runAllOrNothing(failing, async ops => {
      await ops.update('people', a.id, { firstName: 'Zed', notes: 'second note' });
      throw new Error('disk full');
    }).catch(x => x);
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe('disk full');
    const back = (await inner.collection('people').get(a.id))!;
    expect(back.firstName).toBe('Ann');
    expect(back.notes).toBe('first note');
  });

  it('says plainly when undoing also fails', async () => {
    const inner = await open();
    const failing = failOnUpdate(inner, 'people', true);
    const a = await inner.collection('people').insert(person());
    const err = await runAllOrNothing(failing, async ops => {
      await ops.update('enrollments', 'missing', {}).catch(() => undefined);
      await ops.insert('people', person({ firstName: 'Zed' }));
      await ops.update('people', a.id, { notes: 'x' });
    }).catch(x => x);
    expect(err).toBeInstanceOf(DomainError);
    expect(err.code).toBe('partial-save');
  });
});

async function snapshot(s: DataStore) {
  const names: CollectionName[] = ['people', 'registrations', 'enrollments', 'payments', 'attendance'];
  const out: Record<string, unknown> = {};
  for (const n of names) out[n] = (await s.collection(n).list()).sort((x, y) => x.id.localeCompare(y.id));
  return out;
}

/** A store whose updates to one collection fail; with `alsoRemove`, undoing an insert fails too. */
function failOnUpdate(inner: DataStore, name: CollectionName, alsoRemove = false): DataStore {
  return Object.assign(Object.create(inner) as DataStore, {
    collection: (n: CollectionName) => {
      const c = inner.collection(n);
      if (n !== name) return c;
      return Object.assign(Object.create(c), {
        update: async () => { throw new Error('disk full'); },
        remove: alsoRemove ? async () => { throw new Error('disk full'); } : c.remove.bind(c),
      });
    },
  });
}
