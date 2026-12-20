// @vitest-environment node
/**
 * SupabaseStore against a real PostgreSQL + PostgREST with Schola's
 * migrations: the shared DataStore conformance suite, plus queries compared
 * with applyQuery() and Supabase-specific behaviour. Skipped (with a message)
 * when no database is configured; see tests/supabase/support.ts.
 */
import { describe, expect, it } from 'vitest';
import { ConflictError, DomainError, NotFoundError, PermissionError } from '../../src/core/errors';
import type { NewRecord, Offering, Person, Term } from '../../src/core/model';
import { applyQuery } from '../../src/core/query';
import type { Query } from '../../src/core/store';
import { SupabaseStore } from '../../src/storage/supabase/store';
import { runDataStoreConformance, samplePerson, sampleTerm } from '../conformance/dataStore';
import { HAS_POSTGREST, NO_POSTGREST_MESSAGE, makeAccount, makeTestClient, sql } from './support';

const TABLES = 'people, terms, offerings, enrollments, registrations, payments, audit, settings';

function wipe(): void {
  sql(`delete from public.app_users where not (roles ? 'admin');
       truncate ${TABLES};`);
}

let adminToken = '';
function admin(): string {
  if (!adminToken) {
    wipe();
    adminToken = makeAccount(['admin'], 'conformance.admin@example.org').token;
  }
  return adminToken;
}

