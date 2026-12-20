import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import App from '../../src/app/App';
import { BootProvider } from '../../src/app/BootContext';
import { bootstrap, type BootOptions, type BootResult } from '../../src/app/bootstrap';
import { Startup } from '../../src/app/Startup';
import { OpenAccessAuth } from '../../src/core/auth';
import { StorageError } from '../../src/core/errors';
import { MemoryStore } from '../../src/core/memoryStore';
import { SchoolProvider } from '../../src/core/react';
import type { StorageConfig, StorageKind } from '../../src/core/store';
import type { ConnectorModule } from '../../src/storage/registry';
import { loadConnector } from '../../src/storage/registry';
import { ToastProvider } from '../../src/ui';

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
afterEach(cleanup);

const SUPABASE: StorageConfig = {
  kind: 'supabase', chosenAt: '2026-12-01T00:00:00.000Z',
  supabase: { url: 'https://example-project.supabase.co', anonKey: 'public-anon-key-123' },
};

class FailingStore extends MemoryStore {
  async open(): Promise<void> { throw new TypeError('Failed to fetch'); }
}

function fakeConnector(kind: StorageKind, over: Partial<ConnectorModule> = {}): ConnectorModule {
  return {
    kind, title: kind === 'browser' ? 'This browser on this device' : 'Supabase (online)', available: () => true,
    createStore: () => new MemoryStore(), createAuth: () => new OpenAccessAuth(), createPublicApi: () => null, ...over,
  };
}

function loaderWith(map: Partial<Record<StorageKind, ConnectorModule>>) {
  return async (kind: StorageKind) => map[kind] ?? loadConnector(kind);
}

describe('bootstrap', () => {
  it('without IndexedDB (private browsing) falls back to memory and says nothing will be kept', async () => {
    const r = await bootstrap({ loadConfig: () => null });
    expect(typeof indexedDB).toBe('undefined');
    expect(r.status).toBe('ready');
    if (r.status !== 'ready') return;
    expect(r.store.kind).toBe('memory');
    expect(r.info.activeKind).toBe('memory');
    expect(r.info.config.kind).toBe('browser');
    expect(r.info.notice).toEqual({ kind: 'not-kept', reason: 'no-indexeddb' });
  });

  it('falls back to memory when browser storage is not available in this build', async () => {
    const r = await bootstrap({ loadConfig: () => null, hasIndexedDB: () => true,
      loadConnector: loaderWith({ browser: fakeConnector('browser', { available: () => false }) }) });
    expect(r.status === 'ready' && r.info.notice).toEqual({ kind: 'not-kept', reason: 'browser-unavailable' });
  });

  it('falls back to memory when the browser refuses to open storage', async () => {
    const r = await bootstrap({ loadConfig: () => null, hasIndexedDB: () => true,
      loadConnector: loaderWith({ browser: fakeConnector('browser', { createStore: () => new FailingStore() }) }) });
    expect(r.status).toBe('ready');
    if (r.status !== 'ready') return;
    expect(r.store.kind).toBe('memory');
    expect(r.info.notice).toMatchObject({ kind: 'not-kept', reason: 'browser-failed' });
  });

  it('treats storage the browser blocks (private window) like missing IndexedDB', async () => {
    class BlockedStore extends MemoryStore {
      async open(): Promise<void> { throw new StorageError('unavailable', 'IndexedDB is blocked.'); }
    }
    const r = await bootstrap({ loadConfig: () => null, hasIndexedDB: () => true,
      loadConnector: loaderWith({ browser: fakeConnector('browser', { createStore: () => new BlockedStore() }) }) });
    expect(r.status === 'ready' && r.info.notice).toMatchObject({ kind: 'not-kept', reason: 'no-indexeddb' });
  });

  it('opens a working browser connector with its own sign-in provider and no warning', async () => {
    const auth = new OpenAccessAuth();
    const r = await bootstrap({ loadConfig: () => null, hasIndexedDB: () => true,
      loadConnector: loaderWith({ browser: fakeConnector('browser', { createAuth: () => auth }) }) });
    expect(r.status === 'ready' && r.auth).toBe(auth);
    expect(r.status === 'ready' && r.info.notice).toBeNull();
    expect(r.status === 'ready' && r.info.activeKind).toBe('browser');
  });

  it('explains a Supabase project that cannot be reached, without exposing the key', async () => {
    const r = await bootstrap({ loadConfig: () => SUPABASE,
      loadConnector: loaderWith({ supabase: fakeConnector('supabase', { createStore: () => new FailingStore() }) }) });
    expect(r.status).toBe('failed');
    if (r.status !== 'failed') return;
    expect(r.message).toMatch(/internet/);
    expect(r.message).toMatch(/paused/);
    expect(r.details).toContain('https://example-project.supabase.co');
    expect(r.details).not.toContain('public-anon-key-123');
  });

  it('gives up on an online store that never answers', async () => {
    const hanging = new MemoryStore();
    hanging.open = () => new Promise<void>(() => {});
    const r = await bootstrap({ loadConfig: () => SUPABASE, openTimeoutMs: 20,
      loadConnector: loaderWith({ supabase: fakeConnector('supabase', { createStore: () => hanging }) }) });
    expect(r.status === 'failed' && r.details).toMatch(/did not answer/);
  });

  it('treats the placeholder Supabase connector as not available (clear failure, not a fake success)', async () => {
    const r = await bootstrap({ loadConfig: () => SUPABASE });
    expect(r.status).toBe('failed');
  });

  it('can run on this device\'s browser storage for now, marked as a fallback', async () => {
    const r = await bootstrap({
      override: { kind: 'browser', chosenAt: '2026-12-20T00:00:00.000Z' },
      fallbackFrom: { kind: 'supabase', title: 'Supabase (online)' },
      hasIndexedDB: () => true,
      loadConnector: loaderWith({ browser: fakeConnector('browser') }),
    });
    expect(r.status === 'ready' && r.info.notice).toEqual({ kind: 'fallback-browser', from: 'supabase', fromTitle: 'Supabase (online)' });
  });
});

