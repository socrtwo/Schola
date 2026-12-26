import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StorageConfig } from '../../src/core/store';

const env = vi.hoisted(() => ({ saved: [] as StorageConfig[], reloads: 0, available: true, keep: true }));

vi.mock('../../src/pages/setup/appEnv', () => ({
  reloadApp: () => { env.reloads++; },
  today: () => '2026-12-20',
  now: () => '2026-12-20T17:00:00.000Z',
}));

vi.mock('../../src/storage/registry', () => ({
  loadStorageConfig: () => null,
  saveStorageConfig: (c: StorageConfig) => { if (env.keep) env.saved.push(c); return env.keep; },
  loadConnector: async (kind: string) => ({
    kind,
    title: kind,
    available: () => env.available,
    testConnection: async (c: StorageConfig) => (c.supabase?.url === 'https://abcdefgh.supabase.co'
      ? { ok: true, message: 'Connected to the Supabase project.' }
      : { ok: false, message: 'No Supabase project answers at that address.' }),
  }),
}));

import { MemoryStore } from '../../src/core/memoryStore';
import SetupWizard from '../../src/pages/setup/SetupWizard';
import { offering } from '../helpers/factories';
import { renderWithSchool } from '../helpers/renderWithSchool';

const KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.example-anon-key';

function App() {
  return (
    <Routes>
      <Route path="/setup" element={<SetupWizard />} />
      <Route path="/admin/dashboard" element={<h1>Dashboard page</h1>} />
    </Routes>
  );
}

beforeEach(() => {
  sessionStorage.clear();
  env.saved.length = 0;
  env.reloads = 0;
  env.available = true;
  env.keep = true;
});
afterEach(cleanup);

async function toStorageStep() {
  await userEvent.click(await screen.findByRole('button', { name: /Guide me step by step/ }));
  await screen.findByRole('heading', { level: 2, name: "Where to keep the school's records" });
}

describe('setup wizard: choosing where to keep the records', () => {
  it('tests a Supabase connection, saves the choice and restarts into it; the wizard carries on there', async () => {
    const store = new MemoryStore();
    const first = await renderWithSchool(<App />, { route: '/setup', withSettings: false, store });
    const user = userEvent.setup();
    await toStorageStep();
    for (const label of ['Google Sheets', 'MySQL or MariaDB', 'PostgreSQL', 'Microsoft Access', 'A Schola database file']) {
      expect((screen.getByLabelText(label) as HTMLInputElement).disabled).toBe(true);
    }
    await user.click(screen.getByLabelText(/^Supabase/));
    expect(screen.getByRole('link', { name: /how to set up Supabase/ }).getAttribute('href'))
      .toBe('https://github.com/socrtwo/Schola/blob/main/docs/SUPABASE-SETUP.md');

    const shown: Element[] = [];
    Element.prototype.scrollIntoView = function scrollIntoView(this: Element) { shown.push(this); };
    await user.click(screen.getByRole('button', { name: /^Next/ }));
    expect(screen.getAllByText(/Enter the Project URL/).length).toBeGreaterThan(0);
    // On a phone the reason is above what is visible, so it is brought into view.
    expect(shown.map(el => el.textContent).join()).toMatch(/Enter the Project URL/);
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    expect(env.saved).toEqual([]);

    await user.type(screen.getByLabelText('Project URL'), 'https://wrong.example.org');
    await user.type(screen.getByLabelText('Anon public key'), KEY);
    await user.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByText('No Supabase project answers at that address.')).toBeTruthy();
    await user.clear(screen.getByLabelText('Project URL'));
    await user.type(screen.getByLabelText('Project URL'), 'https://abcdefgh.supabase.co');
    await user.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByText('Connected to the Supabase project.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /^Next/ }));
    expect(env.saved).toEqual([{ kind: 'supabase', chosenAt: '2026-12-20T17:00:00.000Z', supabase: { url: 'https://abcdefgh.supabase.co', anonKey: KEY } }]);
    expect(env.reloads).toBe(1);
    const kept = JSON.parse(sessionStorage.getItem('schola:setup-wizard')!);
    expect([kept.step, kept.storage.switchedTo]).toEqual(['profile', 'supabase']);
    first.unmount();

    // After the restart the app opens with the new mode (here a stand-in store) and the wizard resumes.
    const online = new MemoryStore();
    Object.defineProperty(online, 'kind', { value: 'supabase' });
    Object.defineProperty(online, 'label', { value: 'Supabase (online)' });
    await renderWithSchool(<App />, { route: '/setup', withSettings: false, store: online });
    await screen.findByRole('heading', { level: 2, name: 'Your school' });
    await user.type(screen.getByLabelText('Name of your school or program'), 'Example Learning');
    for (let i = 0; i < 7; i++) await user.click(screen.getByRole('button', { name: /^Next/ }));
    await screen.findByRole('heading', { level: 2, name: 'Check your answers and finish' });
    await user.click(screen.getByRole('button', { name: 'Finish setup' }));
    await screen.findByRole('heading', { name: 'Dashboard page' });
    const audit = await online.collection('audit').list();
    expect(audit.some(a => a.action === 'switch-storage' && /Supabase \(online\)/.test(a.summary))).toBe(true);
    expect(await store.collection('settings').count()).toBe(0);
  });

  it('says so when the device does not keep the choice, and stays', async () => {
    env.keep = false;
    await renderWithSchool(<App />, { route: '/setup', withSettings: false });
    const user = userEvent.setup();
    await toStorageStep();
    await user.click(screen.getByLabelText("This device's browser"));
    await user.click(screen.getByRole('button', { name: /^Next/ }));
    expect((await screen.findAllByText(/This device did not keep your choice/)).length).toBeGreaterThan(0);
    expect(env.reloads).toBe(0);
    expect(screen.getByRole('heading', { level: 2, name: "Where to keep the school's records" })).toBeTruthy();
  });

  it('refuses a mode this version cannot run', async () => {
    env.available = false;
    await renderWithSchool(<App />, { route: '/setup', withSettings: false });
    const user = userEvent.setup();
    await toStorageStep();
    await user.click(screen.getByLabelText("This device's browser"));
    await user.click(screen.getByRole('button', { name: /^Next/ }));
    expect((await screen.findAllByText(/cannot be used in this version of Schola on this device yet/)).length).toBeGreaterThan(0);
    expect(env.saved).toEqual([]);
  });

  it('does not offer to switch when the school already has records', async () => {
    await renderWithSchool(<App />, {
      route: '/setup', withSettings: false,
      seed: async s => { await s.collection('offerings').insert(offering()); },
    });
    await toStorageStep();
    expect(await screen.findByText(/already has records or settings/)).toBeTruthy();
    expect((screen.getByLabelText("This device's browser") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText(/^Supabase/) as HTMLInputElement).disabled).toBe(true);
  });
});
