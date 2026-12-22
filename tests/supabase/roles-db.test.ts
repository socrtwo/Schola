// @vitest-environment node
/**
 * The role decisions of December 2026, end to end through SupabaseStore
 * against a real PostgreSQL + PostgREST with Schola's migrations:
 *  - a registrar imports people from a CSV file (people.import), all or
 *    nothing, with ordinary writes only (no administrator-only restore writes);
 *  - publicity reads email addresses and nothing else of people's contact details;
 *  - the catalog editor corrects an offering's title, text and picture
 *    through the catalog-only form's change, and is refused prices, places and dates
 *    unless an administrator has allowed that editor to change them.
 * Skipped (with a message) when no database is configured; see ./support.ts.
 * Fictional names only.
 */
import { describe, expect, it } from 'vitest';
import type { SignedInUser } from '../../src/core/auth';
import { ConflictError, PermissionError } from '../../src/core/errors';
import type { Role } from '../../src/core/roles';
import { catalogPatchFromDraft, detailsDraft, detailsPatchFromDraft, draftFromOffering } from '../../src/pages/admin/offerings/formModel';
import { applyPeopleImport, planPeopleImport } from '../../src/pages/admin/people/peopleImport';
import { SupabaseStore } from '../../src/storage/supabase/store';
import { HAS_POSTGREST, NO_POSTGREST_MESSAGE, makeAccount, makeTestClient, sql } from './support';

function signedIn(roles: Role[]): { store: SupabaseStore; user: SignedInUser } {
  const email = `${roles.join('-')}-${Math.random().toString(36).slice(2, 8)}@example.org`;
  const { sub, token } = makeAccount(roles, email);
  const userId = sql(`select schola_test.app_user_id('${sub}')`);
  return {
    store: new SupabaseStore(makeTestClient(token), { realtime: false, pollIntervalMs: 0 }),
    user: { userId, email, displayName: email.split('@')[0], roles, presenterId: null },
  };
}

const person = (first: string, last: string, email: string) => sql(`select schola_test.make_person('${first}', '${last}', '${email}')`);

