/** Edits one section of the catalog. */
import { useId, useState, type FormEvent } from 'react';
import { Plus, RefreshCw, Trash2 } from 'lucide-react';
import { recordAudit } from '../../../core/audit';
import { changeCatalog, withSection } from '../../../core/catalog/change';
import { officersFrom, SECTION_INFO, sectionName } from '../../../core/catalog/sections';
import type { CatalogSection, OfferingParts, OfferingsSection, OfficersSection, TextSection } from '../../../core/catalog/types';
import { newId } from '../../../core/ids';
import type { Catalog, Settings } from '../../../core/model';
import { useAuth, useStore } from '../../../core/react';
import {
  CheckboxField, ConfirmDialog, Modal, Notice, pictureDraft, PictureField, saveWithPicture, SelectField, TextAreaField, TextField,
} from '../../../ui';
import { useSaveWithConflict } from '../settings/saving';

const WRITING = 'Leave an empty line between paragraphs. **Two stars** make words bold, *one star* slanted. A line that begins with - is a point of a list, one that begins with ## a small heading.';
const PARTS: Record<keyof OfferingParts, string> = {
  picture: 'Pictures', bio: 'About the presenter', host: 'Who the host is', size: 'Fewest and most people', fee: 'Price',
};

function OfferingsFields({ s, set, settings, limited }: { s: OfferingsSection; set: (p: Partial<OfferingsSection>) => void; settings: Settings; limited: boolean }) {
  return (
    <>
      {!limited && <fieldset>
        <legend className="field-label">Kinds of offerings</legend>
        <p className="field-help">Tick none to print every kind that no other section prints.</p>
        <div className="grid sm:grid-cols-2 gap-x-4 gap-y-5 py-2">
          {settings.offeringKinds.map(k => (
            <CheckboxField key={k.key} label={k.label} checked={s.kinds.includes(k.key)}
              onChange={e => set({ kinds: e.target.checked ? [...s.kinds, k.key] : s.kinds.filter(x => x !== k.key) })} />
          ))}
        </div>
      </fieldset>}
      <TextAreaField label="Before the first one" optional rows={3} help={WRITING} value={s.intro} onChange={e => set({ intro: e.target.value })} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="In the order of" value={s.order} onChange={e => set({ order: e.target.value as OfferingsSection['order'] })}>
          <option value="number">their numbers</option>
          <option value="date">their first dates</option>
          <option value="title">their titles</option>
          <option value="own">the position given to each</option>
        </SelectField>
        <SelectField label="On each page" value={String(s.perPage)} onChange={e => set({ perPage: Number(e.target.value) as OfferingsSection['perPage'] })}>
          <option value="0">as many as fit</option>
          <option value="1">one</option>
          <option value="2">two at most</option>
          <option value="3">three at most</option>
        </SelectField>
      </div>
      <fieldset>
        <legend className="field-label">Printed with each</legend>
        <div className="grid sm:grid-cols-2 gap-x-4 gap-y-5 py-2">
          {(Object.keys(PARTS) as (keyof OfferingParts)[]).map(k => <CheckboxField key={k} label={PARTS[k]} checked={s.show[k]} onChange={e => set({ show: { ...s.show, [k]: e.target.checked } })} />)}
        </div>
      </fieldset>
      <CheckboxField label="An offering may go on over the page" help="Saves paper. Otherwise each stays in one piece, and the foot of a page may be empty." checked={s.split} onChange={e => set({ split: e.target.checked })} />
    </>
  );
}

function OfficersFields({ s, set, settings }: { s: OfficersSection; set: (p: Partial<OfficersSection>) => void; settings: Settings }) {
  const now = officersFrom(settings.positions ?? []);
  const change = (id: string, p: Partial<OfficersSection['groups'][number]>) => set({ groups: s.groups.map(g => (g.id === id ? { ...g, ...p } : g)) });
  return (
    <>
      {now.length > 0 && (
        <button type="button" className="btn-secondary" onClick={() => set({ groups: now })}>
          <RefreshCw className="w-5 h-5" aria-hidden="true" />Take the list from the website again
        </button>
      )}
      {s.groups.map((g, i) => (
        <fieldset key={g.id} className="border border-gray-300 rounded-xl p-4 space-y-3">
          <legend className="px-1 text-base font-semibold">List {i + 1}</legend>
          <TextField label="Heading of the list" value={g.title} onChange={e => change(g.id, { title: e.target.value })} autoComplete="off" />
          <TextAreaField label="Names" help="One to a line, for example: A. Example, President" rows={5} value={g.lines} onChange={e => change(g.id, { lines: e.target.value })} />
          <button type="button" className="btn-ghost text-red-800" onClick={() => set({ groups: s.groups.filter(x => x.id !== g.id) })}>
            <Trash2 className="w-5 h-5" aria-hidden="true" />Remove this list<span className="sr-only">: {g.title}</span>
          </button>
        </fieldset>
      ))}
      <button type="button" className="btn-secondary" onClick={() => set({ groups: [...s.groups, { id: newId(), title: '', lines: '' }] })}><Plus className="w-5 h-5" aria-hidden="true" />Add a list</button>
    </>
  );
}

