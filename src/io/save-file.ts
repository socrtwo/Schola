/**
 * Handing a file to the person: a download in a browser or the desktop app,
 * the system share sheet in the Android/iOS app.
 *
 * Inside the Android and iOS apps the page runs in a WebView, where a download
 * link does nothing at all. There the file is written to the app's private
 * cache and passed to the share sheet, so it can be saved to Files or Drive,
 * or mailed.
 *
 * Neither route can tell us that a file was really kept: a browser may ask
 * where to save and be cancelled, and a share sheet may be dismissed. Callers
 * must word their messages accordingly ("handed to this device"), never
 * "saved".
 */

/** What happened to a file we tried to hand over. */
export type SaveOutcome =
  /** A browser download was started. */
  | 'download-started'
  /** The share sheet was shown and a destination was chosen (as far as the device reports). */
  | 'shared'
  /** The share sheet was dismissed. */
  | 'cancelled'
  /** Nothing could be handed over. */
  | 'failed';

/** Fired on `window` when a file could not be handed over after a caller was already told it had started. */
export const FILE_SAVE_FAILED_EVENT = 'schola:file-save-failed';

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
}

/** True inside the Android or iOS app (the native shell injects `window.Capacitor` before the page loads). */
export function isNativeApp(): boolean {
  const cap = (globalThis as { Capacitor?: CapacitorGlobal }).Capacitor;
  try { return typeof cap?.isNativePlatform === 'function' && cap.isNativePlatform() === true; }
  catch { return false; }
}

/** Start a browser download. Returns false if the browser would not start it. */
function downloadInBrowser(fileName: string, text: string, mime: string): boolean {
  try {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return true;
  } catch {
    return false;
  }
}

const EXPORT_FOLDER = 'schola-exports';

/** Keep a file name to characters every file system and share target accepts. */
export function safeFileName(fileName: string): string {
  const cleaned = fileName.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[.-]+/, '').slice(0, 120);
  return cleaned || 'schola-file.txt';
}

async function shareFromNativeApp(fileName: string, text: string): Promise<SaveOutcome> {
  const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([
    import('@capacitor/filesystem'),
    import('@capacitor/share'),
  ]);
  // Earlier exports hold personal information; do not let copies pile up in the cache.
  await Filesystem.rmdir({ path: EXPORT_FOLDER, directory: Directory.Cache, recursive: true }).catch(() => undefined);
  const written = await Filesystem.writeFile({
    path: `${EXPORT_FOLDER}/${safeFileName(fileName)}`,
    data: text,
    directory: Directory.Cache,
    encoding: Encoding.UTF8,
    recursive: true,
  });
  try {
    await Share.share({ title: fileName, files: [written.uri], dialogTitle: `Save or send ${fileName}` });
    return 'shared';
  } catch (err) {
    if (/cancel/i.test(err instanceof Error ? err.message : String(err))) return 'cancelled';
    throw err;
  }
}

/**
 * Hand a text file to the person and report what happened.
 * Never throws: every failure is the 'failed' outcome.
 */
export async function saveTextFile(fileName: string, text: string, mime: string): Promise<SaveOutcome> {
  if (!isNativeApp()) return downloadInBrowser(fileName, text, mime) ? 'download-started' : 'failed';
  try {
    return await shareFromNativeApp(fileName, text);
  } catch {
    return 'failed';
  }
}

/**
 * The same, for callers that cannot wait: returns at once whether the
 * hand-over was started. In the Android/iOS app the share sheet opens a moment
 * later; if that fails, `FILE_SAVE_FAILED_EVENT` is fired so the app can say so.
 */
export function startSavingTextFile(fileName: string, text: string, mime: string): boolean {
  if (!isNativeApp()) return downloadInBrowser(fileName, text, mime);
  void saveTextFile(fileName, text, mime).then(outcome => {
    if (outcome === 'failed' && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(FILE_SAVE_FAILED_EVENT, { detail: { fileName } }));
    }
  });
  return true;
}
