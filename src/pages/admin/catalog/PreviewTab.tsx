/** Turning the pages of the catalog on the screen. */
import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Pencil } from 'lucide-react';
import { sectionName } from '../../../core/catalog/sections';
import type { CatalogSection } from '../../../core/catalog/types';
import type { PageKind, WholeCatalog } from '../../../core/catalog/whole';
import { SelectField } from '../../../ui';
import { PageView, type ShownPictures } from '../../../ui/PageView';
import type { ReadableCatalog } from './data';

const KIND: Record<PageKind, string> = { front: 'Front cover', back: 'Back cover', empty: 'Inside of the cover (stays empty)', inside: '' };

export function PreviewTab({ whole, read, pictures, at, onAt, mayEdit, onEdit }: {
  whole: WholeCatalog;
  read: ReadableCatalog;
  pictures: ShownPictures;
  /** Index of the page to show. */
  at: number;
  onAt: (page: number) => void;
  mayEdit: (s: CatalogSection) => boolean;
  onEdit: (s: CatalogSection) => void;
}) {
  const { layout, pages, kinds, offset } = whole;
  const last = pages.length - 1;
  const page = Math.min(at, last);
  // As the open catalog lies on a table: an even index is a right-hand page.
  const [pairs, setPairs] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 1280px)').matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const q = window.matchMedia('(min-width: 1280px)');
    const change = () => setPairs(q.matches);
    q.addEventListener?.('change', change);
    return () => q.removeEventListener?.('change', change);
  }, []);
  const left = page % 2 === 1 ? page : page - 1;
  const shown = pairs ? [left, left + 1].filter(n => n >= 0 && n <= last) : [page];
  const go = (n: number) => onAt(Math.max(0, Math.min(last, n)));
  const sectionAt = (n: number) => [...layout.sections].reverse().find(s => s.first <= n - offset && s.last >= n - offset);
  const label = (n: number) => {
    if (kinds[n] !== 'inside') return KIND[kinds[n]];
    const s = read.sections.find(x => x.id === sectionAt(n)?.id);
    const number = layout.numbers[n - offset];
    return [number ? `Page ${number}` : 'Page without a number', s && sectionName(s)].filter(Boolean).join(', ');
  };
  const here = [...new Map(shown.flatMap(n => (kinds[n] === 'inside' ? layout.sections.filter(s => s.first <= n - offset && s.last >= n - offset) : [])).map(s => [s.id, s])).values()]
    .flatMap(p => { const s = read.sections.find(x => x.id === p.id); return s && mayEdit(s) ? [s] : []; });
  const step = pairs ? 2 : 1;

  return (
    <div className="space-y-4" onKeyDown={e => {
      if (e.target instanceof HTMLSelectElement) return;
      if (e.key === 'ArrowRight') go(page + step); else if (e.key === 'ArrowLeft') go(page - step);
    }}>
      <div className="flex flex-wrap items-end gap-3">
        <button type="button" className="btn-secondary" onClick={() => go((pairs ? left : page) - step)} disabled={shown[0] <= 0}><ChevronLeft className="w-5 h-5" aria-hidden="true" />Back</button>
        <button type="button" className="btn-secondary" onClick={() => go((pairs ? Math.max(left, 0) : page) + step)} disabled={shown[shown.length - 1] >= last}>Next<ChevronRight className="w-5 h-5" aria-hidden="true" /></button>
        <SelectField className="min-w-[min(100%,14rem)] max-w-full" label="Go to" value="" onChange={e => { if (e.target.value) go(Number(e.target.value)); }}>
          <option value="">{shown.map(label).join('  |  ')}</option>
          <option value="0">Front cover</option>
          {layout.sections.map(s => { const r = read.sections.find(x => x.id === s.id); return r ? <option key={s.id} value={s.first + offset}>{sectionName(r)}{layout.numbers[s.first] ? ` (page ${layout.numbers[s.first]})` : ''}</option> : null; })}
          {kinds[last] === 'back' && <option value={last}>Back cover</option>}
        </SelectField>
        {here.map(s => <button key={s.id} type="button" className="btn-ghost" onClick={() => onEdit(s)}><Pencil className="w-5 h-5" aria-hidden="true" />Edit “{sectionName(s)}”</button>)}
      </div>
      <p role="status" className="text-base text-gray-800">{shown.map(label).join('  |  ')} · {shown.map(n => n + 1).join(' and ')} of {pages.length} in the PDF</p>
      <div className={pairs ? 'grid grid-cols-2 gap-1' : 'max-w-3xl'}>
        {pairs && shown[0] === 0 && <div aria-hidden="true" />}
        {shown.map(n => <div key={n} className="border border-gray-400 shadow bg-white"><PageView page={pages[n]} pictures={pictures} label={label(n)} /></div>)}
      </div>
    </div>
  );
}
