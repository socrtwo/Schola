// @vitest-environment node
/**
 * The setup wizard's last step in a brand-new Supabase project, against a real
 * PostgreSQL + PostgREST with Schola's migrations: the first administrator is
 * created, the wizard's answers are saved, the demonstration school is loaded,
 * and a visitor without an account then sees the website, the offerings and
 * the registration list. Supabase's own sign-in service is stood in for.
 * Skipped (with a message) when no database is configured. Fictional names only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finishSetup } from '../../src/pages/setup/commit';
import { initialDraft } from '../../src/pages/setup/wizardDraft';
import type { StorageConfig } from '../../src/core/store';
import { connector } from '../../src/storage/supabase';
import { TABLE_SPECS } from '../../src/storage/supabase/fields';
import { SupabasePublicApi } from '../../src/storage/supabase/publicApi';
import { SupabaseStore } from '../../src/storage/supabase/store';
import {
  FakeSupabaseServices, HAS_POSTGREST, MemoryStorage, NO_POSTGREST_MESSAGE, anonToken, makeHarnessClient, makeTestClient, wipeDatabase,
} from './support';

const TODAY = '2026-12-26';
const NOW = '2026-12-26T17:00:00.000Z';
const TARGET: StorageConfig = {
  kind: 'supabase', supabase: { url: 'https://schola.test', anonKey: 'harness-anon-key' }, chosenAt: NOW,
};

if (!HAS_POSTGREST) {
  describe('Setting up a new Supabase project', () => {
    it.skip(NO_POSTGREST_MESSAGE, () => {});
  });
} else {
  beforeEach(() => {
    vi.stubGlobal('localStorage', new MemoryStorage());
    wipeDatabase(Object.values(TABLE_SPECS).map(s => s.table));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  describe('Setting up a new Supabase project (PostgreSQL + PostgREST)', () => {
    it('creates the first administrator, saves the answers, loads the demonstration school and shows it to visitors', async () => {
      const store = new SupabaseStore(makeHarnessClient(new FakeSupabaseServices()), { realtime: false, pollIntervalMs: 0 });
      await store.open();
      const auth = connector.createAuth(TARGET, store);
      const draft = initialDraft({ settings: null, existingTerms: [], existingSeries: [], storeKind: 'supabase', today: TODAY });

      // Nobody is signed in yet: a visitor is told that there is no school here so far.
      const visitor = new SupabasePublicApi(makeTestClient(anonToken()));
      await expect(visitor.schoolInfo()).rejects.toMatchObject({ name: expect.stringMatching(/Error$/) });

      await auth.createFirstAdmin!({ email: 'head.admin@example.org', password: 'a long harness password', displayName: 'Head Admin' });
      const user = auth.current();
      expect(user?.roles).toContain('admin');

      const result = await finishSetup({
        store, user, existingTerms: [], now: NOW, today: TODAY, backup: null,
        draft: { ...draft, mode: 'wizard', org: { ...draft.org, name: 'Example Learning' }, admin: 'created', startData: 'demo' },
      });
      expect(result.problem).toBeUndefined();
      const saved = (await store.collection('settings').list())[0];
      expect(saved).toMatchObject({ setupMode: 'wizard', setupCompletedAt: NOW, org: { name: 'Example Learning' } });

      // What someone without an account sees on the website now.
      const school = await visitor.schoolInfo();
      expect(school.org.name).toBe('Example Learning');
      expect((await visitor.listOfferings()).length).toBeGreaterThan(5);
      expect((await visitor.site()).home).toBeTruthy();
      const demoPerson = (await store.collection('people').list()).find(p => !p.unlisted && p.firstName && p.lastName)!;
      const found = await visitor.findPeople({ firstName: demoPerson.firstName, lastName: demoPerson.lastName });
      expect(found.map(p => p.personId)).toContain(demoPerson.id);
    }, 60_000);
  });
}
