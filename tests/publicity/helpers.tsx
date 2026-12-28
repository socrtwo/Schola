/**
 * Helpers for the publicity screens' tests (rosters, posters, weekly email,
 * reports). Everything is fictional: example.org addresses, 555-01xx phones.
 */
import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { defaultSettings } from '../../src/core/defaults';
import { MemoryStore } from '../../src/core/memoryStore';
import type {
  CollectionName, Enrollment, ID, NewRecord, Payment, Registration, Settings,
} from '../../src/core/model';
import { SchoolProvider } from '../../src/core/react';
import type { Role } from '../../src/core/roles';
import type { Collection, DataStore } from '../../src/core/store';
import { ToastProvider } from '../../src/ui';
import { TestAuth } from '../helpers/renderWithSchool';

export interface PageOptions {
  roles?: Role[];
  presenterId?: ID | null;
  store?: MemoryStore;
  settings?: Partial<Settings>;
  seed?: (store: DataStore) => Promise<void>;
  /** The address, e.g. '/admin/reports?tab=money'. */
  route?: string;
}

/** Renders a page with an in-memory store, settings for a set-up school and a signed-in user. */
export async function renderPage(ui: ReactElement, opts: PageOptions = {}): Promise<RenderResult & { store: MemoryStore }> {
  const store = opts.store ?? new MemoryStore();
  await store.open();
  const s = defaultSettings();
  await store.collection('settings').putMany([{
    ...s,
    org: { name: 'Example Lifelong Learning', phone: '5555550100', email: 'office@example.org' },
    setupMode: 'manual', setupCompletedAt: s.createdAt,
    ...opts.settings,
  }]);
  if (opts.seed) await opts.seed(store);
  const auth = new TestAuth({
    userId: 'test-user', email: 'staff@example.org', displayName: 'Test User',
    roles: opts.roles ?? ['admin'], presenterId: opts.presenterId ?? null,
  });
  const result = render(
    <SchoolProvider store={store} auth={auth}>
      <ToastProvider>
        <MemoryRouter initialEntries={[opts.route ?? '/']}>{ui}</MemoryRouter>
      </ToastProvider>
    </SchoolProvider>,
  );
  return { ...result, store };
}

/** A memory store whose chosen collections refuse writes (the device's storage is full, say). */
export class FailingStore extends MemoryStore {
  constructor(private readonly failing: CollectionName[], private readonly message = 'The disk is full.') { super(); }
  failNow = false;
  collection<K extends CollectionName>(name: K): Collection<import('../../src/core/model').RecordTypes[K]> {
    const inner = super.collection(name);
    if (!this.failing.includes(name)) return inner;
    const fail = () => Promise.reject(new Error(this.message));
    return new Proxy(inner, {
      get: (target, prop, receiver) => {
        if (this.failNow && (prop === 'insert' || prop === 'update' || prop === 'remove')) return fail;
        const v = Reflect.get(target, prop, receiver);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
  }
}

export function enrollment(personId: ID, offeringId: ID, over: Partial<NewRecord<Enrollment>> = {}): NewRecord<Enrollment> {
  return { registrationId: null, personId, offeringId, priceCents: 8500, status: 'enrolled', waitlistPosition: null, custom: {}, ...over };
}

export function registration(personId: ID, over: Partial<NewRecord<Registration>> = {}): NewRecord<Registration> {
  return {
    personId, termId: null, source: 'online', status: 'confirmed', confirmationCode: 'ABC-DEF',
    submittedAt: '2026-08-15T12:00:00.000Z', enteredByUserId: null, totalCents: 8500,
    confirmation: { emailedAt: null, textedAt: null, mailedAt: null, printedAt: null }, custom: {}, ...over,
  };
}

export function payment(over: Partial<NewRecord<Payment>> = {}): NewRecord<Payment> {
  return {
    personId: null, registrationId: null, offeringId: null, termId: null, kind: 'registration', method: 'check',
    amountCents: 8500, receivedOn: '2026-08-20', batchId: null, recordedByUserId: null, ...over,
  };
}

/** Stubs what jsdom lacks for downloads; returns the CSV texts that were "downloaded". */
export function captureDownloads(): { files: { name: string; text: () => Promise<string> }[]; restore: () => void } {
  const files: { name: string; text: () => Promise<string> }[] = [];
  const blobs = new Map<string, Blob>();
  let n = 0;
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  URL.createObjectURL = (b: Blob | MediaSource) => { const url = `blob:test/${++n}`; blobs.set(url, b as Blob); return url; };
  URL.revokeObjectURL = () => {};
  const origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) {
    const blob = blobs.get(this.href);
    if (blob) files.push({ name: this.download, text: () => blob.text() });
  };
  return {
    files,
    restore: () => {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
      HTMLAnchorElement.prototype.click = origClick;
    },
  };
}