if (!HAS_POSTGREST) {
  describe('Role decisions against PostgREST', () => {
    it.skip(NO_POSTGREST_MESSAGE, () => {});
  });
} else {
  describe('Registrars import people from a CSV file (people.import)', () => {
    it('adds new people and fills in missing details, with an audit entry', async () => {
      sql('truncate public.people, public.audit;');
      const ann = person('Ann', 'Lee', 'ann@example.org');
      const { store, user } = signedIn(['registrar']);
      const plan = planPeopleImport(
        'First Name,Last Name,Email,City\nAnn,Lee,ann@example.org,Springfield\nCy,Ng,cy@example.org,Shelbyville',
        await store.collection('people').list(),
      );
      const out = await applyPeopleImport(store, user, plan, 'people.csv');
      expect(out).toEqual({ added: 1, updated: 1, flagged: 0 });
      expect(sql(`select city from public.people where id = '${ann}'`)).toBe('Springfield');
      expect(sql(`select count(*) from public.people where email = 'cy@example.org' and city = 'Shelbyville'`)).toBe('1');
      expect(sql(`select action || ' ' || collection from public.audit`)).toBe('import people');
    });

    it('keeps nothing when a record changed since the preview, undoing with ordinary writes only', async () => {
      sql('truncate public.people, public.audit;');
      const ann = person('Ann', 'Lee', 'ann@example.org');
      const bo = person('Bo', 'Park', 'bo@example.org');
      const { store, user } = signedIn(['registrar']);
      const plan = planPeopleImport(
        'First Name,Last Name,Email,City\nCy,Ng,cy@example.org,\nAnn,Lee,ann@example.org,Springfield\nBo,Park,bo@example.org,Springfield',
        await store.collection('people').list(),
      );
      expect(plan.toAdd).toHaveLength(1);
      expect(plan.matched.map(m => m.person.id)).toEqual([ann, bo]);
      sql(`update public.people set notes = 'changed meanwhile' where id = '${bo}'`);

      const err = await applyPeopleImport(store, user, plan, 'people.csv').catch(e => e);
      // Not "partial-save": Ann's filled-in city was written back and Cy removed, both as the registrar.
      expect(err).toBeInstanceOf(ConflictError);
      expect(sql('select count(*) from public.people')).toBe('2');
      expect(sql(`select coalesce(city, '(none)') from public.people where id = '${ann}'`)).toBe('(none)');
      expect(sql(`select count(*) from public.people where email = 'cy@example.org'`)).toBe('0');
      expect(sql('select count(*) from public.audit')).toBe('0');
    });

    it('is not open to roles without people.import: their store refuses restore-style writes too', async () => {
      sql('truncate public.people;');
      const { store } = signedIn(['assistant-registrar']);
      const added = await store.collection('people').insert({
        firstName: 'Di', lastName: 'Ode', email: 'di@example.org', birthDate: null, memberStatus: 'member', memberSince: null,
        contactPrefs: { email: true, sms: false, mail: true }, mergedIntoId: null, custom: {},
      });
      await expect(store.collection('people').putMany([added])).rejects.toBeInstanceOf(PermissionError);
    });
  });

  describe('Publicity sees email addresses only (people.viewEmail)', () => {
    it('reads the email address but not the phone, address, birth date or notes', async () => {
      sql('truncate public.people;');
      const ann = person('Ann', 'Lee', 'ann@example.org');
      sql(`update public.people set phone = '555-0100', street = '1 Example Way', city = 'Springfield', birth_date = '1950-03-14',
             notes = 'Private', emergency_contact_name = 'Bo Lee', accessibility_needs = 'Ramp' where id = '${ann}'`);
      const { store } = signedIn(['publicity']);
      const [p] = await store.collection('people').list();
      expect(p.email).toBe('ann@example.org');
      for (const hidden of ['phone', 'street', 'city', 'birthDate', 'notes', 'emergencyContactName', 'accessibilityNeeds'] as const) {
        expect(p[hidden] ?? null, hidden).toBeNull();
      }
      const { store: treasurer } = signedIn(['treasurer']);
      expect((await treasurer.collection('people').list())[0].email ?? null).toBeNull();
    });
  });

  describe('The catalog editor fixes typos in the catalog (catalog.edit)', () => {
    it('saves the catalog-only change (title included) and is refused prices, places and dates', async () => {
      sql('truncate public.offerings;');
      const id = sql(`select schola_test.make_offering('Watercolr for Beginers')`);
      const { store } = signedIn(['catalog-editor']);
      const offerings = store.collection('offerings');
      const o = (await offerings.get(id))!;

      const draft = { ...draftFromOffering(o, []), title: 'Watercolor for Beginners', description: 'Paint with water.', imageUrl: 'https://example.org/paint.jpg', imageCredit: 'Photo: A. Example' };
      const { patch } = catalogPatchFromDraft(draft, o);
      expect(Object.keys(patch!).sort()).toEqual(['description', 'imageCredit', 'imageUrl', 'title']);
      const saved = await offerings.update(id, patch!, { expectedVersion: o.version });
      expect(saved).toMatchObject({ title: 'Watercolor for Beginners', description: 'Paint with water.', imageUrl: 'https://example.org/paint.jpg' });

      await expect(offerings.update(id, { feeCents: 1 })).rejects.toBeInstanceOf(PermissionError);
      await expect(offerings.update(id, { capacity: 99 })).rejects.toBeInstanceOf(PermissionError);
      await expect(offerings.update(id, { schedule: { kind: 'single', date: '2030-01-01', start: '10:00', end: null } }))
        .rejects.toBeInstanceOf(PermissionError);
      await expect(offerings.update(id, { title: 'Sneaky', status: 'cancelled' })).rejects.toBeInstanceOf(PermissionError);
      expect(sql(`select title || ' ' || fee_cents || ' ' || capacity || ' ' || status from public.offerings where id = '${id}'`))
        .toBe('Watercolor for Beginners 8500 20 published');
    });

    it('with the "Catalog prices and dates" add-on, saves those details too and is still refused the rest', async () => {
      sql('truncate public.offerings;');
      const id = sql(`select schola_test.make_offering('Watercolor for Beginners')`);
      const { store } = signedIn(['catalog-editor', 'catalog-details']);
      const offerings = store.collection('offerings');
      const o = (await offerings.get(id))!;

      const start = detailsDraft(o);
      const { patch } = detailsPatchFromDraft({
        ...start, number: '205', capacity: '25', fee: '95', memberFee: '80', doorPrice: '12.50',
        schedule: { ...start.schedule, kind: 'single', date: '2030-01-08', start: '10:00', end: '12:00' },
      }, o, await offerings.list());
      expect(Object.keys(patch!).sort()).toEqual(['capacity', 'doorPriceCents', 'feeCents', 'memberFeeCents', 'number', 'schedule']);
      const saved = await offerings.update(id, patch!, { expectedVersion: o.version });
      expect(saved).toMatchObject({
        number: '205', capacity: 25, feeCents: 9500, memberFeeCents: 8000, doorPriceCents: 1250,
        schedule: { kind: 'single', date: '2030-01-08', start: '10:00', end: '12:00' },
      });
      // Read back from the database (jsonb reorders keys), an untouched form still has nothing to save.
      expect(detailsPatchFromDraft(detailsDraft(saved), saved, []).patch).toEqual({});

      for (const refused of [{ status: 'cancelled' }, { presenterFeeCents: 1 }, { otherCostCents: 1 }, { venueId: null, hostId: null, feeCents: 1, status: 'draft' }] as const) {
        await expect(offerings.update(id, refused), JSON.stringify(refused)).rejects.toBeInstanceOf(PermissionError);
      }
      expect(sql(`select fee_cents || ' ' || status from public.offerings where id = '${id}'`)).toBe('9500 published');
    });
  });
}
