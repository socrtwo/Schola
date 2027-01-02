import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import App from '../../src/app/App';
import { BootProvider } from '../../src/app/BootContext';
import { bootstrap } from '../../src/app/bootstrap';
import { SchoolProvider } from '../../src/core/react';
import { loadStorageConfig, saveStorageConfig } from '../../src/storage/registry';
import type { StorageConfig } from '../../src/core/store';
import { ToastProvider } from '../../src/ui';

afterEach(cleanup);

// In a file of its own: after a demonstration, this copy of Schola remembers nothing any more.
describe('the demonstration (…/?demo)', () => {
  it('shows a made-up school and never touches what the device is connected to', async () => {
    const mine: StorageConfig = { kind: 'supabase', chosenAt: '2026-12-01T00:00:00.000Z', supabase: { url: 'https://example-project.supabase.co', anonKey: 'public-anon-key-123' } };
    expect(saveStorageConfig(mine)).toBe(true);
    const r = await bootstrap({ demo: true });
    if (r.status !== 'ready') throw new Error(r.status);
    expect(r.store.kind).toBe('memory');
    expect(r.info.notice).toEqual({ kind: 'demo' });
    const [settings] = await r.store.collection('settings').list();
    expect(settings.org.shortName).toBe('Lakeside School');
    expect(JSON.stringify(settings)).not.toContain('Keese');
    expect(await r.store.collection('offerings').count()).toBeGreaterThan(20);
    expect(saveStorageConfig({ kind: 'memory', chosenAt: '2027-01-01T00:00:00.000Z' })).toBe(false);
    expect(loadStorageConfig()).toEqual(mine);

    render(
      <MemoryRouter>
        <BootProvider info={r.info}><SchoolProvider store={r.store} auth={r.auth} publicApi={r.publicApi}><ToastProvider><App /></ToastProvider></SchoolProvider></BootProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByRole('region', { name: 'Demonstration' })).toHaveTextContent('Nothing is kept or sent.');
    expect(screen.queryByText('Nothing you enter will be kept.')).toBeNull();
    expect(await screen.findByRole('heading', { name: 'Welcome to Lakeside School' })).toBeTruthy();
  });
});
