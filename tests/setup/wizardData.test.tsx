/**
 * The "What to start with" step and finishing with demonstration data, a
 * backup file or Schola 1.x data. The storage modules are stand-ins here
 * (their real versions are built and tested by the storage agents); these
 * tests check what the wizard does around them.
 */
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataStore } from '../../src/core/store';

const env = vi.hoisted(() => ({ demoFails: false }));

vi.mock('../../src/pages/setup/appEnv', () => ({
  reloadApp: () => {},
  today: () => '2026-12-20',
  now: () => '2026-12-20T17:00:00.000Z',
}));

vi.mock('../../src/storage/demo', async () => {
  const { offering } = await import('../helpers/factories');
  return {
    buildDemoData: () => ({ terms: [{ id: 'demo-term' }] }),
    loadDemoData: async (store: DataStore) => {
      if (env.demoFails) throw new Error('The demonstration data could not be written.');
      await store.collection('terms').putMany([{
        id: 'demo-term', createdAt: '', updatedAt: '', version: 1, name: 'Demo Year 2026', code: 'D26', sequence: 1,
        startDate: '2026-09-14', endDate: '2027-05-07', registrationOpens: null, registrationCloses: null, status: 'open',
      }]);
      // The demonstration brings its own settings, overwriting the wizard's.
      const s = (await store.collection('settings').get('settings'))!;
      await store.collection('settings').putMany([{ ...s, org: { name: 'Demonstration School' }, currentTermId: null }]);
      await store.collection('offerings').insert(offering({ termId: 'demo-term' }));
    },
  };
});

vi.mock('../../src/storage/backup', async () => {
  const { ValidationError } = await import('../../src/core/errors');
  const { defaultSettings } = await import('../../src/core/defaults');
  const file = {
    format: 'schola-backup', formatVersion: 2, createdAt: '2026-11-02T10:00:00.000Z', appVersion: '2.0.0',
    source: { kind: 'browser', label: 'This browser on another computer' },
    collections: {}, counts: { settings: 1, terms: 1, offerings: 4, people: 12 }, checksum: 'abc',
  };
  return {
    backupFileName: () => 'schola-backup.json',
    parseBackup: (text: string) => {
      if (!text.includes('schola-backup')) throw new ValidationError('This file is not a Schola backup.');
      return file;
    },
    restoreBackup: async (store: DataStore) => {
      const s = defaultSettings('2026-11-01T00:00:00.000Z');
      await store.collection('settings').putMany([{ ...s, org: { name: 'Restored School' } }]);
      await store.collection('terms').putMany([{
        id: 'restored-term', createdAt: '', updatedAt: '', version: 1, name: 'Restored Fall', code: 'RF', sequence: 1,
        startDate: null, endDate: null, registrationOpens: null, registrationCloses: null, status: 'open',
      }]);
      return { counts: { settings: 1, terms: 1 }, checksum: 'abc', attachments: 0 };
    },
  };
});

vi.mock('../../src/storage/legacyV1', () => ({
  hasLegacyV1Data: () => true,
  importLegacyV1: async () => ({
    people: 3, registrations: 2, enrollments: 2, payments: 1, attendance: 0, batches: 0,
    warnings: ['One payment had no date; it was given the registration date.'],
  }),
}));

import { SETTINGS_ID } from '../../src/core/model';
import SetupWizard from '../../src/pages/setup/SetupWizard';
import { renderWithSchool } from '../helpers/renderWithSchool';

function App() {
  return (
    <Routes>
      <Route path="/setup" element={<SetupWizard />} />
      <Route path="/admin/dashboard" element={<h1>Dashboard page</h1>} />
    </Routes>
  );
}

const next = () => userEvent.click(screen.getByRole('button', { name: /^Next/ }));

async function toDataStep() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /Guide me step by step/ }));
  await screen.findByRole('heading', { level: 2, name: "Where to keep the school's records" });
  await next();
  await user.type(await screen.findByLabelText('Name of your school or program'), 'Example Learning');
  for (let i = 0; i < 6; i++) await next();
  await screen.findByRole('heading', { level: 2, name: 'What to start with' });
  return user;
}

beforeEach(() => {
  sessionStorage.clear();
  env.demoFails = false;
});
afterEach(cleanup);

