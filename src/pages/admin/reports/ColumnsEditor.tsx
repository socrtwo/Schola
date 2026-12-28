/** The columns of a list: which, in what order, and with what heading. */
import { useState } from 'react';
import { ArrowDown, ArrowUp, ListChecks, Pencil, X } from 'lucide-react';
import { fold } from '../../../core/reports/choose';
import type { FieldCatalog } from '../../../core/reports/subjects';
import { CheckboxField, Modal, TextField } from '../../../ui';
import { byGroup } from './FieldSelect';

export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}

const ICON = 'inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-lg text-gray-800 hover:bg-gray-100 disabled:text-gray-400';

export function ColumnsEditor({ catalog, columns, headings, onChange }: {
  catalog: FieldCatalog; columns: readonly string[]; headings: Record<string, string>;
  onChange: (columns: string[], headings: Record<string, string>) => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const nameOf = (key: string) => {
    const f = catalog.fields.get(key);
    return f ? (f.group === catalog.subject.own.label ? f.label : `${f.label} (${f.group.toLowerCase()})`) : `${catalog.hidden.get(key)?.label ?? 'A field that no longer exists'}: not shown to you`;
  };
  const rename = (key: string, heading: string) => {
    const next = { ...headings };
    if (heading.trim()) next[key] = heading; else delete next[key];
    onChange([...columns], next);
  };
  return (
    <div className="space-y-3">
      <ol className="divide-y divide-gray-200 border-y border-gray-200" aria-label="Columns, from left to right">
        {columns.map((key, i) => (
          <li key={key} className="py-1">
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <span className="text-base text-gray-900 min-w-0 flex-1 basis-40">
                {headings[key] ? <>{headings[key]} <span className="text-sm text-gray-700">({nameOf(key)})</span></> : nameOf(key)}
              </span>
              <span className="flex">
                <button type="button" className={ICON} aria-label={`Move ${nameOf(key)} to the left`} disabled={i === 0} onClick={() => onChange(moved(columns, i, i - 1), headings)}><ArrowUp className="w-5 h-5" aria-hidden="true" /></button>
                <button type="button" className={ICON} aria-label={`Move ${nameOf(key)} to the right`} disabled={i === columns.length - 1} onClick={() => onChange(moved(columns, i, i + 1), headings)}><ArrowDown className="w-5 h-5" aria-hidden="true" /></button>
                <button type="button" className={ICON} aria-label={`Give ${nameOf(key)} another heading`} aria-expanded={renaming === key} onClick={() => setRenaming(renaming === key ? null : key)}><Pencil className="w-5 h-5" aria-hidden="true" /></button>
                <button type="button" className={ICON} aria-label={`Leave out ${nameOf(key)}`} onClick={() => onChange(columns.filter(c => c !== key), headings)}><X className="w-5 h-5" aria-hidden="true" /></button>
              </span>
            </div>
            {renaming === key && <div className="pb-3"><TextField label={`Heading for ${nameOf(key)}`} optional value={headings[key] ?? ''} placeholder={nameOf(key)} onChange={e => rename(key, e.target.value)} /></div>}
          </li>
        ))}
        {columns.length === 0 && <li className="py-3 text-base text-gray-800">No columns yet.</li>}
      </ol>
      <button type="button" className="btn-secondary" onClick={() => setChoosing(true)}><ListChecks className="w-5 h-5" aria-hidden="true" />Choose columns</button>
      {choosing && (
        <ColumnsDialog catalog={catalog} columns={columns} onClose={() => setChoosing(false)}
          onTick={(key, on) => onChange(on ? [...columns, key] : columns.filter(c => c !== key), headings)} />
      )}
    </div>
  );
}

function ColumnsDialog({ catalog, columns, onTick, onClose }: { catalog: FieldCatalog; columns: readonly string[]; onTick: (key: string, on: boolean) => void; onClose: () => void }) {
  const [search, setSearch] = useState('');
  const words = fold(search).split(' ');
  const groups = byGroup([...catalog.fields.values()].filter(f => !f.def.countOnly && words.every(w => fold(`${f.label} ${f.group}`).includes(w))));
  const hidden = catalog.hidden.size;
  return (
    <Modal title="Choose columns" size="xl" onClose={onClose} footer={<button type="button" className="btn-primary" onClick={onClose}>Done: {columns.length} {columns.length === 1 ? 'column' : 'columns'}</button>}>
      <div className="space-y-5">
        <TextField label="Find a field" type="search" required={false} value={search} onChange={e => setSearch(e.target.value)} />
        {groups.map(([group, fields]) => (
          <fieldset key={group}>
            <legend className="text-lg font-semibold text-gray-900 mb-2">{group}</legend>
            <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
              {fields.map(f => <CheckboxField key={f.key} label={f.label} checked={columns.includes(f.key)} onChange={e => onTick(f.key, e.target.checked)} />)}
            </div>
          </fieldset>
        ))}
        {groups.length === 0 && <p role="status" className="text-base text-gray-800">No field has “{search.trim()}” in its name.</p>}
        {hidden > 0 && <p className="text-sm text-gray-700">{hidden} more {hidden === 1 ? 'field is' : 'fields are'} not offered, because your account does not show {hidden === 1 ? 'it' : 'them'}.</p>}
      </div>
    </Modal>
  );
}
