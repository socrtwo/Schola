/**
 * Expenses and presenter pay (#/admin/expenses, expenses.view; changes need
 * expenses.edit): the list of costs, income against expenses per offering,
 * and presenter totals per calendar year with the W-9 note.
 */
import { useMemo, useState } from 'react';
import { BarChart3, Plus, Receipt, Users } from 'lucide-react';
import type { Expense } from '../../core/model';
import { formatCents } from '../../core/money';
import { useAuth, usePermission, useQuery, useSettings, useStore } from '../../core/react';
import { formatDate } from '../../core/text';
import { newestTermsFirst } from '../../core/termOrder';
import { CheckboxField, ConfirmDialog, EmptyState, Notice, PageHeader, SelectField, Stat, TableBox, TabPanel, Tabs, useSave } from '../../ui';
import { deleteExpense } from './expenses/expenseActions';
import { ExpenseForm } from './expenses/ExpenseForm';
import { OfferingSummary, PresenterTotals } from './expenses/Summaries';
import { EXPENSE_KIND_LABELS, METHOD_LABELS } from './payments/paymentText';
import { plural } from './people/shared';

type Tab = 'list' | 'offerings' | 'presenters';

export default function Expenses() {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const canEdit = usePermission('expenses.edit');
  const { data: settings } = useSettings();
  const expenses = useQuery('expenses');
  const offerings = useQuery('offerings');
  const presenters = useQuery('presenters');
  const terms = useQuery('terms');
  const enrollments = useQuery('enrollments');
  const payments = useQuery('payments');
  const [tab, setTab] = useState<Tab>('list');
  const [termId, setTermId] = useState('');
  const [offeringId, setOfferingId] = useState('');
  const [kind, setKind] = useState('');
  const [unpaidOnly, setUnpaidOnly] = useState(false);
  const [editing, setEditing] = useState<Expense | 'new' | null>(null);
  const [removing, setRemoving] = useState<Expense | null>(null);

  const offeringById = useMemo(() => new Map(offerings.data.map(o => [o.id, o])), [offerings.data]);
  const presenterById = useMemo(() => new Map(presenters.data.map(p => [p.id, p])), [presenters.data]);
  const sortedTerms = useMemo(() => newestTermsFirst(terms.data), [terms.data]);
  const filtered = useMemo(() => expenses.data.filter(e => {
    if (termId && (termId === 'none' ? e.termId !== null : e.termId !== termId)) return false;
    if (offeringId && (offeringId === 'none' ? e.offeringId !== null : e.offeringId !== offeringId)) return false;
    if (kind && e.kind !== kind) return false;
    if (unpaidOnly && e.paidOn) return false;
    return true;
  }).sort((a, b) => (b.paidOn ?? '9999').localeCompare(a.paidOn ?? '9999') || b.createdAt.localeCompare(a.createdAt)),
  [expenses.data, termId, offeringId, kind, unpaidOnly]);
  const total = filtered.reduce((s, e) => s + e.amountCents, 0);
  const paid = filtered.filter(e => e.paidOn).reduce((s, e) => s + e.amountCents, 0);

  const remove = async () => {
    const e = removing;
    setRemoving(null);
    if (e) await save(() => deleteExpense(store, user, e), 'Expense removed.');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Expenses and presenter pay"
        description="Presenter fees and other costs, what each offering brings in against what it costs, and yearly totals per presenter."
        actions={canEdit ? (
          <button type="button" className="btn-primary" onClick={() => setEditing('new')}>
            <Plus className="w-5 h-5" aria-hidden="true" />Record an expense
          </button>
        ) : undefined}
      />
      <Tabs<Tab>
        idBase="expenses"
        label="Expense views"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'list', label: 'Expenses', icon: <Receipt className="w-5 h-5" aria-hidden="true" /> },
          { id: 'offerings', label: 'By offering', icon: <BarChart3 className="w-5 h-5" aria-hidden="true" /> },
          { id: 'presenters', label: 'Presenter totals', icon: <Users className="w-5 h-5" aria-hidden="true" /> },
        ]}
      />
      {expenses.error && <Notice tone="danger" title="The expenses could not be loaded">{expenses.error}</Notice>}

      {tab === 'list' && (
        <TabPanel idBase="expenses" id="list">
          <div className="space-y-6">
            <div className="card grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <SelectField label="Term" value={termId} onChange={e => setTermId(e.target.value)}>
                <option value="">All terms</option>
                {sortedTerms.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                <option value="none">No term</option>
              </SelectField>
              <SelectField label="Offering" value={offeringId} onChange={e => setOfferingId(e.target.value)}>
                <option value="">All offerings</option>
                {[...offerings.data].sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true })).map(o => <option key={o.id} value={o.id}>{o.number} {o.title}</option>)}
                <option value="none">Not for one offering</option>
              </SelectField>
              <SelectField label="Kind" value={kind} onChange={e => setKind(e.target.value)}>
                <option value="">All kinds</option>
                {Object.entries(EXPENSE_KIND_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </SelectField>
              <div className="flex items-end pb-2">
                <CheckboxField label="Only not yet paid" checked={unpaidOnly} onChange={e => setUnpaidOnly(e.target.checked)} />
              </div>
            </div>
            <div className="stat-grid" aria-live="polite">
              <Stat label="Total shown" value={formatCents(total)} hint={plural(filtered.length, 'expense')} />
              <Stat label="Paid" value={formatCents(paid)} />
              <Stat label="Not yet paid" value={formatCents(total - paid)} />
            </div>
            {!expenses.loading && filtered.length === 0 ? (
              <EmptyState icon={<Receipt className="w-10 h-10" />} title={expenses.data.length === 0 ? 'No expenses yet' : 'No expenses match'}>
                {expenses.data.length === 0 ? 'Record presenter fees and other costs here.' : 'Try fewer filters.'}
              </EmptyState>
            ) : (
              <TableBox className="card p-0">
                <table className="w-full min-w-[48rem]">
                  <caption className="sr-only">Expenses</caption>
                  <thead className="bg-gray-50 border-b border-gray-200">
                    <tr>
                      <th scope="col" className="table-header">Paid to</th>
                      <th scope="col" className="table-header">For</th>
                      <th scope="col" className="table-header">Offering</th>
                      <th scope="col" className="table-header text-right">Amount</th>
                      <th scope="col" className="table-header">Paid</th>
                      {canEdit && <th scope="col" className="table-header"><span className="sr-only">Actions</span></th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {filtered.map(e => {
                      const o = e.offeringId ? offeringById.get(e.offeringId) : undefined;
                      const p = e.presenterId ? presenterById.get(e.presenterId) : undefined;
                      return (
                        <tr key={e.id}>
                          <th scope="row" className="table-cell text-base text-left font-normal">
                            {e.payee}
                            {p && p.name !== e.payee && <span className="block text-base text-gray-700">Presenter: {p.name}</span>}
                          </th>
                          <td className="table-cell text-base">{EXPENSE_KIND_LABELS[e.kind]}</td>
                          <td className="table-cell text-base">{o ? `${o.number} ${o.title}` : ''}</td>
                          <td className="table-cell text-base text-right tabular-nums">{formatCents(e.amountCents)}</td>
                          <td className="table-cell text-base">
                            {e.paidOn ? formatDate(e.paidOn) : <span className="font-semibold">Not paid yet</span>}
                            {e.paidOn && e.method && (
                              <span className="block text-base text-gray-700">
                                {e.method === 'check' && e.checkNumber ? `Check ${e.checkNumber}` : METHOD_LABELS[e.method]}
                              </span>
                            )}
                          </td>
                          {canEdit && (
                            <td className="table-cell text-base">
                              <div className="flex flex-wrap gap-1">
                                <button type="button" className="btn-ghost min-h-[44px] text-base" onClick={() => setEditing(e)} aria-label={`Change the ${formatCents(e.amountCents)} expense to ${e.payee}`}>Change</button>
                                {!e.paidOn && (
                                  <button type="button" className="btn-ghost min-h-[44px] text-base" onClick={() => setRemoving(e)} aria-label={`Remove the unpaid ${formatCents(e.amountCents)} expense to ${e.payee}`}>Remove</button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableBox>
            )}
          </div>
        </TabPanel>
      )}

      {tab === 'offerings' && (
        <TabPanel idBase="expenses" id="offerings">
          <OfferingSummary
            offerings={offerings.data}
            enrollments={enrollments.data}
            payments={payments.data}
            expenses={expenses.data}
            terms={sortedTerms}
            defaultTermId={settings?.currentTermId ?? ''}
          />
        </TabPanel>
      )}

      {tab === 'presenters' && (
        <TabPanel idBase="expenses" id="presenters">
          <PresenterTotals expenses={expenses.data} presenters={presenters.data} />
        </TabPanel>
      )}

      {editing && (
        <ExpenseForm
          expense={editing === 'new' ? null : editing}
          offerings={offerings.data}
          presenters={presenters.data}
          terms={sortedTerms}
          onClose={() => setEditing(null)}
          onSaved={() => setEditing(null)}
        />
      )}
      {removing && (
        <ConfirmDialog
          title="Remove this expense?"
          confirmLabel="Remove expense"
          destructive
          onCancel={() => setRemoving(null)}
          onConfirm={() => { void remove(); }}
        >
          <p>{formatCents(removing.amountCents)} to {removing.payee}, not paid yet. It will be removed from the list (the audit trail keeps a note of it).</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
