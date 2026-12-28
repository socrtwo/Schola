/** Small pieces shared by the sections of the Data & storage screen. */
import type { ReactNode } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { StorageError, describeError } from '../../../core/errors';
import type { CollectionName } from '../../../core/model';
import { COLLECTION_LABELS } from '../../../storage/backup';

export function Section({ id, icon, title, children }: { id: string; icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="card space-y-4">
      <h2 id={id} className="text-xl font-semibold text-gray-900 flex items-center gap-2">
        <span aria-hidden="true" className="text-blue-800">{icon}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}

/**
 * The reason an operation failed, in words the person can act on. Restores
 * and switches carry their own specific explanation (what was checked, and
 * whether the earlier data is back); everything else uses describeError.
 */
export function explainFailure(err: unknown): string {
  if (err instanceof StorageError && (err.rollbackFailed || err.code === 'verify-failed' || err.code === 'not-ready')) return err.message;
  return describeError(err);
}

/**
 * Said wherever data is restored or moved into a mode that keeps its own
 * staff accounts (Supabase): those accounts are not copied.
 */
export const STAFF_ACCOUNTS_NOT_COPIED =
  'Staff accounts are not copied there: in the online database each person signs in with their own account. ' +
  'After the move, add the other staff on the Users & roles page.';

export const STAFF_ACCOUNTS_NOT_RESTORED =
  'Staff accounts are not restored: here each person signs in with their own online account, and those accounts stay ' +
  'as they are. Add or change staff on the Users & roles page.';

/** Progress messages of a long operation, announced politely as they arrive. */
export function ProgressList({ steps, busy }: { steps: string[]; busy: boolean }) {
  if (!steps.length) return null;
  return (
    <div role="status" aria-live="polite" className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3">
      <ol className="space-y-1 text-base text-blue-950">
        {steps.map((s, i) => {
          const last = i === steps.length - 1;
          return (
            <li key={`${i}-${s}`} className="flex items-start gap-2">
              {last && busy
                ? <Loader2 className="w-5 h-5 mt-0.5 shrink-0 animate-spin" aria-hidden="true" />
                : <CheckCircle2 className="w-5 h-5 mt-0.5 shrink-0 text-green-700" aria-hidden="true" />}
              <span>{s}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** "40 people, 34 offerings and 2 attached files" from per-collection counts. */
export function summarizeCounts(counts: Partial<Record<CollectionName, number>>, attachments = 0, max = 6): string {
  const order: CollectionName[] = ['people', 'offerings', 'registrations', 'enrollments', 'payments', 'presenters', 'bookings',
    'terms', 'batches', 'expenses', 'sessions', 'attendance', 'documents', 'awards', 'videos', 'savedReports', 'messages', 'venues', 'hosts', 'series', 'users', 'audit', 'attachments', 'settings'];
  const parts = order.filter(c => (counts[c] ?? 0) > 0).map(c => `${counts[c]} ${COLLECTION_LABELS[c]}`);
  const shown = parts.slice(0, max);
  const rest = parts.length - shown.length;
  if (rest > 0) shown.push(`${rest} other kind${rest === 1 ? '' : 's'} of record`);
  if (attachments > 0) shown.push(`${attachments} attached file${attachments === 1 ? '' : 's'}`);
  if (!shown.length) return 'no records';
  return shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
}

export function totalRecords(counts: Partial<Record<CollectionName, number>>): number {
  return Object.values(counts).reduce<number>((a, b) => a + (b ?? 0), 0);
}

/** Starts a download of `blob` named `fileName`. Throws a plain message where the device cannot save files. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const cannot = 'This device cannot save files from Schola. Nothing was downloaded.';
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') throw new Error(cannot);
  let url: string;
  try {
    url = URL.createObjectURL(blob);
  } catch {
    throw new Error(cannot);
  }
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL?.(url), 10_000);
}
