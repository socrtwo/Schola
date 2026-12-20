/**
 * Shared set-up for the registration tests. Every name, address and number is
 * fictional (example.org, 555-01xx).
 */
import { defaultSettings } from '../../src/core/defaults';
import { MemoryStore } from '../../src/core/memoryStore';
import type {
  BaseRecord, CollectionName, NewRecord, Offering, Person, RecordTypes, Settings, Term,
} from '../../src/core/model';
import type { Collection, DataStore, StoreCapabilities } from '../../src/core/store';
import { StorageError } from '../../src/core/errors';
import { offering, person, term } from '../helpers/factories';

export const TODAY = '2026-08-15';

export function settingsWith(over: Partial<Settings['registration']> = {}, more: Partial<Settings> = {}): Settings {
  const s = defaultSettings('2026-01-01T00:00:00.000Z');
  return {
    ...s,
    org: {
      name: 'Example Lifelong Learning', checksPayableTo: 'Example Lifelong Learning',
      street: '100 Example Way', city: 'Sampletown', state: 'OH', zip: '45000', phone: '555-0100', email: 'office@example.org',
    },
    setupMode: 'manual',
    setupCompletedAt: s.createdAt,
    ...more,
    registration: { ...s.registration, ...over },
  };
}

export interface Seeded {
  store: MemoryStore;
  term: Term;
  painting: Offering;
  history: Offering;
  pat: Person;
}

/** A school with one open term, two offerings and one person on file. */
export async function seedSchool(store: DataStore = new MemoryStore(), settings: Settings = settingsWith()): Promise<Seeded> {
  await store.open();
  await store.collection('settings').putMany([settings]);
  const t = await store.collection('terms').insert(term({ name: 'Fall 2026' }));
  await store.collection('settings').putMany([{ ...settings, currentTermId: t.id }]);
  const painting = await store.collection('offerings').insert(offering({ termId: t.id, number: '101', title: 'Painting for Beginners', capacity: 2, feeCents: 8500, memberFeeCents: 7000 }));
  const history = await store.collection('offerings').insert(offering({
    termId: t.id, number: '102', title: 'Local History Walks', capacity: null, feeCents: 4000, memberFeeCents: null,
    category: 'History', kind: 'lecture', schedule: { kind: 'single', date: '2026-09-10', start: '14:00', end: '15:30' },
  }));
  const pat = await store.collection('people').insert(person({ firstName: 'Pat', lastName: 'Sample', email: 'pat@example.org', phone: '555-0101', memberStatus: 'non-member' }));
  return { store: store as MemoryStore, term: t, painting, history, pat };
}

export const baseInput = {
  firstName: 'Pat', lastName: 'Sample', email: 'pat@example.org', phone: '555-0101',
  acceptWaitlist: true,
};

/** Puts `n` people into an offering as enrolled (to fill seats). */
export async function fillSeats(store: DataStore, offeringId: string, n: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    const p = await store.collection('people').insert(person({ firstName: `Filler${i}`, lastName: 'Example', email: `filler${i}@example.org`, phone: `555-01${String(10 + i).padStart(2, '0')}` }));
    await store.collection('enrollments').insert({
      registrationId: null, personId: p.id, offeringId, priceCents: 8500, status: 'enrolled', waitlistPosition: null, custom: {},
    });
  }
}

export async function counts(store: DataStore): Promise<Record<string, number>> {
  const names: CollectionName[] = ['people', 'registrations', 'enrollments', 'payments'];
  const out: Record<string, number> = {};
  for (const n of names) out[n] = await store.collection(n).count();
  return out;
}

/**
 * A store that refuses the Nth insert (counting every collection), and can
 * also refuse removals (to simulate a failed undo). With `transactions` it
 * offers store.transaction, implemented by snapshot and restore.
 */
export class FlakyStore implements DataStore {
  readonly kind = 'memory' as const;
  readonly label = 'Flaky test store';
  readonly capabilities: StoreCapabilities;
  inserts = 0;
  removes = 0;
  failInsertAt: number | null = null;
  failRemoves = false;
  failUpdates = false;
  transaction?: <R>(work: (tx: DataStore) => Promise<R>) => Promise<R>;

  constructor(readonly inner: MemoryStore, opts: { transactions?: boolean } = {}) {
    this.capabilities = { ...inner.capabilities, transactions: !!opts.transactions };
    if (opts.transactions) {
      this.transaction = async <R,>(work: (tx: DataStore) => Promise<R>): Promise<R> => {
        const names: CollectionName[] = ['people', 'registrations', 'enrollments', 'payments', 'audit'];
        const snapshot = new Map<CollectionName, BaseRecord[]>();
        for (const n of names) snapshot.set(n, await inner.collection(n).list());
        try {
          return await work(this);
        } catch (err) {
          for (const n of names) {
            await inner.collection(n).clear();
            await inner.collection(n).putMany(snapshot.get(n) as never[]);
          }
          throw err;
        }
      };
    }
  }

  open() { return this.inner.open(); }
  close() { return this.inner.close(); }
  subscribe(name: CollectionName, l: () => void) { return this.inner.subscribe(name, l); }
  health() { return this.inner.health(); }

  collection<K extends CollectionName>(name: K): Collection<RecordTypes[K]> {
    const c = this.inner.collection(name);
    const self = this;
    return {
      name: c.name,
      get: id => c.get(id),
      list: q => c.list(q),
      count: q => c.count(q),
      async insert(r: NewRecord<RecordTypes[K]>) {
        self.inserts += 1;
        if (self.failInsertAt !== null && self.inserts === self.failInsertAt) {
          throw new StorageError('write-failed', `Insert ${self.inserts} refused`);
        }
        return c.insert(r);
      },
      async update(id, p, o) {
        if (self.failUpdates) throw new StorageError('write-failed', 'Update refused');
        return c.update(id, p, o);
      },
      async remove(id, o) {
        self.removes += 1;
        if (self.failRemoves) throw new StorageError('write-failed', 'Remove refused');
        return c.remove(id, o);
      },
      putMany: r => c.putMany(r),
      clear: () => c.clear(),
    };
  }
}
