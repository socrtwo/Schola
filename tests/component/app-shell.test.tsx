import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import App from '../../src/App';
import { backupStatus } from '../../src/components/Navigation';
import { SCHEMA_VERSION } from '../../src/domain/types';
import { buildBackup } from '../../src/store/backup';
import { getDb, getStatus, initialize, mutate, storageKey } from '../../src/store/db';
import { buildDemoDb } from '../../src/store/demo';
import { setStorageForTests } from '../../src/store/kv';
import { updateSettings } from '../../src/store/misc';
import { FlakyStorage } from '../helpers/storage';

function renderApp(route = '/') {
  const user = userEvent.setup();
  const result = render(<MemoryRouter initialEntries={[route]}><App /></MemoryRouter>);
  return { ...result, user };
}

describe('first run', () => {
  it('creates nothing until the person chooses, then starts empty on request', async () => {
    const { user } = renderApp();
    expect(screen.getByRole('heading', { level: 1, name: 'Welcome to Schola' })).toBeInTheDocument();
    expect(getStatus()).toBe('uninitialized');
    expect(localStorage.length).toBe(0);

    await user.click(screen.getByRole('button', { name: 'Start empty' }));

    expect(getStatus()).toBe('ready');
    expect(getDb().meta.dataset).toBe('own');
    expect(getDb().students).toHaveLength(0);
    expect(getDb().payments).toHaveLength(0);
    expect(await screen.findByRole('navigation', { name: 'Main menu' })).toBeInTheDocument();
    expect(screen.queryByText(/Demonstration data\./)).not.toBeInTheDocument();
  });

  it('loads the demonstration data only when asked, and labels it on every page', async () => {
    const { user } = renderApp();
    await user.click(screen.getByRole('button', { name: 'Load the demonstration' }));

    expect(getDb().meta.dataset).toBe('demo');
    expect(getDb().students.every(s => s.demo)).toBe(true);
    expect(await screen.findByText(/Demonstration data\./)).toBeInTheDocument();
  });

  it('restores a backup file from the first-run page after showing what it holds', async () => {
    const backup = buildBackup(buildDemoDb('1.4.0', 1_700_000_000_000), [], '1.4.0', 1_700_000_000_000);
    const file = new File([JSON.stringify(backup)], 'schola-backup-2025-01-01-0900.json', { type: 'application/json' });
    const { user } = renderApp();

    await user.upload(screen.getByLabelText('Backup file to restore'), file);
    const summary = await screen.findByRole('group', { name: 'Backup summary' });
    expect(within(summary).getByText('$2,280.00')).toBeInTheDocument();
    expect(getStatus()).toBe('uninitialized');

    await user.click(within(summary).getByRole('button', { name: 'Restore this backup' }));
    await waitFor(() => expect(getStatus()).toBe('ready'));
    expect(getDb().payments.length).toBe(backup.data.payments.length);
  });

  it('refuses a file that is not a backup and stays on the first-run page', async () => {
    const { user } = renderApp();
    await user.upload(screen.getByLabelText('Backup file to restore'),
      new File(['not json at all'], 'notes.json', { type: 'application/json' }));
    expect(await screen.findByText(/is not a Schola backup/i)).toBeInTheDocument();
    expect(getStatus()).toBe('uninitialized');
  });

  it('tells a member of the public that registration is not set up, without creating data', () => {
    renderApp('/register');
    expect(screen.getByRole('heading', { level: 1, name: /registration is not set up on this device/i })).toBeInTheDocument();
    expect(getStatus()).toBe('uninitialized');
    expect(localStorage.length).toBe(0);
  });
});

