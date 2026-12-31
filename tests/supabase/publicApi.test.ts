/**
 * The public catalog and registration in Supabase mode, with a fake client
 * standing in for the three database functions.
 */
import { describe, expect, it } from 'vitest';
import { DomainError, StorageError, ValidationError } from '../../src/core/errors';
import type { RegistrationRules } from '../../src/core/model';
import {
  SupabasePublicApi, assembleCatalog, toPublicOffering, type ListedCatalog, type ListedOffering,
} from '../../src/storage/supabase/publicApi';

const RULES: RegistrationRules = {
  deadlineMode: 'none', daysBeforeFirstSession: 0, allowLateRegistration: true, lateFeeCents: 1500,
  waitlistEnabled: true, walkInsAllowed: true, publicFormEnabled: true, requireBirthDate: false, requireAddress: false,
} as RegistrationRules;

function item(over: Partial<ListedOffering['offering']> = {}, rest: Partial<ListedOffering> = {}): ListedOffering {
  return {
    offering: {
      id: over.id ?? 'o1', termId: 't1', number: '101', title: 'Watercolor', description: 'Paint.', kind: 'course',
      category: 'Arts', status: 'published', schedule: { kind: 'single', date: '2026-06-10', start: '10:00', end: '12:00' } as never,
      capacity: 10, feeCents: 8500, memberFeeCents: 7000, doorPriceCents: null, ...over,
    },
    term: { id: 't1', name: 'Spring 2026', sequence: 2, status: 'open', registrationOpens: null, registrationCloses: null },
    presenters: [{ name: 'Presenter One', bio: 'Paints.' }, { name: 'Presenter Two', bio: 'Draws.', photoUrl: 'https://example.org/p2.jpg' }],
    host: { name: 'Example Library' },
    venue: { name: 'Main Hall', room: 'Room 2', street: '1 Example Way', city: 'Exampleton', state: 'NY', zip: '12345' },
    enrolled: 4,
    ...rest,
  };
}

const catalog = (offerings: ListedOffering[], today = '2026-05-01'): ListedCatalog =>
  ({ today, registration: RULES, currentTermId: 't1', offerings });

describe('Supabase public catalog assembly', () => {
  it('makes the same PublicOffering as the other modes', () => {
    expect(toPublicOffering(item({ imageUrl: 'https://example.org/w.jpg', featured: true, subtitle: 'For beginners' }), catalog([]))).toEqual({
      id: 'o1', termId: 't1', termName: 'Spring 2026', number: '101', title: 'Watercolor', subtitle: 'For beginners',
      description: 'Paint.', catalogBlurb: undefined, kind: 'course', category: 'Arts',
      presenterNames: ['Presenter One', 'Presenter Two'],
      presenterBios: [{ name: 'Presenter One', bio: 'Paints.' }, { name: 'Presenter Two', bio: 'Draws.', photoUrl: 'https://example.org/p2.jpg' }],
      hostName: 'Example Library', venueName: 'Main Hall, Room 2', venueAddress: '1 Example Way, Exampleton, NY 12345',
      schedule: { kind: 'single', date: '2026-06-10', start: '10:00', end: '12:00' }, feeCents: 8500, memberFeeCents: 7000,
      doorPriceCents: null, spotsLeft: 6, waitlistAvailable: false,
      window: { status: 'open', canRegister: true, closesOn: null, lateFeeCents: 0, message: 'Registration is open.' },
      imageUrl: 'https://example.org/w.jpg', featured: true,
    });
  });

  it('works out the window from the offering, term and rules (late, closed, not yet open)', () => {
    const late = toPublicOffering(item({ registrationCloses: '2026-04-20' }), catalog([]));
    expect(late.window).toMatchObject({ status: 'late', canRegister: true, lateFeeCents: 1500, closesOn: '2026-04-20' });
    const notYet = toPublicOffering(item({}, { term: { id: 't1', name: 'Fall', sequence: 3, status: 'planning', registrationOpens: '2026-08-01', registrationCloses: null } }), catalog([]));
    expect(notYet.window.status).toBe('not-yet-open');
    const full = toPublicOffering(item({ capacity: 4 }), catalog([]));
    expect(full).toMatchObject({ spotsLeft: 0, waitlistAvailable: true });
    expect(toPublicOffering(item({ capacity: null }), catalog([])).spotsLeft).toBeNull();
  });

  it('leaves out ended, unpublished and archived-term offerings and sorts like the catalog', () => {
    const list = assembleCatalog(catalog([
      item({ id: 'past', number: '1', schedule: { kind: 'single', date: '2026-04-01' } as never }),
      item({ id: 'draft', status: 'draft' }),
      item({ id: 'old' }, { term: { id: 't0', name: 'Old', sequence: 1, status: 'archived', registrationOpens: null, registrationCloses: null } }),
      item({ id: 'b10', number: '10' }),
      item({ id: 'b9', number: '9' }),
      item({ id: 'first', number: '50', catalogOrder: 1 }),
      item({ id: 'later-term', number: '1' }, { term: { id: 't3', name: 'Later', sequence: 3, status: 'open', registrationOpens: null, registrationCloses: null } }),
      item({ id: 'no-term', number: '1', termId: null }, { term: null }),
    ]));
    expect(list.map(o => o.id)).toEqual(['first', 'b9', 'b10', 'later-term', 'no-term']);
  });

  it('takes a textbook off the list when registration closes, and not what still has to be scheduled', () => {
    const book = { schedule: { kind: 'tba', never: true } as never };
    const list = assembleCatalog({ ...catalog([
      item({ id: 'over', ...book, registrationCloses: '2026-04-20' }),
      item({ id: 'open', ...book, registrationCloses: '2026-06-20' }),
      item({ id: 'no-date-yet', schedule: { kind: 'tba' } as never, registrationCloses: '2026-04-20' }),
    ]), registration: { ...RULES, allowLateRegistration: false } });
    expect(list.map(o => o.id).sort()).toEqual(['no-date-yet', 'open']);
    // Late registration allowed: as long as something else of its term is still to come.
    const late = (date: string) => assembleCatalog(catalog([item({ id: 'class', schedule: { kind: 'single', date, start: null, end: null } as never }), item({ id: 'over', ...book, registrationCloses: '2026-04-20' })]));
    expect([late('2026-05-20').length, late('2026-04-28').length]).toEqual([2, 0]);
  });
});

