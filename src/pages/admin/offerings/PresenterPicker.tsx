/** Choose one or more presenters for an offering. */
import { useId, useState } from 'react';
import type { ID, Presenter } from '../../../core/model';
import { normalizeName } from '../../../core/text';

export function PresenterPicker({ presenters, selected, onChange }: {
  presenters: readonly Presenter[];
  selected: readonly ID[];
  onChange: (ids: ID[]) => void;
}) {
  const id = useId();
  const [filter, setFilter] = useState('');
  const byId = new Map(presenters.map(p => [p.id, p]));
  const choices = presenters
    .filter(p => p.active || selected.includes(p.id))
    .sort((a, b) => (a.sortName ?? a.name).localeCompare(b.sortName ?? b.name));
  const f = normalizeName(filter);
  const shown = f ? choices.filter(p => selected.includes(p.id) || normalizeName(p.name).includes(f)) : choices;
  const toggle = (pid: ID, on: boolean) => onChange(on ? [...selected, pid] : selected.filter(x => x !== pid));

  return (
    <fieldset className="border border-gray-300 rounded-xl p-4">
      <legend className="px-1 text-base font-semibold text-gray-900">Presenters <span className="font-normal text-gray-600">(optional)</span></legend>
      {choices.length === 0 ? (
        <p className="text-base text-gray-800">No presenters have been added yet. Add them on the Presenters page, then choose them here.</p>
      ) : (
        <>
          <p className="text-base text-gray-800" aria-live="polite">
            {selected.length === 0 ? 'No presenter chosen.' : `Chosen: ${selected.map(s => byId.get(s)?.name ?? 'Unknown presenter').join(', ')}`}
          </p>
          {choices.length > 8 && (
            <div className="mt-2">
              <label htmlFor={`${id}-filter`} className="field-label">Find a presenter</label>
              <input id={`${id}-filter`} className="input max-w-sm" value={filter} onChange={e => setFilter(e.target.value)} autoComplete="off" />
            </div>
          )}
          <ul className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-4 max-h-64 overflow-y-auto">
            {shown.map(p => (
              <li key={p.id}>
                <label className="flex items-center gap-3 min-h-[44px] px-2 rounded-lg hover:bg-gray-50 cursor-pointer text-base">
                  <input type="checkbox" className="checkbox" checked={selected.includes(p.id)} onChange={e => toggle(p.id, e.target.checked)} />
                  <span>{p.name}{!p.active && <span className="text-gray-700"> (no longer active)</span>}</span>
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
    </fieldset>
  );
}
