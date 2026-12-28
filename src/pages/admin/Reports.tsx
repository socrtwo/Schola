/**
 * Reports (#/admin/reports): the ready-made and the kept reports, one of them
 * with its PDF, Excel and CSV files (?report=…), building one from any field
 * (?build=…), and a term at a glance (?tab=…). The screens are in
 * src/pages/admin/reports/, the working out is in src/core/reports/.
 */
import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarCheck, Columns2, DollarSign, FileBarChart, LayoutDashboard, ListTodo, Plus } from 'lucide-react';
import { focusMain } from '../../app/pageChrome';
import { usePermission } from '../../core/react';
import { Notice, PageHeader, TabPanel, Tabs, type TabDef } from '../../ui';
import { AllReports } from './reports/AllReports';
import { BuildReport } from './reports/BuildReport';
import { CheckTab } from './reports/CheckTab';
import { Glance, type GlanceTab } from './reports/Glance';
import { buildLink } from './reports/links';
import { OneReport } from './reports/OneReport';
import { useCanSumMoney } from './reports/shared';

export default function Reports() {
  const canView = usePermission('reports.view');
  const [params] = useSearchParams();
  const report = params.get('report');
  const build = params.get('build');

  // A report opens at its top, with the keyboard in it, like a page of its own.
  const place = `${report}|${build}`;
  const before = useRef(place);
  useEffect(() => {
    if (before.current === place) return;
    before.current = place;
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
    focusMain();
  }, [place]);

  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader title="Reports" />
        <Notice tone="warning">Your account is not allowed to see reports. Ask an administrator if you need them.</Notice>
      </div>
    );
  }
  if (build) return <BuildReport key={build} from={build} />;
  if (report) return <OneReport key={report} id={report} />;
  return <Overview />;
}

type Tab = 'all' | 'check' | GlanceTab;

function Overview() {
  const [params, setParams] = useSearchParams();
  const mayFinance = usePermission('reports.finance');
  const canSum = useCanSumMoney();
  const canFinance = mayFinance && canSum;
  const icon = 'w-5 h-5';
  const tabs: TabDef<Tab>[] = [
    { id: 'all', label: 'All reports', icon: <FileBarChart className={icon} aria-hidden="true" /> },
    { id: 'overview', label: 'Registrations and places', icon: <LayoutDashboard className={icon} aria-hidden="true" /> },
    ...(canFinance ? [{ id: 'money' as const, label: 'Money', icon: <DollarSign className={icon} aria-hidden="true" /> }] : []),
    { id: 'attendance', label: 'Attendance', icon: <CalendarCheck className={icon} aria-hidden="true" /> },
    { id: 'compare', label: 'Compare two terms', icon: <Columns2 className={icon} aria-hidden="true" /> },
    { id: 'check', label: 'Things to check', icon: <ListTodo className={icon} aria-hidden="true" /> },
  ];
  const tab = tabs.find(t => t.id === params.get('tab'))?.id ?? 'all';
  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        description="Registrations, attendance, money and anything else Schola keeps, with charts, term against term, as a PDF or an Excel file."
        actions={<Link to={buildLink()} className="btn-primary"><Plus className="w-5 h-5" aria-hidden="true" />Build a report</Link>}
      />
      {mayFinance && !canSum && (
        <Notice>Your account does not show single payments, so there are no money figures here. The treasurer files the financial reports under Council records.</Notice>
      )}
      <Tabs tabs={tabs} value={tab} onChange={t => setParams(t === 'all' ? {} : { tab: t })} label="Reports" idBase="reports" />
      <TabPanel idBase="reports" id={tab}>
        {tab === 'all' ? <AllReports /> : tab === 'check' ? <CheckTab /> : <Glance tab={tab} canFinance={canFinance} />}
      </TabPanel>
    </div>
  );
}
