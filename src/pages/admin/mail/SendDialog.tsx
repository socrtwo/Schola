/**
 * Look at an email, then send it: from the school's account when the server
 * sends, otherwise from the staff member's own program. Schola says "on the
 * way" only when the server took it, and "sent" only when staff say so.
 */
import { useMemo, useState } from 'react';
import { Check, Send } from 'lucide-react';
import type { Group } from '../../../core/mail/group';
import type { MailContent, MailRequest } from '../../../core/mail/types';
import { Modal, Notice, TextAreaField } from '../../../ui';
import { MailPreview } from './MailPreview';
import { OwnProgram } from './OwnProgram';
import { cannotWords, emails, useSend, type Sending } from './useSending';

interface Props {
  title: string;
  /** null: this account may not see who it is; the server knows. */
  to: Group | null;
  content: (note: string) => MailContent | null;
  request: (note: string) => MailRequest;
  /** Staff may add a sentence of their own. */
  withNote?: boolean;
  sending: Sending;
  /** They sent it themselves; resolves to false when that could not be recorded. */
  onOwn?: () => Promise<boolean>;
  /** The server took it. */
  onSent?: () => void;
  onClose: () => void;
}

export function SendDialog({ title, to, content, request, withNote, sending, onOwn, onSent, onClose }: Props) {
  const [note, setNote] = useState('');
  const [own, setOwn] = useState(!sending.on && !!to);
  const [noting, setNoting] = useState(false);
  const { busy, send } = useSend(sending.reload);
  const mail = useMemo(() => content(note), [content, note]);
  const list = to?.to ?? [];
  const cannot = to?.cannot ?? [];
  const n = list.length;
  const name = n === 1 ? list[0].name : undefined;
  return (
    <Modal title={title} onClose={onClose} size="lg" dismissible={!busy && !noting}
      footer={<>
        <button type="button" className="btn-secondary" onClick={onClose} disabled={busy || noting}>{own ? 'Close' : 'Do not send'}</button>
        {own && onOwn && n > 0 && (
          <button type="button" className="btn-primary" disabled={noting} onClick={async () => { setNoting(true); const ok = await onOwn(); setNoting(false); if (ok) onClose(); }}>
            <Check className="w-5 h-5" aria-hidden="true" />I have sent it
          </button>
        )}
        {!own && (
          <button type="button" className="btn-primary" disabled={busy || (!!to && !n) || !mail} onClick={async () => { const out = await send(request(note)); if (out?.queued) onSent?.(); if (out) onClose(); }}>
            <Send className="w-5 h-5" aria-hidden="true" />{busy ? 'Handing it over…' : !to || n === 1 ? 'Send it now' : `Send ${emails(n)} now`}
          </button>
        )}
      </>}>
      <div className="space-y-4">
        {!to && <p className="text-base">To everybody it concerns who can be emailed, from the school's email account. Afterwards you see how many that were.</p>}
        {n > 0 && <p className="text-base">To <strong>{n === 1 ? `${list[0].name}, ${list[0].email}` : `${n} addresses`}</strong>{own ? '.' : ', from the school\'s email account.'}</p>}
        {cannot.length > 0 && <Notice tone="warning">Cannot be emailed: {cannotWords(cannot, 12)}.</Notice>}
        {to && n === 0 && !cannot.length && <Notice tone="info">There is nobody to write to.</Notice>}
        {withNote && <TextAreaField label="A sentence of your own" optional rows={2} value={note} onChange={e => setNote(e.target.value)} help="It is put into the email, under the list." />}
        {mail && <MailPreview content={mail} name={name} />}
        {own && mail && n > 0 && <OwnProgram content={mail} to={list} />}
        {!own && n > 0 && <button type="button" className="btn-ghost" onClick={() => setOwn(true)}>Send it from my own email program instead</button>}
      </div>
    </Modal>
  );
}
