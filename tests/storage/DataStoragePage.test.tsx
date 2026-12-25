import 'fake-indexeddb/auto';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StorageError } from '../../src/core/errors';
import { MemoryStore } from '../../src/core/memoryStore';
import type { DataStore, StorageConfig } from '../../src/core/store';
import DataStorage from '../../src/pages/admin/DataStorage';
import { backupToText, createBackup, parseBackup } from '../../src/storage/backup';
import { IndexedDbStore } from '../../src/storage/browser/IndexedDbStore';
import { LEGACY_KEYS } from '../../src/storage/legacyV1';
import type { ConnectorModule } from '../../src/storage/registry';
import { loadStorageConfig, saveStorageConfig } from '../../src/storage/registry';
import { offering, person } from '../helpers/factories';
import { renderWithSchool } from '../helpers/renderWithSchool';
import { GuardedStore } from '../helpers/standInOnline';

const TODAY = '2026-12-20';

async function deleteDb(name: string): Promise<void> {
  await new Promise<void>(resolve => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

/** A school with one offering and two people who share a name (and are different people). */
async function seedSchool(store: DataStore): Promise<void> {
  await store.collection('offerings').insert(offering());
  await store.collection('people').insert(person({ firstName: 'Lee', lastName: 'Example', email: 'lee.one@example.org', phone: '555-0111' }));
  await store.collection('people').insert(person({ firstName: 'Lee', lastName: 'Example', email: 'lee.two@example.org', phone: '555-0112' }));
}

async function auditActions(store: DataStore): Promise<string[]> {
  return (await store.collection('audit').list()).map(a => a.action);
}

function backupFileFrom(text: string, name = 'schola-backup-2026-12-01.json'): File {
  return new File([text], name, { type: 'application/json' });
}

/** The alert whose text matches (the toast area is also an alert region, so there can be several). */
async function findAlert(text: RegExp): Promise<HTMLElement> {
  let found: HTMLElement | undefined;
  await waitFor(() => {
    found = screen.getAllByRole('alert').find(a => text.test(a.textContent ?? ''));
    expect(found, `an alert matching ${text}`).toBeTruthy();
  });
  return found!;
}

/** Replaces URL.createObjectURL/revokeObjectURL for one test; returns a function that puts the originals back. */
function stubObjectUrls(create: ((b: Blob) => string) | undefined): () => void {
  const saved = (['createObjectURL', 'revokeObjectURL'] as const).map(k => [k, Object.getOwnPropertyDescriptor(URL, k)] as const);
  Object.defineProperty(URL, 'createObjectURL', { value: create, configurable: true, writable: true });
  Object.defineProperty(URL, 'revokeObjectURL', { value: create ? vi.fn() : undefined, configurable: true, writable: true });
  return () => {
    for (const [k, d] of saved) {
      if (d) Object.defineProperty(URL, k, d);
      else Reflect.deleteProperty(URL, k);
    }
  };
}

beforeEach(async () => {
  localStorage.clear();
  await deleteDb('schola2');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Backups where a server keeps records from some roles', () => {
  it('are left to administrators, because a partial file would erase the rest when restored', async () => {
    await renderWithSchool(<DataStorage />, { roles: ['treasurer'], store: new GuardedStore() });
    expect(await screen.findByText('Ask an administrator to make backups')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Download a backup file' })).toBeNull();
    cleanup();
    await renderWithSchool(<DataStorage />, { roles: ['admin'], store: new GuardedStore() });
    expect(await screen.findByRole('button', { name: 'Download a backup file' })).toBeTruthy();
    expect(screen.queryByText('Ask an administrator to make backups')).toBeNull();
  });
});

describe('Data, backup and storage page', () => {
  it('says where the data is kept and what that mode can and cannot do, in plain words', async () => {
    await renderWithSchool(<DataStorage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Data, backup and storage' })).toBeTruthy();
    expect(screen.getByText('Temporary memory (not saved)')).toBeTruthy();
    expect(screen.getByText('Nothing is being saved')).toBeTruthy();
    expect(screen.getByText(/Sign-in on this device is a lock, not security/)).toBeTruthy();
    expect(screen.getByText(/Only this device sees this data/)).toBeTruthy();
    expect(await screen.findByText('Storage is working')).toBeTruthy();
  });

  it('downloads a backup file of everything and records it in the audit trail', async () => {
    const created: Blob[] = [];
    const createObjectURL = vi.fn((b: Blob) => { created.push(b); return 'blob:schola-test'; });
    const restoreUrls = stubObjectUrls(createObjectURL);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      const user = userEvent.setup();
      const { store } = await renderWithSchool(<DataStorage />, { seed: seedSchool });
      await user.click(screen.getByRole('button', { name: 'Download a backup file' }));
      expect(await screen.findByText('Backup file made')).toBeTruthy();
      expect(screen.getByText(/2 people/)).toBeTruthy();
      expect(click).toHaveBeenCalledTimes(1);
      const file = parseBackup(await created[0].text());
      expect(file.counts.people).toBe(2);
      expect(file.counts.offerings).toBe(1);
      await waitFor(async () => expect(await auditActions(store)).toContain('export'));
    } finally {
      restoreUrls();
    }
  });

  it.each([
    ['offers no way to save files', undefined],
    ['refuses to make the file', () => { throw new TypeError('The "obj" argument must be an instance of Blob.'); }],
  ])('says so plainly when this device %s', async (_label, create) => {
    const restoreUrls = stubObjectUrls(create);
    try {
      const user = userEvent.setup();
      const { store } = await renderWithSchool(<DataStorage />);
      await user.click(screen.getByRole('button', { name: 'Download a backup file' }));
      const alert = await findAlert(/No backup file was made/);
      expect(alert.textContent).toBe('No backup file was made. This device cannot save files from Schola. Nothing was downloaded.');
      expect(screen.queryByText('Backup file made')).toBeNull();
      expect(await auditActions(store)).not.toContain('export');
    } finally {
      restoreUrls();
    }
  });

  it('restores a backup only after confirmation, then reports what was checked', async () => {
    const source = new MemoryStore();
    await seedSchool(source);
    const text = backupToText(await createBackup(source));
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<DataStorage />, {
      seed: async s => { await s.collection('people').insert(person({ firstName: 'Only', lastName: 'Before', email: 'before@example.org' })); },
    });
    await user.upload(screen.getByLabelText('Backup file'), backupFileFrom(text));
    expect(await screen.findByText('This backup can be restored')).toBeTruthy();
    // Nothing changes before the confirmation.
    expect(await store.collection('people').count()).toBe(1);
    await user.click(screen.getByRole('button', { name: /Restore this backup/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Replace all data with this backup\?/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Replace everything' }));
    expect(await screen.findByText('Restored and checked')).toBeTruthy();
    const people = await store.collection('people').list();
    expect(people.map(p => p.email).sort()).toEqual(['lee.one@example.org', 'lee.two@example.org']);
    expect(await store.collection('offerings').count()).toBe(1);
    await waitFor(async () => expect(await auditActions(store)).toContain('restore'));
  });

  it('refuses a file that is not a Schola backup, with an alert, and changes nothing', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<DataStorage />, { seed: seedSchool });
    await user.upload(screen.getByLabelText('Backup file'), backupFileFrom('{"hello": "world"}', 'notes.json'));
    const alert = await findAlert(/This file cannot be restored/);
    expect(alert.textContent).toMatch(/not a Schola backup/);
    expect(screen.queryByRole('button', { name: /Restore this backup/ })).toBeNull();
    expect(await store.collection('people').count()).toBe(2);
  });

  it('when the restore fails, shows an honest message and the earlier data is still there', async () => {
    const source = new MemoryStore();
    await seedSchool(source);
    const text = backupToText(await createBackup(source));
    const target = new MemoryStore();
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<DataStorage />, {
      store: target,
      seed: async s => { await s.collection('people').insert(person({ firstName: 'Only', lastName: 'Before', email: 'before@example.org' })); },
    });
    const people = target.collection('people');
    const original = people.putMany.bind(people);
    let calls = 0;
    vi.spyOn(people, 'putMany').mockImplementation(async rows => {
      calls += 1;
      if (calls === 1) throw new StorageError('write-failed', 'The device is full.');
      return original(rows);
    });
    await user.upload(screen.getByLabelText('Backup file'), backupFileFrom(text));
    await user.click(await screen.findByRole('button', { name: /Restore this backup/ }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Replace everything' }));
    const alert = await findAlert(/The backup was not restored/);
    expect(alert.textContent).toMatch(/Nothing was saved/);
    expect(screen.queryByText('Restored and checked')).toBeNull();
    expect((await store.collection('people').list()).map(p => p.email)).toEqual(['before@example.org']);
    expect(await auditActions(store)).not.toContain('restore');
  });

  it('offers demonstration data only to an empty school, and loads it', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<DataStorage today={TODAY} />);
    const heading = await screen.findByRole('heading', { name: 'Try Schola with demonstration data' });
    expect(heading).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Add demonstration data…' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Add demonstration data' }));
    expect(await screen.findByText('Demonstration data added')).toBeTruthy();
    expect(await store.collection('offerings').count()).toBeGreaterThan(20);
    expect(await store.collection('people').count()).toBe(40);
    expect(await auditActions(store)).toContain('import');
    // The result stays on screen even though the school is no longer empty.
    expect(screen.getByText(/The fictional Keese School now has/)).toBeTruthy();
  });

  it('does not offer demonstration data when the school already has people', async () => {
    await renderWithSchool(<DataStorage today={TODAY} />, { seed: seedSchool });
    await screen.findByText('Storage is working');
    await new Promise(r => setTimeout(r, 20));
    expect(screen.queryByRole('heading', { name: 'Try Schola with demonstration data' })).toBeNull();
  });

  it('offers the Schola 1.x records only when there are some, and brings them over', async () => {
    localStorage.setItem(LEGACY_KEYS.registrations, JSON.stringify([
      { id: 'reg-1', mode: 'online', studentName: 'Pat Example', email: 'pat.one@example.org', phone: '555-0101', courseIds: ['GD-01'], expectedAmount: 75, amountEnclosed: 75, paymentMethod: 'card', recordedAt: Date.UTC(2025, 7, 1), confirmationSent: true },
      { id: 'reg-2', mode: 'paper', studentName: 'Pat Example', email: 'pat.two@example.org', phone: '555-0102', courseIds: ['GD-01'], expectedAmount: 75, amountEnclosed: 75, paymentMethod: 'check', checkNumber: '1001', recordedAt: Date.UTC(2025, 7, 2), confirmationSent: false },
    ]));
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<DataStorage />);
    expect(screen.getByRole('heading', { name: 'Records from Schola 1.x' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Bring over the Schola 1.x records…' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Bring them over' }));
    expect(await screen.findByText('Records brought over')).toBeTruthy();
    // Two people with the same name are kept apart.
    expect(screen.getByText(/2 people/)).toBeTruthy();
    expect(await store.collection('people').count()).toBe(2);
    expect(await store.collection('registrations').count()).toBe(2);
    expect(await auditActions(store)).toContain('import');
  });

  it('hides the Schola 1.x section when this browser has no 1.x records', async () => {
    await renderWithSchool(<DataStorage />);
    expect(screen.queryByRole('heading', { name: 'Records from Schola 1.x' })).toBeNull();
  });

  it('moves the data into this browser, checks it, remembers the choice and reloads', async () => {
    const reload = vi.fn();
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<DataStorage reload={reload} reloadDelayMs={30} />, { seed: seedSchool });
    await user.click(await screen.findByRole('radio', { name: /This browser on this device/ }));
    await user.click(screen.getByRole('button', { name: 'Move the data…' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Copy, check and switch' }));
    expect(await screen.findByText('Moved and checked')).toBeTruthy();
    expect(screen.getByText(/Schola will now reload/)).toBeTruthy();
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(loadStorageConfig()?.kind).toBe('browser');

    const idb = new IndexedDbStore();
    await idb.open();
    try {
      expect(await idb.collection('people').count()).toBe(2);
      expect((await idb.collection('audit').list()).map(a => a.action)).toContain('switch-storage');
    } finally {
      await idb.close();
    }
    // The data where it was kept before is unchanged.
    expect(await store.collection('people').count()).toBe(2);
  });

  it('asks before replacing data that is already in the new place', async () => {
    const existing = new IndexedDbStore();
    await existing.open();
    await existing.collection('people').insert(person({ firstName: 'Already', lastName: 'There', email: 'already@example.org' }));
    await existing.close();
    const reload = vi.fn();
    const user = userEvent.setup();
    await renderWithSchool(<DataStorage reload={reload} reloadDelayMs={30} />, { seed: seedSchool });
    await user.click(await screen.findByRole('radio', { name: /This browser on this device/ }));
    await user.click(screen.getByRole('button', { name: 'Move the data…' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Copy, check and switch' }));
    const dialog = await screen.findByRole('dialog', { name: 'Replace the data that is already there?' });
    expect(within(dialog).getByText(/already holds Schola data \(1 record\)/)).toBeTruthy();
    expect(loadStorageConfig()).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Replace it with this data' }));
    expect(await screen.findByText('Moved and checked')).toBeTruthy();
    await waitFor(() => expect(reload).toHaveBeenCalled());
    const idb = new IndexedDbStore();
    await idb.open();
    try {
      expect((await idb.collection('people').list()).map(p => p.email).sort()).toEqual(['lee.one@example.org', 'lee.two@example.org']);
    } finally {
      await idb.close();
    }
  });

  it('when the connection test fails, shows why, keeps the current choice and does not reload', async () => {
    const before: StorageConfig = { kind: 'browser', chosenAt: '2026-11-01T00:00:00.000Z' };
    saveStorageConfig(before);
    const createStore = vi.fn(() => new MemoryStore());
    const cloud: ConnectorModule = {
      kind: 'supabase',
      title: 'Your school’s online database',
      available: () => true,
      createStore,
      createAuth: () => { throw new Error('not used'); },
      createPublicApi: () => null,
      testConnection: async () => ({ ok: false, message: 'The project address did not answer.' }),
    };
    const reload = vi.fn();
    const user = userEvent.setup();
    await renderWithSchool(
      <DataStorage reload={reload} reloadDelayMs={10} loadSwitchChoices={async () => [cloud]} />,
      { seed: seedSchool },
    );
    await user.click(await screen.findByRole('radio', { name: /Your school’s online database/ }));
    // Both fields are needed before anything is tried.
    await user.click(screen.getByRole('button', { name: 'Move the data…' }));
    expect(screen.getByText(/Enter the project address/)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.type(screen.getByLabelText(/Project address/), 'https://example-project.example.org');
    await user.type(screen.getByLabelText(/Public \(anon\) key/), 'public-example-key');
    // The online database checks who is signed in, so the move also asks for an administrator account there.
    await user.type(screen.getByLabelText(/^Email address/), 'admin@example.org');
    await user.type(screen.getByLabelText(/^Password/), 'an example pass phrase');
    await user.click(screen.getByRole('button', { name: 'Test the connection' }));
    expect(await screen.findByText('The connection did not work')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Move the data…' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Copy, check and switch' }));
    const moved = await findAlert(/The data was not moved/);
    expect(moved.textContent).toMatch(/The project address did not answer\. Nothing was changed\./);
    expect(createStore).not.toHaveBeenCalled();
    expect(loadStorageConfig()).toEqual(before);
    await new Promise(r => setTimeout(r, 30));
    expect(reload).not.toHaveBeenCalled();
    expect(screen.queryByText('Moved and checked')).toBeNull();
  });

  it('a registrar can download backups but not restore, import, load demo data or move the data', async () => {
    localStorage.setItem(LEGACY_KEYS.contacts, JSON.stringify([{ id: 'con-1', name: 'Dana Walkin', email: 'dana@example.org', phone: '555-0150' }]));
    await renderWithSchool(<DataStorage today={TODAY} />, { roles: ['registrar'] });
    await screen.findByText('Storage is working');
    await new Promise(r => setTimeout(r, 20));
    expect(screen.getByRole('button', { name: 'Download a backup file' })).toBeTruthy();
    expect(screen.getByText('Only an administrator can restore a backup.')).toBeTruthy();
    expect(screen.queryByLabelText('Backup file')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Move the data somewhere else' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Records from Schola 1.x' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Try Schola with demonstration data' })).toBeNull();
  });

  it('people without the backup permission see why the page is closed to them', async () => {
    await renderWithSchool(<DataStorage />, { roles: ['door-volunteer'] });
    expect(screen.getByText('This page is for administrators')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Download a backup file' })).toBeNull();
  });
});
