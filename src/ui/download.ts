/**
 * Hands a file (CSV, Excel, PDF, a backup) to the person. Every download in
 * Schola goes through here.
 *
 * A web browser and the desktop app save it as a download. The Android and
 * iPhone apps have no downloads: there the file goes to the phone's own
 * "share" window, where the person saves it or sends it to another app.
 */
import { useCallback } from 'react';
import { useToast } from './feedback';

export const CSV_TYPE = 'text/csv;charset=utf-8';
export const EXCEL_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const PDF_TYPE = 'application/pdf';

/**
 * 'downloading': given to the browser; whether the person keeps it is up to the browser.
 * 'shared': given to the app chosen in the share window. 'cancelled': that window was closed.
 */
export type SaveOutcome = 'downloading' | 'shared' | 'cancelled' | 'failed';
export type FileContent = string | Uint8Array;

/** True in the Android and iPhone apps. */
const inPhoneApp = (): boolean =>
  (globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() === true;

const bytesOf = (content: FileContent): Uint8Array => (typeof content === 'string' ? new TextEncoder().encode(content) : content);

function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

async function share(fileName: string, content: FileContent): Promise<SaveOutcome> {
  const [{ Directory, Filesystem }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
  const { uri } = await Filesystem.writeFile({ path: fileName, data: toBase64(bytesOf(content)), directory: Directory.Cache });
  try {
    await Share.share({ title: fileName, url: uri, dialogTitle: 'Save or send this file' });
    return 'shared';
  } catch (e) {
    if (/cancel/i.test(e instanceof Error ? e.message : String(e))) return 'cancelled';
    throw e;
  }
}

function download(fileName: string, content: FileContent, mimeType: string): SaveOutcome {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return 'failed';
  const url = URL.createObjectURL(new Blob([content as BlobPart], { type: mimeType }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Later: some browsers cancel the download if the address disappears at once.
  setTimeout(() => URL.revokeObjectURL?.(url), 30_000);
  return 'downloading';
}

/** Never throws: the outcome says what happened. */
export async function saveFile(fileName: string, content: FileContent, mimeType: string): Promise<SaveOutcome> {
  // A byte-order mark lets spreadsheet programs read accented letters correctly.
  const body = mimeType === CSV_TYPE && typeof content === 'string' && !content.startsWith('\uFEFF') ? `\uFEFF${content}` : content;
  try {
    return inPhoneApp() ? await share(fileName, body) : download(fileName, body, mimeType);
  } catch {
    return 'failed';
  }
}

/** The file has left Schola: into the downloads, or into another app. */
export const wasSaved = (outcome: SaveOutcome): boolean => outcome === 'downloading' || outcome === 'shared';

/** Saves a file and says truthfully what became of it. Resolves to true when it was handed over. */
export function useSaveFile() {
  const toast = useToast();
  return useCallback(async (fileName: string, content: FileContent, mimeType: string, words: { done?: string; failed?: string } = {}): Promise<boolean> => {
    const outcome = await saveFile(fileName, content, mimeType);
    if (outcome === 'downloading') toast.success(words.done ?? `Downloaded ${fileName}. Look for it with your downloaded files.`);
    else if (outcome === 'shared') toast.success(`${fileName} was handed to the app you chose.`);
    else if (outcome === 'cancelled') toast.info(`${fileName} was not saved: the window was closed without choosing where it should go.`);
    else toast.error(words.failed ?? 'The file could not be made on this device. Nothing was saved.');
    return wasSaved(outcome);
  }, [toast]);
}
