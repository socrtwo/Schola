import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { AlertCircle } from 'lucide-react';

interface FieldShell {
  label: string;
  /** Short guidance shown under the label. */
  help?: ReactNode;
  /** Problem with what was entered. Announced to screen readers. */
  error?: string | null;
  /** Adds "(optional)" after the label. Required fields are the default. */
  optional?: boolean;
  className?: string;
}

function useFieldIds(error?: string | null, help?: ReactNode) {
  const id = useId();
  const helpId = help ? `${id}-help` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return { id, helpId, errorId, describedBy: [helpId, errorId].filter(Boolean).join(' ') || undefined };
}

function Shell({ id, helpId, errorId, label, help, error, optional, className, children }:
  FieldShell & { id: string; helpId?: string; errorId?: string; children: ReactNode }) {
  return (
    <div className={className}>
      <label htmlFor={id} className="field-label">
        {label}{optional && <span className="font-normal text-gray-600"> (optional)</span>}
      </label>
      {help && <p id={helpId} className="field-help">{help}</p>}
      {children}
      {error && (
        <p id={errorId} className="field-error">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />{error}
        </p>
      )}
    </div>
  );
}

type TextProps = FieldShell & Omit<InputHTMLAttributes<HTMLInputElement>, 'className' | 'id'>;

/** Labelled text box. The label, help and error are wired up for assistive technology. */
export function TextField({ label, help, error, optional, className, ...input }: TextProps) {
  const ids = useFieldIds(error, help);
  return (
    <Shell {...ids} label={label} help={help} error={error} optional={optional} className={className}>
      <input
        {...input}
        id={ids.id}
        className={`input ${error ? 'input-error' : ''}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={ids.describedBy}
        required={input.required ?? !optional}
        aria-required={input.required ?? !optional}
      />
    </Shell>
  );
}

/** Text box for a dollar amount. The value is the text as typed; convert with parseMoney on submit. */
export function MoneyField(props: TextProps) {
  return <TextField inputMode="decimal" autoComplete="off" placeholder="0.00" {...props} />;
}

type SelectProps = FieldShell & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'className' | 'id'> & { children: ReactNode };

export function SelectField({ label, help, error, optional, className, children, ...select }: SelectProps) {
  const ids = useFieldIds(error, help);
  return (
    <Shell {...ids} label={label} help={help} error={error} optional={optional} className={className}>
      <select
        {...select}
        id={ids.id}
        className={`input ${error ? 'input-error' : ''}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={ids.describedBy}
      >
        {children}
      </select>
    </Shell>
  );
}

type AreaProps = FieldShell & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'className' | 'id'>;

export function TextAreaField({ label, help, error, optional, className, ...area }: AreaProps) {
  const ids = useFieldIds(error, help);
  return (
    <Shell {...ids} label={label} help={help} error={error} optional={optional} className={className}>
      <textarea
        rows={3}
        {...area}
        id={ids.id}
        className={`input h-auto py-2 ${error ? 'input-error' : ''}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={ids.describedBy}
      />
    </Shell>
  );
}

interface CheckProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className' | 'id'> {
  label: ReactNode;
  help?: ReactNode;
}

/** Checkbox with a large hit area: the whole row is the label. */
export function CheckboxField({ label, help, ...input }: CheckProps) {
  const id = useId();
  return (
    <div className="flex items-start gap-3">
      <input {...input} id={id} type="checkbox" className="checkbox mt-0.5" aria-describedby={help ? `${id}-help` : undefined} />
      <div>
        {/* Padded, so that a finger has 44px to aim at without spreading the lines apart. */}
        <label htmlFor={id} className="block py-2.5 -my-2.5 text-base text-gray-900 cursor-pointer">{label}</label>
        {help && <p id={`${id}-help`} className="field-help mb-0">{help}</p>}
      </div>
    </div>
  );
}