if (!HAS_POSTGREST) {
  describe('SupabaseStore against PostgREST', () => {
    it.skip(NO_POSTGREST_MESSAGE, () => {});
  });
} else {
  runDataStoreConformance('SupabaseStore (PostgreSQL + PostgREST)', async () => {
    const token = admin();
    sql(`truncate ${TABLES};`);
    return new SupabaseStore(makeTestClient(token), { realtime: false, pollIntervalMs: 0 });
  });

  describe('SupabaseStore: Supabase specifics', () => {
    const fresh = () => {
      const token = admin();
      sql(`truncate ${TABLES};`);
      return new SupabaseStore(makeTestClient(token), { realtime: false, pollIntervalMs: 0 });
    };

    it('a patch key set to undefined removes the field (and null stays null)', async () => {
      const store = fresh();
      const people = store.collection('people');
      const p = await people.insert(samplePerson({ notes: 'call first', street: '1 Example Way' }));
      const u = await people.update(p.id, { notes: undefined, birthDate: null } as never);
      expect('notes' in u).toBe(false);
      expect(u.birthDate).toBeNull();
      const back = await people.get(p.id);
      expect(back).toEqual(u);
      expect('notes' in (back as Person)).toBe(false);
      expect(back?.street).toBe('1 Example Way');
    });

    it('clears an optional nullable field (Offering.registrationCloses) and a jsonb-free optional number', async () => {
      const store = fresh();
      const offerings = store.collection('offerings');
      const o = await offerings.insert({
        termId: null, number: '101', title: 'Watercolor', description: '', kind: 'course', category: 'Arts',
        status: 'published', presenterIds: [], hostId: null, venueId: null,
        schedule: { kind: 'tba' } as Offering['schedule'], capacity: 10, feeCents: 100, memberFeeCents: null,
        doorPriceCents: null, presenterFeeCents: 0, otherCostCents: 0, custom: {},
        registrationCloses: '2026-05-01', catalogOrder: 3,
      } as unknown as NewRecord<Offering>);
      expect(o.registrationCloses).toBe('2026-05-01');
      const nulled = await offerings.update(o.id, { registrationCloses: null });
      expect(nulled.registrationCloses).toBeNull();
      const removed = await offerings.update(o.id, { registrationCloses: undefined, catalogOrder: undefined } as never);
      expect('registrationCloses' in removed).toBe(false);
      expect('catalogOrder' in removed).toBe(false);
      expect(await offerings.get(o.id)).toEqual(removed);
    });

    it('keeps values that do not fit their column, and fields the model does not know', async () => {
      const store = fresh();
      const people = store.collection('people');
      const odd = { ...samplePerson(), birthDate: 'sometime in 1950', memberSince: undefined, shoeSize: 9 } as unknown as NewRecord<Person>;
      const p = await people.insert(odd);
      expect(p.birthDate).toBe('sometime in 1950');
      expect('memberSince' in p).toBe(false);
      expect((p as unknown as { shoeSize: number }).shoeSize).toBe(9);
      expect(await people.get(p.id)).toEqual(p);
    });

    it('queries give the same answers as applyQuery()', async () => {
      const store = fresh();
      const terms = store.collection('terms');
      const made: Term[] = [];
      const names = ['b', 'B', 'a', 'Ä', 'z,(x)', 'quote"s', 'back\\slash', '', 'émile', 'Zed'];
      for (let i = 0; i < 24; i++) {
        made.push(await terms.insert(sampleTerm({
          name: names[i % names.length],
          code: String(i % 5),
          sequence: (i * 7) % 11,
          startDate: i % 4 === 0 ? null : `2026-0${1 + (i % 9)}-1${i % 10}`,
          registrationCloses: i % 3 === 0 ? null : `2026-0${1 + (i % 7)}-0${1 + (i % 9)}`,
          status: (['open', 'planning', 'closed', 'archived'] as const)[i % 4],
          ...(i % 5 === 0 ? { notes: `note ${i}` } : {}),
        })));
      }
      const all = await terms.list();
      expect(all.length).toBe(24);
      const queries: Query<Term>[] = [
        { where: { status: 'open' } },
        { where: { status: { in: ['open', 'closed'] } } },
        { where: { status: { ne: 'open' } } },
        { where: { startDate: null } },
        { where: { startDate: { ne: null } } },
        { where: { registrationCloses: { gte: '2026-03-01', lte: '2026-05-31' } } },
        { where: { sequence: { gte: 3 } }, orderBy: [{ field: 'sequence', dir: 'desc' }, { field: 'name' }] },
        { where: { notes: null as never } },
        { where: { notes: { in: [null as never, 'note 5'] } } },
        { where: { name: { in: ['z,(x)', 'quote"s', 'back\\slash', ''] } } },
        { where: { name: { gte: 'B', lte: 'b' } }, orderBy: [{ field: 'name' }] },
        { orderBy: [{ field: 'startDate' }, { field: 'sequence' }], limit: 5 },
        { orderBy: [{ field: 'startDate', dir: 'desc' }, { field: 'sequence' }], limit: 5, offset: 3 },
        { orderBy: [{ field: 'name' }, { field: 'sequence' }], offset: 20 },
        { where: { createdAt: { gte: '2000-01-01' } }, orderBy: [{ field: 'sequence' }, { field: 'name' }] },
        { where: { status: { in: [] } } },
        { where: { sequence: { in: [1, 3, 5] } }, orderBy: [{ field: 'code' }, { field: 'sequence' }] },
      ];
      for (const q of queries) {
        const expected = applyQuery(all, q).map(t => t.id);
        const got = (await terms.list(q)).map(t => t.id);
        if (q.orderBy) expect(got, JSON.stringify(q)).toEqual(expected);
        else expect([...got].sort(), JSON.stringify(q)).toEqual([...expected].sort());
        expect(await terms.count({ where: q.where }), JSON.stringify(q)).toBe(applyQuery(all, { where: q.where }).length);
      }
      expect(made.length).toBe(24);
    });

    it('answers exactly even when some records keep odd values for a queried field', async () => {
      const store = fresh();
      const terms = store.collection('terms');
      await terms.insert(sampleTerm({ name: 'A', registrationCloses: '2026-05-02' }));
      await terms.insert({ ...sampleTerm({ name: 'B' }), registrationCloses: '2026-05-xx' } as never);
      await terms.insert(sampleTerm({ name: 'C', registrationCloses: null }));
      const all = await terms.list();
      for (const q of [
        { where: { registrationCloses: { gte: '2026-05-01' } } },
        { where: { registrationCloses: null } },
        { orderBy: [{ field: 'registrationCloses' as const }], limit: 2 },
      ] as Query<Term>[]) {
        expect((await terms.list(q)).map(t => t.name), JSON.stringify(q)).toEqual(applyQuery(all, q).map(t => t.name));
        expect(await terms.count({ where: q.where })).toBe(applyQuery(all, { where: q.where }).length);
      }
    });

    it('reads more than one page of records', async () => {
      const store = fresh();
      sql(`insert into public.terms (name, code, sequence, status)
           select 'T' || g, 'c', g, 'open' from generate_series(1, 2100) g`);
      const terms = store.collection('terms');
      expect((await terms.list()).length).toBe(2100);
      expect(await terms.count({ where: { sequence: { gte: 1001 } } })).toBe(1100);
      expect((await terms.list({ orderBy: [{ field: 'sequence', dir: 'desc' }], limit: 3, offset: 1 })).map(t => t.sequence))
        .toEqual([2099, 2098, 2097]);
    });

    it('turns database refusals into Schola errors', async () => {
      const store = fresh();
      const reader = new SupabaseStore(makeTestClient(makeAccount(['executive']).token), { realtime: false, pollIntervalMs: 0 });
      await expect(reader.collection('terms').insert(sampleTerm())).rejects.toBeInstanceOf(PermissionError);
      const t = await store.collection('terms').insert(sampleTerm());
      await expect(reader.collection('terms').update(t.id, { name: 'X' })).rejects.toBeInstanceOf(PermissionError);
      await expect(reader.collection('terms').remove(t.id)).rejects.toBeInstanceOf(PermissionError);
      await expect(reader.collection('terms').putMany([t])).rejects.toBeInstanceOf(PermissionError);
      await expect(store.collection('terms').update('00000000-0000-4000-8000-000000000000', { name: 'X' }))
        .rejects.toBeInstanceOf(NotFoundError);
      await expect(store.collection('terms').update(t.id, { name: 'X' }, { expectedVersion: 5 }))
        .rejects.toBeInstanceOf(ConflictError);
      expect(await store.collection('terms').get('not-a-uuid')).toBeNull();
    });

    it('enforces capacity for staff writes too (DomainError)', async () => {
      const store = fresh();
      const p1 = await store.collection('people').insert(samplePerson({ firstName: 'One' }));
      const p2 = await store.collection('people').insert(samplePerson({ firstName: 'Two' }));
      const o = await store.collection('offerings').insert({
        termId: null, number: '1', title: 'Small', description: '', kind: 'course', category: 'Arts', status: 'published',
        presenterIds: [], hostId: null, venueId: null, schedule: { kind: 'tba' } as Offering['schedule'], capacity: 1,
        feeCents: 0, memberFeeCents: null, doorPriceCents: null, presenterFeeCents: 0, otherCostCents: 0, custom: {},
      } as unknown as NewRecord<Offering>);
      const e = { registrationId: null, offeringId: o.id, priceCents: 0, status: 'enrolled' as const, waitlistPosition: null, custom: {} };
      await store.collection('enrollments').insert({ ...e, personId: p1.id });
      await expect(store.collection('enrollments').insert({ ...e, personId: p2.id })).rejects.toMatchObject({ code: 'full' });
      await expect(store.collection('enrollments').insert({ ...e, personId: p1.id, status: 'waitlisted', waitlistPosition: 1 }))
        .rejects.toBeInstanceOf(DomainError);
    });
  });
}
