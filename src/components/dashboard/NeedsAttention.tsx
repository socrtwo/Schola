import type { ReactNode, RefObject } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2 } from 'lucide-react';
import { formatCents, sumCents } from '../../domain/money';
import type { Db, Registration } from '../../domain/types';
import { batchablePayments } from '../../store/batches';
import { activeCourses, enrolledCount } from '../../store/enrollments';
import { effectiveCents, paymentsNeedingReview } from '../../store/payments';
import { possibleDuplicates } from '../../store/students';
import { backupStatus } from '../Navigation';

/** Registrations still waiting for a confirmation (cancelled ones need none). Newest first. */
export function unsentConfirmations(db: Db): Registration[] {
  return db.registrations
    .filter(r => !r.confirmationSent && !r.cancelledAt)
    .sort((a, b) => b.recordedAt - a.recordedAt || b.id.localeCompare(a.id));
}

const ACTION = 'inline-flex items-center gap-1.5 min-h-[44px] font-semibold text-blue-800 underline underline-offset-2 hover:text-blue-950 rounded';

interface Item { key: string; text: ReactNode; action: ReactNode }

function go(to: string, label: string): ReactNode {
  return (
    <Link to={to} className={ACTION}>
      {label}<ArrowRight className="w-4 h-4" aria-hidden="true" />
    </Link>
  );
}

/**
 * Things a volunteer should deal with, each with a count and a link to the
 * page where it is put right. An item is listed only while there is something
 * to do; when there is nothing, the panel says so.
 */
export function NeedsAttention({ db, headingRef, onShowConfirmations }: {
  db: Db;
  headingRef: RefObject<HTMLHeadingElement>;
  /** Move to the list of confirmations further down the page. */
  onShowConfirmations: () => void;
}) {
  const items: Item[] = [];

  const unbatched = batchablePayments(db);
  if (unbatched.length > 0) {
    const n = unbatched.length;
    items.push({
      key: 'batches',
      text: <>
        <strong>{n} {n === 1 ? 'check or cash payment is' : 'check and cash payments are'} not yet in a deposit</strong>
        {' '}({formatCents(sumCents(unbatched.map(effectiveCents)))} in total).
      </>,
      action: go('/batches', 'Prepare a deposit on Deposits'),
    });
  }

  const toReview = paymentsNeedingReview(db).length;
  if (toReview > 0) {
    items.push({
      key: 'review',
      text: <>
        <strong>{toReview} {toReview === 1 ? 'payment needs' : 'payments need'} a person confirmed</strong>, so that
        the right person&rsquo;s balance goes down.
      </>,
      action: go('/transactions', 'Open the Payments Ledger'),
    });
  }

  const duplicateGroups = possibleDuplicates(db);
  if (duplicateGroups.length > 0) {
    const names = duplicateGroups.length;
    const records = duplicateGroups.reduce((n, g) => n + g.length, 0);
    items.push({
      key: 'duplicates',
      text: <>
        <strong>{names} {names === 1 ? 'name appears' : 'names appear'} more than once in the directory</strong>
        {' '}({records} records). They may be one person entered twice, or different people who share a name.
      </>,
      action: go('/students', 'Review on Students'),
    });
  }

  const unsent = unsentConfirmations(db).length;
  if (unsent > 0) {
    items.push({
      key: 'confirmations',
      text: <>
        <strong>{unsent} {unsent === 1 ? 'registration has' : 'registrations have'} not had a confirmation sent.</strong>
      </>,
      action: (
        <button type="button" className={ACTION} onClick={onShowConfirmations}>
          Go to the confirmations to send<ArrowRight className="w-4 h-4 rotate-90" aria-hidden="true" />
        </button>
      ),
    });
  }

  const crowded = activeCourses(db)
    .map(course => ({ course, enrolled: enrolledCount(db, course.id) }))
    .filter(c => c.enrolled >= c.course.capacity);
  if (crowded.length > 0) {
    const over = crowded.filter(c => c.enrolled > c.course.capacity).length;
    const n = crowded.length;
    items.push({
      key: 'full',
      text: <>
        <strong>
          {n} {n === 1 ? 'class is' : 'classes are'} full{over > 0 ? ` (${over} over capacity)` : ''}:
        </strong>{' '}
        {crowded.map(c => `${c.course.title} (${c.enrolled} enrolled, room for ${c.course.capacity})`).join('; ')}.
      </>,
      action: go('/offerings', 'Change capacity on Offerings'),
    });
  }

  // The same rule as the reminder at the foot of the menu: only the school's own records (never the
  // demonstration data), only when something has changed since the last backup, and only when that
  // backup is a week old or was never made.
  const backup = backupStatus(db.meta);
  if (backup.overdue) {
    items.push({
      key: 'backup',
      text: <>
        <strong>There are changes that are not in a backup.</strong>{' '}
        {db.meta.lastBackupAt
          ? `${backup.text}.`
          : 'No backup has been made yet. A backup is the only copy of your records outside this device.'}
      </>,
      action: go('/data', 'Make a backup on Data & Backup'),
    });
  }

  return (
    <section className="card" aria-labelledby="attention-heading">
      <h2 id="attention-heading" ref={headingRef} tabIndex={-1} className="text-lg font-semibold text-gray-900">
        Needs attention
      </h2>
      {items.length === 0 ? (
        <p className="mt-2 flex items-start gap-2 text-base text-gray-900">
          <CheckCircle2 className="w-5 h-5 mt-0.5 shrink-0 text-green-800" aria-hidden="true" />
          Nothing needs attention right now.
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-gray-200">
          {items.map(item => (
            <li key={item.key} className="py-2 flex flex-col gap-x-6 sm:flex-row sm:items-center sm:justify-between">
              <p className="flex items-start gap-2 text-base text-gray-900">
                <AlertTriangle className="w-5 h-5 mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
                <span>{item.text}</span>
              </p>
              <span className="shrink-0 pl-7 sm:pl-0">{item.action}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
