import { useState } from 'react';
import { Plus } from 'lucide-react';
import { budgetRows, financeRules, fiscalYearLabel, fiscalYearOf } from '../../../core/finance';
import { newId } from '../../../core/ids';
import { putItem, removeItem } from '../../../core/lists';
import type { BudgetLine, Expense, ExpenseKind, FinanceRules, Payment, PaymentKind } from '../../../core/model';
import { centsToDecimal, formatCents, parseMoney } from '../../../core/money';
import { usePermission } from '../../../core/react';
import { localISODate } from '../../../core/text';
import { ConfirmDialog, EmptyState, MoneyField, SelectField } from '../../../ui';
import { ItemForm } from '../../shared/forms/ItemForm';
import { useSettingsSave } from '../../shared/forms/useSettingsSave';
import { EXPENSE_KIND_LABELS, KIND_LABELS } from '../payments/paymentText';
import { ExportButton, TableCard, TD, TD_NUM, TH, TH_NUM, useCsvExport } from '../reports/shared';

const INCOME = Object.keys(KIND_LABELS) as PaymentKind[];
const OUTGO = Object.keys(EXPENSE_KIND_LABELS) as ExpenseKind[];
const kindLabel = (l: Pick<BudgetLine, 'direction' | 'kind'>) => (l.direction === 'income' ? KIND_LABELS[l.kind as PaymentKind] : EXPENSE_KIND_LABELS[l.kind as ExpenseKind]) ?? l.kind;

/** Drafts keep the kind as "income:registration", so that one list offers both. */
interface Draft { fund: string; what: string; amount: string }

