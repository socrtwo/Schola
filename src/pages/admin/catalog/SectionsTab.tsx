/** The sections of the catalog in their order, and how the pages look. */
import { useState } from 'react';
import { ArrowDown, ArrowUp, CheckCircle2, Eye, EyeOff, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import { recordAudit } from '../../../core/audit';
import { changeCatalog, movedSection, withPart, withSection } from '../../../core/catalog/change';
import type { CatalogPages } from '../../../core/catalog/layout';
import { withinSections } from '../../../core/catalog/limits';
import { newSection, SECTION_INFO, SECTION_TYPES, sectionFromPolicy, sectionName } from '../../../core/catalog/sections';
import type { CatalogLimits, CatalogLook, CatalogSection, SectionType } from '../../../core/catalog/types';
import type { Catalog, RecordPatch, Settings } from '../../../core/model';
import { useAuth, useStore } from '../../../core/react';
import { formatDate, localISODate } from '../../../core/text';
import { CheckboxField, ColorField, ConfirmDialog, SelectField } from '../../../ui';
import { useSaveWithConflict } from '../settings/saving';
import type { ReadableCatalog } from './data';

export function pagesOf(layout: CatalogPages | null, id: string): string {
  const p = layout?.sections.find(s => s.id === id);
  if (!p || !layout) return '';
  const [a, b] = [layout.numbers[p.first], layout.numbers[p.last]];
  return !a ? 'Page without a number' : a === b ? `Page ${a}` : `Pages ${a}–${b}`;
}

export function SectionsTab({ catalog, read, settings, layout, limits, canEdit, onEdit }: {
  catalog: Catalog;
  read: ReadableCatalog;
  settings: Settings;
  layout: CatalogPages | null;
  limits: CatalogLimits | null;
  canEdit: boolean;
  onEdit: (s: CatalogSection) => void;
}) {
  const store = useStore();
  const { user } = useAuth();
  const save = useSaveWithConflict();
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState('');
  const [removing, setRemoving] = useState<CatalogSection | null>(null);
  const open = canEdit && catalog.status === 'draft';
  const whole = open && !limits;
  const mine = (s: CatalogSection) => open && withinSections(limits, s);

  const change = async (what: (latest: Catalog) => RecordPatch<Catalog>, done: string, summary: string) => {
    setBusy(true);
    const r = await save(() => changeCatalog(store, catalog.id, what), done);
    setBusy(false);
    if (r.ok) await recordAudit(store, user, { action: 'update', collection: 'catalogs', recordId: catalog.id, summary: `${summary} in the ${catalog.name}.` });
    return r.ok;
  };
  const sections = read.sections;
  const taken = new Set(sections.map(s => s.type));
  const policies = settings.policies.filter(p => !sections.some(s => s.type === 'text' && s.policyId === p.id));

  const add = async () => {
    const [kind, id] = adding.split(':');
    const policy = kind === 'policy' ? settings.policies.find(p => p.id === id) : undefined;
    const made = policy ? sectionFromPolicy(policy, sections) : newSection(kind as SectionType, sections, kind === 'text' ? { heading: 'New page' } : {});
    if (await change(latest => ({ sections: [...latest.sections, made] }), `Added “${sectionName(made)}” at the end.`, `Added “${sectionName(made)}”`)) { setAdding(''); onEdit(made); }
  };

  return (
    <div className="space-y-6">
      <ol className="space-y-3" aria-label="Sections">
        {sections.map((s, i) => {
          const name = sectionName(s);
          const may = mine(s);
          const where = pagesOf(layout, s.id);
          return (
            <li key={s.id} className={`card py-3 flex flex-wrap items-center gap-x-4 gap-y-2 ${s.include ? '' : 'bg-gray-50'}`}>
              <div className="min-w-[min(100%,14rem)] flex-1">
                <p className="text-lg font-semibold text-gray-900">{name}{!may && open && <Lock className="inline w-4 h-4 ml-2" aria-label="Not yours to change" />}</p>
                <p className="text-base text-gray-700">
                  {[SECTION_INFO[s.type].label !== name && SECTION_INFO[s.type].label, s.include ? where || (layout ? 'Nothing to print yet' : '') : 'Not printed'].filter(Boolean).join(' · ')}
                </p>
                {s.checked && <p className="text-base text-green-900 flex items-center gap-1"><CheckCircle2 className="w-4 h-4" aria-hidden="true" />Read by {s.checked.byName}, {formatDate(s.checked.on)}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {may && <button type="button" className="btn-secondary" onClick={() => onEdit(s)}><Pencil className="w-5 h-5" aria-hidden="true" />Edit<span className="sr-only"> {name}</span></button>}
                {may && s.include && !s.checked && (
                  <button type="button" className="btn-ghost" disabled={busy} onClick={() => void change(latest => withSection(latest, s, { ...s, checked: { byName: user?.displayName || user?.email || 'Staff', on: localISODate() } }), `“${name}” is marked as read.`, `Marked “${name}” as read and in order`)}>
                    <CheckCircle2 className="w-5 h-5" aria-hidden="true" />I have read it<span className="sr-only">: {name} is in order</span>
                  </button>
                )}
                {whole && (
                  <>
                    <button type="button" className="btn-ghost" disabled={busy || i === 0} aria-label={`Move ${name} up`} onClick={() => void change(l => ({ sections: movedSection(l.sections, s.id, -1) }), `Moved “${name}” up.`, `Moved “${name}”`)}><ArrowUp className="w-5 h-5" aria-hidden="true" /></button>
                    <button type="button" className="btn-ghost" disabled={busy || i === sections.length - 1} aria-label={`Move ${name} down`} onClick={() => void change(l => ({ sections: movedSection(l.sections, s.id, 1) }), `Moved “${name}” down.`, `Moved “${name}”`)}><ArrowDown className="w-5 h-5" aria-hidden="true" /></button>
                    <button type="button" className="btn-ghost" disabled={busy} onClick={() => void change(l => ({ sections: l.sections.map(x => (x.id === s.id ? { ...x, include: !s.include } : x)) }), s.include ? `“${name}” is no longer printed.` : `“${name}” is printed.`, `${s.include ? 'Took out' : 'Put back'} “${name}”`)}>
                      {s.include ? <EyeOff className="w-5 h-5" aria-hidden="true" /> : <Eye className="w-5 h-5" aria-hidden="true" />}{s.include ? 'Do not print' : 'Print'}<span className="sr-only"> {name}</span>
                    </button>
                    <button type="button" className="btn-ghost text-red-800" disabled={busy} aria-label={`Remove ${name}`} onClick={() => setRemoving(s)}><Trash2 className="w-5 h-5" aria-hidden="true" /></button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {whole && (
        <div className="card flex flex-wrap items-end gap-4">
          <SelectField className="min-w-[min(100%,18rem)] flex-1" label="Add a section" value={adding} onChange={e => setAdding(e.target.value)} help={adding && !adding.startsWith('policy') ? SECTION_INFO[adding as SectionType].about : 'It goes to the end; move it with the arrows.'}>
            <option value="">Choose…</option>
            {SECTION_TYPES.filter(t => !SECTION_INFO[t].once || !taken.has(t)).map(t => <option key={t} value={t}>{SECTION_INFO[t].label}</option>)}
            {policies.length > 0 && <optgroup label="Pages from Settings">{policies.map(p => <option key={p.id} value={`policy:${p.id}`}>{p.title}</option>)}</optgroup>}
          </SelectField>
          <button type="button" className="btn-primary" disabled={!adding || busy} onClick={() => void add()}><Plus className="w-5 h-5" aria-hidden="true" />Add it</button>
        </div>
      )}
      {whole && <LookFields key={JSON.stringify(read.look)} look={read.look} busy={busy} onSave={look => change(latest => withPart(latest, 'look', catalog.look, look), 'Saved how the pages look.', 'Changed how the pages look')} />}

      {removing && (
        <ConfirmDialog title={`Remove “${sectionName(removing)}”?`} confirmLabel="Yes, remove it" cancelLabel="Keep it" destructive onCancel={() => setRemoving(null)}
          onConfirm={async () => {
            const name = sectionName(removing);
            if (await change(l => ({ sections: l.sections.filter(x => x.id !== removing.id) }), `Removed “${name}”.`, `Removed “${name}”`)) setRemoving(null);
          }}>
          <p>What was written in it is lost. To keep it for another term, choose “Do not print” instead.{SECTION_INFO[removing.type].label === 'Offerings' ? ' The offerings themselves stay.' : ''}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

function LookFields({ look, busy, onSave }: { look: CatalogLook; busy: boolean; onSave: (look: CatalogLook) => Promise<boolean> }) {
  const [l, setL] = useState(look);
  const set = (p: Partial<CatalogLook>) => setL(x => ({ ...x, ...p }));
  const dirty = JSON.stringify(l) !== JSON.stringify(look);
  return (
    <section aria-label="How the pages look" className="card space-y-4">
      <h2 className="text-xl font-bold text-gray-900">How the pages look</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SelectField label="Typeface" value={l.face} onChange={e => set({ face: e.target.value as CatalogLook['face'] })}>
          <option value="serif">Classic (like Times)</option>
          <option value="sans">Plain (like Arial)</option>
        </SelectField>
        <SelectField label="Size of the text" value={String(l.size)} onChange={e => set({ size: Number(e.target.value) })}>
          {[...new Set([10, 11, 12, 13, 14, l.size])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{n} points{n === 12 ? ' (easier to read)' : ''}</option>)}
        </SelectField>
        <ColorField label="Color of headings" value={l.color} onChange={color => set({ color })} />
        <SelectField label="Page 1 is" value={l.numbering} onChange={e => set({ numbering: e.target.value as CatalogLook['numbering'] })}>
          <option value="offerings">the first with offerings (i, ii, iii before)</option>
          <option value="first">the first after the cover</option>
        </SelectField>
      </div>
      <CheckboxField label="Both edges of the text straight" checked={l.justify} onChange={e => set({ justify: e.target.checked })} />
      <button type="button" className="btn-primary" disabled={!dirty || busy} onClick={() => void onSave(l)}>Save how the pages look</button>
    </section>
  );
}

