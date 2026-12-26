/**
 * Record money received, or a refund paid back, against a registration.
 * Warns (without blocking) when it looks like a payment already recorded.
 */
import { useMemo, useState, type FormEvent } from 'react';
import { likelyDuplicatePayments, registrationAccounts, type DuplicateHit } from '../../../core/ledger';
import type { ID, Payment, PaymentKind, PaymentMethod, Person, Registration, Term } from '../../../core/model';
import { formatCents, parseMoney } from '../../../core/money';
import { useAction, useAuth, useSettings, useStore } from '../../../core/react';
import { financeRules, fundOfPayment } from '../../../core/finance';
import { formatDate, isISODate, localISODate } from '../../../core/text';
import { Modal, MoneyField, Notice, SelectField, TextAreaField, TextField } from '../../../ui';
import { useFocusFirstInvalid } from '../people/shared';
import { KIND_LABELS, METHOD_LABELS, tenderLabel } from './paymentText';
import { PersonPicker } from './PersonPicker';
import { NEEDS_REGISTRATION, recordPayment } from './recordPayment';

export interface PaymentPrefill {
  mode?: 'payment' | 'refund';
  personId?: ID | null;
  registrationId?: ID | null;
  kind?: PaymentKind;
  method?: PaymentMethod;
  checkNumber?: string;
}

interface Props {
  people: readonly Person[];
  registrations: readonly Registration[];
  payments: readonly Payment[];
  terms: readonly Term[];
  prefill?: PaymentPrefill;
  onClose: () => void;
  onSaved: (p: Payment) => void;
}

const PAYMENT_KINDS: PaymentKind[] = ['registration', 'late-fee', 'materials', 'donation', 'membership', 'other'];
const METHODS: PaymentMethod[] = ['check', 'cash', 'card', 'paypal', 'stripe', 'bank', 'other'];

