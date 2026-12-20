import { useState } from 'react';
import { ClipboardList, Trash2 } from 'lucide-react';
import { formatDate } from '../../domain/text';
import { courseById } from '../../store/enrollments';
import { useDb } from '../../store/hooks';
import { clearReminderLog } from '../../store/misc';
import { ConfirmDialog, EmptyState, useSave } from '../../ui';
import { CHANNEL_WORDS } from './recipients';

const dateTime = (ms: number): string =>
  new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/**
 * Reminders that were prepared on this device and recorded, newest first.
 * (The stored field is called `sentAt`; it is the time the entry was written.
 * Whether a message was sent is not something Schola can know.)
 */
export function LogTab() {
  const db = useDb();
  const save = useSave();
  const [confirmClear, setConfirmClear] = useState(false);

  const rows = [...db.reminderLog].sort((a, b) => b.sentAt - a.sentAt);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-gray-900">Reminder log</h2>
          <p className="text-base text-gray-900 mt-1 max-w-3xl">
            Each line is a reminder that someone prepared here and recorded with “Record this reminder as
            prepared”. Schola hands messages to your mail or messages app and does not send them itself, so
            this log cannot say whether a message actually went out.
          </p>
        </div>
        {rows.length > 0 && (
          <button type="button" className="btn-secondary text-red-800" onClick={() => setConfirmClear(true)}>
            <Trash2 className="w-5 h-5" aria-hidden="true" />Clear the log
          </button>
        )}
      </div>

      {rows.length === 0 ? (
        <EmptyState icon={<ClipboardList className="w-10 h-10" />} title="No reminders recorded yet">
          After you prepare a reminder on the Compose tab, press “Record this reminder as prepared” at the
          bottom of that tab. It will be listed here.
        </EmptyState>
      ) : (
        <div className="card p-0 overflow-hidden">
          <div className="overflow-x-auto" role="region" aria-label="Reminder log table" tabIndex={0}>
            <table className="w-full">
              <caption className="sr-only">Reminders prepared and recorded, newest first</caption>
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th scope="col" className="table-header">Prepared</th>
                  <th scope="col" className="table-header">For the week of</th>
                  <th scope="col" className="table-header">Prepared as</th>
                  <th scope="col" className="table-header">Classes</th>
                  <th scope="col" className="table-header text-right">People</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {rows.map(r => {
                  const titles = r.courseIds.map(id => courseById(db, id)?.title ?? 'an offering that has since been deleted');
                  return (
                    <tr key={r.id} className="align-top">
                      <th scope="row" className="table-cell text-left font-semibold whitespace-nowrap">{dateTime(r.sentAt)}</th>
                      <td className="table-cell whitespace-nowrap">{formatDate(r.weekStart)}</td>
                      <td className="table-cell">{CHANNEL_WORDS[r.channel] ?? r.channel}</td>
                      <td className="table-cell">{titles.length > 0 ? titles.join('; ') : 'No whole class (contacts or individuals only)'}</td>
                      <td className="table-cell text-right tabular-nums">{r.recipientCount}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {confirmClear && (
        <ConfirmDialog
          title="Clear the reminder log?"
          confirmLabel="Clear the log"
          destructive
          onConfirm={() => {
            const out = save(draft => clearReminderLog(draft), 'The reminder log was cleared.');
            if (out.ok) setConfirmClear(false);
          }}
          onCancel={() => setConfirmClear(false)}
        >
          <p>
            All {rows.length} {rows.length === 1 ? 'entry' : 'entries'} will be removed. The “next reminder due” date
            is worked out from this log, so it will start again from the next reminder you record. This cannot be undone.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
