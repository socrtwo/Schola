/**
 * Rendering the shell with a chosen sign-in provider (the shared
 * renderWithSchool helper always uses its TestAuth).
 */
import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { BootProvider } from '../../src/app/BootContext';
import type { BootInfo } from '../../src/app/bootstrap';
import type { AuthProvider } from '../../src/core/auth';
import { defaultSettings } from '../../src/core/defaults';
import { MemoryStore } from '../../src/core/memoryStore';
import { SchoolProvider } from '../../src/core/react';
import type { DataStore } from '../../src/core/store';
import { ToastProvider } from '../../src/ui';

export const SCHOOL_NAME = 'Example Lifelong Learning';

export async function seedSettings(store: DataStore, complete = true): Promise<void> {
  const s = defaultSettings();
  await store.collection('settings').putMany([{
    ...s, org: { name: SCHOOL_NAME }, setupMode: complete ? 'manual' : null, setupCompletedAt: complete ? s.createdAt : null,
  }]);
}

/** Shows the current address so tests can check redirects. */
export function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="location">{loc.pathname + loc.search}</output>;
}

export async function renderShell(ui: ReactElement, opts: {
  auth: (store: DataStore) => AuthProvider;
  store?: DataStore;
  route?: string;
  boot?: BootInfo;
  settings?: 'complete' | 'incomplete' | 'none';
}): Promise<RenderResult & { store: DataStore; auth: AuthProvider }> {
  const store = opts.store ?? new MemoryStore();
  await store.open();
  if ((opts.settings ?? 'complete') !== 'none') await seedSettings(store, opts.settings !== 'incomplete');
  const auth = opts.auth(store);
  const tree = (
    <SchoolProvider store={store} auth={auth} publicApi={null}>
      <ToastProvider>
        <MemoryRouter initialEntries={[opts.route ?? '/']}>
          {ui}
          <LocationProbe />
        </MemoryRouter>
      </ToastProvider>
    </SchoolProvider>
  );
  const result = render(opts.boot ? <BootProvider info={opts.boot}>{tree}</BootProvider> : tree);
  return { ...result, store, auth };
}
