/** What a proofreader would point out, with a way to put each thing right. */
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CHECK_GROUPS, type CatalogCheck, type CheckGroup } from '../../../core/catalog/checks';
import { EmptyState } from '../../../ui';

export function ChecksTab({ checks, mayOpen, onOpen }: { checks: readonly CatalogCheck[]; mayOpen: (c: NonNullable<CatalogCheck['open']>) => boolean; onOpen: (c: NonNullable<CatalogCheck['open']>) => void }) {
  if (!checks.length) return <EmptyState icon={<CheckCircle2 className="w-10 h-10 text-green-800" />} title="Nothing to point out">Still, let somebody read the whole catalog who has not worked on it.</EmptyState>;
  const fix = checks.filter(c => c.level === 'fix').length;
  return (
    <div className="space-y-6">
      <p className="text-base text-gray-800">
        {fix ? <><strong>{fix} to put right</strong> before printing{checks.length > fix ? `, and ${checks.length - fix} to look at` : ''}.</> : `Nothing that has to be put right, and ${checks.length} to look at.`} Schola only points these out; you decide.
      </p>
      {(Object.keys(CHECK_GROUPS) as CheckGroup[]).map(g => {
        const list = checks.filter(c => c.group === g).sort((a, b) => Number(b.level === 'fix') - Number(a.level === 'fix'));
        return list.length > 0 && (
          <section key={g} aria-label={CHECK_GROUPS[g]} className="space-y-2">
            <h2 className="text-xl font-bold text-gray-900">{CHECK_GROUPS[g]} ({list.length})</h2>
            <ul className="card divide-y divide-gray-200 py-0">
              {list.map(c => (
                <li key={c.key} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                  {c.level === 'fix' ? <AlertTriangle className="w-5 h-5 shrink-0 text-amber-800" aria-label="Put right" /> : <Info className="w-5 h-5 shrink-0 text-blue-800" aria-label="Look at" />}
                  <p className="flex-1 min-w-[min(100%,14rem)] text-base"><strong>{c.what}</strong>: {c.problem}</p>
                  {c.open && (c.open.kind === 'venue'
                    ? mayOpen(c.open) && <Link className="btn-ghost" to="/admin/hosts-venues">Open the venues</Link>
                    : mayOpen(c.open) && <button type="button" className="btn-ghost" onClick={() => onOpen(c.open!)}>Open<span className="sr-only"> {c.what}</span></button>)}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
