/** The treasurer's report to the council, the budget, and the school's funds and bank accounts (#/admin/finance). */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { financeRules } from '../../core/finance';
import { usePermission, useQuery, useSettings } from '../../core/react';
import { Notice, PageHeader, TabPanel, Tabs, type TabDef } from '../../ui';
import { BudgetTab } from './finance/BudgetTab';
import { FundsTab } from './finance/FundsTab';
import { ReportTab } from './finance/ReportTab';
import { LoadError, useCanSumMoney } from './reports/shared';

type Tab = 'report' | 'budget' | 'funds';

export default function TreasurersReport() {
  const maySetUp = usePermission('finance.setup');
  const allowed = useCanSumMoney();
  return (
    <div className="space-y-5">
      <PageHeader title="Treasurer’s report" description="What came in and went out of each fund, the budget, and the school's funds and accounts." />
      {allowed ? <Books maySetUp={maySetUp} /> : (
        <Notice title="Read the filed reports instead">
          Your account does not show single payments, so this page cannot add them up for you. The treasurer files each report under{' '}
          <Link className="underline font-semibold" to="/admin/records">Council records</Link>.
        </Notice>
      )}
    </div>
  );
}

function Books({ maySetUp }: { maySetUp: boolean }) {
  const settings = useSettings();
  const payments = useQuery('payments');
  const expenses = useQuery('expenses');
  const [tab, setTab] = useState<Tab>('report');
  const tabs: TabDef<Tab>[] = [{ id: 'report', label: 'Report' }, { id: 'budget', label: 'Budget' }, ...(maySetUp ? [{ id: 'funds' as const, label: 'Funds & accounts' }] : [])];
  const error = settings.error ?? payments.error ?? expenses.error;
  if (error) return <LoadError what="the money records" error={error} />;
  if (settings.loading || payments.loading || expenses.loading) return <p role="status">Adding up…</p>;
  const rules = financeRules(settings.data);
  const data = { rules, payments: payments.data, expenses: expenses.data };
  return (
    <>
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="Treasurer’s report" idBase="finance" />
      <TabPanel idBase="finance" id={tab}>
        {tab === 'report' ? <ReportTab {...data} orgName={settings.data?.org.name ?? ''} /> : tab === 'budget' ? <BudgetTab {...data} /> : <FundsTab key={settings.data?.version} {...data} />}
      </TabPanel>
    </>
  );
}