function fakeRpc(answers: Record<string, { data?: unknown; error?: unknown; status?: number }>) {
  const calls: [string, unknown][] = [];
  const client = {
    rpc: async (fn: string, args?: unknown) => {
      calls.push([fn, args]);
      const a = answers[fn] ?? { data: null };
      return { data: a.data ?? null, error: a.error ?? null, status: a.status ?? (a.error ? 400 : 200) };
    },
  };
  return { client: client as never, calls };
}

describe('SupabasePublicApi', () => {
  it('says the school is not set up yet when the functions return nothing', async () => {
    const api = new SupabasePublicApi(fakeRpc({}).client);
    await expect(api.schoolInfo()).rejects.toMatchObject({ code: 'not-set-up' });
    await expect(api.listOfferings()).rejects.toMatchObject({ code: 'not-set-up' });
  });

  it('lists the catalog from public_list_offerings()', async () => {
    const api = new SupabasePublicApi(fakeRpc({ public_list_offerings: { data: catalog([item()]) } }).client);
    expect((await api.listOfferings()).map(o => o.id)).toEqual(['o1']);
  });

  it('sends only the public fields and returns the result', async () => {
    const { client, calls } = fakeRpc({
      submit_public_registration: { data: { ok: true, confirmationCode: 'ABC-DEF', registrationId: 'r1', outcomes: [{ offeringId: 'o1', result: 'enrolled', priceCents: 8500 }], totalCents: 8500, lateFeeCents: 0 } },
    });
    const api = new SupabasePublicApi(client);
    const r = await api.submit({ firstName: 'Ann', lastName: 'Alpha', email: 'ann@example.org', offeringIds: ['o1'], acceptWaitlist: true, staffOnly: 'x' } as never);
    expect(r).toEqual({ confirmationCode: 'ABC-DEF', registrationId: 'r1', outcomes: [{ offeringId: 'o1', result: 'enrolled', priceCents: 8500 }], totalCents: 8500, lateFeeCents: 0 });
    expect(calls[0]).toEqual(['submit_public_registration', { input: { firstName: 'Ann', lastName: 'Alpha', email: 'ann@example.org', offeringIds: ['o1'], acceptWaitlist: true } }]);
  });

  it('turns refusals into ValidationError and DomainError', async () => {
    const v = new SupabasePublicApi(fakeRpc({ submit_public_registration: { data: { ok: false, kind: 'validation', message: 'Some details need attention.', fields: { firstName: 'Please enter your first name.' } } } }).client);
    const err = await v.submit({ firstName: '', lastName: 'A', offeringIds: ['o1'], acceptWaitlist: true }).catch(e => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.fields).toEqual({ firstName: 'Please enter your first name.' });
    const d = new SupabasePublicApi(fakeRpc({ submit_public_registration: { data: { ok: false, kind: 'domain', code: 'online-off', message: 'Online registration is turned off.' } } }).client);
    await expect(d.submit({ firstName: 'A', lastName: 'B', offeringIds: ['o1'], acceptWaitlist: true }))
      .rejects.toEqual(new DomainError('online-off', 'Online registration is turned off.'));
  });

  it('a paused project or missing tables are explained', async () => {
    const paused = new SupabasePublicApi(fakeRpc({ public_list_offerings: { error: { message: 'Project paused' }, status: 540 } }).client);
    await expect(paused.listOfferings()).rejects.toBeInstanceOf(StorageError);
    const missing = new SupabasePublicApi(fakeRpc({ public_school_info: { error: { code: 'PGRST202', message: 'not found' }, status: 404 } }).client);
    await expect(missing.schoolInfo()).rejects.toMatchObject({ code: 'not-ready' });
  });
});
