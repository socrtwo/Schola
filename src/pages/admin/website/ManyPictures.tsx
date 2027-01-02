/** Pictures for many offerings at once: files, or one ZIP file, named after the numbers of the offerings. */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Images } from 'lucide-react';
import { recordAudit } from '../../../core/audit';
import { describeError } from '../../../core/errors';
import { isPictureFile, placeFor } from '../../../core/manyPictures';
import { SETTINGS_ID, type ID, type Offering } from '../../../core/model';
import { useAuth, usePermission, useQuery, useSettings, useStore } from '../../../core/react';
import { homeContent } from '../../../core/site';
import { localISODate } from '../../../core/text';
import { Modal, Notice, pictureDraft, saveWithPicture, SelectField, useToast, type PictureDraft } from '../../../ui';
import { defaultTermKey, TERM_NONE } from '../reports/shared';
import { pictureFields } from '../offerings/picture';

interface Row { id: number; name: string; draft: PictureDraft; /** An offering's id, "website", or "" = left out. */ to: string }
const WEBSITE = 'website';
const MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };

/** The pictures among the chosen files, also those inside ZIP files. */
async function picturesIn(files: readonly File[]): Promise<{ name: string; blob: Blob }[]> {
  const out: { name: string; blob: Blob }[] = [];
  for (const f of files) {
    if (!/\.zip$/i.test(f.name)) { out.push({ name: f.name, blob: f }); continue; }
    const { unzipSync } = await import('fflate');
    const inside = unzipSync(new Uint8Array(await f.arrayBuffer()), { filter: x => isPictureFile(x.name) });
    for (const [name, bytes] of Object.entries(inside)) out.push({ name, blob: new Blob([bytes as BlobPart], { type: MIME[name.split('.').pop()!.toLowerCase()] }) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

export function ManyPicturesButton() {
  const store = useStore();
  const edit = usePermission('offerings.edit');
  const catalog = usePermission('catalog.edit');
  const [open, setOpen] = useState(false);
  if (!store.blobs || !(edit || catalog)) return null;
  return (
    <>
      <button type="button" className="btn-primary" onClick={() => setOpen(true)}><Images className="w-5 h-5" aria-hidden="true" />Add many pictures at once</button>
      {open && <ManyPictures onClose={() => setOpen(false)} />}
    </>
  );
}

function ManyPictures({ onClose }: { onClose: () => void }) {
  const store = useStore();
  const { user } = useAuth();
  const toast = useToast();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const settings = useSettings();
  const terms = useQuery('terms');
  const all = useQuery('offerings');
  const site = usePermission('site.edit');
  const [choice, setChoice] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const termKey = choice ?? defaultTermKey(terms.data, settings.data, localISODate());
  const offerings = useMemo(() => all.data.filter(o => (o.termId ?? TERM_NONE) === termKey && o.status !== 'archived')
    .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true })), [all.data, termKey]);
  const sources = useRef<string[]>([]);
  useEffect(() => () => sources.current.forEach(URL.revokeObjectURL), []);

  const place = (name: string, among: readonly Offering[]): string => {
    const p = placeFor(name, among);
    return p === 'website' ? (site ? WEBSITE : '') : p?.offeringId ?? '';
  };
  const take = async (files: File[]) => {
    if (!files.length) return;
    setProblems([]);
    setBusy('Opening the pictures…');
    const failed: string[] = [];
    const added: Row[] = [];
    try {
      const found = await picturesIn(files);
      if (!found.length) failed.push('There are no pictures (JPEG, PNG, WebP or GIF) in this file.');
      const { preparePicture } = await import('../../../files/pictures');
      for (const [i, f] of found.entries()) {
        setBusy(`Opening picture ${i + 1} of ${found.length}…`);
        try {
          const { blob } = await preparePicture(f.blob);
          const src = URL.createObjectURL(blob);
          sources.current.push(src);
          const short = f.name.split('/').pop()!;
          added.push({ id: Date.now() + i, name: short, to: place(f.name, offerings), draft: { ...pictureDraft(null), file: { name: short.replace(/\.[^.]*$/, blob.type === 'image/png' ? '.png' : '.jpg'), blob, src } } });
        } catch (err) { failed.push(`${f.name}: ${describeError(err)}`); }
      }
    } catch (err) { failed.push(`The file could not be opened: ${describeError(err)}`); }
    setRows(r => [...r, ...added]);
    setProblems(failed);
    setBusy(null);
  };
  const changeTerm = (key: string) => {
    setChoice(key);
    const among = all.data.filter(o => (o.termId ?? TERM_NONE) === key && o.status !== 'archived');
    setRows(r => r.map(x => ({ ...x, to: place(x.name, among) })));
  };

  const chosen = rows.filter(r => r.to);
  const twice = new Set(chosen.map(r => r.to).filter((t, i, a) => a.indexOf(t) !== i));
  const nameOf = (to: string) => { const o = offerings.find(x => x.id === to); return to === WEBSITE ? 'the first page of the website' : o ? `No. ${o.number} ${o.title}` : 'an offering that is gone'; };

  const saveAll = async () => {
    setProblems([]);
    const done: number[] = [];
    const failed: string[] = [];
    for (const [i, r] of chosen.entries()) {
      setBusy(`Saving picture ${i + 1} of ${chosen.length}…`);
      try {
        if (r.to === WEBSITE) {
          const now = await store.collection('settings').get(SETTINGS_ID);
          if (!now) throw new Error('The school has not been set up yet.');
          const home = homeContent(now);
          await saveWithPicture(store, r.draft, { purpose: 'image' }, home.pictureAttachmentId, at => store.collection('settings').update(SETTINGS_ID, {
            home: { ...home, pictureAttachmentId: at.attachmentId, pictureUrl: undefined, pictureAlt: 'Cover of the catalog' },
          }, { expectedVersion: now.version }));
        } else {
          const o = await store.collection('offerings').get(r.to as ID);
          if (!o) throw new Error('The offering is gone.');
          await saveWithPicture(store, r.draft, { purpose: 'image', offeringId: o.id }, o.imageAttachmentId,
            at => store.collection('offerings').update(o.id, pictureFields(at, o), { expectedVersion: o.version }));
        }
        done.push(r.id);
      } catch (err) { failed.push(`${r.name} (${nameOf(r.to)}): ${describeError(err)}`); }
    }
    if (done.length) {
      await recordAudit(store, user, { action: 'update', collection: 'offerings', summary: `Added ${done.length} ${done.length === 1 ? 'picture' : 'pictures'} at once.` }).catch(() => undefined);
      toast.success(`${done.length} ${done.length === 1 ? 'picture' : 'pictures'} saved.`);
    }
    setBusy(null);
    if (!failed.length) { onClose(); return; }
    setRows(rs => rs.filter(r => !done.includes(r.id)));
    setProblems(failed);
  };

  return (
    <Modal title="Add many pictures at once" size="xl" onClose={onClose} dismissible={!busy}
      footer={(
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={!!busy}>Cancel</button>
          <button type="button" className="btn-primary" onClick={() => void saveAll()} disabled={!!busy || !chosen.length || twice.size > 0}>
            {chosen.length ? `Save ${chosen.length} ${chosen.length === 1 ? 'picture' : 'pictures'}` : 'Save'}
          </button>
        </>
      )}>
      <div className="space-y-4">
        <p className="text-base">Name each file after the number of the class or event, for example <strong>201.jpg</strong>, and the cover of the catalog <strong>cover.jpg</strong>. Choose all the files, or one ZIP file with all of them in it. Use only pictures the school may use.</p>
        <SelectField label="Term" value={termKey} onChange={e => changeTerm(e.target.value)} disabled={!!busy} className="sm:max-w-sm">
          {terms.data.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          <option value={TERM_NONE}>Without a term</option>
        </SelectField>
        <div>
          <button type="button" className="btn-secondary" onClick={() => input.current?.click()} disabled={!!busy || all.loading}><Images className="w-5 h-5" aria-hidden="true" />{rows.length ? 'Choose more files' : 'Choose the files'}</button>
          <input ref={input} type="file" multiple accept="image/*,.zip,application/zip" className="sr-only" tabIndex={-1} aria-label="Choose pictures or a ZIP file"
            onChange={e => { void take([...(e.target.files ?? [])]); e.target.value = ''; }} />
        </div>
        <p role="status" className="text-base font-semibold">{busy ?? (rows.length ? `${chosen.length} of ${rows.length} pictures have a place.` : '')}</p>
        {problems.length > 0 && <Notice tone="danger" title="Not everything worked"><ul className="list-disc pl-5">{problems.map(p => <li key={p}>{p}</li>)}</ul></Notice>}
        {twice.size > 0 && <Notice tone="warning" title="Two pictures for the same place">Leave one of them out: {[...twice].map(nameOf).join('; ')}.</Notice>}
        {rows.length > 0 && (
          <ul className="grid gap-3 sm:grid-cols-2">
            {rows.map(r => {
              const before = offerings.find(o => o.id === r.to);
              return (
                <li key={r.id} className={`flex gap-3 rounded-xl border p-3 ${r.to ? 'border-gray-300' : 'border-amber-500 bg-amber-50'}`}>
                  <img src={r.draft.file!.src} alt="" className="w-24 h-24 object-contain bg-gray-100 rounded shrink-0" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <label htmlFor={`${id}-${r.id}`} className="block text-base font-semibold break-words">{r.name}</label>
                    <select id={`${id}-${r.id}`} className="input" value={r.to} disabled={!!busy} onChange={e => setRows(rs => rs.map(x => (x.id === r.id ? { ...x, to: e.target.value } : x)))}>
                      <option value="">Leave it out</option>
                      {site && <option value={WEBSITE}>First page of the website (cover)</option>}
                      {offerings.map(o => <option key={o.id} value={o.id}>{o.number} {o.title}</option>)}
                    </select>
                    {(before?.imageAttachmentId || before?.imageUrl) && <p className="text-base text-amber-900">Takes the place of the picture it has now.</p>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}
