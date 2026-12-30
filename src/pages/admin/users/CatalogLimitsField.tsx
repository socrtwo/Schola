/** Which parts of the catalog a catalog editor may change: everything, or only some kinds of offerings and some sections. */
import { useId, useMemo } from 'react';
import { useQuery, useSettings } from '../../../core/react';
import { termsByTime } from '../../../core/termOrder';
import { readSections, sectionName, standardSections } from '../../../core/catalog/sections';
import type { CatalogLimits } from '../../../core/catalog/types';
import { CheckboxField } from '../../../ui';

export const sameLimits = (a: CatalogLimits | null, b: CatalogLimits | null): boolean =>
  (!a || !b ? !a === !b : [...a.kinds].sort().join() === [...b.kinds].sort().join() && [...a.sections].sort().join() === [...b.sections].sort().join());

/** The sections of the newest catalog, or those a first one starts with. */
function useSections(): { key: string; name: string }[] {
  const catalogs = useQuery('catalogs');
  const terms = useQuery('terms');
  const settings = useSettings();
  return useMemo(() => {
    const newest = termsByTime(terms.data).map(t => catalogs.data.find(c => c.termId === t.id)).find(Boolean) ?? catalogs.data[0];
    const sections = newest ? readSections(newest.sections) : settings.data ? standardSections(settings.data, []) : [];
    return sections.map(s => ({ key: s.key, name: sectionName(s) }));
  }, [catalogs.data, terms.data, settings.data]);
}

export function CatalogLimitsField({ value, onChange }: { value: CatalogLimits | null; onChange: (next: CatalogLimits | null) => void }) {
  const id = useId();
  const settings = useSettings();
  const kinds = settings.data?.offeringKinds ?? [];
  const sections = useSections();
  // Kept, though no longer in the list: a section of an older catalog, or a kind that was taken away.
  const known = new Set([...sections.map(s => s.key), ...kinds.map(k => k.key)]);
  const others = value ? [...value.kinds, ...value.sections].filter(k => !known.has(k)) : [];
  const toggle = (list: 'kinds' | 'sections', key: string, on: boolean) => {
    const now = value ?? { kinds: [], sections: [] };
    onChange({ ...now, [list]: on ? [...now[list], key] : now[list].filter(k => k !== key) });
  };
  return (
    <fieldset className="border border-gray-300 rounded-xl p-4 space-y-3">
      <legend className="px-1 text-base font-semibold text-gray-900">What this catalog editor may change</legend>
      {[{ all: true, label: 'Everything in the catalog' }, { all: false, label: 'Only the parts ticked below' }].map(o => (
        <label key={o.label} className="flex items-center gap-3 min-h-[44px] text-base cursor-pointer">
          <input type="radio" name={`${id}-all`} className="checkbox rounded-full" checked={(value === null) === o.all} onChange={() => onChange(o.all ? null : { kinds: [], sections: [] })} />
          {o.label}
        </label>
      ))}
      {value && (
        <div className="grid gap-4 sm:grid-cols-2">
          <fieldset>
            <legend className="field-label">The texts and pictures of these offerings, and of their presenters</legend>
            <div className="space-y-5 py-2">{kinds.map(k => <CheckboxField key={k.key} label={k.label} checked={value.kinds.includes(k.key)} onChange={e => toggle('kinds', k.key, e.target.checked)} />)}</div>
          </fieldset>
          <fieldset>
            <legend className="field-label">These sections of the catalog</legend>
            <div className="space-y-5 py-2">{sections.map(s => <CheckboxField key={s.key} label={s.name} checked={value.sections.includes(s.key)} onChange={e => toggle('sections', s.key, e.target.checked)} />)}</div>
          </fieldset>
        </div>
      )}
      {value && others.length > 0 && <p className="text-base text-gray-800">Also allowed, but not in the newest catalog: {others.join(', ')}.</p>}
      {value && !value.kinds.length && !value.sections.length && <p className="text-base font-semibold text-amber-900">Nothing is ticked, so this person can read the catalog but change nothing.</p>}
      <p className="text-base text-gray-800">A limited editor cannot add, move or remove sections, or change how the catalog looks. The cover has a role of its own.</p>
    </fieldset>
  );
}
