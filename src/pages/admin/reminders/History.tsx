import { useMemo } from 'react';
import { ClipboardList } from 'lucide-react';
import { useQuery } from '../../../core/react';
import { EmptyState } from '../../../ui';
import { LoadError, TD, TD_NUM, TH, TH_NUM } from '../reports/shared';
import { PURPOSE_WORDS, STATUS_WORDS } from './logMessage';

const when = (iso: string) => new Date(iso).toLocaleString('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
});

/** Messages recorded so far, newest first, with plain words for what happened to each. */
export function MessageHistory() {
  const messages = useQuery('messages');
  // Names of the staff who recorded them; an account that may not list users just sees no names.
  const users = useQuery('users');
  const names = useMemo(() => new Map(users.data.map(u => [u.id, u.displayName])), [users.data]);
  const rows = useMemo(() => [...messages.data].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [messages.data]);

  if (messages.error) return <LoadError what="the message history" error={messages.error} />;
  if (messages.loading) return <p role="status" className="text-base text-gray-800">Loading the history…</p>;
  if (rows.length === 0) {
    return (
      <EmptyState icon={<ClipboardList className="w-10 h-10" />} title="Nothing recorded yet">
        After you send the weekly email from your own email program, press “I have sent this email” on the first tab.
        It will be listed here.
      </EmptyState>
    );
  }
  return (
    <section className="card p-0 overflow-hidden" aria-labelledby="history-heading">
      <div className="px-4 md:px-6 py-4 border-b border-gray-200">
        <h2 id="history-heading" className="text-xl font-semibold text-gray-900">Messages recorded</h2>
        <p className="text-base text-gray-800 mt-1">Newest first. “Recorded” is when someone noted it here.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full">
          <caption className="sr-only">Messages recorded, newest first</caption>
          <thead className="bg-gray-50">
            <tr>
              <th scope="col" className={TH}>Recorded</th>
              <th scope="col" className={TH}>Message</th>
              <th scope="col" className={TH_NUM}>People</th>
              <th scope="col" className={TH}>What happened</th>
              <th scope="col" className={TH}>Recorded by</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {rows.map(m => (
              <tr key={m.id}>
                <th scope="row" className={`${TD} text-left font-semibold whitespace-nowrap`}>{when(m.createdAt)}</th>
                <td className={TD}>
                  <span className="block font-semibold">{PURPOSE_WORDS[m.purpose] ?? m.purpose}</span>
                  {m.subject && <span className="block">{m.subject}</span>}
                </td>
                <td className={TD_NUM}>{m.recipientCount}</td>
                <td className={TD}>
                  {STATUS_WORDS[m.status] ?? m.status}
                  {m.status === 'sent' && m.sentAt && <span className="block text-gray-700">Sent {when(m.sentAt)}</span>}
                  {m.status === 'failed' && m.error && <span className="block text-red-800">{m.error}</span>}
                </td>
                <td className={TD}>{(m.sentByUserId && names.get(m.sentByUserId)) || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
