/** One term at a glance: registrations and places, money, attendance, or two terms side by side. */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3 } from 'lucide-react';
import { usePermission, useQuery, useSettings } from '../../../core/react';
import { localISODate } from '../../../core/text';
import { EmptyState } from '../../../ui';
import { AttendanceTab } from './AttendanceTab';
import { CompareTab } from './CompareTab';
import { reportLink } from './links';
import { MoneyTab } from './MoneyTab';
import { OverviewTab } from './OverviewTab';
import { defaultTermKey, LoadError, TERM_NONE, TermSelect, termName } from './shared';
import { useReportData } from './useReportData';

export type GlanceTab = 'overview' | 'money' | 'attendance' | 'compare';

export function Glance({ tab, canFinance }: { tab: GlanceTab; canFinance: boolean }) {
  const canExport = usePermission('reports.export');
  const canSeeNames = usePermission('people.view');
  const settings = useSettings();
  const terms = useQuery('terms');
  const report = useReportData({ money: canFinance, people: canSeeNames });
  const [termChoice, setTermChoice] = useState<string | null>(null);
  const termKey = termChoice ?? defaultTermKey(terms.data, settings.data, localISODate());
  const showNone = useMemo(() => report.data.offerings.some(o => o.termId === null && o.status !== 'draft'), [report.data.offerings]);
  const loadError = settings.error ?? terms.error;

  if (loadError) return <LoadError what="the terms" error={loadError} />;
  if (report.error) return <LoadError what={report.error.what} error={report.error.message} />;
  if (settings.loading || terms.loading || report.loading) return <p role="status" className="text-base text-gray-800">Loading the figures…</p>;
  if (terms.data.length === 0 && report.data.offerings.length === 0) {
    return (
      <EmptyState icon={<BarChart3 className="w-10 h-10" />} title="Nothing to report yet">
        Reports fill in once terms and offerings are set up and people register.
      </EmptyState>
    );
  }
  const props = { data: report.data, termKey, termLabel: termName(terms.data, termKey), canExport };
  return (
    <>
      {tab !== 'compare' && (
        <div className="card mb-6 print:hidden">
          <div className="max-w-md"><TermSelect terms={terms.data} value={termKey} onChange={setTermChoice} showNone={showNone} /></div>
          {canExport && termKey !== TERM_NONE && (
            <p className="mt-3 text-base text-gray-800">
              For a PDF or an Excel file with charts, open the{' '}
              <Link className="font-semibold text-blue-800 underline" to={reportLink('term-report', termKey)}>Term report</Link>.
            </p>
          )}
        </div>
      )}
      {tab === 'overview' && <OverviewTab {...props} />}
      {tab === 'money' && canFinance && <MoneyTab {...props} canSeeNames={canSeeNames} />}
      {tab === 'attendance' && <AttendanceTab {...props} />}
      {tab === 'compare' && <CompareTab data={report.data} terms={terms.data} termKey={termKey} showNone={showNone} canFinance={canFinance} canExport={canExport} />}
    </>
  );
}
