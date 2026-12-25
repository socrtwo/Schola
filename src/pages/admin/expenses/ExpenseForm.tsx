/** Add or change an expense: presenter fees and other costs, linked to an offering. */
import { useMemo, useState, type FormEvent } from 'react';
import { ConflictError } from '../../../core/errors';
import type { Expense, ExpenseKind, Offering, PaymentMethod, Presenter, Term } from '../../../core/model';
import { centsToDecimal, formatCents, parseMoney } from '../../../core/money';
import { financeRules } from '../../../core/finance';
import { useAction, useAuth, useSettings, useStore } from '../../../core/react';
import { isISODate, localISODate } from '../../../core/text';
import { Modal, MoneyField, Notice, SelectField, TextAreaField, TextField, useToast } from '../../../ui';
import { useFocusFirstInvalid } from '../people/shared';
import { EXPENSE_KIND_LABELS, METHOD_LABELS } from '../payments/paymentText';
import { createExpense, updateExpense, type ExpenseInput } from './expenseActions';

interface Props {
  expense: Expense | null;
  offerings: readonly Offering[];
  presenters: readonly Presenter[];
  terms: readonly Term[];
  onClose: () => void;
  onSaved: (e: Expense) => void;
}

const KINDS = Object.keys(EXPENSE_KIND_LABELS) as ExpenseKind[];
const METHODS: PaymentMethod[] = ['check', 'cash', 'card', 'bank', 'paypal', 'other'];

