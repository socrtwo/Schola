import { useState } from 'react';
import { Plus, Video as VideoIcon } from 'lucide-react';
import { recordAudit } from '../../../core/audit';
import type { Offering, Term, Video } from '../../../core/model';
import { useAuth, useQuery, useStore } from '../../../core/react';
import { safeWebAddress } from '../../../core/site';
import { formatDate, isISODate } from '../../../core/text';
import { CheckboxField, ConfirmDialog, EmptyState, SelectField, TextAreaField, TextField, useSave } from '../../../ui';
import { FormShell } from '../../shared/forms/FormShell';
import { useRecordForm } from '../../shared/forms/useRecordForm';
import { LoadError, offeringLabel, TableCard, TD, TH } from '../reports/shared';

export function VideosTab() {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const videos = useQuery('videos');
  const offerings = useQuery('offerings');
  const terms = useQuery('terms');
  const [form, setForm] = useState<{ video: Video | null } | null>(null);
  const [removing, setRemoving] = useState<Video | null>(null);
  const list = [...videos.data].sort((a, b) => (b.recordedOn ?? '').localeCompare(a.recordedOn ?? '') || a.title.localeCompare(b.title));
  return (
    <div className="space-y-4">
      <p className="text-base text-gray-800">
        Recordings of classes and events, from this and earlier years. Schola does not hold the video itself: put it on a video service such as YouTube or Vimeo, and give its web address here.
      </p>
      <button type="button" className="btn-primary" onClick={() => setForm({ video: null })}><Plus className="w-5 h-5" aria-hidden="true" />Add a recording</button>
      {videos.error && <LoadError what="the recordings" error={videos.error} />}
      {videos.loading ? <p role="status">Loading…</p> : list.length === 0 ? <EmptyState icon={<VideoIcon className="w-10 h-10" />} title="No recordings yet" /> : (
        <TableCard id="videos-table" title={`${list.length} ${list.length === 1 ? 'recording' : 'recordings'}`}>
          <table className="min-w-full">
            <caption className="sr-only">Recordings, newest first</caption>
            <thead className="bg-gray-50"><tr>{['Recorded', 'Title', 'On the website'].map(h => <th key={h} scope="col" className={TH}>{h}</th>)}<th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody className="divide-y divide-gray-200">
              {list.map(v => (
                <tr key={v.id}>
                  <td className={`${TD} whitespace-nowrap`}>{v.recordedOn ? formatDate(v.recordedOn) : ''}</td>
                  <td data-main className={TD}><span className="font-semibold">{v.title}</span>{v.presenterName && <span className="block">{v.presenterName}</span>}</td>
                  <td className={TD}>{v.published ? 'Yes' : v.permissionOnFile ? 'No' : 'No: the presenter has not agreed yet'}</td>
                  <td className={TD}>
                    <div className="flex flex-wrap gap-2 justify-end">
                      <button type="button" className="btn-secondary" onClick={() => setForm({ video: v })}>Change<span className="sr-only"> {v.title}</span></button>
                      <button type="button" className="btn-ghost" onClick={() => setRemoving(v)}>Remove<span className="sr-only"> {v.title}</span></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableCard>
      )}
      {form && <VideoForm video={form.video} offerings={offerings.data} terms={terms.data} onClose={() => setForm(null)} />}
      {removing && (
        <ConfirmDialog title={`Remove “${removing.title}”?`} confirmLabel="Remove it" destructive onCancel={() => setRemoving(null)}
          onConfirm={async () => {
            const out = await save(async () => {
              await store.collection('videos').remove(removing.id, { expectedVersion: removing.version });
              await recordAudit(store, user, { action: 'delete', collection: 'videos', recordId: removing.id, summary: `Removed the recording “${removing.title}” from the list.` });
            }, 'Removed.');
            if (out.ok) setRemoving(null);
          }}>
          <p>It disappears from the website. The video itself stays where it is kept.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

interface Draft { title: string; presenterName: string; description: string; url: string; recordedOn: string; offeringId: string; termId: string; permissionOnFile: boolean; published: boolean }

function VideoForm({ video, offerings, terms, onClose }: { video: Video | null; offerings: readonly Offering[]; terms: readonly Term[]; onClose: () => void }) {
  const presenters = useQuery('presenters');
  const f = useRecordForm<'videos', Draft>({
    collection: 'videos', noun: 'recording', record: video, nameOf: v => `“${v.title}”`, onClose,
    draft: v => ({
      title: v?.title ?? '', presenterName: v?.presenterName ?? '', description: v?.description ?? '', url: v?.url ?? '', recordedOn: v?.recordedOn ?? '',
      offeringId: v?.offeringId ?? '', termId: v?.termId ?? '', permissionOnFile: v?.permissionOnFile ?? false, published: v?.published ?? false,
    }),
    check: d => ({
      title: d.title.trim() ? undefined : 'Enter a title.',
      url: safeWebAddress(d.url) ? undefined : 'Enter the complete web address of the video. It starts with https://',
      recordedOn: d.recordedOn && !isISODate(d.recordedOn) ? 'Enter a real date, or leave it blank.' : undefined,
    }),
    build: d => ({
      title: d.title.trim(), presenterName: d.presenterName.trim() || undefined, description: d.description.trim() || undefined, url: safeWebAddress(d.url)!,
      recordedOn: d.recordedOn || null, offeringId: d.offeringId || null, termId: d.termId || null,
      permissionOnFile: d.permissionOnFile, published: d.published && d.permissionOnFile,
    }),
  });
  const { d, set, text, errors } = f;
  const choose = (id: string) => {
    set('offeringId', id);
    const o = offerings.find(x => x.id === id);
    if (!o) return;
    if (!d.title) set('title', o.title);
    set('termId', o.termId ?? '');
    const names = presenters.data.filter(p => o.presenterIds.includes(p.id)).map(p => p.name).join(', ');
    if (names && !d.presenterName) set('presenterName', names);
  };
  return (
    <FormShell {...f.shell}>
      <SelectField label="Which class or event" optional value={d.offeringId} onChange={e => choose(e.target.value)} help="Fills in the title and the presenter. Leave it blank for something from before Schola.">
        <option value="">Not in the list</option>
        {[...offerings].sort((a, b) => a.title.localeCompare(b.title)).map(o => <option key={o.id} value={o.id}>{offeringLabel(o)}{o.termId ? ` (${terms.find(t => t.id === o.termId)?.name ?? ''})` : ''}</option>)}
      </SelectField>
      <TextField label="Title" value={d.title} onChange={text('title')} error={errors.title} autoComplete="off" data-autofocus />
      <TextField label="Presenter" optional value={d.presenterName} onChange={text('presenterName')} autoComplete="off" />
      <TextField label="Web address of the video" type="url" value={d.url} onChange={text('url')} error={errors.url} autoComplete="off" />
      <TextField label="Recorded on" optional type="date" value={d.recordedOn} onChange={text('recordedOn')} error={errors.recordedOn} />
      <TextAreaField label="What it is about" optional rows={4} value={d.description} onChange={text('description')} />
      <CheckboxField label="The presenter agreed to be recorded and shown" checked={d.permissionOnFile} onChange={e => set('permissionOnFile', e.target.checked)} />
      <CheckboxField label="Show it on the website" checked={d.published && d.permissionOnFile} disabled={!d.permissionOnFile} help={d.permissionOnFile ? undefined : 'Possible once the presenter has agreed.'} onChange={e => set('published', e.target.checked)} />
    </FormShell>
  );
}
