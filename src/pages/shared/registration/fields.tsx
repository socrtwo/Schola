/**
 * Form controls shared by the public registration pages (large) and the
 * staff entry screen (normal). Every control has a visible label; help and
 * error text are tied to it with aria-describedby, and a control with a
 * problem is marked aria-invalid. The `id` is chosen by the caller so that a
 * summary of problems can move the keyboard to the right box.
 */
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { AlertCircle } from 'lucide-react';

export type FieldSize = 'large' | 'normal';

interface Shell {
  id: string;
  label: ReactNode;
  help?: ReactNode;
  error?: string | null;
  optional?: boolean;
  size?: FieldSize;
  className?: string;
}

const LOOK = {
  large: { label: 'label-lg', input: 'input-lg', bad: 'input-lg-error', help: 'help-text', error: 'error-text' },
  normal: { label: 'field-label', input: 'input', bad: 'input-error', help: 'field-help', error: 'field-error' },
};

export function describedBy(id: string, help?: ReactNode, error?: string | null): string | undefined {
  return [help ? `${id}-help` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
}

function Label({ id, label, optional, size = 'normal' }: Pick<Shell, 'id' | 'label' | 'optional' | 'size'>) {
  return (
    <label htmlFor={id} className={LOOK[size].label}>
      {label}{optional && <span className="font-normal text-gray-700"> (optional)</span>}
    </label>
  );
}

export function FieldError({ id, message, size = 'normal' }: { id: string; message?: string | null; size?: FieldSize }) {
  if (!message) return null;
  return (
    <p id={id} className={LOOK[size].error}>
      <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </p>
  );
}

function Help({ id, help, size = 'normal' }: { id: string; help?: ReactNode; size?: FieldSize }) {
  if (!help) return null;
  return <p id={id} className={`${LOOK[size].help} ${size === 'normal' ? '' : 'mt-0 mb-2'}`}>{help}</p>;
}

type TextProps = Shell & Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'className' | 'size'>;

export function TextInput({ id, label, help, error, optional, size = 'normal', className, ...input }: TextProps) {
  const look = LOOK[size];
  return (
    <div className={className}>
      <Label id={id} label={label} optional={optional} size={size} />
      <Help id={`${id}-help`} help={help} size={size} />
      <input
        {...input}
        id={id}
        className={`${look.input} ${error ? look.bad : ''}`}
        aria-invalid={error ? true : undefined}
        aria-required={!optional || undefined}
        aria-describedby={describedBy(id, help, error)}
      />
      <FieldError id={`${id}-error`} message={error} size={size} />
    </div>
  );
}

type SelectProps = Shell & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id' | 'className' | 'size'> & { children: ReactNode };

export function SelectInput({ id, label, help, error, optional, size = 'normal', className, children, ...select }: SelectProps) {
  const look = LOOK[size];
  return (
    <div className={className}>
      <Label id={id} label={label} optional={optional} size={size} />
      <Help id={`${id}-help`} help={help} size={size} />
      <select
        {...select}
        id={id}
        className={`${look.input} ${error ? look.bad : ''}`}
        aria-invalid={error ? true : undefined}
        aria-required={!optional || undefined}
        aria-describedby={describedBy(id, help, error)}
      >
        {children}
      </select>
      <FieldError id={`${id}-error`} message={error} size={size} />
    </div>
  );
}

type AreaProps = Shell & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id' | 'className'>;

export function TextArea({ id, label, help, error, optional, size = 'normal', className, ...area }: AreaProps) {
  const look = LOOK[size];
  return (
    <div className={className}>
      <Label id={id} label={label} optional={optional} size={size} />
      <Help id={`${id}-help`} help={help} size={size} />
      <textarea
        rows={3}
        {...area}
        id={id}
        className={`${look.input} h-auto py-2 ${error ? look.bad : ''}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, help, error)}
      />
      <FieldError id={`${id}-error`} message={error} size={size} />
    </div>
  );
}

interface CheckProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'id' | 'className' | 'size'> {
  id: string;
  label: ReactNode;
  help?: ReactNode;
  size?: FieldSize;
}

/** Checkbox whose whole row is the label (a large target). */
export function CheckInput({ id, label, help, size = 'normal', ...input }: CheckProps) {
  return (
    <div className="flex items-start gap-3">
      <input {...input} id={id} type="checkbox" className={`checkbox ${size === 'large' ? 'h-7 w-7' : ''} mt-1`} aria-describedby={help ? `${id}-help` : undefined} />
      <div className="min-w-0">
        <label htmlFor={id} className={`${size === 'large' ? 'text-lg' : 'text-base'} text-gray-900 cursor-pointer inline-block py-2 -my-2 min-h-[2.75rem]`}>{label}</label>
        {help && <p id={`${id}-help`} className={size === 'large' ? 'text-base text-gray-700' : 'field-help mb-0'}>{help}</p>}
      </div>
    </div>
  );
}

interface ChoiceOption<T extends string> { value: T; label: ReactNode; help?: ReactNode }

/** A group of radio buttons in a fieldset with a visible legend. */
export function RadioGroup<T extends string>({ id, legend, options, value, onChange, error, help, optional, size = 'normal' }: {
  id: string;
  legend: ReactNode;
  options: ChoiceOption<T>[];
  value: T | '';
  onChange: (v: T) => void;
  error?: string | null;
  help?: ReactNode;
  optional?: boolean;
  size?: FieldSize;
}) {
  const look = LOOK[size];
  return (
    <fieldset id={id} aria-describedby={describedBy(id, help, error)} aria-invalid={error ? true : undefined}>
      <legend className={look.label}>
        {legend}{optional && <span className="font-normal text-gray-700"> (optional)</span>}
      </legend>
      <Help id={`${id}-help`} help={help} size={size} />
      <div className={`flex flex-wrap gap-2 ${size === 'large' ? 'gap-3' : ''}`}>
        {options.map(o => {
          const optionId = `${id}-${o.value}`;
          const selected = value === o.value;
          return (
            <label
              key={o.value}
              htmlFor={optionId}
              className={[
                'flex items-start gap-3 rounded-xl border-2 px-4 cursor-pointer',
                size === 'large' ? 'min-h-[3.5rem] py-3 text-lg' : 'min-h-[44px] py-2 text-base',
                selected ? 'border-blue-700 bg-blue-50' : 'border-gray-400 bg-white hover:border-blue-500',
              ].join(' ')}
            >
              <input
                id={optionId}
                type="radio"
                name={id}
                value={o.value}
                checked={selected}
                onChange={() => onChange(o.value)}
                className="mt-1 h-5 w-5 shrink-0 accent-blue-700"
              />
              <span>
                <span className="font-semibold text-gray-900">{o.label}</span>
                {o.help && <span className="block text-base text-gray-700">{o.help}</span>}
              </span>
            </label>
          );
        })}
      </div>
      <FieldError id={`${id}-error`} message={error} size={size} />
    </fieldset>
  );
}

/**
 * The list of problems at the top of a form, announced as soon as it
 * appears. Each item moves the keyboard to the box it is about (buttons, not
 * links, because the app's addresses live after the "#").
 */
export function ErrorSummary({ title, problems, size = 'normal' }: {
  title?: string;
  problems: { id: string; message: string }[];
  size?: FieldSize;
}) {
  if (problems.length === 0) return null;
  const heading = title ?? (problems.length === 1 ? 'Please check one thing before going on:' : `Please check these ${problems.length} things before going on:`);
  return (
    <div role="alert" className={`border-2 border-red-600 bg-red-50 rounded-xl px-4 py-3 ${size === 'large' ? 'text-lg' : 'text-base'} text-red-950`}>
      <p className="font-bold flex items-center gap-2">
        <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />{heading}
      </p>
      <ul className="mt-2 space-y-1 list-disc pl-6">
        {problems.map(p => (
          <li key={p.id + p.message}>
            <button
              type="button"
              className="text-left align-top underline underline-offset-2 font-semibold text-red-900 min-h-[44px]"
              onClick={() => focusField(p.id)}
            >
              {p.message}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Moves the keyboard to a control (or the first control inside a group). */
export function focusField(id: string): void {
  const el = document.getElementById(id);
  if (!el) return;
  const target = el.matches('input, select, textarea, button') ? el : el.querySelector<HTMLElement>('input, select, textarea, button');
  (target ?? el).focus();
  (target ?? el).scrollIntoView?.({ block: 'center' });
}