export function ExpenseForm({ expense, offerings, presenters, terms, onClose, onSaved }: Props) {
  const store = useStore();
  const { user } = useAuth();
  const toast = useToast();
  const run = useAction();
  const [base, setBase] = useState<Expense | null>(expense);
  const [offeringId, setOfferingId] = useState(expense?.offeringId ?? '');
  const [presenterId, setPresenterId] = useState(expense?.presenterId ?? '');
  const [termId, setTermId] = useState(expense?.termId ?? '');
  const [kind, setKind] = useState<ExpenseKind>(expense?.kind ?? 'presenter-fee');
  const [payee, setPayee] = useState(expense?.payee ?? '');
  const [amount, setAmount] = useState(expense ? centsToDecimal(expense.amountCents) : '');
  const [paidOn, setPaidOn] = useState(expense?.paidOn ?? '');
  const [method, setMethod] = useState<string>(expense?.method ?? '');
  const [checkNumber, setCheckNumber] = useState(expense?.checkNumber ?? '');
  const [notes, setNotes] = useState(expense?.notes ?? '');
  const [fund, setFund] = useState(expense?.fund ?? '');
  const [voucherDate, setVoucherDate] = useState(expense?.voucherDate ?? '');
  const [voucherNumber, setVoucherNumber] = useState(expense?.voucherNumber ?? '');
  const rules = financeRules(useSettings().data);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formRef, focusFirstInvalid] = useFocusFirstInvalid();

  const offering = offerings.find(o => o.id === offeringId);
  const presenter = presenters.find(p => p.id === presenterId);
  const theirs = useMemo(() => presenters.filter(p => offering?.presenterIds.includes(p.id)), [presenters, offering]);
  const others = useMemo(() => presenters.filter(p => !offering?.presenterIds.includes(p.id) && (p.active || p.id === presenterId)), [presenters, offering, presenterId]);
  const plannedFee = kind === 'presenter-fee' ? (offering?.presenterFeeCents || presenter?.defaultFeeCents || 0) : 0;
  const clear = (k: string) => { if (errors[k]) setErrors(e => ({ ...e, [k]: '' })); };

  const chooseOffering = (id: string) => {
    setOfferingId(id);
    const o = offerings.find(x => x.id === id);
    if (o) {
      setTermId(o.termId ?? '');
      if (!presenterId && o.presenterIds.length === 1) choosePresenter(o.presenterIds[0]);
    }
  };
  const choosePresenter = (id: string) => {
    const before = presenters.find(p => p.id === presenterId);
    setPresenterId(id);
    const p = presenters.find(x => x.id === id);
    if (p && (!payee.trim() || payee === before?.name)) { setPayee(p.name); clear('payee'); }
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (saving) return;
    const e: Record<string, string> = {};
    if (!payee.trim()) e.payee = 'Enter who is being paid.';
    const cents = parseMoney(amount);
    if (!amount.trim()) e.amount = 'Enter the amount.';
    else if (cents === null) e.amount = 'This is not an amount of money. Enter it like 300.00.';
    else if (cents <= 0) e.amount = 'Enter an amount greater than zero.';
    if (paidOn && !isISODate(paidOn)) e.paidOn = 'Enter a real date, or leave it blank if not paid yet.';
    else if (paidOn && paidOn > localISODate()) e.paidOn = 'The paid date cannot be in the future. Leave it blank until it is paid.';
    if (voucherDate && !isISODate(voucherDate)) e.voucherDate = 'Enter a real date, or leave it blank.';
    else if (rules.requireVoucher && paidOn && !base?.paidOn && !voucherDate) e.voucherDate = 'Enter the date of the invoice or voucher before marking this as paid.';
    if (method === 'check' && paidOn && !checkNumber.trim()) e.checkNumber = 'Enter the number of the check written.';
    setErrors(e);
    if (Object.keys(e).length > 0 || cents === null) { focusFirstInvalid(); return; }

    const input: ExpenseInput = {
      offeringId: offeringId || null,
      termId: termId || null,
      presenterId: presenterId || null,
      kind,
      payee: payee.trim(),
      amountCents: cents,
      paidOn: paidOn || null,
      method: paidOn && method ? (method as PaymentMethod) : null,
      checkNumber: paidOn && method === 'check' ? checkNumber.trim() : '',
      notes: notes.trim(),
      voucherDate: voucherDate || null,
      voucherNumber: voucherNumber.trim() || undefined,
      fund: fund || undefined,
    };
    if (!base) {
      if (!input.voucherDate) delete input.voucherDate;
      if (!input.voucherNumber) delete input.voucherNumber;
      if (!input.fund) delete input.fund;
      if (!input.checkNumber) delete input.checkNumber;
      if (!input.notes) delete input.notes;
    }
    setSaving(true);
    setFailure(null);
    const out = await run(async () => {
      if (!base) return createExpense(store, user, input);
      try {
        return await updateExpense(store, user, base, input);
      } catch (err) {
        if (err instanceof ConflictError) setConflict(true);
        throw err;
      }
    });
    setSaving(false);
    if (out.ok && out.value) {
      toast.success(base ? 'Expense saved.' : `Expense of ${formatCents(out.value.amountCents)} recorded.`);
      onSaved(out.value);
    } else {
      setFailure(out.error ?? 'Nothing was saved.');
    }
  };

  const reload = async () => {
    if (!base) return;
    const out = await run(() => store.collection('expenses').get(base.id));
    if (!out.ok || !out.value) { setFailure(out.error ?? 'That expense no longer exists.'); return; }
    const x = out.value;
    setBase(x);
    setOfferingId(x.offeringId ?? ''); setPresenterId(x.presenterId ?? ''); setTermId(x.termId ?? ''); setKind(x.kind);
    setPayee(x.payee); setAmount(centsToDecimal(x.amountCents)); setPaidOn(x.paidOn ?? ''); setMethod(x.method ?? '');
    setCheckNumber(x.checkNumber ?? ''); setNotes(x.notes ?? '');
    setFund(x.fund ?? ''); setVoucherDate(x.voucherDate ?? ''); setVoucherNumber(x.voucherNumber ?? '');
    setConflict(false); setFailure(null); setErrors({});
  };

  const label = (o: Offering) => `${o.number} ${o.title}`;
  return (
    <Modal
      title={base ? 'Change an expense' : 'Record an expense'}
      onClose={onClose}
      size="lg"
      dismissible={!saving}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" form="expense-form" className="btn-primary" disabled={saving}>{saving ? 'Saving…' : base ? 'Save changes' : 'Record expense'}</button>
        </>
      }
    >
      <form id="expense-form" ref={formRef} onSubmit={submit} noValidate className="space-y-4">
        {failure && (
          <Notice
            tone="danger"
            title="Not saved"
            action={conflict ? <button type="button" className="btn-secondary" onClick={() => { void reload(); }}>Load the latest version</button> : undefined}
          >
            {failure} {conflict ? 'Your changes are still in the form. Loading the latest version replaces them.' : 'What you entered is still here.'}
          </Notice>
        )}
        <SelectField label="Offering" optional value={offeringId} onChange={e => chooseOffering(e.target.value)}>
          <option value="">Not for one offering</option>
          {[...offerings].sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true })).map(o => <option key={o.id} value={o.id}>{label(o)}</option>)}
        </SelectField>
        <SelectField label="What it is for" value={kind} onChange={e => setKind(e.target.value as ExpenseKind)}>
          {KINDS.map(k => <option key={k} value={k}>{EXPENSE_KIND_LABELS[k]}</option>)}
        </SelectField>
        <SelectField label="Presenter" optional value={presenterId} onChange={e => choosePresenter(e.target.value)}>
          <option value="">No presenter</option>
          {theirs.length > 0 && (
            <optgroup label="Presenting this offering">{theirs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
          )}
          <optgroup label={theirs.length > 0 ? 'Other presenters' : 'Presenters'}>{others.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
        </SelectField>
        <TextField label="Paid to" help="The name on the check, or the business paid." value={payee} onChange={e => { setPayee(e.target.value); clear('payee'); }} error={errors.payee} />
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <MoneyField label="Amount" value={amount} onChange={e => { setAmount(e.target.value); clear('amount'); }} error={errors.amount} />
            {plannedFee > 0 && !amount && (
              <button type="button" className="btn-ghost min-h-[44px] text-base mt-1" onClick={() => setAmount(centsToDecimal(plannedFee))}>
                Use the planned fee ({formatCents(plannedFee)})
              </button>
            )}
            {kind === 'presenter-fee' && offering && offering.presenterFeeCents > 0 && (
              <p className="text-base text-gray-700 mt-1">
                In the offerings grid this replaces the planned fee of {formatCents(offering.presenterFeeCents)}.
                {offering.presenterIds.length > 1 && ' There is more than one presenter: record a fee for each.'}
              </p>
            )}
          </div>
          <SelectField label="Term" optional value={termId} onChange={e => setTermId(e.target.value)}>
            <option value="">No term</option>
            {terms.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </SelectField>
          {(rules.funds.length > 1 || fund) && (
            <SelectField label="Fund" value={fund} onChange={e => setFund(e.target.value)}>
              <option value="">The usual one ({rules.funds[0].label})</option>
              {rules.funds.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
            </SelectField>
          )}
          <TextField label="Date of the invoice or voucher" type="date" optional={!rules.requireVoucher || !paidOn} value={voucherDate} onChange={e => { setVoucherDate(e.target.value); clear('voucherDate'); }} error={errors.voucherDate} />
          <TextField label="Invoice or voucher number" optional value={voucherNumber} onChange={e => setVoucherNumber(e.target.value)} autoComplete="off" />
          <TextField label="Date paid" type="date" optional help="Leave blank until it is paid." value={paidOn} onChange={e => { setPaidOn(e.target.value); clear('paidOn'); }} error={errors.paidOn} />
          {paidOn && (
            <SelectField label="How it was paid" optional value={method} onChange={e => setMethod(e.target.value)}>
              <option value="">Not recorded</option>
              {METHODS.map(m => <option key={m} value={m}>{METHOD_LABELS[m]}</option>)}
            </SelectField>
          )}
          {paidOn && method === 'check' && (
            <TextField label="Check number" inputMode="numeric" value={checkNumber} onChange={e => { setCheckNumber(e.target.value); clear('checkNumber'); }} error={errors.checkNumber} />
          )}
        </div>
        <TextAreaField label="Notes" optional rows={2} value={notes} onChange={e => setNotes(e.target.value)} />
      </form>
    </Modal>
  );
}
