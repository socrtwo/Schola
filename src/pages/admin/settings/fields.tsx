/**
 * Small form pieces shared by the setup wizard, Settings and Terms screens.
 * They build on the UI kit (src/ui) and keep its rules: visible labels,
 * 44px targets, errors announced.
 */
import { useEffect, useId, useState, type ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';
import { centsToDecimal, parseMoney } from '../../../core/money';
import type { Cents } from '../../../core/model';
import { MoneyField, TextField } from '../../../ui';

export interface RadioOption<T extends string> {
  value: T;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
}

/** A question with one answer, as a fieldset of large radio rows. */
export function RadioGroup<T extends string>({ legend, help, name, value, options, onChange, error }: {
  legend: ReactNode;
  help?: ReactNode;
  name: string;
  value: T;
  options: readonly RadioOption<T>[];
  onChange: (value: T) => void;
  error?: string | null;
}) {
  const id = useId();
  return (
    <fieldset className="space-y-2" aria-describedby={error ? `${id}-error` : help ? `${id}-help` : undefined}>
      <legend className="field-label">{legend}</legend>
      {help && <p id={`${id}-help`} className="field-help">{help}</p>}
      {options.map(o => {
        const optId = `${id}-${o.value}`;
        const checked = o.value === value;
        return (
          <div
            key={o.value}
            className={[
              'flex items-start gap-3 rounded-xl border-2 px-4 py-3',
              o.disabled ? 'border-gray-200 bg-gray-50' : checked ? 'border-blue-700 bg-blue-50' : 'border-gray-300 bg-white',
            ].join(' ')}
          >
            <input
              type="radio"
              id={optId}
              name={`${id}-${name}`}
              value={o.value}
              checked={checked}
              disabled={o.disabled}
              onChange={() => onChange(o.value)}
              className="h-6 w-6 mt-0.5 shrink-0 cursor-pointer accent-blue-700 disabled:cursor-not-allowed"
              aria-describedby={o.description ? `${optId}-desc` : undefined}
            />
            <div className="min-w-0">
              <label htmlFor={optId} className={`block py-3 -my-3 text-base font-semibold ${o.disabled ? 'text-gray-600' : 'text-gray-900 cursor-pointer'}`}>
                {o.label}
              </label>
              {o.description && <div id={`${optId}-desc`} className="text-base text-gray-700">{o.description}</div>}
            </div>
          </div>
        );
      })}
      {error && (
        <p id={`${id}-error`} className="field-error" role="alert">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />{error}
        </p>
      )}
    </fieldset>
  );
}

/**
 * Dollar amount box that hands back integer cents. What the person typed is
 * kept as typed; text that is not an amount is handed back as NaN so the
 * form's checks can say so.
 */
export function CentsField({ label, cents, onCents, error, help, optional }: {
  label: string;
  cents: Cents;
  onCents: (cents: Cents) => void;
  error?: string | null;
  help?: ReactNode;
  optional?: boolean;
}) {
  const [text, setText] = useState(() => (Number.isInteger(cents) ? centsToDecimal(cents) : ''));
  return (
    <MoneyField
      label={label}
      help={help}
      optional={optional}
      error={error}
      value={text}
      onChange={e => {
        setText(e.target.value);
        const parsed = e.target.value.trim() === '' ? 0 : parseMoney(e.target.value);
        onCents(parsed === null ? Number.NaN : parsed);
      }}
    />
  );
}

/**
 * Whole-number box. Empty text gives `emptyValue` (e.g. null for "no limit");
 * anything that is not a whole number is handed back as NaN.
 */
export function WholeNumberField<E extends number | null>({ label, value, onValue, emptyValue, error, help, optional, min }: {
  label: string;
  value: number | null;
  onValue: (value: number | E) => void;
  emptyValue: E;
  error?: string | null;
  help?: ReactNode;
  optional?: boolean;
  min?: number;
}) {
  const shown = (n: number | null) => (n === null || Number.isNaN(n) ? '' : String(n));
  const read = (typed: string): number | E => {
    const t = typed.trim();
    return t === '' ? emptyValue : /^-?\d+$/.test(t) ? Number(t) : Number.NaN;
  };
  const [text, setText] = useState(() => shown(value));
  // Another number that was not typed here (one that is suggested) shows too; what is being typed stays as it is.
  useEffect(() => { setText(t => (Object.is(read(t), value) ? t : shown(value))); }, [value]);
  return (
    <TextField
      label={label}
      help={help}
      optional={optional}
      error={error}
      inputMode="numeric"
      min={min}
      value={text}
      onChange={e => {
        setText(e.target.value);
        onValue(read(e.target.value));
      }}
    />
  );
}

/** A date box where empty means "no date" (null). */
export function OptionalDateField({ label, value, onValue, error, help }: {
  label: string;
  value: string | null;
  onValue: (value: string | null) => void;
  error?: string | null;
  help?: ReactNode;
}) {
  return (
    <TextField
      label={label}
      help={help}
      optional
      error={error}
      type="date"
      value={value ?? ''}
      onChange={e => onValue(e.target.value ? e.target.value : null)}
    />
  );
}

/**
 * Brings the first problem inside `box` into view. On a phone the button that
 * was pressed is often far below the message that says why nothing happened.
 */
export function showFirstProblem(box: HTMLElement | null): void {
  box?.querySelector('[role="alert"]')?.scrollIntoView?.({ block: 'center' });
}

/** A list of problems at the top of a form, announced when it appears. */
export function ErrorSummary({ errors, title = 'Please check these answers' }: { errors: string[]; title?: string }) {
  if (!errors.length) return null;
  return (
    <div role="alert" className="border-2 border-red-600 bg-red-50 text-red-950 rounded-xl px-4 py-3 text-base">
      <p className="font-semibold">{title}</p>
      <ul className="list-disc pl-6 mt-1">
        {[...new Set(errors)].map(e => <li key={e}>{e}</li>)}
      </ul>
    </div>
  );
}

export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
