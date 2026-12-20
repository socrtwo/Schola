import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Stand-ins for the native plugins used only inside the Android/iOS app.
const nativeFs = vi.hoisted(() => ({
  rmdir: vi.fn(async () => undefined),
  writeFile: vi.fn(async (opts: { path: string; data: string }) => ({ uri: `file:///cache/${opts.path}` })),
}));
const nativeShare = vi.hoisted(() => ({ share: vi.fn(async () => ({})) }));
vi.mock('@capacitor/filesystem', () => ({ Filesystem: nativeFs, Directory: { Cache: 'CACHE' }, Encoding: { UTF8: 'utf8' } }));
vi.mock('@capacitor/share', () => ({ Share: nativeShare }));

import DataBackup from '../../src/components/DataBackup';
import { ledgerTotals } from '../../src/reports/finance';
import { buildBackup, readSafetySnapshot } from '../../src/store/backup';
import { getDb, getStatus, initialize, mutate, resetStoreForTests } from '../../src/store/db';
import { buildDemoDb } from '../../src/store/demo';
import { setStorageForTests } from '../../src/store/kv';
import { addStudent } from '../../src/store/students';
import { renderScreen } from '../helpers/render';
import { FlakyStorage } from '../helpers/storage';

/** A backup file of the demonstration data, as a browser File. */
function demoBackupFile(mutateJson?: (raw: Record<string, unknown>) => void): File {
  const backup = buildBackup(buildDemoDb('1.4.0', 1_700_000_000_000), [], '1.4.0', 1_700_000_000_000);
  const raw = JSON.parse(JSON.stringify(backup)) as Record<string, unknown>;
  mutateJson?.(raw);
  return new File([JSON.stringify(raw)], 'schola-backup-2025-01-01-0900.json', { type: 'application/json' });
}

function ownDbWithOnePerson(): string {
  initialize('own');
  return mutate(db => addStudent(db, { firstName: 'Testa', lastName: 'Person', email: 'testa@example.org' }).id);
}

let downloads: string[];

beforeEach(() => {
  downloads = [];
  vi.stubGlobal('URL', Object.assign(URL, {
    createObjectURL: vi.fn(() => 'blob:test'),
    revokeObjectURL: vi.fn(),
  }));
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push(this.download);
  });
});

describe('Data & Backup: back up', () => {
  it('produces a backup file and records when it was made', async () => {
    ownDbWithOnePerson();
    const { user } = renderScreen(<DataBackup />, { dataset: 'none' });
    expect(screen.getByText(/changes that are not in any backup yet/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /back up now/i }));

    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(downloads[0]).toMatch(/^schola-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
    expect(await screen.findByText(/was handed to this device to save/i)).toBeInTheDocument();
    expect(getDb().meta.lastBackupAt).toBeGreaterThan(0);
    // Noting the backup is not itself a change that needs backing up.
    expect(screen.queryByText(/changes that are not in any backup yet/i)).not.toBeInTheDocument();
  });

  it('says so when the device cannot produce the file, and does not record a backup', async () => {
    ownDbWithOnePerson();
    (URL.createObjectURL as ReturnType<typeof vi.fn>).mockImplementation(() => { throw new Error('blocked'); });
    const { user } = renderScreen(<DataBackup />, { dataset: 'none' });

    await user.click(screen.getByRole('button', { name: /back up now/i }));

    expect(await screen.findByText(/could not be produced on this device/i)).toBeInTheDocument();
    expect(screen.queryByText(/was handed to this device to save/i)).not.toBeInTheDocument();
    expect(getDb().meta.lastBackupAt).toBeUndefined();
  });
});