export function PaymentForm({ people, registrations, payments, terms, prefill, onClose, onSaved }: Props) {
  const store = useStore();
  const { user } = useAuth();
  const run = useAction();
  const [mode, setMode] = useState<'payment' | 'refund'>(prefill?.mode ?? 'payment');
  const [person, setPerson] = useState<Person | null>(() => people.find(p => p.id === prefill?.personId) ?? null);
  const [registrationId, setRegistrationId] = useState<string>(prefill?.registrationId ?? '');
  const [kind, setKind] = useState<PaymentKind>(prefill?.kind && prefill.kind !== 'refund' ? prefill.kind : 'registration');
  const [method, setMethod] = useState<PaymentMethod>(prefill?.method ?? 'check');
  const [amount, setAmount] = useState('');
  const [receivedOn, setReceivedOn] = useState(localISODate());
  const [checkNumber, setCheckNumber] = useState(prefill?.checkNumber ?? '');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const refund = mode === 'refund';
  const [fund, setFund] = useState('');
  const rules = financeRules(useSettings().data);
  const usualFund = rules.funds.find(f => f.key === fundOfPayment({ kind: refund ? 'refund' : kind }, rules))?.label;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dupes, setDupes] = useState<DuplicateHit[] | null>(null);
  const [formRef, focusFirstInvalid] = useFocusFirstInvalid();

  const theirRegs = useMemo(
    () => (person ? registrations.filter(r => r.personId === person.id).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)) : []),
    [person, registrations],
  );
  const accounts = useMemo(() => registrationAccounts(theirRegs, payments), [theirRegs, payments]);
  const termName = (id: string | null) => (id ? terms.find(t => t.id === id)?.name ?? '' : 'No term');
  const needsReg = refund || NEEDS_REGISTRATION.includes(kind);

  const changed = <T,>(setter: (v: T) => void, field: string) => (v: T) => {
    setter(v);
    setDupes(null);
    if (errors[field]) setErrors(e => ({ ...e, [field]: '' }));
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (saving) return;
    const e: Record<string, string> = {};
    if (!person) e.person = refund ? 'Choose the person being refunded.' : 'Choose the person who paid.';
    if (needsReg && !registrationId) e.registration = 'Choose the registration this is for.';
    const cents = parseMoney(amount);
    if (amount.trim() === '') e.amount = 'Enter the amount.';
    else if (cents === null) e.amount = 'This is not an amount of money. Enter it like 85.00.';
    else if (cents <= 0) e.amount = 'Enter an amount greater than zero.';
    else if (refund && registrationId) {
      const paid = accounts.get(registrationId)?.netPaidCents ?? 0;
      if (cents > paid) e.amount = paid > 0 ? `At most ${formatCents(paid)} has been paid on this registration.` : 'Nothing has been paid on this registration yet.';
    }
    if (!isISODate(receivedOn)) e.receivedOn = 'Enter a real date.';
    else if (receivedOn > localISODate()) e.receivedOn = 'This date is in the future. Enter the day the money was received.';
    if (method === 'check' && !refund && !checkNumber.trim()) e.checkNumber = 'Enter the check number printed on the check.';
    setErrors(e);
    if (Object.keys(e).length > 0 || !person || cents === null) { focusFirstInvalid(); return; }

    if (!refund && dupes === null) {
      const hits = likelyDuplicatePayments(payments, { personId: person.id, method, amountCents: cents, receivedOn, checkNumber });
      if (hits.length > 0) { setDupes(hits); return; }
    }

    setSaving(true);
    setFailure(null);
    const out = await run(() => recordPayment(store, user, {
      mode, personId: person.id, registrationId: registrationId || null, kind, method, amountCents: cents,
      receivedOn, checkNumber, reference, notes, fund: fund || undefined,
    }));
    setSaving(false);
    if (out.ok && out.value) onSaved(out.value);
    else setFailure(out.error ?? 'Nothing was saved.');
  };

  const personById = new Map(people.map(p => [p.id, p]));
  return (
    <Modal
      title={refund ? 'Record a refund' : 'Record a payment'}
      onClose={onClose}
      size="lg"
      dismissible={!saving}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" form="payment-form" className="btn-primary" disabled={saving}>
            {saving ? 'Saving…' : dupes ? 'Record it anyway' : refund ? 'Record refund' : 'Record payment'}
          </button>
        </>
      }
    >
      <form id="payment-form" ref={formRef} onSubmit={submit} noValidate className="space-y-5">
        {failure && <Notice tone="danger" title="Not saved">{failure} What you entered is still here.</Notice>}
        {dupes && (
          <Notice tone="warning" title="This looks like a payment already recorded">
            <ul className="list-disc pl-6">
              {dupes.map(h => (
                <li key={h.payment.id}>
                  {formatCents(h.payment.amountCents)}, {tenderLabel(h.payment)}, received {formatDate(h.payment.receivedOn)}
                  {h.payment.personId ? ` from ${nameOf(personById.get(h.payment.personId))}` : ''}
                  {h.reason === 'same-check' ? ' (same check number and amount)' : ' (same person, amount and day)'}
                </li>
              ))}
            </ul>
            <p className="mt-1">If this really is a second payment, press “Record it anyway”. Otherwise cancel.</p>
          </Notice>
        )}

        <fieldset>
          <legend className="field-label">What happened?</legend>
          <div className="flex flex-wrap gap-x-6">
            {(['payment', 'refund'] as const).map(m => (
              <label key={m} className="flex min-h-[44px] items-center gap-3 text-base cursor-pointer">
                <input type="radio" name="payment-mode" className="h-6 w-6 accent-blue-700" checked={mode === m} onChange={() => { setMode(m); setDupes(null); setErrors({}); }} />
                {m === 'payment' ? 'Money received' : 'Money paid back (refund)'}
              </label>
            ))}
          </div>
        </fieldset>

        <PersonPicker
          label={refund ? 'Person being refunded' : 'Who paid'}
          people={people}
          value={person}
          onChange={p => { changed(setPerson, 'person')(p); setRegistrationId(''); }}
          error={errors.person}
        />

        {!refund && (
          <SelectField label="What it is for" value={kind} onChange={e => changed(setKind, 'kind')(e.target.value as PaymentKind)}>
            {PAYMENT_KINDS.map(k => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
          </SelectField>
        )}

        {person && (
          <SelectField
            label="Registration"
            optional={!needsReg}
            value={registrationId}
            onChange={e => changed(setRegistrationId, 'registration')(e.target.value)}
            error={errors.registration}
            help={theirRegs.length === 0 ? 'This person has no registrations.' : undefined}
          >
            <option value="">{needsReg ? 'Choose a registration' : 'Not for a registration'}</option>
            {theirRegs.map(r => {
              const a = accounts.get(r.id);
              const owes = a ? (a.balanceCents > 0 ? `owes ${formatCents(a.balanceCents)}` : a.balanceCents < 0 ? `credit ${formatCents(-a.balanceCents)}` : 'paid') : '';
              return (
                <option key={r.id} value={r.id}>
                  {r.confirmationCode} · {termName(r.termId)} · total {formatCents(r.totalCents)} · {owes}{r.status === 'cancelled' ? ' · cancelled' : ''}
                </option>
              );
            })}
          </SelectField>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <MoneyField label={refund ? 'Amount refunded' : 'Amount received'} value={amount} onChange={e => changed(setAmount, 'amount')(e.target.value)} error={errors.amount} />
          <TextField label={refund ? 'Date refunded' : 'Date received'} type="date" value={receivedOn} onChange={e => changed(setReceivedOn, 'receivedOn')(e.target.value)} error={errors.receivedOn} />
          <SelectField label="How" value={method} onChange={e => changed(setMethod, 'method')(e.target.value as PaymentMethod)}>
            {METHODS.map(m => <option key={m} value={m}>{METHOD_LABELS[m]}</option>)}
          </SelectField>
          {method === 'check' && (
            <TextField
              label="Check number"
              optional={refund}
              inputMode="numeric"
              autoComplete="off"
              value={checkNumber}
              onChange={e => changed(setCheckNumber, 'checkNumber')(e.target.value)}
              error={errors.checkNumber}
            />
          )}
          {method !== 'check' && method !== 'cash' && (
            <TextField label="Reference" optional help="From the card processor or the bank, if there is one." value={reference} onChange={e => setReference(e.target.value)} />
          )}
          {rules.funds.length > 1 && (
            <SelectField label="Fund" value={fund} onChange={e => setFund(e.target.value)}>
              <option value="">The usual one ({usualFund})</option>
              {rules.funds.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
            </SelectField>
          )}
        </div>
        <TextAreaField label="Notes" optional rows={2} value={notes} onChange={e => setNotes(e.target.value)} />
      </form>
    </Modal>
  );
}

function nameOf(p: Person | undefined): string {
  return p ? `${p.firstName} ${p.lastName}`.trim() : 'someone';
}
