/**
 * Render a page inside everything it needs: an in-memory store (optionally
 * seeded), a signed-in user with the given roles, toasts and a router.
 *
 *   const { store } = await renderWithSchool(<People />, { roles: ['registrar'], seed: async s => {...} });
 */
import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import type { AuthProvider, SignedInUser } from '../../src/core/auth';
import type { PublicRegistrationApi } from '../../src/core/publicRegistration';
import { defaultSettings } from '../../src/core/defaults';
import { MemoryStore } from '../../src/core/memoryStore';
import { SchoolProvider } from '../../src/core/react';
import type { MailService } from '../../src/core/mail/types';
import type { Role } from '../../src/core/roles';
import type { DataStore } from '../../src/core/store';
import { ToastProvider } from '../../src/ui';

export class TestAuth implements AuthProvider {
  readonly enforced = false;
  readonly methods = ['password'] as const;
  private listeners = new Set<(u: SignedInUser | null) => void>();
  constructor(private user: SignedInUser | null) {}
  current() { return this.user; }
  onChange(l: (u: SignedInUser | null) => void) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  async signIn(email: string): Promise<SignedInUser> {
    this.user = { userId: 'test-user', email, displayName: 'Test User', roles: ['admin'], presenterId: null };
    this.listeners.forEach(l => l(this.user));
    return this.user;
  }
  async signOut() { this.user = null; this.listeners.forEach(l => l(null)); }
}

export interface RenderOptions {
  roles?: Role[] | null;
  /** For the presenter role: the presenter record linked to the signed-in user. */
  presenterId?: string | null;
  route?: string;
  store?: DataStore;
  /** Write settings (defaults with setup completed) before rendering. Default true. */
  withSettings?: boolean;
  seed?: (store: DataStore) => Promise<void>;
  /** For public pages: the API they call (e.g. createLocalPublicApi(store) or a fake). */
  publicApi?: (store: DataStore) => PublicRegistrationApi | null;
  /** A server that sends the school's emails (memoryMail.ts). */
  mail?: (store: DataStore) => MailService;
}

export async function renderWithSchool(ui: ReactElement, opts: RenderOptions = {}): Promise<RenderResult & { store: DataStore; auth: TestAuth }> {
  const store = opts.store ?? new MemoryStore();
  await store.open();
  if (opts.withSettings !== false) {
    const s = defaultSettings();
    await store.collection('settings').putMany([{
      ...s, org: { name: 'Example Lifelong Learning', checksPayableTo: 'Example Lifelong Learning' },
      setupMode: 'manual', setupCompletedAt: s.createdAt,
    }]);
  }
  if (opts.seed) await opts.seed(store);
  const roles = opts.roles === undefined ? ['admin' as Role] : opts.roles;
  const auth = new TestAuth(roles === null ? null : {
    userId: 'test-user', email: 'staff@example.org', displayName: 'Test User', roles, presenterId: opts.presenterId ?? null,
  });
  const result = render(
    <SchoolProvider store={store} auth={auth} publicApi={opts.publicApi ? opts.publicApi(store) : null} mail={opts.mail?.(store) ?? null}>
      <ToastProvider>
        <MemoryRouter initialEntries={[opts.route ?? '/']}>{ui}</MemoryRouter>
      </ToastProvider>
    </SchoolProvider>,
  );
  return { ...result, store, auth };
}
