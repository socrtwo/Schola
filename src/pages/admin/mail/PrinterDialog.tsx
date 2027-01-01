/**
 * Emails a PDF to whoever prints for the school. The file is kept with the
 * records until it has gone out; files from earlier times are cleared away.
 */
import { useState } from 'react';
import { Download, Mail, Send } from 'lucide-react';
import { Link } from 'react-router-dom';
import { describeError } from '../../../core/errors';
import { sendableAddress } from '../../../core/mail/needs';
import type { ID, Settings } from '../../../core/model';
import { dropFile, storeFile } from '../../../core/pictures';
import { usePermission, useStore } from '../../../core/react';
import type { DataStore } from '../../../core/store';
import { MAILTO_LIMIT } from '../../../core/weekly';
import { Modal, Notice, TextAreaField, TextField, useToast } from '../../../ui';
import { PDF_TYPE, useSaveFile } from '../../../ui/download';
import { useSend, useSending } from './useSending';

/** An email to the printer is given up after seven days; a day more, and its file is not needed. */
const KEEP_MS = 8 * 86_400_000;

async function clearOld(store: DataStore): Promise<void> {
  try {
    const old = await store.collection('attachments').list({ where: { purpose: 'other', createdAt: { lte: new Date(Date.now() - KEEP_MS).toISOString() } } });
    for (const f of old) if (!f.offeringId && !f.presenterId) await dropFile(store, f.id);
  } catch { /* Left for the next time. */ }
}

export function PrinterDialog({ what, settings, file, kept, onClose }: {
  /** "the posters for …", "the Fall 2031 catalog" */
  what: string;
  settings: Settings;
  /** Makes the PDF. Null when it could not be made (and that was said). */
  file: () => Promise<{ name: string; bytes: Uint8Array } | null>;
  /** The file is kept with the records already. */
  kept?: ID | null;
  onClose: () => void;
}) {
  const store = useStore();
  const toast = useToast();
  const saveFile = useSaveFile();
  const sending = useSending();
  const { busy, send } = useSend(sending.reload);
  const maySettings = usePermission('settings.manage');
  const mayKeep = [usePermission('publicity.edit'), usePermission('catalog.edit')].some(Boolean);
  const { printerName, printerEmail } = settings.communications;
  const address = sendableAddress(printerEmail);
  const [subject, setSubject] = useState(`${settings.org.name.trim() || 'Printing'}: ${what}`);
  const [text, setText] = useState(`Dear ${printerName?.trim() || 'printer'},\n\nAttached is a PDF file with ${what}. Please print it, and let us know when it is ready or if anything is not clear.\n\nThank you.`);
  const [making, setMaking] = useState(false);
  const itself = sending.on && (!!kept || (!!store.blobs && mayKeep));
  const working = making || busy;

  const submit = async () => {
    setMaking(true);
    let id = kept ?? null;
    let fresh: ID | null = null;
    try {
      if (!id) {
        const made = await file();
        if (!made) return;
        await clearOld(store);
        id = (await storeFile(store, new Blob([made.bytes as BlobPart], { type: PDF_TYPE }), { name: made.name, purpose: 'other' })).id;
        fresh = id;
      }
      const out = await send({ kind: 'printer', subject: subject.trim(), text: text.trim(), attachmentIds: [id] });
      if (out?.queued) onClose(); else if (fresh) await dropFile(store, fresh);
    } catch (err) {
      toast.error(describeError(err), 'Not sent.');
    } finally {
      setMaking(false);
    }
  };
  const save = async () => {
    setMaking(true);
    try {
      const made = await file();
      if (made) await saveFile(made.name, made.bytes, PDF_TYPE);
    } catch (err) { toast.error(describeError(err), 'Not saved.'); }
    setMaking(false);
  };
  const link = address && `mailto:${encodeURIComponent(address).replace(/%40/g, '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text.replace(/\n/g, '\r\n'))}`;

  return (
    <Modal title={`Send ${what} to the printer`} size="lg" onClose={onClose} dismissible={!working}
      footer={<>
        <button type="button" className="btn-secondary" onClick={onClose} disabled={working}>{itself ? 'Do not send' : 'Close'}</button>
        {itself && address && <button type="button" className="btn-primary" disabled={working || !subject.trim() || !text.trim()} onClick={() => void submit()}>
          <Send className="w-5 h-5" aria-hidden="true" />{making && !busy ? 'Making the PDF…' : busy ? 'Handing it over…' : 'Send it now'}
        </button>}
      </>}>
      <div className="space-y-4">
        {!address ? (
          <Notice tone="warning" title="The printer's email address is missing">
            {maySettings ? <>Enter it in <Link to="/admin/settings?tab=communications" className="underline font-semibold">Settings, under Email</Link>.</> : 'Ask an administrator to enter it in Settings, under Email.'}
          </Notice>
        ) : (
          <>
            <p className="text-base">To <strong>{printerName?.trim() ? `${printerName.trim()}, ${address}` : address}</strong>{itself && ', from the school\'s email account, with the PDF attached'}.</p>
            <TextField label="Subject" value={subject} onChange={e => setSubject(e.target.value)} autoComplete="off" />
            <TextAreaField label="Text" rows={6} value={text} onChange={e => setText(e.target.value)} />
            {!sending.loading && !itself && (
              <>
                <Notice tone="info" title="You send this one yourself">Save the PDF first. Then open your email program and attach the file there; Schola cannot do that for you{sending.mail ? ' while sending is switched off' : ' in this storage mode'}.</Notice>
                <p className="flex flex-wrap gap-3">
                  <button type="button" className="btn-secondary" disabled={working} onClick={() => void save()}><Download className="w-5 h-5" aria-hidden="true" />{making ? 'Making the PDF…' : '1. Save the PDF'}</button>
                  {link && link.length <= MAILTO_LIMIT && <a href={link} className="btn-primary"><Mail className="w-5 h-5" aria-hidden="true" />2. Open in my email program</a>}
                </p>
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