export function BudgetTab({ rules, payments, expenses }: { rules: FinanceRules; payments: readonly Payment[]; expenses: readonly Expense[] }) {
  const save = useSettingsSave();
  const canEdit = usePermission('finance.setup');
  const exportCsv = useCsvExport();
  const today = localISODate();
  const now = fiscalYearOf(today, rules.fiscalYearStartMonth);
  const [year, setYear] = useState(now);
  const [editing, setEditing] = useState<{ line: BudgetLine | null } | null>(null);
  const [removing, setRemoving] = useState<BudgetLine | null>(null);
  const label = (y: number) => fiscalYearLabel(y, rules.fiscalYearStartMonth);
  const years = [...new Set([now + 1, now, ...rules.budget.map(l => l.year)])].sort((a, b) => b - a);
  const rows = budgetRows({ payments, expenses, rules, year, to: today });
  const before = rules.budget.filter(l => l.year === year - 1);
  const fundName = (k: string) => rules.funds.find(f => f.key === k)?.label ?? 'A fund that no longer exists';
  const change = (edit: (b: BudgetLine[]) => BudgetLine[], summary: string, message?: string) => save(s => { const r = financeRules(s); return { finance: { ...r, budget: edit(r.budget) } }; }, summary, message);
  const total = (dir: BudgetLine['direction']) => rows.filter(r => r.line.direction === dir).reduce((t, r) => ({ plan: t.plan + r.line.amountCents, real: t.real + r.actualCents }), { plan: 0, real: 0 });

  return (
    <div className="space-y-5">
      <div className="card grid gap-4 sm:grid-cols-2 items-end">
        <SelectField label="Year" value={String(year)} onChange={e => setYear(Number(e.target.value))}>
          {years.map(y => <option key={y} value={y}>{label(y)}</option>)}
        </SelectField>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" onClick={() => setEditing({ line: null })}><Plus className="w-5 h-5" aria-hidden="true" />Add a budget line</button>
            {rows.length === 0 && before.length > 0 && (
              <button type="button" className="btn-secondary" onClick={() => void change(b => [...b, ...before.map(l => ({ ...l, id: newId(), year }))], `Started the ${label(year)} budget from the year before.`, 'Copied. Now change what is different this year.')}>
                Start from the {label(year - 1)} budget
              </button>
            )}
          </div>
        )}
      </div>
      {rows.length === 0 ? <EmptyState title={`No budget for ${label(year)} yet`}>Enter what the council approved, and Schola shows how the year is going against it.</EmptyState> : (
        <TableCard id="budget-table" title={`Budget for ${label(year)}`} description={year === now ? 'What came in and went out so far this year, against the plan for the whole year.' : undefined}
          actions={<ExportButton onClick={() => exportCsv(`budget-${label(year)}`, [['Fund', 'In or out', 'For', 'Budget', 'So far', 'Difference'],
            ...rows.map(r => [fundName(r.line.fund), r.line.direction === 'income' ? 'In' : 'Out', kindLabel(r.line), centsToDecimal(r.line.amountCents), centsToDecimal(r.actualCents), centsToDecimal(r.differenceCents)])])} />}>
          <table className="min-w-full">
            <caption className="sr-only">Budget and actual amounts for {label(year)}</caption>
            <thead className="bg-gray-50"><tr>
              <th scope="col" className={TH}>Fund</th><th scope="col" className={TH}>For</th><th scope="col" className={TH_NUM}>Budget</th><th scope="col" className={TH_NUM}>So far</th><th scope="col" className={TH_NUM}>Difference</th>
              {canEdit && <th scope="col"><span className="sr-only">Actions</span></th>}
            </tr></thead>
            {(['income', 'expense'] as const).map(dir => rows.some(r => r.line.direction === dir) && (
              <tbody key={dir} className="divide-y divide-gray-200">
                <tr><th scope="rowgroup" colSpan={canEdit ? 6 : 5} className="text-left px-4 pt-4 pb-1 text-lg">{dir === 'income' ? 'Money in' : 'Money out'}</th></tr>
                {rows.filter(r => r.line.direction === dir).map(r => {
                  const over = dir === 'expense' && r.differenceCents > 0;
                  return (
                    <tr key={r.line.id}>
                      <td className={TD}>{fundName(r.line.fund)}</td><td data-main className={TD}>{kindLabel(r.line)}</td>
                      <td className={TD_NUM}>{formatCents(r.line.amountCents)}</td><td className={TD_NUM}>{formatCents(r.actualCents)}</td>
                      <td className={`${TD_NUM} ${over ? 'text-red-800 font-bold' : ''}`}>{formatCents(r.differenceCents)}{over && <span className="block text-sm">Over budget: tell the council</span>}</td>
                      {canEdit && (
                        <td className={TD}><div className="flex flex-wrap gap-2 justify-end">
                          <button type="button" className="btn-secondary" onClick={() => setEditing({ line: r.line })}>Change<span className="sr-only"> {fundName(r.line.fund)}, {kindLabel(r.line)}</span></button>
                          <button type="button" className="btn-ghost" onClick={() => setRemoving(r.line)}>Remove<span className="sr-only"> {fundName(r.line.fund)}, {kindLabel(r.line)}</span></button>
                        </div></td>
                      )}
                    </tr>
                  );
                })}
                <tr className="font-bold bg-gray-50"><td className={TD} colSpan={2}>Total {dir === 'income' ? 'in' : 'out'}</td><td className={TD_NUM}>{formatCents(total(dir).plan)}</td><td className={TD_NUM}>{formatCents(total(dir).real)}</td><td className={TD_NUM}>{formatCents(total(dir).real - total(dir).plan)}</td>{canEdit && <td />}</tr>
              </tbody>
            ))}
          </table>
        </TableCard>
      )}
      {editing && (
        <ItemForm<Draft> title={editing.line ? 'Change a budget line' : `Add a budget line for ${label(year)}`} submitLabel="Save" onClose={() => setEditing(null)}
          initial={{ fund: editing.line?.fund ?? rules.funds[0].key, what: editing.line ? `${editing.line.direction}:${editing.line.kind}` : 'income:registration', amount: editing.line ? centsToDecimal(editing.line.amountCents) : '' }}
          check={d => {
            const cents = parseMoney(d.amount);
            const twice = rules.budget.some(l => l.id !== editing.line?.id && l.year === year && l.fund === d.fund && `${l.direction}:${l.kind}` === d.what);
            return { amount: cents === null || cents <= 0 ? 'Enter an amount like 1200.00.' : undefined, what: twice ? 'There is already a line for this. Change that one.' : undefined };
          }}
          onSave={d => {
            const [direction, kind] = d.what.split(':') as [BudgetLine['direction'], string];
            const line: BudgetLine = { id: editing.line?.id ?? newId(), year, fund: d.fund, direction, kind, amountCents: parseMoney(d.amount)! };
            return change(b => putItem(b, line, editing.line), `${editing.line ? 'Changed' : 'Added'} the ${label(year)} budget line for ${kindLabel(line)} (${fundName(d.fund)}): ${formatCents(line.amountCents)}.`);
          }}>
          {({ d, text, errors }) => (
            <>
              <SelectField label="Fund" value={d.fund} onChange={text('fund')} data-autofocus>{rules.funds.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}</SelectField>
              <SelectField label="For" value={d.what} onChange={text('what')} error={errors.what}>
                <optgroup label="Money in">{INCOME.map(k => <option key={k} value={`income:${k}`}>{KIND_LABELS[k]}</option>)}</optgroup>
                <optgroup label="Money out">{OUTGO.map(k => <option key={k} value={`expense:${k}`}>{EXPENSE_KIND_LABELS[k]}</option>)}</optgroup>
              </SelectField>
              <MoneyField label="Amount for the whole year" value={d.amount} onChange={text('amount')} error={errors.amount} />
            </>
          )}
        </ItemForm>
      )}
      {removing && (
        <ConfirmDialog title="Remove this budget line?" confirmLabel="Remove it" destructive onCancel={() => setRemoving(null)}
          onConfirm={async () => { if (await change(b => removeItem(b, removing.id), `Removed the ${label(year)} budget line for ${kindLabel(removing)}.`, 'Removed.')) setRemoving(null); }}>
          <p>{fundName(removing.fund)}, {kindLabel(removing)}: {formatCents(removing.amountCents)}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
