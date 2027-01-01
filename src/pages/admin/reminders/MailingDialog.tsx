/** One email of the history: who got it, who did not and why, and the email itself. */
import { useCallback, useEffect, useState } from 'react';
import { RotateCcw, Square } from 'lucide-react';
import { describeError } from '../../../core/errors';
import type { Delivery, DeliveryStatus, MailContent, MailService } from '../../../core/mail/types';
import type { Message } from '../../../core/model';
import { usePermission } from '../../../core/react';
import { Modal, Notice, TableBox, useSave } from '../../../ui';
import { MailPreview } from '../mail/MailPreview';
import { emails } from '../mail/useSending';
import { TD, TH } from '../reports/shared';

const WORDS: Record<DeliveryStatus, string> = {
  waiting: 'Waiting', sending: 'Going out now', sent: 'Sent', failed: 'Not delivered', stopped: 'Stopped',
};
const at = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function MailingDialog({ message, mail, onChanged, onClose }: { message: Message; mail: MailService; onChanged: () => void; onClose: () => void }) {
  const save = useSave();
  // The database asks for the same permissions.
  const mayChange = [usePermission('communications.send'), usePermission('registrations.edit')].some(Boolean);
  const [list, setList] = useState<Delivery[] | null>(null);
  const [content, setContent] = useState<{ mail: MailContent | null; why?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setList(await mail.deliveries(message.id)); setError(null); } catch (err) { setError(describeError(err)); }
  }, [mail, message.id]);
  useEffect(() => { void load(); }, [load, message.status]);
  useEffect(() => {
    let alive = true;
    mail.content(message.id).then(c => { if (alive) setContent({ mail: c }); }, err => { if (alive) setContent({ mail: null, why: describeError(err) }); });
    return () => { alive = false; };
  }, [mail, message.id]);

  const count = (s: DeliveryStatus) => list?.filter(d => d.status === s).length ?? 0;
  const change = async (work: () => Promise<number>, words: (n: number) => string) => {
    setBusy(true);
    await save(work, words);
    await load();
    onChanged();
    setBusy(false);
  };

  return (
    <Modal title={message.subject || 'Email'} size="xl" onClose={onClose}
      footer={<>
        {mayChange && count('waiting') > 0 && (
          <button type="button" className="btn-danger" disabled={busy} onClick={() => void change(() => mail.stop(message.id), n => `${emails(n)} stopped. What was already sent cannot be taken back.`)}>
            <Square className="w-5 h-5" aria-hidden="true" />Stop the {count('waiting')} still waiting
          </button>
        )}
        {mayChange && count('failed') + count('stopped') > 0 && (
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => void change(() => mail.retry(message.id), n => (n ? `${emails(n)} will be tried again now.` : 'There was nothing to try again.'))}>
            <RotateCcw className="w-5 h-5" aria-hidden="true" />Try the others again
          </button>
        )}
        <button type="button" className="btn-primary" onClick={onClose}>Close</button>
      </>}>
      <div className="space-y-4">
        {error && <Notice tone="danger" title="It could not be looked up">{error}</Notice>}
        {!list && !error && <p role="status" className="text-base">Looking it up…</p>}
        {list && list.length === 0 && <p className="text-base">The list of who got it is kept for a year; it is no longer there.</p>}
        {list && list.length > 0 && (
          <>
            <p className="text-base" aria-live="polite">{(Object.keys(WORDS) as DeliveryStatus[]).filter(s => count(s)).map(s => `${WORDS[s]}: ${count(s)}`).join('. ')}.</p>
            <TableBox>
              <table className="w-full">
                <caption className="sr-only">Who it went to</caption>
                <thead className="bg-gray-50"><tr>{['Name', 'Email', 'What happened'].map(h => <th key={h} scope="col" className={TH}>{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-gray-200">
                  {list.map(d => (
                    <tr key={d.id}>
                      <td data-main className={`${TD} font-semibold`}>{d.name || '—'}</td>
                      <td className={TD}>{d.email}</td>
                      <td className={TD}>{WORDS[d.status]}{d.sentAt && ` ${at(d.sentAt)}`}{d.error && <span className={`block ${d.status === 'waiting' ? 'text-gray-700' : 'text-red-800'}`}>{d.error}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableBox>
            <p className="text-sm text-gray-700">“Sent” means that the school's mail account took the email. If an address does not exist, the answer about that comes to the mailbox of the school's account.</p>
          </>
        )}
        {content?.mail && <MailPreview content={content.mail} name={list?.length === 1 ? list[0].name : undefined} />}
        {content?.why && <p className="text-base text-gray-800">{content.why}</p>}
      </div>
    </Modal>
  );
}