describe('Data & Backup: back up inside the Android/iOS app', () => {
  type CapWindow = { Capacitor?: { isNativePlatform: () => boolean } };
  beforeEach(() => {
    nativeFs.writeFile.mockClear(); nativeShare.share.mockClear();
    nativeShare.share.mockImplementation(async () => ({}));
    (globalThis as CapWindow).Capacitor = { isNativePlatform: () => true };
  });
  afterEach(() => { delete (globalThis as CapWindow).Capacitor; });

  it('hands the backup to the share sheet instead of a download link that would do nothing', async () => {
    ownDbWithOnePerson();
    const { user } = renderScreen(<DataBackup />, { dataset: 'none' });

    await user.click(screen.getByRole('button', { name: /back up now/i }));

    expect(await screen.findByText(/was handed to the place you chose in the share sheet/i)).toBeInTheDocument();
    expect(downloads).toHaveLength(0);
    expect(nativeFs.writeFile).toHaveBeenCalledTimes(1);
    const written = nativeFs.writeFile.mock.calls[0][0];
    expect(written.path).toMatch(/^schola-exports\/schola-backup-.*\.json$/);
    expect(JSON.parse(written.data).data.students[0].firstName).toBe('Testa');
    expect(getDb().meta.lastBackupAt).toBeGreaterThan(0);
  });

  it('does not record a backup when the share sheet is closed without choosing a place', async () => {
    ownDbWithOnePerson();
    nativeShare.share.mockRejectedValueOnce(new Error('Share canceled'));
    const { user } = renderScreen(<DataBackup />, { dataset: 'none' });

    await user.click(screen.getByRole('button', { name: /back up now/i }));

    expect(await screen.findByText(/no backup was kept/i)).toBeInTheDocument();
    expect(screen.queryByText(/backup file produced/i)).not.toBeInTheDocument();
    expect(getDb().meta.lastBackupAt).toBeUndefined();
    expect(screen.getByText(/changes that are not in any backup yet/i)).toBeInTheDocument();
  });

  it('says so when the file cannot be handed over, and does not record a backup', async () => {
    ownDbWithOnePerson();
    nativeFs.writeFile.mockRejectedValueOnce(new Error('No space left on device'));
    const { user } = renderScreen(<DataBackup />, { dataset: 'none' });

    await user.click(screen.getByRole('button', { name: /back up now/i }));

    expect(await screen.findByText(/could not be produced on this device/i)).toBeInTheDocument();
    expect(getDb().meta.lastBackupAt).toBeUndefined();
  });
});

