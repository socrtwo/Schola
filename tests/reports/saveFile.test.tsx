/** Handing over a file: the browser's download, and the share window of the Android and iPhone apps. */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../src/ui';
import { CSV_TYPE, EXCEL_TYPE, PDF_TYPE, saveFile, useSaveFile, wasSaved } from '../../src/ui/download';
import { captureDownloads } from '../publicity/helpers';

const phone = vi.hoisted(() => ({ writeFile: vi.fn(), share: vi.fn() }));
vi.mock('@capacitor/filesystem', () => ({ Directory: { Cache: 'CACHE' }, Filesystem: { writeFile: phone.writeFile } }));
vi.mock('@capacitor/share', () => ({ Share: { share: phone.share } }));

const g = globalThis as { Capacitor?: unknown };
let captured: ReturnType<typeof captureDownloads>;
beforeEach(() => {
  captured = captureDownloads();
  phone.writeFile.mockReset().mockResolvedValue({ uri: 'file:///cache/x' });
  phone.share.mockReset().mockResolvedValue({ activityType: 'mail' });
});
afterEach(() => { captured.restore(); delete g.Capacitor; cleanup(); });

function Button() {
  const save = useSaveFile();
  return <button onClick={() => void save('people.csv', 'Name\r\nZoë', CSV_TYPE)}>Save</button>;
}
const press = async () => {
  render(<ToastProvider><Button /></ToastProvider>);
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
};

describe('in a web browser', () => {
  it('downloads the file, and marks a CSV as Unicode exactly once', async () => {
    expect(await saveFile('a.csv', 'Zoë', CSV_TYPE)).toBe('downloading');
    expect(await saveFile('b.csv', '\uFEFFZoë', CSV_TYPE)).toBe('downloading');
    expect(await saveFile('c.pdf', new Uint8Array([37, 80, 68, 70]), PDF_TYPE)).toBe('downloading');
    expect(captured.files.map(f => f.name)).toEqual(['a.csv', 'b.csv', 'c.pdf']);
    const bytes = async (i: number) => (await captured.files[i].text()).length;
    expect(await bytes(0)).toBe(await bytes(1));
    expect(await captured.files[2].text()).toBe('%PDF');
    expect(phone.share).not.toHaveBeenCalled();
  });

  it('says so when the browser cannot make a file', async () => {
    URL.createObjectURL = () => { throw new Error('no'); };
    expect(await saveFile('a.pdf', 'x', PDF_TYPE)).toBe('failed');
    await press();
    expect(await screen.findByText(/could not be made on this device. Nothing was saved/)).toBeInTheDocument();
    expect(screen.queryByText(/Downloaded/)).not.toBeInTheDocument();
  });
});

describe('in the Android and iPhone apps', () => {
  beforeEach(() => { g.Capacitor = { isNativePlatform: () => true }; });

  it('writes the file and opens the share window instead of a download', async () => {
    const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => i % 256);
    expect(await saveFile('report.xlsx', bytes, EXCEL_TYPE)).toBe('shared');
    const { path, data, directory } = phone.writeFile.mock.calls[0][0] as { path: string; data: string; directory: string };
    expect([path, directory]).toEqual(['report.xlsx', 'CACHE']);
    expect(Uint8Array.from(atob(data), c => c.charCodeAt(0))).toEqual(bytes);
    expect(phone.share).toHaveBeenCalledWith(expect.objectContaining({ url: 'file:///cache/x' }));
    expect(captured.files).toHaveLength(0);
  });

  it('does not claim success when the window is closed or the file cannot be written', async () => {
    phone.share.mockRejectedValueOnce(new Error('Share canceled'));
    expect(await saveFile('a.pdf', 'x', PDF_TYPE)).toBe('cancelled');
    phone.share.mockRejectedValueOnce(new Error('No app'));
    expect(await saveFile('a.pdf', 'x', PDF_TYPE)).toBe('failed');
    phone.writeFile.mockRejectedValueOnce(new Error('Full'));
    expect(await saveFile('a.pdf', 'x', PDF_TYPE)).toBe('failed');
    expect(['downloading', 'shared', 'cancelled', 'failed'].filter(o => wasSaved(o as 'failed'))).toEqual(['downloading', 'shared']);
    phone.share.mockRejectedValueOnce(new Error('Share canceled'));
    await press();
    expect(await screen.findByText(/people.csv was not saved: the window was closed/)).toBeInTheDocument();
  });
});
