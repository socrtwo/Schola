/** "Things to check": likely slips in the records, each with the way to where it is put right. */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ChevronRight } from 'lucide-react';
import { usePermission, useSettings } from '../../../core/react';
import { checkRecords, CHECK_RECORDS, type RecordsCheck } from '../../../core/recordsCheck';
import type { ReportDoc } from '../../../core/reports/types';
import { localISODate } from '../../../core/text';
import { Notice } from '../../../ui';
import { ReportFiles } from './ReportFiles';
import { LoadError } from './shared';
import { useRecords, useReporting } from './useRecords';

const GROUPS: RecordsCheck['group'][] = ['Program', 'Registration', 'Attendance', 'Money'];

const docOf = (checks: readonly RecordsCheck[], school: string): ReportDoc => ({
  title: 'Things to check', school, covers: [], notes: ['These are likely slips, found by comparing the records with each other. A person decides whether anything is wrong.'], madeAt: new Date().toISOString(),
  sections: checks.filter(c => c.items.length).map(c => ({
    title: c.title, note: c.why,
    table: { columns: [{ key: 'what', label: 'Record', type: 'text' }, { key: 'problem', label: 'What was found', type: 'text' }], rows: c.items.map(i => [i.what, i.problem]) },
  })),
});

export function CheckTab() {
  const { viewer } = useReporting();
  const settings = useSettings();
  const canExport = usePermission('reports.export');
  const needed = useMemo(() => CHECK_RECORDS.filter(viewer.reads), [viewer]);
  const { records, loading, error } = useRecords(needed);
  const today = localISODate();
  const checks = useMemo(() => (loading || error ? [] : checkRecords(records, today, viewer.reads)), [records, loading, error, today, viewer]);
  const open = checks.filter(c => c.items.length);
  const fine = checks.filter(c => !c.items.length);
  const doc = useMemo(() => (open.length ? docOf(checks, settings.data?.org.name ?? '') : null), [checks, open.length, settings.data]);

  if (error) return <LoadError what={error.what} error={error.message} />;
  if (loading) return <p role="status" className="text-base text-gray-800">Looking through the records…</p>;
  if (!checks.length) return <Notice tone="warning">Your account does not show the records that could be checked.</Notice>;
  const total = open.reduce((n, c) => n + c.items.length, 0);
  return (
    <div className="space-y-6">
      <div className="card space-y-3">
        <p role="status" className="text-lg font-semibold text-gray-900">
          {total ? `${total} ${total === 1 ? 'thing' : 'things'} to look at.` : 'Nothing was found that looks like a slip.'}
        </p>
        <p className="text-base text-gray-800">Schola compares the records with each other and points out what is most likely a slip. Nothing is changed: you decide.</p>
        {canExport && doc && <div className="flex flex-wrap gap-2"><ReportFiles doc={doc} /></div>}
      </div>
      {GROUPS.map(g => open.filter(c => c.group === g).map(c => (
        <section key={c.key} className="card p-0 overflow-hidden" aria-labelledby={`check-${c.key}`}>
          <div className="px-4 md:px-6 py-4 border-b border-gray-200">
            <h2 id={`check-${c.key}`} className="text-lg font-semibold text-gray-900">{c.title} ({c.items.length})</h2>
            <p className="text-base text-gray-800">{c.why}</p>
          </div>
          <ul className="divide-y divide-gray-200">
            {c.items.map((i, k) => (
              <li key={k}>
                <Link to={i.to} className="flex items-center justify-between gap-3 px-4 md:px-6 py-3 min-h-[44px] hover:bg-gray-50">
                  <span className="min-w-0"><span className="block font-semibold text-blue-800">{i.what}</span><span className="block text-base text-gray-800">{i.problem}</span></span>
                  <ChevronRight className="w-5 h-5 shrink-0 text-gray-500" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )))}
      {fine.length > 0 && (
        <section className="card" aria-labelledby="check-fine">
          <h2 id="check-fine" className="text-lg font-semibold text-gray-900">Looked for, and not found</h2>
          <ul className="mt-2 space-y-1">
            {fine.map(c => <li key={c.key} className="flex items-start gap-2 text-base text-gray-900"><CheckCircle2 className="w-5 h-5 mt-0.5 shrink-0 text-green-700" aria-hidden="true" />{c.title}</li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
