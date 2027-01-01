import { useMemo, useState } from 'react';
import { ClipboardList, RefreshCw } from 'lucide-react';
import type { Message } from '../../../core/model';
import { useQuery } from '../../../core/react';
import type { Sending } from '../mail/useSending';
import { MailingDialog } from './MailingDialog';
import { EmptyState, TableBox } from '../../../ui';
import { LoadError, TD, TD_NUM, TH, TH_NUM } from '../reports/shared';
import { PURPOSE_WORDS, STATUS_WORDS } from './logMessage';

const when = (iso: string) => new Date(iso).toLocaleString('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
});

/** Messages so far, newest first, with plain words for what happened to each. */
export function MessageHistory({ sending }: { sending: Sending }) {
  const [open, setOpen] = useState<Message | null>(null);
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
        {sending.on ? 'Every email that Schola sends is listed here, with who got it.'
          : 'After you send an email from your own email program, press “I have sent it” there. It will be listed here.'}
      </EmptyState>
    );
  }
  return (
    <section className="card p-0 overflow-hidden" aria-labelledby="history-heading">
      <div className="px-4 md:px-6 py-4 border-b border-gray-200">
        <h2 id="history-heading" className="text-xl font-semibold text-gray-900">Emails</h2>
        <p className="text-base text-gray-800 mt-1">Newest first.{sending.status && ` Waiting: ${sending.status.waiting}. Sent in the last 24 hours: ${sending.status.sentLastDay}. Could not be delivered: ${sending.status.failed}.`}</p>
        {sending.mail && <button type="button" className="btn-secondary mt-3" onClick={sending.reload}><RefreshCw className="w-5 h-5" aria-hidden="true" />Look again</button>}
      </div>
      <TableBox>
        <table className="w-full">
          <caption className="sr-only">Emails, newest first</caption>
          <thead className="bg-gray-50">
            <tr>
              <th scope="col" className={TH}>When</th>
              <th scope="col" className={TH}>Message</th>
              <th scope="col" className={TH_NUM}>People</th>
              <th scope="col" className={TH}>What happened</th>
              <th scope="col" className={TH}>By</th>
              {sending.mail && <th scope="col"><span className="sr-only">Details</span></th>}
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
                  {m.status !== 'handed-off' && m.error && <span className="block text-red-800">{m.error}</span>}
                </td>
                <td className={TD}>{(m.sentByUserId && names.get(m.sentByUserId)) || (m.status === 'handed-off' ? '—' : 'Schola')}</td>
                {sending.mail && <td className={TD}>{m.status !== 'handed-off' && <button type="button" className="btn-secondary" onClick={() => setOpen(m)}>Open<span className="sr-only">: {m.subject}, {when(m.createdAt)}</span></button>}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </TableBox>
      {open && sending.mail && <MailingDialog message={messages.data.find(m => m.id === open.id) ?? open} mail={sending.mail} onChanged={sending.reload} onClose={() => setOpen(null)} />}
    </section>
  );
}