describe('setup wizard: what to start with', () => {
  it('demonstration data brings its own terms; the wizard keeps its own answers and a current term that exists', async () => {
    const { store } = await renderWithSchool(<App />, { route: '/setup', withSettings: false });
    const user = await toDataStep();
    await user.click(screen.getByLabelText('Load the demonstration school'));
    await next();
    await user.click(await screen.findByRole('button', { name: 'Finish setup' }));
    await screen.findByRole('heading', { name: 'Dashboard page' });

    const s = (await store.collection('settings').get(SETTINGS_ID))!;
    expect([s.org.name, s.setupMode, s.currentTermId]).toEqual(['Example Learning', 'wizard', 'demo-term']);
    expect((await store.collection('terms').list()).map(t => t.name)).toEqual(['Demo Year 2026']);
    expect(await store.collection('series').count()).toBe(0);
    expect((await store.collection('audit').list()).some(a => a.summary === 'Loaded the demonstration data during setup')).toBe(true);
  });

  it('if the demonstration data fails, says that setup was saved and what was not', async () => {
    env.demoFails = true;
    const { store } = await renderWithSchool(<App />, { route: '/setup', withSettings: false });
    const user = await toDataStep();
    await user.click(screen.getByLabelText('Load the demonstration school'));
    await next();
    await user.click(await screen.findByRole('button', { name: 'Finish setup' }));
    expect(await screen.findByText('Setup is saved, with one problem')).toBeTruthy();
    expect(screen.getByText(/the demonstration data was not loaded: The demonstration data could not be written/)).toBeTruthy();
    expect((await store.collection('settings').get(SETTINGS_ID))!.setupMode).toBe('wizard');
    await user.click(screen.getByRole('button', { name: 'Go to the dashboard' }));
    await screen.findByRole('heading', { name: 'Dashboard page' });
  });

  it('restores a backup file: the backup replaces everything and setup is marked finished', async () => {
    const { store } = await renderWithSchool(<App />, { route: '/setup', withSettings: false });
    const user = await toDataStep();
    await user.click(screen.getByLabelText('Restore a backup file'));
    await next();
    expect((await screen.findAllByText('Choose the backup file first.')).length).toBeGreaterThan(0);

    const input = screen.getByLabelText('Backup file to restore') as HTMLInputElement;
    await user.upload(input, new File(['{"format":"nope"}'], 'notes.json', { type: 'application/json' }));
    expect(await screen.findByText('This file is not a Schola backup.')).toBeTruthy();
    await user.upload(input, new File(['{"format":"schola-backup"}'], 'schola-backup-2026-11-02.json', { type: 'application/json' }));
    expect(await screen.findByText('schola-backup-2026-11-02.json')).toBeTruthy();
    expect(screen.getByText(/It holds 4 offerings, 12 people/)).toBeTruthy();
    expect(screen.getByText('Restoring replaces everything')).toBeTruthy();
    await next();
    await user.click(await screen.findByRole('button', { name: 'Finish setup' }));
    await screen.findByRole('heading', { name: 'Dashboard page' });

    const s = (await store.collection('settings').get(SETTINGS_ID))!;
    expect([s.org.name, s.setupMode, s.setupCompletedAt]).toEqual(['Restored School', 'wizard', '2026-12-20T17:00:00.000Z']);
    expect((await store.collection('terms').list()).map(t => t.name)).toEqual(['Restored Fall']);
    expect((await store.collection('audit').list()).some(a => a.action === 'restore')).toBe(true);
  });

  it('brings over Schola 1.x data after saving the setup', async () => {
    const { store } = await renderWithSchool(<App />, { route: '/setup', withSettings: false });
    const user = await toDataStep();
    await user.click(screen.getByLabelText('Bring over the records from Schola 1.x'));
    await next();
    await user.click(await screen.findByRole('button', { name: 'Finish setup' }));
    await screen.findByRole('heading', { name: 'Dashboard page' });
    expect((await store.collection('settings').get(SETTINGS_ID))!.org.name).toBe('Example Learning');
    expect(await store.collection('terms').count()).toBe(2);
    const audit = await store.collection('audit').list();
    expect(audit.some(a => a.action === 'import' && /3 people, 2 registrations, 1 payments/.test(a.summary))).toBe(true);
  });
});
