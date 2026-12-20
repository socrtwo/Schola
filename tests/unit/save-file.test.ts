import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * In the Android/iOS app a download link does nothing, so files go through the
 * share sheet instead. The two native plugins are replaced here: what matters
 * is which route is taken, what is written, and that failure is never reported
 * as success.
 */
const fs = vi.hoisted(() => ({
  rmdir: vi.fn(async () => undefined),
  writeFile: vi.fn(async (_opts: { path: string; data: string }) => ({ uri: 'file:///cache/schola-exports/x' })),
}));
const share = vi.hoisted(() => ({ share: vi.fn(async (_opts: { files?: string[] }) => ({})) }));

vi.mock('@capacitor/filesystem', () => ({
  Filesystem: fs,
  Directory: { Cache: 'CACHE' },
  Encoding: { UTF8: 'utf8' },
}));
vi.mock('@capacitor/share', () => ({ Share: share }));

import { downloadCSV, downloadText } from '../../src/io/csv';
import { FILE_SAVE_FAILED_EVENT, isNativeApp, safeFileName, saveTextFile, startSavingTextFile } from '../../src/io/save-file';

type CapWindow = { Capacitor?: { isNativePlatform?: () => boolean } };
const setNative = (native: boolean | 'throws' | 'absent') => {
  const g = globalThis as CapWindow;
  if (native === 'absent') delete g.Capacitor;
  else if (native === 'throws') g.Capacitor = { isNativePlatform: () => { throw new Error('bridge not ready'); } };
  else g.Capacitor = { isNativePlatform: () => native };
};

let clicked: { download: string; href: string }[];

beforeEach(() => {
  clicked = [];
  vi.stubGlobal('URL', Object.assign(URL, {
    createObjectURL: vi.fn(() => 'blob:fake'),
    revokeObjectURL: vi.fn(),
  }));
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push({ download: this.download, href: this.href });
  });
  fs.rmdir.mockClear(); fs.writeFile.mockClear(); share.share.mockClear();
  fs.writeFile.mockImplementation(async opts => ({ uri: `file:///cache/${opts.path}` }));
  share.share.mockImplementation(async () => ({}));
});

afterEach(() => {
  setNative('absent');
  vi.restoreAllMocks();
});

describe('in a browser or the desktop app', () => {
  it('starts an ordinary download and does not touch the native plugins', async () => {
    setNative('absent');
    expect(isNativeApp()).toBe(false);
    expect(await saveTextFile('schola-backup.json', '{}', 'application/json')).toBe('download-started');
    expect(clicked).toEqual([{ download: 'schola-backup.json', href: 'blob:fake' }]);
    expect(fs.writeFile).not.toHaveBeenCalled();
    expect(share.share).not.toHaveBeenCalled();
  });

  it('treats the Capacitor web shim (not native) as a browser', () => {
    setNative(false);
    expect(isNativeApp()).toBe(false);
    expect(startSavingTextFile('a.csv', 'x', 'text/csv')).toBe(true);
    expect(clicked).toHaveLength(1);
  });

  it('reports failure when the browser cannot produce the file', async () => {
    (URL.createObjectURL as ReturnType<typeof vi.fn>).mockImplementation(() => { throw new Error('quota'); });
    expect(await saveTextFile('a.csv', 'x', 'text/csv')).toBe('failed');
    expect(downloadText('a.csv', 'x', 'text/csv')).toBe(false);
    expect(downloadCSV('a.csv', [['a']])).toBe(false);
  });

  it('does not mistake a broken bridge object for the native app', () => {
    setNative('throws');
    expect(isNativeApp()).toBe(false);
  });
});

describe('in the Android or iOS app', () => {
  beforeEach(() => setNative(true));

  it('writes the file to the private cache and opens the share sheet with it', async () => {
    expect(await saveTextFile('schola-students-2026-12-20.csv', '\uFEFFName\r\nPat Example\r\n', 'text/csv')).toBe('shared');
    expect(clicked).toHaveLength(0);
    expect(fs.writeFile).toHaveBeenCalledWith({
      path: 'schola-exports/schola-students-2026-12-20.csv',
      data: '\uFEFFName\r\nPat Example\r\n',
      directory: 'CACHE',
      encoding: 'utf8',
      recursive: true,
    });
    expect(share.share).toHaveBeenCalledWith(expect.objectContaining({
      files: ['file:///cache/schola-exports/schola-students-2026-12-20.csv'],
    }));
  });

  it('removes earlier exports first, so copies of personal information do not pile up', async () => {
    await saveTextFile('one.csv', '1', 'text/csv');
    expect(fs.rmdir).toHaveBeenCalledWith({ path: 'schola-exports', directory: 'CACHE', recursive: true });
    expect(fs.rmdir.mock.invocationCallOrder[0]).toBeLessThan(fs.writeFile.mock.invocationCallOrder[0]);
    // A missing folder on the first export is not an error.
    fs.rmdir.mockRejectedValueOnce(new Error('Folder does not exist'));
    expect(await saveTextFile('two.csv', '2', 'text/csv')).toBe('shared');
  });

  it('reports a dismissed share sheet as cancelled, not as saved', async () => {
    share.share.mockRejectedValueOnce(new Error('Share canceled'));
    expect(await saveTextFile('a.csv', 'x', 'text/csv')).toBe('cancelled');
  });

  it('reports failure when the file cannot be written or shared', async () => {
    fs.writeFile.mockRejectedValueOnce(new Error('No space left'));
    expect(await saveTextFile('a.csv', 'x', 'text/csv')).toBe('failed');
    expect(share.share).not.toHaveBeenCalled();
    share.share.mockRejectedValueOnce(new Error('No activity found to handle the share'));
    expect(await saveTextFile('a.csv', 'x', 'text/csv')).toBe('failed');
  });

  it('tells the app when an export that was already under way fails', async () => {
    const failed: string[] = [];
    const onFail = (e: Event) => failed.push((e as CustomEvent<{ fileName: string }>).detail.fileName);
    window.addEventListener(FILE_SAVE_FAILED_EVENT, onFail);
    try {
      fs.writeFile.mockRejectedValueOnce(new Error('No space left'));
      expect(downloadCSV('schola-payments.csv', [['Amount'], ['12.00']])).toBe(true);
      await vi.waitFor(() => expect(failed).toEqual(['schola-payments.csv']));
      // A successful or cancelled share raises nothing.
      expect(downloadText('ok.csv', 'x', 'text/csv')).toBe(true);
      share.share.mockRejectedValueOnce(new Error('Share canceled'));
      expect(downloadText('dismissed.csv', 'x', 'text/csv')).toBe(true);
      await vi.waitFor(() => expect(share.share).toHaveBeenCalledTimes(2));
      await new Promise(r => setTimeout(r, 0));
      expect(failed).toEqual(['schola-payments.csv']);
    } finally {
      window.removeEventListener(FILE_SAVE_FAILED_EVENT, onFail);
    }
  });
});

describe('file names', () => {
  it('keeps ordinary names and replaces characters that file systems or share targets reject', () => {
    expect(safeFileName('schola-backup-2026-12-20.json')).toBe('schola-backup-2026-12-20.json');
    expect(safeFileName('Roster: Watercolor/Beginners (Fall).csv')).toBe('Roster-Watercolor-Beginners-Fall-.csv');
    expect(safeFileName('../../etc/passwd')).toBe('etc-passwd');
    expect(safeFileName('')).toBe('schola-file.txt');
  });
});
