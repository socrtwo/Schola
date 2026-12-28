/** Every report this person can open: the ones people kept, and the ready-made ones by subject. */
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Search } from 'lucide-react';
import { useAuth, useQuery } from '../../../core/react';
import { fold } from '../../../core/reports/choose';
import { possibleParts, READY, READY_GROUPS } from '../../../core/reports/ready';
import { TextField } from '../../../ui';
import { reportLink } from './links';
import { maySee, whose } from './saved';
import { LoadError } from './shared';
import { useReporting } from './useRecords';

function ReportCard({ to, title, about, foot }: { to: string; title: string; about?: string; foot?: string }) {
  return (
    <li>
      <Link to={to} className="card h-full flex items-start justify-between gap-3 hover:border-blue-500 hover:shadow-md transition-shadow">
        <span className="min-w-0">
          <span className="block text-lg font-semibold text-blue-800">{title}</span>
          {about && <span className="block text-base text-gray-800 mt-1">{about}</span>}
          {foot && <span className="block text-sm text-gray-700 mt-1.5">{foot}</span>}
        </span>
        <ChevronRight className="w-6 h-6 shrink-0 text-gray-500" aria-hidden="true" />
      </Link>
    </li>
  );
}

function Shelf({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3">
      <h2 className="text-xl font-bold text-gray-900">{title}</h2>
      <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">{children}</ul>
    </section>
  );
}

export function AllReports() {
  const { user } = useAuth();
  const { viewer, catalogOf, settings } = useReporting();
  const saved = useQuery('savedReports');
  const [search, setSearch] = useState('');
  const wanted = fold(search);
  const matches = (...texts: (string | undefined)[]) => wanted.split(' ').every(w => fold(texts.join(' ')).includes(w));

  const mine = useMemo(() => READY.filter(r => possibleParts(r.parts, catalogOf, viewer).length > 0), [catalogOf, viewer]);
  const kept = saved.data.filter(r => maySee(r, user)).sort((a, b) => a.name.localeCompare(b.name));
  const keptShown = kept.filter(r => matches(r.name, r.description, r.ownerName));
  const shown = mine.filter(r => matches(r.title, r.about, r.group));
  const missing = READY.length - mine.length;

  if (settings.loading) return <p role="status" className="text-base text-gray-800">Loading the reports…</p>;
  return (
    <div className="space-y-8">
      <div className="max-w-md">
        <TextField label="Find a report" type="search" required={false} value={search} onChange={e => setSearch(e.target.value)} />
      </div>
      {saved.error && <LoadError what="the kept reports" error={saved.error} />}
      {keptShown.length > 0 && (
        <Shelf title="Kept by you and others">
          {keptShown.map(r => <ReportCard key={r.id} to={reportLink(r.id)} title={r.name} about={r.description} foot={whose(r, user)} />)}
        </Shelf>
      )}
      {READY_GROUPS.map(g => {
        const list = shown.filter(r => r.group === g);
        return list.length > 0 && <Shelf key={g} title={g}>{list.map(r => <ReportCard key={r.key} to={reportLink(r.key)} title={r.title} about={r.about} />)}</Shelf>;
      })}
      {shown.length + keptShown.length === 0 && (
        <p role="status" className="card flex items-center gap-3 text-base text-gray-800"><Search className="w-6 h-6 shrink-0" aria-hidden="true" />No report has “{search.trim()}” in its name or description. You can build one yourself.</p>
      )}
      {missing > 0 && !wanted && (
        <p className="text-base text-gray-700">{missing} more {missing === 1 ? 'report is' : 'reports are'} not listed, because {missing === 1 ? 'it needs' : 'they need'} records your account does not show.</p>
      )}
    </div>
  );
}