describe('Data & Backup: restore', () => {
  it('previews the file, replaces the records only after confirmation, and can undo', async () => {
    const personId = ownDbWithOnePerson();
    const { user } = renderScreen(<DataBackup />, { dataset: 'none' });

    await user.upload(screen.getByLabelText('Backup file to restore'), demoBackupFile());

    // Preview: nothing has changed yet.
    expect(await screen.findByText(/It holds the demonstration data/i)).toBeInTheDocument();
    expect(screen.getByText('$2,280.00')).toBeInTheDocument();
    expect(screen.getByText(/complete and unchanged/i)).toBeInTheDocument();
    expect(getDb().students.map(s => s.id)).toEqual([personId]);

    await user.click(screen.getByRole('button', { name: /restore this backup/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/will be replaced by the contents of/i)).toBeInTheDocument();
    expect(getDb().students.map(s => s.id)).toEqual([personId]);
    await user.click(within(dialog).getByRole('button', { name: /replace with the backup/i }));

    expect(await screen.findByText('Backup restored')).toBeInTheDocument();
    expect(getDb().meta.dataset).toBe('demo');
    expect(ledgerTotals(getDb()).totalCents).toBe(228000);
    expect(getDb().students.some(s => s.id === personId)).toBe(false);

    // The earlier records were kept and can be put back.
    expect(readSafetySnapshot()?.db.students.map(s => s.id)).toEqual([personId]);
    await user.click(screen.getByRole('button', { name: /put the earlier records back/i }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /put them back/i }));
    await waitFor(() => expect(getDb().students.map(s => s.id)).toEqual([personId]));
    expect(getDb().meta.dataset).toBe('own');
  });

  it('cancelling the confirmation changes nothing', async () => {
    const personId = ownDbWithOnePerson();
    const { user } = renderScreen(<DataBackup />, { dataset: 'none' });
    await user.upload(screen.getByLabelText('Backup file to restore'), demoBackupFile());
    await user.click(await screen.findByRole('button', { name: /restore this backup/i }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(getDb().students.map(s => s.id)).toEqual([personId]);
    expect(readSafetySnapshot()).toBeNull();
  });

  it('merge adds what is missing and keeps what is already here', async () => {
    // A backup taken on another device that holds two real (non-demonstration) people.
    initialize('own');
    mutate(db => {
      addStudent(db, { firstName: 'Front', lastName: 'Desk', email: 'front@example.org' });
      addStudent(db, { firstName: 'Second', lastName: 'Laptop', email: 'second@example.org' });
    });
    const other = buildBackup(getDb(), [], '1.4.0');
    const file = new File([JSON.stringify(other)], 'schola-backup-other.json', { type: 'application/json' });
    localStorage.clear();
    resetStoreForTests();

    const personId = ownDbWithOnePerson();
    const { user } = renderScreen(<DataBackup />, { dataset: 'none' });
    await user.upload(screen.getByLabelText('Backup file to restore'), file);
    await user.click(await screen.findByRole('radio', { name: /add what is missing/i }));
    await user.click(screen.getByRole('button', { name: /merge this backup/i }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /merge the backup/i }));

    expect(await screen.findByText('Backup merged')).toBeInTheDocument();
    expect(screen.getByText(/Added 2 record\(s\)/)).toBeInTheDocument();
    const db = getDb();
    expect(db.students.map(s => s.email).sort()).toEqual(['front@example.org', 'second@example.org', 'testa@example.org']);
    expect(db.students.some(s => s.id === personId)).toBe(true);
  });

  it('merging never brings demonstration records into a school\'s own data', async () => {
    const personId = ownDbWithOnePerson();
    const { user } = renderScreen(<DataBackup />, { dataset: 'none' });
    await user.upload(screen.getByLabelText('Backup file to restore'), demoBackupFile());
    await user.click(await screen.findByRole('radio', { name: /add what is missing/i }));
    await user.click(screen.getByRole('button', { name: /merge this backup/i }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /merge the backup/i }));

    expect(await screen.findByText(/demonstration record\(s\) in the file were left out/i)).toBeInTheDocument();
    const db = getDb();
    expect(db.students.map(s => s.id)).toEqual([personId]);
    expect(db.payments).toHaveLength(0);
    expect(db.meta.dataset).toBe('own');
  });

  it('refuses a file that is not a Schola backup', async () => {
    const personId = ownDbWithOnePerson();
    const { user } = renderScreen(<DataBackup />, { dataset: 'none' });
    await user.upload(screen.getByLabelText('Backup file to restore'),
      new File(['Name,Email\nSomeone,someone@example.org\n'], 'people.json', { type: 'application/json' }));
    expect(await screen.findByText(/This file is not a Schola backup/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /restore this backup/i })).not.toBeInTheDocument();
    expect(getDb().students.map(s => s.id)).toEqual([personId]);
  });

  it('refuses a backup with damaged records', async () => {
    ownDbWithOnePerson();
    const { user } = renderScreen(<DataBackup />, { dataset: 'none' });
    await user.upload(screen.getByLabelText('Backup file to restore'),
      demoBackupFile(raw => { (raw.data as Record<string, unknown>).payments = 'oops'; }));
    expect(await screen.findByText(/cannot be restored because parts of it are damaged/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /restore this backup/i })).not.toBeInTheDocument();
  });

  it('warns when the file was changed after the backup was made', async () => {
    ownDbWithOnePerson();
    const { user } = renderScreen(<DataBackup />, { dataset: 'none' });
    await user.upload(screen.getByLabelText('Backup file to restore'), demoBackupFile(raw => {
      const data = raw.data as { settings: { orgName: string } };
      data.settings.orgName = 'Edited By Hand';
    }));
    expect(await screen.findByText(/has changed since the backup was made/i)).toBeInTheDocument();
    expect(screen.queryByText(/complete and unchanged/i)).not.toBeInTheDocument();
  });

  it('when the device refuses the write, reports failure and leaves the records untouched', async () => {
    const storage = new FlakyStorage();
    setStorageForTests(storage);
    const personId = ownDbWithOnePerson();
    const { user } = renderScreen(<DataBackup />, { dataset: 'none' });
    await user.upload(screen.getByLabelText('Backup file to restore'), demoBackupFile());
    await user.click(await screen.findByRole('button', { name: /restore this backup/i }));
    // Room for nothing more: both the undo copy and the restore itself are refused.
    storage.quotaChars = 0;
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /replace with the backup/i }));

    // First the person is told there is no room for an undo copy; nothing has changed.
    const second = await screen.findByRole('dialog');
    expect(within(second).getByText(/Nothing has been changed yet/i)).toBeInTheDocument();
    expect(getDb().students.map(s => s.id)).toEqual([personId]);

    await user.click(within(second).getByRole('button', { name: /continue without an undo copy/i }));
    expect(await screen.findByText(/The backup was not restored, and the records on this device are unchanged/i)).toBeInTheDocument();
    expect(screen.queryByText('Backup restored')).not.toBeInTheDocument();
    expect(getDb().students.map(s => s.id)).toEqual([personId]);
  });

  it('offers to continue without an undo copy when there is room for the backup but not for both', async () => {
    const storage = new FlakyStorage();
    setStorageForTests(storage);
    initialize('own');
    // Enough existing data that a second copy of it will not fit.
    mutate(db => {
      for (let i = 0; i < 400; i++) {
        addStudent(db, { firstName: `Filler${i}`, lastName: 'Record', email: `filler${i}@example.org`, notes: 'x'.repeat(200) });
      }
    });
    const usedNow = Object.entries(storage.snapshot()).reduce((n, [k, v]) => n + k.length + v.length, 0);
    storage.quotaChars = usedNow + 20_000; // the demo backup fits (it replaces the filler), a copy of the filler does not
    const { user } = renderScreen(<DataBackup />, { dataset: 'none' });

    await user.upload(screen.getByLabelText('Backup file to restore'), demoBackupFile());
    await user.click(await screen.findByRole('button', { name: /restore this backup/i }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /replace with the backup/i }));

    const second = await screen.findByRole('dialog');
    expect(within(second).getByText(/Nothing has been changed yet/i)).toBeInTheDocument();
    expect(getDb().students).toHaveLength(400);

    await user.click(within(second).getByRole('button', { name: /continue without an undo copy/i }));
    expect(await screen.findByText('Backup restored')).toBeInTheDocument();
    expect(screen.getByText(/No undo copy of the earlier records was kept/i)).toBeInTheDocument();
    expect(getDb().meta.dataset).toBe('demo');
    expect(readSafetySnapshot()).toBeNull();
  });
});