function renderStartup(boot: (opts?: BootOptions) => Promise<BootResult>) {
  return render(
    <Startup boot={boot}>
      {b => (
        <BootProvider info={b.info}>
          <SchoolProvider store={b.store} auth={b.auth} publicApi={b.publicApi}>
            <ToastProvider>
              <MemoryRouter initialEntries={['/admin/users']}>
                <App />
              </MemoryRouter>
            </ToastProvider>
          </SchoolProvider>
        </BootProvider>
      )}
    </Startup>,
  );
}

describe('start-up screens', () => {
  it('shows "Nothing you enter will be kept" when running in memory because IndexedDB is missing', async () => {
    renderStartup(() => bootstrap({ loadConfig: () => null }));
    expect(await screen.findByText('Nothing you enter will be kept.', {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByText(/private or incognito window/)).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Users and roles' }, { timeout: 5000 })).toBeTruthy();
  });

  it('offers Retry and browser storage when Supabase fails, and never changes the saved choice', async () => {
    localStorage.setItem('schola:storage-config', JSON.stringify(SUPABASE));
    const saved = localStorage.getItem('schola:storage-config');
    const calls: (BootOptions | undefined)[] = [];
    const boot = vi.fn(async (opts?: BootOptions) => {
      calls.push(opts);
      return bootstrap({
        ...opts,
        hasIndexedDB: () => true,
        loadConnector: loaderWith({
          supabase: fakeConnector('supabase', { createStore: () => new FailingStore() }),
          browser: fakeConnector('browser'),
        }),
      });
    });
    renderStartup(boot);
    expect(await screen.findByRole('heading', { name: /can't open your school's data/ })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/paused/);

    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    expect(await screen.findByRole('heading', { name: /can't open your school's data/ })).toBeTruthy();
    expect(boot).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: /Use this device's browser storage instead/ }));
    expect(await screen.findByText(/because Supabase \(online\) could not be reached/, {}, { timeout: 5000 })).toBeTruthy();
    expect(calls[2]?.override?.kind).toBe('browser');
    expect(localStorage.getItem('schola:storage-config')).toBe(saved);
  });
});
