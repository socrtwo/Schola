// @vitest-environment node
/**
 * The public registration form's calls (SupabasePublicApi) as a visitor with
 * only the anon key makes them, against a real PostgreSQL + PostgREST with
 * Schola's migrations. The rules themselves are tested in SQL
 * (tests/supabase/db/40-registration.test.sql); this checks the app side:
 * the call shapes, the catalog it builds and how refusals come back.
 * Skipped (with a message) when no database is configured. Fictional names only.
 */
import { describe, expect, it } from 'vitest';
import { DomainError, ValidationError } from '../../src/core/errors';
import type { PublicRegistrationInput } from '../../src/core/publicRegistration';
import { SupabasePublicApi } from '../../src/storage/supabase/publicApi';
import { HAS_POSTGREST, NO_POSTGREST_MESSAGE, anonToken, makeTestClient, sql } from './support';

const TABLES = 'people, terms, offerings, enrollments, registrations, payments, audit, settings';

function form(over: Partial<PublicRegistrationInput>): PublicRegistrationInput {
  return { firstName: 'Ann', lastName: 'Alpha', email: 'ann.alpha@example.org', offeringIds: [], acceptWaitlist: true, ...over };
}

async function refusal(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('expected the call to be refused');
}

if (!HAS_POSTGREST) {
  describe('SupabasePublicApi against PostgREST', () => {
    it.skip(NO_POSTGREST_MESSAGE, () => {});
  });
} else {
  describe('SupabasePublicApi against PostgREST (anon key only)', () => {
    const api = () => new SupabasePublicApi(makeTestClient(anonToken()));

    it('refuses plainly before the school is set up', async () => {
      sql(`truncate ${TABLES};`);
      const e = await refusal(api().listOfferings());
      expect(e).toBeInstanceOf(DomainError);
      expect((e as DomainError).code).toBe('not-set-up');
      const s = await refusal(api().submit(form({ offeringIds: ['00000000-0000-4000-8000-000000000001'] })));
      expect((s as DomainError).code).toBe('not-set-up');
    });

    it('lists the catalog, registers, waitlists, and reports validation problems by field', async () => {
      sql(`truncate ${TABLES};`);
      sql(`select schola_test.seed_settings();`);
      const one = sql(`select schola_test.make_offering('Painting', 1, 8500, 7000)`);
      sql(`select schola_test.make_offering('Draft', 10, 100, null, null, null, '[]', 'draft')`);

      const info = await api().schoolInfo();
      expect(info.timezone).toBeTruthy();
      expect(info.org.name).toBe('Example Lifelong Learning');
      expect(info.policies.map(p => p.title)).toEqual(['Refunds']);
      expect(info.membershipLabel).toBe('Membership');

      const listed = await api().listOfferings();
      expect(listed.map(o => o.title)).toEqual(['Painting']);
      expect(listed[0]).toMatchObject({ id: one, spotsLeft: 1, feeCents: 8500, memberFeeCents: 7000, waitlistAvailable: false });
      expect(listed[0].window.canRegister).toBe(true);

      const bad = await refusal(api().submit(form({ firstName: ' ', offeringIds: [one] })));
      expect(bad).toBeInstanceOf(ValidationError);
      expect(Object.keys((bad as ValidationError).fields)).toContain('firstName');

      const first = await api().submit(form({ offeringIds: [one] }));
      expect(first.outcomes).toEqual([{ offeringId: one, result: 'enrolled', priceCents: 8500 }]);
      expect(first.totalCents).toBe(8500);
      expect(first.lateFeeCents).toBe(0);
      expect(first.confirmationCode).toMatch(/^[A-Z0-9-]{4,}$/);
      expect(sql(`select status from public.registrations where id = '${first.registrationId}'`)).toBe('submitted');

      const again = await refusal(api().submit(form({ offeringIds: [one] })));
      expect(again).toBeInstanceOf(DomainError);

      const second = await api().submit(form({ firstName: 'Bea', lastName: 'Beta', email: 'bea.beta@example.org', offeringIds: [one] }));
      expect(second.outcomes).toEqual([{ offeringId: one, result: 'waitlisted', position: 1 }]);
      expect(second.totalCents).toBe(0);

      const after = await api().listOfferings();
      expect(after[0]).toMatchObject({ spotsLeft: 0, waitlistAvailable: true });

      // The visitor cannot read anything back directly.
      const direct = await makeTestClient(anonToken()).from('people').select('id');
      expect(direct.data ?? []).toEqual([]);
      sql(`truncate ${TABLES};`);
    });
  });
}
