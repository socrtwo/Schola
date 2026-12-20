import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BarChart3, ClipboardCheck, Coins, Gift, Scale } from 'lucide-react';
import { formatDate } from '../domain/text';
import { reconcile, type DateRange } from '../reports/finance';
import { useDb } from '../store/hooks';
import { PageHeader, TabPanel, Tabs, type TabDef } from '../ui';
import { AttendanceTab } from './reports/AttendanceTab';
import { BalancesTab } from './reports/BalancesTab';
import { DateRangeControl, type Dates } from './reports/DateRangeControl';
import { DonationsTab } from './reports/DonationsTab';
import { OverviewTab } from './reports/OverviewTab';
import { RevenueTab } from './reports/RevenueTab';
import { describeRange, rangeFileSlug, ReconciliationStatus, ReportHeading } from './reports/shared';

type TabId = 'overview' | 'revenue' | 'balances' | 'attendance' | 'donations';

const TABS: TabDef<TabId>[] = [
  { id: 'overview', label: 'Overview', icon: <BarChart3 className="w-5 h-5" aria-hidden="true" /> },
  { id: 'revenue', label: 'Revenue', icon: <Coins className="w-5 h-5" aria-hidden="true" /> },
  { id: 'balances', label: 'Balances', icon: <Scale className="w-5 h-5" aria-hidden="true" /> },
  { id: 'attendance', label: 'Attendance', icon: <ClipboardCheck className="w-5 h-5" aria-hidden="true" /> },
  { id: 'donations', label: 'Donations', icon: <Gift className="w-5 h-5" aria-hidden="true" /> },
];

/** The reports whose figures follow the dates chosen. Balances and attendance never do. */
const FOLLOWS_DATES: Record<TabId, boolean> = {
  overview: true, revenue: true, donations: true, balances: false, attendance: false,
};

const TITLES: Record<TabId, string> = {
  overview: 'Overview of money on the ledger',
  revenue: 'Revenue by class',
  balances: 'Balances',
  attendance: 'Attendance',
  donations: 'Donations',
};

const isTab = (value: string | null): value is TabId => TABS.some(t => t.id === value);

const PRINT_PLAIN = 'print:[&_*]:!text-black print:[&_*]:!bg-transparent print:[&_*]:!shadow-none';

/**
 * Reports. Every figure on these tabs is what `src/reports/finance.ts` and
 * `src/reports/attendance.ts` return from the ledger and the attendance
 * records; the tabs only lay the figures out and add up totals rows. The
 * reconciliation result is shown with the money reports, and a failure is
 * shown on every tab.
 */
export default function Reports() {
  const db = useDb();
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const tab: TabId = isTab(requested) ? requested : 'overview';
  const setTab = (id: TabId) => {
    const next = new URLSearchParams(params);
    next.set('tab', id);
    setParams(next, { replace: true });
  };

  const [dates, setDates] = useState<Dates>({ from: '', to: '' });
  const datesProblem = dates.from && dates.to && dates.from > dates.to
    ? 'This date is before the “From” date.'
    : null;
  const chosen: DateRange | undefined = dates.from || dates.to
    ? { from: dates.from || undefined, to: dates.to || undefined }
    : undefined;

  const followsDates = FOLLOWS_DATES[tab];
  const range = followsDates ? chosen : undefined;
  const rangeLabel = describeRange(range);
  const orgName = db.settings.orgName.trim();
  const demoData = db.meta.dataset === 'demo';
  const showAllDates = () => setDates({ from: '', to: '' });

  let panel;
  if (followsDates && datesProblem) {
    // Dates that cannot be used: say so and show no figures, rather than a report of zeros.
    panel = (
      <div className="space-y-5">
        <ReportHeading title={TITLES[tab]} covers="No dates to report on yet" orgName={orgName} demoData={demoData} />
        <p role="alert" className="text-base font-semibold text-red-800 bg-red-50 border border-red-400 rounded-xl px-4 py-3">
          The &ldquo;To&rdquo; date ({formatDate(dates.to)}) is before the &ldquo;From&rdquo; date
          ({formatDate(dates.from)}), so there is no report to show. Change one of the dates, or choose
          &ldquo;All dates&rdquo;. The dates have been left as you entered them.
        </p>
      </div>
    );
  } else {
    const result = reconcile(db, range);
    const status = <ReconciliationStatus result={result} covers={rangeLabel} quietWhenOk={tab === 'attendance'} />;
    const money = {
      db, orgName, demoData, range, rangeLabel, rangeSlug: rangeFileSlug(range), onShowAllDates: showAllDates,
      top: status,
    };
    panel = (
      <>
        {tab === 'overview' && <OverviewTab {...money} />}
        {tab === 'revenue' && <RevenueTab {...money} />}
        {tab === 'donations' && <DonationsTab {...money} />}
        {tab === 'balances' && <BalancesTab db={db} orgName={orgName} demoData={demoData} top={status} />}
        {tab === 'attendance' && <AttendanceTab db={db} orgName={orgName} demoData={demoData} top={status} />}
      </>
    );
  }

  return (
    <div className="space-y-6 print:space-y-4">
      <PageHeader title="Reports"
        description="Money, balances and attendance, worked out from the ledger and the attendance records. Each report can be exported or printed." />
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Reports" idBase="reports" />
      <TabPanel idBase="reports" id={tab}>
        {/* On paper: black text on white whatever the colours on screen, with no card shadows. */}
        <div className={`space-y-5 ${PRINT_PLAIN}`}>
          {/* Kept in one place for every dated report, and while the dates are being corrected, so the
              date boxes are never rebuilt (and never lose the keyboard) as someone types in them. */}
          {followsDates && <DateRangeControl value={dates} onChange={setDates} problem={datesProblem} />}
          {panel}
        </div>
      </TabPanel>
    </div>
  );
}
