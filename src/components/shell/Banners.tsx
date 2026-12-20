import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, FlaskConical, X } from 'lucide-react';
import { FILE_SAVE_FAILED_EVENT } from '../../io/save-file';
import { getLoadIssues, subscribe } from '../../store/db';
import { tryMutate, useDb } from '../../store/hooks';
import { useToast } from '../../ui';

/**
 * A save was refused by the device. Individual screens report this
 * themselves; this banner is the backstop, so a failed save can never pass
 * unnoticed, and it stays until the person dismisses it.
 */
export function StorageFailureBanner() {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    const onFail = (e: Event) => {
      const detail = (e as CustomEvent<{ message?: string }>).detail;
      setMessage(detail?.message || 'The device refused to store the change.');
    };
    window.addEventListener('schola:storage-error', onFail);
    return () => window.removeEventListener('schola:storage-error', onFail);
  }, []);
  if (!message) return null;
  return (
    <div role="alert" className="bg-red-700 text-white px-4 py-3 flex items-start justify-between gap-3 print:hidden">
      <p className="flex items-start gap-2">
        <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
        <span>
          <strong>Your last change was not saved.</strong> {message} What you had saved before is unchanged. Make a
          backup from <em>Data &amp; Backup</em>, free some space or leave private browsing, then try again.
        </span>
      </p>
      <button type="button" onClick={() => setMessage(null)}
        className="underline font-semibold whitespace-nowrap min-h-[44px] px-2 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
        Dismiss
      </button>
    </div>
  );
}

/**
 * In the Android/iOS app an export is handed to the share sheet a moment after
 * the button is pressed. If that fails, the screen that started it has already
 * moved on, so the failure is reported here.
 */
export function FileSaveFailureNotice() {
  const toast = useToast();
  useEffect(() => {
    const onFail = (e: Event) => {
      const name = (e as CustomEvent<{ fileName?: string }>).detail?.fileName;
      toast.error(`${name ?? 'The file'} could not be handed to this device, so nothing was saved or sent. Try again. If it keeps failing, close and reopen Schola.`);
    };
    window.addEventListener(FILE_SAVE_FAILED_EVENT, onFail);
    return () => window.removeEventListener(FILE_SAVE_FAILED_EVENT, onFail);
  }, [toast]);
  return null;
}

/** Part of the stored data could not be read when the app opened; it was set aside, not discarded. */
export function LoadIssuesBanner() {
  const issues = useSyncExternalStore(subscribe, getLoadIssues, getLoadIssues);
  if (issues.length === 0) return null;
  return (
    <div role="alert" className="bg-amber-100 border-b border-amber-400 text-amber-950 px-4 py-3 print:hidden">
      <p className="font-semibold flex items-center gap-2">
        <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
        Some stored records could not be read when Schola opened.
      </p>
      <p className="mt-1">
        The unreadable part was set aside so nothing is lost, and the rest of your records are here.
        Open <Link to="/data" className="underline font-semibold">Data &amp; Backup</Link> to see what was affected and to
        restore from your most recent backup.
      </p>
    </div>
  );
}

/** Always-visible reminder that the records on screen are the built-in fictional ones. */
export function DemoBanner() {
  const db = useDb();
  if (db.meta.dataset !== 'demo') return null;
  return (
    <div className="bg-amber-100 border-b border-amber-400 text-amber-950 px-4 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 print:hidden"
      role="status">
      <p className="flex items-center gap-2">
        <FlaskConical className="w-5 h-5 shrink-0" aria-hidden="true" />
        <span><strong>Demonstration data.</strong> The people, classes and payments marked &ldquo;Demo&rdquo; are made up.</span>
      </p>
      <Link to="/data" className="underline font-semibold">Start with an empty database</Link>
    </div>
  );
}

/** One-time notice after records from version 1.0–1.3 were converted. */
export function MigrationNotice() {
  const db = useDb();
  const [failed, setFailed] = useState(false);
  if (!db.meta.migratedFromLegacyAt || db.meta.migrationAcknowledgedAt) return null;
  const dismiss = () => {
    const out = tryMutate(d => { d.meta.migrationAcknowledgedAt = Date.now(); }, { touch: false });
    setFailed(!out.ok);
  };
  return (
    <div className="bg-blue-50 border-b border-blue-300 text-blue-950 px-4 py-3 flex items-start justify-between gap-3 print:hidden"
      role="status">
      <p>
        <strong>Your records from the earlier version of Schola were brought forward.</strong>{' '}
        Please look over them: people who share a name are now kept as separate records, and{' '}
        <Link to="/students" className="underline font-semibold">Students</Link> lists any possible duplicates for you
        to merge. See <Link to="/data" className="underline font-semibold">Data &amp; Backup</Link> for a summary of what was
        converted.{failed && ' (This notice could not be dismissed because the device refused the save.)'}
      </p>
      <button type="button" onClick={dismiss} aria-label="Dismiss this notice"
        className="shrink-0 min-h-[44px] min-w-[44px] flex items-center justify-center rounded hover:bg-blue-100">
        <X className="w-5 h-5" aria-hidden="true" />
      </button>
    </div>
  );
}
