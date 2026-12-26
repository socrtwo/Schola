import { useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { financeRules } from '../../../core/finance';
import { newId } from '../../../core/ids';
import { putItem, removeItem } from '../../../core/lists';
import { ConflictError, DomainError } from '../../../core/errors';
import type { Expense, FinanceRules, Fund, FundTransfer, Payment, PaymentMethod } from '../../../core/model';
import { centsToDecimal, formatCents, parseMoney } from '../../../core/money';
import { formatDate, isISODate, localISODate } from '../../../core/text';
import { CheckboxField, ConfirmDialog, MoneyField, Notice, SelectField, TextField } from '../../../ui';
import { ItemForm } from '../../shared/forms/ItemForm';
import { useSettingsSave } from '../../shared/forms/useSettingsSave';
import { slugFor } from '../../../core/site';
import { METHOD_LABELS } from '../payments/paymentText';
import { TableCard, TD, TD_NUM, TH, TH_NUM } from '../reports/shared';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const METHODS = Object.keys(METHOD_LABELS) as PaymentMethod[];

export function FundsTab({ rules, payments, expenses }: { rules: FinanceRules; payments: readonly Payment[]; expenses: readonly Expense[] }) {
  const saveSettings = useSettingsSave();
  const save = (edit: (r: FinanceRules) => FinanceRules, summary: string, message?: string) => saveSettings(s => ({ finance: edit(financeRules(s)) }), summary, message);
  const [fund, setFund] = useState<{ item: Fund | null } | null>(null);
  const [transfer, setTransfer] = useState<{ item: FundTransfer | null } | null>(null);
  const [removing, setRemoving] = useState<{ fund?: Fund; transfer?: FundTransfer } | null>(null);
  const name = (k: string) => rules.funds.find(f => f.key === k)?.label ?? k;
  const used = (k: string) => payments.some(p => p.fund === k) || expenses.some(e => e.fund === k) || rules.budget.some(l => l.fund === k) || rules.transfers.some(t => t.from === k || t.to === k);
  const transfers = [...rules.transfers].sort((a, b) => b.on.localeCompare(a.on));

  return (
    <div className="space-y-6">
      <RulesForm rules={rules} save={save} />
      <TableCard id="funds-table" title="Funds" description="Money kept apart in the books, for example the program, an awards fund and an endowment. The first one is used when nothing else is chosen."
        actions={<button type="button" className="btn-primary" onClick={() => setFund({ item: null })}><Plus className="w-5 h-5" aria-hidden="true" />Add a fund</button>}>
        <table className="min-w-full">
          <caption className="sr-only">Funds</caption>
          <thead className="bg-gray-50"><tr>{['Fund', 'Bank account', 'Opening balance'].map(h => <th key={h} scope="col" className={TH}>{h}</th>)}<th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody className="divide-y divide-gray-200">
            {rules.funds.map((f, i) => (
              <tr key={f.key}>
                <td className={`${TD} font-semibold`}>{f.label}{i === 0 && <span className="block font-normal text-gray-700">Used when nothing else is chosen</span>}</td>
                <td className={TD}>{f.account || 'Decided by the way of paying'}</td>
                <td className={TD}>{f.openingOn ? `${formatCents(f.openingCents ?? 0)} on ${formatDate(f.openingOn)}` : 'Not entered'}</td>
                <td className={TD}><div className="flex flex-wrap gap-2 justify-end">
                  <button type="button" className="btn-secondary" onClick={() => setFund({ item: f })}>Change<span className="sr-only"> {f.label}</span></button>
                  {i > 0 && f.key !== rules.donationFund && !used(f.key) && <button type="button" className="btn-ghost" onClick={() => setRemoving({ fund: f })}>Remove<span className="sr-only"> {f.label}</span></button>}
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableCard>
      {rules.funds.length > 1 && (
        <TableCard id="transfers-table" title="Money moved between funds" description="For example a surplus the council gave to the awards."
          actions={<button type="button" className="btn-secondary" onClick={() => setTransfer({ item: null })}><Plus className="w-5 h-5" aria-hidden="true" />Move money</button>}>
          {transfers.length === 0 ? <p className="px-4 pb-4">Nothing has been moved.</p> : (
            <table className="min-w-full">
              <caption className="sr-only">Money moved between funds</caption>
              <thead className="bg-gray-50"><tr>{['Date', 'From', 'To', 'Note'].map(h => <th key={h} scope="col" className={TH}>{h}</th>)}<th scope="col" className={TH_NUM}>Amount</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody className="divide-y divide-gray-200">
                {transfers.map(t => (
                  <tr key={t.id}>
                    <td className={`${TD} whitespace-nowrap`}>{formatDate(t.on)}</td><td className={TD}>{name(t.from)}</td><td className={TD}>{name(t.to)}</td><td className={TD}>{t.note}</td>
                    <td className={TD_NUM}>{formatCents(t.amountCents)}</td>
                    <td className={TD}><div className="flex flex-wrap gap-2 justify-end">
                      <button type="button" className="btn-secondary" onClick={() => setTransfer({ item: t })}>Change<span className="sr-only"> {formatDate(t.on)}, {formatCents(t.amountCents)}</span></button>
                      <button type="button" className="btn-ghost" onClick={() => setRemoving({ transfer: t })}>Remove<span className="sr-only"> {formatDate(t.on)}, {formatCents(t.amountCents)}</span></button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </TableCard>
      )}
      {fund && (
        <ItemForm title={fund.item ? `Change ${fund.item.label}` : 'Add a fund'} submitLabel="Save" onClose={() => setFund(null)}
          initial={{ label: fund.item?.label ?? '', account: fund.item?.account ?? '', opening: fund.item?.openingOn ? centsToDecimal(fund.item.openingCents ?? 0) : '', on: fund.item?.openingOn ?? '' }}
          check={d => {
            const cents = d.opening.trim() ? parseMoney(d.opening, { allowNegative: true }) : 0;
            return {
              label: !d.label.trim() ? 'Enter a name for the fund.' : rules.funds.some(f => f.key !== fund.item?.key && f.label.trim().toLowerCase() === d.label.trim().toLowerCase()) ? 'There is already a fund with this name.' : undefined,
              opening: cents === null ? 'This is not an amount of money. Enter it like 1250.00.' : undefined,
              on: d.on && !isISODate(d.on) ? 'Enter a real date.' : d.opening.trim() && !d.on ? 'Enter the day the fund held this amount.' : undefined,
            };
          }}
          onSave={d => {
            const before = fund.item;
            return save(r => {
              let key = before?.key ?? (slugFor(d.label) || 'fund');
              if (!before) for (let n = 2; r.funds.some(f => f.key === key); n++) key = `${slugFor(d.label) || 'fund'}-${n}`;
              const item: Fund = { key, label: d.label.trim(), ...(d.account.trim() ? { account: d.account.trim() } : {}), ...(d.on ? { openingOn: d.on, openingCents: d.opening.trim() ? parseMoney(d.opening, { allowNegative: true })! : 0 } : {}) };
              if (!before) return { ...r, funds: [...r.funds, item] };
              const at = r.funds.findIndex(f => f.key === before.key);
              if (at < 0 || JSON.stringify(r.funds[at]) !== JSON.stringify(before)) throw new ConflictError('settings', before.key);
              return { ...r, funds: r.funds.map((f, i) => (i === at ? item : f)) };
            }, `${before ? 'Changed' : 'Added'} the fund ${d.label.trim()}.`);
          }}>
          {({ d, text, errors }) => (
            <>
              <TextField label="Name" value={d.label} onChange={text('label')} error={errors.label} autoComplete="off" data-autofocus />
              <TextField label="Bank account" optional value={d.account} onChange={text('account')} help="A name is enough, such as School checking account. Do not write the account number here." autoComplete="off" />
              <div className="grid gap-4 sm:grid-cols-2">
                <MoneyField label="In the fund to begin with" optional value={d.opening} onChange={text('opening')} error={errors.opening} />
                <TextField label="At the start of this day" optional type="date" value={d.on} onChange={text('on')} error={errors.on} />
              </div>
              <Notice>Schola works out the balance from this amount and everything recorded from that day on.</Notice>
            </>
          )}
        </ItemForm>
      )}
      {transfer && (
        <ItemForm title={transfer.item ? 'Change money moved' : 'Move money between funds'} submitLabel="Save" onClose={() => setTransfer(null)}
          initial={{ on: transfer.item?.on ?? localISODate(), from: transfer.item?.from ?? rules.funds[0].key, to: transfer.item?.to ?? rules.funds[1].key, amount: transfer.item ? centsToDecimal(transfer.item.amountCents) : '', note: transfer.item?.note ?? '' }}
          check={d => { const c = parseMoney(d.amount); return { on: isISODate(d.on) ? undefined : 'Enter a real date.', to: d.from === d.to ? 'Choose two different funds.' : undefined, amount: c === null || c <= 0 ? 'Enter an amount like 500.00.' : undefined }; }}
          onSave={d => {
            const item: FundTransfer = { id: transfer.item?.id ?? newId(), on: d.on, from: d.from, to: d.to, amountCents: parseMoney(d.amount)!, ...(d.note.trim() ? { note: d.note.trim() } : {}) };
            return save(r => ({ ...r, transfers: putItem(r.transfers, item, transfer.item) }), `${transfer.item ? 'Changed' : 'Recorded'} ${formatCents(item.amountCents)} moved from ${name(item.from)} to ${name(item.to)}.`);
          }}>
          {({ d, text, errors }) => (
            <>
              <TextField label="Date" type="date" value={d.on} onChange={text('on')} error={errors.on} data-autofocus />
              <div className="grid gap-4 sm:grid-cols-2">
                <SelectField label="From" value={d.from} onChange={text('from')}>{rules.funds.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}</SelectField>
                <SelectField label="To" value={d.to} onChange={text('to')} error={errors.to}>{rules.funds.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}</SelectField>
              </div>
              <MoneyField label="Amount" value={d.amount} onChange={text('amount')} error={errors.amount} />
              <TextField label="Note" optional value={d.note} onChange={text('note')} help="For example when the council decided it." />
            </>
          )}
        </ItemForm>
      )}
      {removing && (
        <ConfirmDialog title={removing.fund ? `Remove the fund ${removing.fund.label}?` : 'Remove this entry?'} confirmLabel="Remove it" destructive onCancel={() => setRemoving(null)}
          onConfirm={async () => {
            const { fund: f, transfer: t } = removing;
            const ok = f ? await save(r => {
              if (r.donationFund === f.key || r.funds[0].key === f.key || r.budget.some(l => l.fund === f.key) || r.transfers.some(x => x.from === f.key || x.to === f.key)) throw new DomainError('in-use', 'This fund is in use now, so it cannot be removed. Nothing was changed.');
              return { ...r, funds: r.funds.filter(x => x.key !== f.key) };
            }, `Removed the fund ${f.label}.`, 'Removed.')
              : await save(r => ({ ...r, transfers: removeItem(r.transfers, t!.id) }), `Removed ${formatCents(t!.amountCents)} moved from ${name(t!.from)} to ${name(t!.to)} on ${t!.on}.`, 'Removed.');
            if (ok) setRemoving(null);
          }}>
          <p>{removing.fund ? 'Nothing uses it: no payment, expense, budget line or move.' : 'The balances of both funds change back.'}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

function RulesForm({ rules, save }: { rules: FinanceRules; save: (edit: (r: FinanceRules) => FinanceRules, summary: string, message?: string) => Promise<boolean> }) {
  const start = {
    month: String(rules.fiscalYearStartMonth), donationFund: rules.donationFund, thank: rules.thankFromCents === null ? '' : centsToDecimal(rules.thankFromCents),
    voucher: rules.requireVoucher, accounts: Object.fromEntries(METHODS.map(m => [m, rules.accountByMethod[m] ?? ''])) as Record<PaymentMethod, string>,
  };
  const [d, setD] = useState(start);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const cents = d.thank.trim() ? parseMoney(d.thank) : null;
    if (d.thank.trim() && (cents === null || cents < 0)) { setError('Enter an amount like 25.00, or leave it blank for no thank-you list.'); return; }
    setError(null);
    setSaving(true);
    await save(r => ({
      ...r, fiscalYearStartMonth: Number(d.month), donationFund: d.donationFund, thankFromCents: cents, requireVoucher: d.voucher,
      accountByMethod: Object.fromEntries(METHODS.filter(m => d.accounts[m].trim()).map(m => [m, d.accounts[m].trim()])),
    }), 'Changed the money rules (year, donations, bank accounts, vouchers).');
    setSaving(false);
  };
  return (
    <form className="card space-y-4" noValidate onSubmit={submit} aria-labelledby="money-rules">
      <h2 id="money-rules" className="text-xl font-semibold">Rules</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField label="The school’s year starts in" value={d.month} onChange={e => setD(x => ({ ...x, month: e.target.value }))}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</SelectField>
        <SelectField label="Donations go to" value={d.donationFund} onChange={e => setD(x => ({ ...x, donationFund: e.target.value }))}>{rules.funds.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}</SelectField>
        <MoneyField label="Thank donors from" optional value={d.thank} error={error} onChange={e => setD(x => ({ ...x, thank: e.target.value }))} help="Leave blank for no list." />
      </div>
      <CheckboxField label="An expense needs a dated invoice or voucher before it can be marked paid" checked={d.voucher} onChange={e => setD(x => ({ ...x, voucher: e.target.checked }))} />
      <fieldset>
        <legend className="field-label">Which bank account does the money go to?</legend>
        <p className="field-help">A name is enough. Do not write account numbers here. A fund with its own account is not affected.</p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {METHODS.map(m => <TextField key={m} label={METHOD_LABELS[m]} optional value={d.accounts[m]} onChange={e => setD(x => ({ ...x, accounts: { ...x.accounts, [m]: e.target.value } }))} autoComplete="off" />)}
        </div>
      </fieldset>
      <button type="submit" className="btn-primary" disabled={saving || JSON.stringify(d) === JSON.stringify(start)}>{saving ? 'Saving…' : 'Save the rules'}</button>
    </form>
  );
}
