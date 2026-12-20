import { AlertCircle, CheckCircle2, CircleDollarSign, Info } from 'lucide-react';
import { formatCents } from '../../domain/money';
import type { Cents, RegistrationPaymentMethod } from '../../domain/types';
import { MoneyField, TextField } from '../../ui';
import { FieldError } from './layout';
import { classCount, type FormData, type SetField } from './model';
import { readAmount, type FormErrors } from './validation';

interface Props {
  data: FormData;
  set: SetField;
  errors: FormErrors;
  /** Fees for the classes this registration will add (classes the person already has are not charged again). */
  feesCents: Cents;
  classesCharged: number;
  /** Today's date (ISO); money cannot be received in the future. */
  today: string;
}

const METHODS: { value: RegistrationPaymentMethod; label: string }[] = [
  { value: 'check', label: 'Check' },
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card' },
  { value: 'none', label: 'No payment enclosed' },
];

const radioCard = (checked: boolean): string =>
  `flex items-center gap-3 px-4 min-h-[48px] rounded-lg border-2 cursor-pointer bg-white text-base font-semibold text-gray-900 ${checked ? 'border-blue-700 ring-2 ring-blue-200' : 'border-gray-400 hover:border-blue-500'}`;

/**
 * Staff only: the money that came with a paper form. Shows the arithmetic
 * (fees, amount enclosed, balance or overpayment) before anything is saved.
 */
export function PaymentPanel({ data, set, errors, feesCents, classesCharged, today }: Props) {
  const method = data.paymentMethod;
  const takesMoney = method === 'check' || method === 'cash' || method === 'card';
  const reading = readAmount(data);
  const enclosed = reading.amountCents;
  const balance = enclosed === null ? 0 : Math.max(0, feesCents - enclosed);
  const over = enclosed === null ? 0 : Math.max(0, enclosed - feesCents);

  return (
    <section id="reg-payment" aria-labelledby="reg-payment-heading" className="rounded-xl border-2 border-gray-400 bg-white p-5 space-y-5">
      <h2 id="reg-payment-heading" className="text-xl font-bold text-gray-900 flex items-start gap-2">
        <CircleDollarSign className="w-6 h-6 mt-0.5 shrink-0 text-gray-700" aria-hidden="true" />
        Payment enclosed with the form
      </h2>

      <fieldset
        role="radiogroup"
        aria-required="true"
        aria-labelledby="reg-payment-method-legend"
        aria-describedby={errors.paymentMethod ? 'reg-payment-method-error' : undefined}
      >
        <legend id="reg-payment-method-legend" className="field-label">How was it paid?</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1">
          {METHODS.map(m => (
            <label key={m.value} className={radioCard(method === m.value)}>
              <input
                type="radio"
                name="reg-payment-method"
                className="w-6 h-6 shrink-0 accent-blue-700"
                value={m.value}
                checked={method === m.value}
                onChange={() => set('paymentMethod', m.value)}
              />
              {m.label}
            </label>
          ))}
        </div>
        <FieldError id="reg-payment-method-error" message={errors.paymentMethod} />
      </fieldset>

      {takesMoney && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <MoneyField
            label="Amount enclosed"
            name="reg-amount"
            optional={method === 'card'}
            value={data.amountText}
            onChange={e => set('amountText', e.target.value)}
            error={errors.amount}
            help={method === 'card'
              ? 'In dollars. Enter an amount only if the card has already been charged; leave it blank if the person asked to be called about paying by card.'
              : 'In dollars, for example 85 or 85.50.'}
          />
          <TextField
            label="Date received"
            name="reg-payment-date"
            type="date"
            max={today}
            value={data.paymentDate}
            onChange={e => set('paymentDate', e.target.value)}
            error={errors.paymentDate}
            help="The day the money arrived."
          />
          {method === 'check' && (
            <TextField
              label="Check number"
              name="reg-check-number"
              optional
              inputMode="numeric"
              autoComplete="off"
              value={data.checkNumber}
              onChange={e => set('checkNumber', e.target.value)}
              help="Printed at the top right of the check. It is how the same check is spotted if it is entered twice."
            />
          )}
        </div>
      )}

      <div className="rounded-lg bg-gray-50 border border-gray-300 p-4" role="status" aria-live="polite">
        <dl className="space-y-1 text-base text-gray-900">
          <div className="flex flex-wrap justify-between gap-x-4">
            <dt>Fees for {classCount(classesCharged)}</dt>
            <dd className="font-semibold tabular-nums">{formatCents(feesCents)}</dd>
          </div>
          {method !== '' && (
            <div className="flex flex-wrap justify-between gap-x-4">
              <dt>Amount enclosed</dt>
              <dd className="font-semibold tabular-nums">{enclosed === null ? 'Not a valid amount yet' : formatCents(enclosed)}</dd>
            </div>
          )}
        </dl>
        {method === '' ? (
          <p className="mt-2 pt-2 border-t border-gray-300 text-base text-gray-800 flex items-start gap-2">
            <Info className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />
            Choose how the form was paid to see the balance.
          </p>
        ) : enclosed === null ? (
          <p className="mt-2 pt-2 border-t border-gray-300 text-base font-semibold text-red-800 flex items-start gap-2">
            <AlertCircle className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />
            Correct the amount to see the balance.
          </p>
        ) : balance > 0 ? (
          <p className="mt-2 pt-2 border-t border-gray-300 text-lg font-bold text-red-800 flex items-start gap-2">
            <AlertCircle className="w-6 h-6 mt-0.5 shrink-0" aria-hidden="true" />
            <span>Balance still due {formatCents(balance)}</span>
          </p>
        ) : over > 0 ? (
          <p className="mt-2 pt-2 border-t border-gray-300 text-lg font-bold text-blue-900 flex items-start gap-2">
            <Info className="w-6 h-6 mt-0.5 shrink-0" aria-hidden="true" />
            <span>Overpaid by {formatCents(over)}</span>
          </p>
        ) : (
          <p className="mt-2 pt-2 border-t border-gray-300 text-lg font-bold text-green-900 flex items-start gap-2">
            <CheckCircle2 className="w-6 h-6 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{feesCents === 0 ? 'Nothing is owed' : 'Paid in full'}</span>
          </p>
        )}
      </div>

      {over > 0 && (
        <fieldset role="radiogroup" aria-labelledby="reg-overpayment-legend">
          <legend id="reg-overpayment-legend" className="field-label">What should happen to the extra {formatCents(over)}?</legend>
          <div className="space-y-2 mt-1">
            <label className={radioCard(data.overpayment === 'credit')}>
              <input
                type="radio"
                name="reg-overpayment"
                className="w-6 h-6 shrink-0 accent-blue-700"
                value="credit"
                checked={data.overpayment === 'credit'}
                onChange={() => set('overpayment', 'credit')}
              />
              Keep as credit on their account
            </label>
            <label className={radioCard(data.overpayment === 'donation')}>
              <input
                type="radio"
                name="reg-overpayment"
                className="w-6 h-6 shrink-0 accent-blue-700"
                value="donation"
                checked={data.overpayment === 'donation'}
                onChange={() => set('overpayment', 'donation')}
              />
              Record as a donation
            </label>
          </div>
          <p className="field-help mt-2 mb-0">
            {data.overpayment === 'credit'
              ? 'The extra stays on their account and counts toward anything they owe later.'
              : 'The extra is entered in the ledger as a donation, separate from the class fees.'}
          </p>
        </fieldset>
      )}
    </section>
  );
}
