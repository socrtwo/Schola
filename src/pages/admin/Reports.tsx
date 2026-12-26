/**
 * Reports (interim): a term's registrations, places, waitlists, money and
 * attendance, and two terms side by side, each table downloadable as CSV.
 * The full reports unit (any field, saved reports, PDF and Excel) grows from
 * src/pages/admin/reports/.
 */
import { useMemo, useState } from 'react';
import { BarChart3, CalendarCheck, Columns2, DollarSign, LayoutDashboard } from 'lucide-react';
import { usePermission, useQuery, useSettings } from '../../core/react';
import { localISODate } from '../../core/text';
import { EmptyState, Notice, PageHeader, TabPanel, Tabs, type TabDef } from '../../ui';
import { AttendanceTab } from './reports/AttendanceTab';
import { CompareTab } from './reports/CompareTab';
import { MoneyTab } from './reports/MoneyTab';
import { OverviewTab } from './reports/OverviewTab';
import { defaultTermKey, LoadError, TermSelect, termName, useCanSumMoney } from './reports/shared';
import { useReportData } from './reports/useReportData';

type Tab = 'overview' | 'money' | 'attendance' | 'compare';

export default function Reports() {
  const canView = usePermission('reports.view');
  const mayFinance = usePermission('reports.finance');
  const canSum = useCanSumMoney();
  const canFinance = mayFinance && canSum;
  const canExport = usePermission('reports.export');
  const canSeeNames = usePermission('people.view');
  const settings = useSettings();
  const terms = useQuery('terms');
  const report = useReportData({ money: canView && canFinance, people: canView && canSeeNames });
  const [termChoice, setTermChoice] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const today = localISODate();

  const termKey = termChoice ?? defaultTermKey(terms.data, settings.data, today);
  const showNone = useMemo(() => report.data.offerings.some(o => o.termId === null && o.status !== 'draft'), [report.data.offerings]);

  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader title="Reports" />
        <Notice tone="warning">Your account is not allowed to see reports. Ask an administrator if you need them.</Notice>
      </div>
    );
  }

  const tabs: TabDef<Tab>[] = [
    { id: 'overview', label: 'Registrations and places', icon: <LayoutDashboard className="w-5 h-5" aria-hidden="true" /> },
    ...(canFinance ? [{ id: 'money' as const, label: 'Money', icon: <DollarSign className="w-5 h-5" aria-hidden="true" /> }] : []),
    { id: 'attendance', label: 'Attendance', icon: <CalendarCheck className="w-5 h-5" aria-hidden="true" /> },
    { id: 'compare', label: 'Compare two terms', icon: <Columns2 className="w-5 h-5" aria-hidden="true" /> },
  ];
  const current = tabs.some(t => t.id === tab) ? tab : 'overview';
  const loadError = settings.error ?? terms.error;
  const loading = settings.loading || terms.loading || report.loading;
  const label = termName(terms.data, termKey);
  const props = { data: report.data, termKey, termLabel: label, canExport };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        description="Figures for a term: registrations, places, waitlists, attendance and money, and two terms side by side."
      />

      <Notice tone="info">
        These are the first reports. Reports on any field, charts you build yourself, and PDF and Excel files will come in a later version of Schola.
        {canExport ? ' Each table can be downloaded as a CSV file, which opens in Excel, Numbers or Google Sheets.' : ''}
      </Notice>

      {mayFinance && !canSum && (
        <Notice>Your account does not show single payments, so there are no money figures here. The treasurer files the financial reports under Council records.</Notice>
      )}

      {loadError && <LoadError what="the terms" error={loadError} />}
      {report.error && <LoadError what={report.error.what} error={report.error.message} />}
      {loading && !loadError && !report.error && <p role="status" className="text-base text-gray-800">Loading the figures…</p>}

      {!loading && !loadError && !report.error && (
        terms.data.length === 0 && report.data.offerings.length === 0 ? (
          <EmptyState icon={<BarChart3 className="w-10 h-10" />} title="Nothing to report yet">
            Reports fill in once terms and offerings are set up and people register.
          </EmptyState>
        ) : (
          <>
            <Tabs tabs={tabs} value={current} onChange={setTab} label="Reports" idBase="reports" />

            <TabPanel idBase="reports" id={current}>
              {current !== 'compare' && (
                <div className="card max-w-md mb-6 print:hidden">
                  <TermSelect terms={terms.data} value={termKey} onChange={setTermChoice} showNone={showNone} />
                </div>
              )}
              {current === 'overview' && <OverviewTab {...props} />}
              {current === 'money' && canFinance && <MoneyTab {...props} canSeeNames={canSeeNames} />}
              {current === 'attendance' && <AttendanceTab {...props} />}
              {current === 'compare' && (
                <CompareTab data={report.data} terms={terms.data} termKey={termKey} showNone={showNone} canFinance={canFinance} canExport={canExport} />
              )}
            </TabPanel>
          </>
        )
      )}
    </div>
  );
}
