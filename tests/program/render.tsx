/**
 * Like tests/helpers/renderWithSchool, but the signed-in user can be given in
 * full (the presenter role needs a presenterId).
 */
import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import type { SignedInUser } from '../../src/core/auth';
import { defaultSettings } from '../../src/core/defaults';
import { MemoryStore } from '../../src/core/memoryStore';
import { SchoolProvider } from '../../src/core/react';
import type { Role } from '../../src/core/roles';
import type { DataStore } from '../../src/core/store';
import { ToastProvider } from '../../src/ui';
import { TestAuth } from '../helpers/renderWithSchool';

export async function renderAs<T>(
  ui: ReactElement,
  opts: {
    roles?: Role[];
    /** Called after seeding, to pick e.g. a presenterId from the seeded records. */
    user?: (seeded: T) => Partial<SignedInUser>;
    seed?: (store: DataStore) => Promise<T>;
    withSettings?: boolean;
    route?: string;
  } = {},
): Promise<RenderResult & { store: DataStore; seeded: T }> {
  const store = new MemoryStore();
  await store.open();
  if (opts.withSettings !== false) {
    const s = defaultSettings();
    await store.collection('settings').putMany([{
      ...s, org: { name: 'Example Lifelong Learning' }, setupMode: 'manual', setupCompletedAt: s.createdAt,
    }]);
  }
  const seeded = (opts.seed ? await opts.seed(store) : undefined) as T;
  const user: SignedInUser = {
    userId: 'test-user', email: 'staff@example.org', displayName: 'Test User', roles: opts.roles ?? ['admin'], presenterId: null,
    ...(opts.user ? opts.user(seeded) : {}),
  };
  const auth = new TestAuth(user);
  const result = render(
    <SchoolProvider store={store} auth={auth}>
      <ToastProvider>
        <MemoryRouter initialEntries={[opts.route ?? '/']}>{ui}</MemoryRouter>
      </ToastProvider>
    </SchoolProvider>,
  );
  return { ...result, store, seeded };
}