export function SectionForm({ catalog, section, settings, limited, onClose }: {
  catalog: Catalog; section: CatalogSection; settings: Settings;
  /** An administrator lets this person change the words of some sections, not how the catalog is put together. */
  limited: boolean;
  onClose: () => void;
}) {
  const store = useStore();
  const { user } = useAuth();
  const save = useSaveWithConflict();
  const formId = useId();
  const [s, setS] = useState<CatalogSection>(section);
  const [picture, setPicture] = useState(() => pictureDraft(section.type === 'text' ? section.picture : null));
  const [preparing, setPreparing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [discard, setDiscard] = useState(false);
  const set = (p: Partial<CatalogSection>) => setS(x => ({ ...x, ...p }) as CatalogSection);
  const policy = s.type === 'text' && s.policyId ? settings.policies.find(p => p.id === s.policyId) : undefined;
  const oldPicture = section.type === 'text' ? section.picture?.attachmentId ?? null : null;
  const newPicture = !!picture.file || picture.attachmentId !== oldPicture || picture.url.trim() !== (section.type === 'text' ? section.picture?.url ?? '' : '');
  const dirty = newPicture || JSON.stringify(s) !== JSON.stringify(section);
  const info = SECTION_INFO[s.type];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving || preparing) return;
    if (!dirty) { onClose(); return; }
    if (picture.url.trim() && !/^https:\/\//i.test(picture.url.trim())) { setProblem('The picture address must be a web address starting with https://.'); return; }
    setSaving(true);
    setProblem(null);
    // Somebody has to read it again.
    const next = { ...s, heading: s.heading.trim(), checked: null } as CatalogSection;
    const r = await save(() => saveWithPicture(store, picture, { purpose: 'catalog' }, oldPicture, at => changeCatalog(store, catalog.id, latest => withSection(latest, section,
      next.type === 'text' ? { ...next, picture: at.attachmentId || at.url ? { attachmentId: at.attachmentId, ...(at.url ? { url: at.url } : {}) } : null } : next))), `Saved “${sectionName(next)}”.`);
    setSaving(false);
    if (r.ok) {
      await recordAudit(store, user, { action: 'update', collection: 'catalogs', recordId: catalog.id, summary: `Edited “${sectionName(next)}” in the ${catalog.name}.` });
      onClose();
      return;
    }
    setProblem(r.conflict ? 'Somebody else changed this section while you were working on it. Nothing was saved. Copy what you wrote, close this window, and open the section again.' : r.error ?? 'Nothing was saved.');
  };
  const close = () => { if (!saving) { if (dirty) setDiscard(true); else onClose(); } };

  return (
    <>
      <Modal title={`Edit “${sectionName(section)}”`} size="xl" onClose={close} dismissible={!saving}
        footer={<>
          <button type="button" className="btn-secondary" onClick={close} disabled={saving}>Cancel</button>
          <button type="submit" form={formId} className="btn-primary" disabled={saving || preparing}>{saving ? 'Saving…' : preparing ? 'Preparing the picture…' : 'Save'}</button>
        </>}>
        <form id={formId} onSubmit={submit} noValidate className="space-y-5">
          <p className="text-base text-gray-800">{info.about}</p>
          {problem && <Notice tone="danger" title="Not saved">{problem}</Notice>}
          <TextField label="Heading" optional help={s.type === 'title' ? 'Printed under the school’s name. The term follows by itself.' : 'Leave it blank to print none.'} value={s.heading} onChange={e => set({ heading: e.target.value })} autoComplete="off" data-autofocus />

          {s.type === 'title' && <TextAreaField label="Lines under the term" optional rows={4} help={WRITING} value={s.body} onChange={e => set({ body: e.target.value })} />}
          {s.type === 'text' && (
            <>
              {policy && policy.body.trim() !== s.body.trim() && (
                <Notice action={<button type="button" className="btn-secondary" onClick={() => set({ heading: policy.title, body: policy.body })}>Take the text from Settings</button>}>
                  This page came from “{policy.title}” in Settings, which has other words now.
                </Notice>
              )}
              <TextAreaField label="Text" optional rows={12} help={WRITING} value={s.body} onChange={e => set({ body: e.target.value })} />
              <PictureField draft={picture} onChange={setPicture} busy={setPreparing} help="Beside the text, or under the heading when the text is in the middle." />
              <div className="grid gap-4 sm:grid-cols-2">
                <SelectField label="Around it" value={s.frame} onChange={e => set({ frame: e.target.value as TextSection['frame'] })}>
                  <option value="none">nothing</option>
                  <option value="box">a frame</option>
                  <option value="band">a colored band behind the heading</option>
                </SelectField>
                <SelectField label="Text stands" value={s.align} onChange={e => set({ align: e.target.value as TextSection['align'] })}>
                  <option value="left">at the left</option>
                  <option value="center">in the middle</option>
                </SelectField>
              </div>
            </>
          )}
          {s.type === 'officers' && <OfficersFields s={s} set={set} settings={settings} />}
          {s.type === 'offerings' && <OfferingsFields s={s} set={set} settings={settings} limited={limited} />}
          {s.type === 'directions' && (
            <CheckboxField label="Only the rooms used this term" help="How to find each room is written on the Hosts & venues page." checked={s.onlyUsed} onChange={e => set({ onlyUsed: e.target.checked })} />
          )}
          {s.type === 'form' && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <SelectField label="How many forms" help="Two are handy for couples." value={String(s.copies)} onChange={e => set({ copies: Number(e.target.value) as 1 | 2 | 3 | 4 })}>
                  {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n}</option>)}
                </SelectField>
              </div>
              <CheckboxField label="Print each a second time, marked COPY, to keep" checked={s.keepCopy} onChange={e => set({ keepCopy: e.target.checked })} />
              <TextAreaField label="Notice under the list" optional rows={3} value={s.notice} onChange={e => set({ notice: e.target.value })} />
            </>
          )}
          {!limited && <CheckboxField label="Begin on a new page" checked={s.newPage} onChange={e => set({ newPage: e.target.checked })} />}
        </form>
      </Modal>
      {discard && (
        <ConfirmDialog title="Throw away your changes?" confirmLabel="Yes, throw them away" cancelLabel="Keep editing" destructive onConfirm={() => { setDiscard(false); onClose(); }} onCancel={() => setDiscard(false)}>
          <p>You have changed this section but not saved it.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