describe('devices that cannot be used safely', () => {
  it('stops with an explanation when the device will not store data', () => {
    const storage = new FlakyStorage();
    storage.quotaChars = 0;
    setStorageForTests(storage);
    renderApp();
    expect(screen.getByRole('heading', { level: 1, name: /cannot save on this device/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start empty' })).not.toBeInTheDocument();
  });

  it('recovers when storage becomes available and the person presses Try again', async () => {
    const storage = new FlakyStorage();
    storage.quotaChars = 0;
    setStorageForTests(storage);
    const { user } = renderApp();
    storage.quotaChars = Infinity;
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Welcome to Schola' })).toBeInTheDocument();
  });

  it('will not open or overwrite records written by a newer version', () => {
    initialize('own');
    const metaKey = storageKey('meta');
    const meta = JSON.parse(localStorage.getItem(metaKey) as string);
    localStorage.setItem(metaKey, JSON.stringify({ ...meta, schemaVersion: SCHEMA_VERSION + 1 }));
    const before = localStorage.getItem(metaKey);
    // Re-read storage as a fresh start of the application would.
    window.dispatchEvent(new StorageEvent('storage', { key: metaKey }));

    renderApp();
    expect(screen.getByRole('heading', { level: 1, name: 'Please update Schola' })).toBeInTheDocument();
    expect(localStorage.getItem(metaKey)).toBe(before);
  });
});

describe('application frame', () => {
  it('names each page in the browser tab and offers a way past the menu', async () => {
    initialize('own');
    const { user } = renderApp('/settings');
    expect(document.title).toBe('Settings – Schola');
    expect(screen.getByRole('button', { name: 'Skip to main content' })).toBeInTheDocument();

    await user.click(within(screen.getByRole('navigation', { name: 'Main menu' })).getByRole('link', { name: 'Data & Backup' }));
    await waitFor(() => expect(document.title).toBe('Data and backup – Schola'));
    expect(screen.getByRole('heading', { level: 1, name: 'Data & Backup' })).toBeInTheDocument();
    // Keyboard focus follows to the page content.
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });

  it('applies the chosen text size to the whole application', async () => {
    initialize('own');
    renderApp('/settings');
    expect(document.documentElement.dataset.textScale).toBeUndefined();
    act(() => { mutate(db => { updateSettings(db, { textScale: 'xlarge' }); }); });
    await waitFor(() => expect(document.documentElement.dataset.textScale).toBe('xlarge'));
    act(() => { mutate(db => { updateSettings(db, { textScale: 'normal' }); }); });
    await waitFor(() => expect(document.documentElement.dataset.textScale).toBeUndefined());
  });

  it('shows a lasting warning when any save is refused by the device', async () => {
    const storage = new FlakyStorage();
    setStorageForTests(storage);
    initialize('own');
    renderApp('/settings');
    expect(screen.queryByText(/Your last change was not saved/i)).not.toBeInTheDocument();

    storage.quotaChars = 0;
    act(() => {
      expect(() => mutate(db => { updateSettings(db, { orgName: 'Will Not Fit' }); })).toThrow();
    });

    expect(await screen.findByText(/Your last change was not saved/i)).toBeInTheDocument();
    expect(getDb().settings.orgName).toBe('');
  });

  it('shows the school name in the menu once it is set', () => {
    initialize('own');
    mutate(db => { updateSettings(db, { orgName: 'Example Lifelong Learning' }); });
    renderApp('/settings');
    expect(within(screen.getByRole('complementary')).getByText('Example Lifelong Learning')).toBeInTheDocument();
  });

  it('sends unknown addresses to the dashboard', async () => {
    initialize('own');
    renderApp('/no-such-page');
    await waitFor(() => expect(document.title).toBe('Dashboard – Schola'));
  });
});

describe('backup reminder in the menu', () => {
  const day = 24 * 60 * 60 * 1000;
  const now = 1_800_000_000_000;

  it('asks for a backup when real records have never been backed up', () => {
    expect(backupStatus({ dataset: 'own', lastChangeAt: now - 1000 }, now)).toEqual({ text: 'No backup made yet', overdue: true });
  });

  it('does not nag about demonstration data or an untouched database', () => {
    expect(backupStatus({ dataset: 'demo', lastChangeAt: now - 1000 }, now).overdue).toBe(false);
    expect(backupStatus({ dataset: 'own' }, now).overdue).toBe(false);
  });

  it('is content with a recent backup and with an old backup when nothing has changed since', () => {
    expect(backupStatus({ dataset: 'own', lastBackupAt: now - 2 * day, lastChangeAt: now - day }, now))
      .toEqual({ text: 'Last backup: 2 days ago', overdue: false });
    expect(backupStatus({ dataset: 'own', lastBackupAt: now - 30 * day, lastChangeAt: now - 40 * day }, now).overdue).toBe(false);
  });

  it('asks again after a week when there are newer changes', () => {
    expect(backupStatus({ dataset: 'own', lastBackupAt: now - 8 * day, lastChangeAt: now - day }, now))
      .toEqual({ text: 'Last backup: 8 days ago', overdue: true });
  });
});
