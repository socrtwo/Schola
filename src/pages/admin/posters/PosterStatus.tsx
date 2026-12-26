/** Whether a poster is approved: publicity asks, the program chair approves or asks for changes. */
import { useState } from 'react';
import { recordAudit } from '../../../core/audit';
import type { Offering, PosterApproval } from '../../../core/model';
import { useAuth, useStore } from '../../../core/react';
import { formatDate, localISODate } from '../../../core/text';
import { Modal, TextAreaField, useSave } from '../../../ui';

export function PosterStatus({ offering: o, mayAsk, mayApprove }: { offering: Offering; mayAsk: boolean; mayApprove: boolean }) {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const p = o.poster;

  const set = async (status: PosterApproval['status'], why = '') => {
    const poster: PosterApproval = { status, byName: user?.displayName || user?.email || 'Staff', on: localISODate(), ...(why.trim() ? { note: why.trim() } : {}) };
    const did = { asked: 'Asked for approval of', approved: 'Approved', changes: 'Asked for changes to' }[status];
    return (await save(async () => {
      await store.collection('offerings').update(o.id, { poster }, { expectedVersion: o.version });
      await recordAudit(store, user, { action: 'update', collection: 'offerings', recordId: o.id, summary: `${did} the poster for “${o.title}”${why.trim() ? `: ${why.trim()}` : '.'}` });
    }, { asked: 'Asked for approval. Tell the program chair: Schola does not send a message.', approved: 'Approved.', changes: 'Noted. Tell the publicity chair: Schola does not send a message.' }[status])).ok;
  };
  const words = !p ? 'Not approved yet' : p.status === 'approved' ? `Approved by ${p.byName}, ${formatDate(p.on)}`
    : p.status === 'asked' ? `Waiting for approval since ${formatDate(p.on)}` : `Changes wanted by ${p.byName}, ${formatDate(p.on)}: ${p.note ?? ''}`;
  const hidden = <span className="sr-only"> the poster for {o.title}</span>;

  return (
    <div className="space-y-2">
      <p className={`text-base ${p?.status === 'approved' ? 'text-green-900 font-semibold' : 'text-gray-800'}`}>{words}</p>
      <div className="flex flex-wrap gap-2">
        {mayAsk && !mayApprove && (!p || p.status === 'changes') && <button type="button" className="btn-secondary" onClick={() => void set('asked')}>Ask for approval<span className="sr-only"> of the poster for {o.title}</span></button>}
        {mayApprove && p?.status !== 'approved' && <button type="button" className="btn-secondary" onClick={() => void set('approved')}>Approve{hidden}</button>}
        {mayApprove && p?.status !== 'changes' && <button type="button" className="btn-ghost" onClick={() => { setNote(''); setError(null); setAsking(true); }}>Ask for changes<span className="sr-only"> to the poster for {o.title}</span></button>}
      </div>
      {asking && (
        <Modal title={`Changes to the poster for “${o.title}”`} onClose={() => setAsking(false)}
          footer={<>
            <button type="button" className="btn-secondary" onClick={() => setAsking(false)}>Cancel</button>
            <button type="button" className="btn-primary" onClick={async () => { if (!note.trim()) { setError('Say what should change.'); return; } if (await set('changes', note)) setAsking(false); }}>Save</button>
          </>}>
          <TextAreaField label="What should change?" rows={3} value={note} onChange={e => { setNote(e.target.value); setError(null); }} error={error} data-autofocus />
        </Modal>
      )}
    </div>
  );
}