describe('Data & Backup: start over and erase', () => {
  it('starting empty asks first, removes the demonstration data and keeps an undo copy', async () => {
    const { user } = renderScreen(<DataBackup />, { dataset: 'demo' });
    expect(screen.getByText(/demonstration data/i, { selector: 'strong' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /start with an empty database/i }));
    const dialog = await screen.findByRole('dialog');
    expect(getDb().students.length).toBeGreaterThan(0);
    await user.click(within(dialog).getByRole('button', { name: 'Start empty' }));

    await waitFor(() => expect(getDb().students).toHaveLength(0));
    expect(getDb().meta.dataset).toBe('own');
    expect(getDb().payments).toHaveLength(0);
    expect(readSafetySnapshot()?.db.meta.dataset).toBe('demo');
    expect(screen.getByRole('button', { name: /put the earlier records back/i })).toBeInTheDocument();
  });

  it('loading the demonstration over real records keeps them in the undo copy', async () => {
    const personId = ownDbWithOnePerson();
    const { user } = renderScreen(<DataBackup />, { dataset: 'none' });
    await user.click(screen.getByRole('button', { name: /load the demonstration data/i }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Load the demonstration' }));
    await waitFor(() => expect(getDb().meta.dataset).toBe('demo'));
    expect(readSafetySnapshot()?.db.students.map(s => s.id)).toEqual([personId]);
  });

  it('erasing requires typing ERASE and then returns the device to first-run state', async () => {
    ownDbWithOnePerson();
    const { user } = renderScreen(<DataBackup />, { dataset: 'none' });
    await user.click(screen.getByRole('button', { name: /erase everything…/i }));
    const dialog = await screen.findByRole('dialog');

    await user.click(within(dialog).getByRole('button', { name: 'Erase everything' }));
    expect(within(dialog).getByText(/Type the word ERASE to confirm/i)).toBeInTheDocument();
    expect(getStatus()).toBe('ready');
    expect(getDb().students).toHaveLength(1);

    await user.type(within(dialog).getByLabelText(/type erase to confirm/i), 'erase');
    await user.click(within(dialog).getByRole('button', { name: 'Erase everything' }));
    await waitFor(() => expect(getStatus()).toBe('uninitialized'));
    expect(localStorage.length).toBe(0);
  });
});

describe('Data & Backup: exports and checks', () => {
  it('exports each spreadsheet with a dated file name', async () => {
    const { user } = renderScreen(<DataBackup />, { dataset: 'demo' });
    await user.click(screen.getByRole('button', { name: /^Students/ }));
    await user.click(screen.getByRole('button', { name: /^Payments ledger/ }));
    expect(downloads).toHaveLength(2);
    expect(downloads[0]).toMatch(/^schola-students-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(downloads[1]).toMatch(/^schola-ledger-\d{4}-\d{2}-\d{2}\.csv$/);
  });

  it('reports a clean data check for the demonstration data, with the ledger total', () => {
    renderScreen(<DataBackup />, { dataset: 'demo' });
    expect(screen.getByText(/No problems found/i)).toHaveTextContent('$2,280.00');
  });

  it('lists problems when records refer to something that no longer exists', () => {
    initialize('demo');
    mutate(db => { db.enrollments[0].courseId = 'gone'; });
    renderScreen(<DataBackup />, { dataset: 'none' });
    expect(screen.getByText('Some records need a look')).toBeInTheDocument();
    expect(screen.getByText(/enrollment\(s\) refer to a person or offering that no longer exists/i)).toBeInTheDocument();
  });

  it('shows how many records are on the device', () => {
    renderScreen(<DataBackup />, { dataset: 'demo' });
    const status = screen.getByRole('region', { name: 'What is on this device' });
    const students = within(status).getByText('Students').parentElement as HTMLElement;
    expect(students).toHaveTextContent(String(getDb().students.length));
  });
});
