import type { FormEvent, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Check, ChevronLeft, ChevronRight, GraduationCap, Phone, ShieldCheck } from 'lucide-react';
import type { Settings } from '../../domain/types';
import { PROGRESS_STEPS, telHref, type Step } from './model';

/* ---------------- Page chrome ---------------- */

/** "Need help? Call ..." as a tap-to-call link. Renders nothing when no help phone is set. */
export function HelpPhone({ phone, className = '' }: { phone: string; className?: string }) {
  const number = phone.trim();
  if (!number) return null;
  const href = telHref(number);
  const inner = (
    <>
      <Phone className="w-5 h-5 shrink-0" aria-hidden="true" />
      <span>Need help? Call {number}</span>
    </>
  );
  const look = `inline-flex items-center gap-2 px-4 min-h-[44px] rounded-xl bg-blue-50 text-blue-900 font-semibold border-2 border-blue-200 ${className}`;
  return href
    ? <a href={href} className={`${look} hover:bg-blue-100 transition-colors`}>{inner}</a>
    : <p className={look}>{inner}</p>;
}

export function PublicHeader({ settings }: { settings: Settings }) {
  const orgName = settings.orgName.trim();
  const term = settings.termLabel.trim();
  const pageName = `Class registration${term ? ` · ${term}` : ''}`;
  return (
    <header className="bg-white border-b-2 border-gray-200 print:hidden">
      <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 bg-schola-navy rounded-xl flex items-center justify-center shrink-0" aria-hidden="true">
            <GraduationCap className="w-6 h-6 text-white" />
          </div>
          <div className="min-w-0">
            {orgName && <p className="text-xl font-bold text-gray-900 leading-tight break-words">{orgName}</p>}
            <p className={orgName ? 'text-base text-gray-700 leading-tight' : 'text-xl font-bold text-gray-900 leading-tight'}>
              {pageName}
            </p>
          </div>
        </div>
        <HelpPhone phone={settings.helpPhone} />
      </div>
    </header>
  );
}

/** Amber strip that makes it obvious the screen is in staff (paper form) mode. */
export function StaffModeBanner() {
  return (
    <div className="bg-amber-300 text-amber-950 border-b-2 border-amber-500 print:hidden">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="flex items-start gap-3 text-base flex-1 min-w-[16rem]">
          <ShieldCheck className="w-6 h-6 shrink-0" aria-hidden="true" />
          <span>
            <strong>Staff entry.</strong> You are typing in a paper registration form that was mailed or handed in.
          </span>
        </p>
        <Link to="/dashboard" className="font-semibold underline underline-offset-2 inline-flex items-center min-h-[44px]">
          Back to the staff area
        </Link>
      </div>
    </div>
  );
}

export function PublicFooter({ settings }: { settings: Settings }) {
  const about = [settings.orgName.trim(), settings.orgTagline.trim()].filter(Boolean).join(' · ');
  return (
    <footer className="border-t-2 border-gray-200 bg-white print:hidden">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-base text-gray-700">
        {about ? <p>{about}</p> : <span />}
        <Link to="/dashboard" className="inline-flex items-center min-h-[44px] font-semibold text-blue-800 underline underline-offset-2">
          Staff area
        </Link>
      </div>
    </footer>
  );
}

/* ---------------- Progress ---------------- */

/** "Step 2 of 5: Contact" plus a row of numbered markers. The current one carries aria-current="step". */
export function StepIndicator({ current }: { current: Exclude<Step, 'welcome'> }) {
  const index = PROGRESS_STEPS.findIndex(s => s.id === current);
  const total = PROGRESS_STEPS.length;
  return (
    <nav aria-label="Registration progress" className="mb-6 print:hidden">
      <p id="reg-progress-text" className="text-lg font-semibold text-gray-900 mb-3">
        Step {index + 1} of {total}: {PROGRESS_STEPS[index].label}
      </p>
      <ol className="flex items-start">
        {PROGRESS_STEPS.map((s, i) => {
          const done = i < index || current === 'success';
          const active = i === index;
          return (
            <li key={s.id} aria-current={active ? 'step' : undefined} className="flex-1 flex flex-col items-center min-w-0">
              <div className="flex items-center w-full">
                <span className={`h-1 flex-1 ${i === 0 ? 'invisible' : i <= index ? 'bg-blue-700' : 'bg-gray-300'}`} aria-hidden="true" />
                <span
                  className={[
                    'w-10 h-10 rounded-full flex items-center justify-center border-2 text-base font-bold shrink-0',
                    done ? 'bg-blue-700 border-blue-700 text-white'
                      : active ? 'bg-white border-blue-700 text-blue-800 ring-4 ring-blue-200'
                        : 'bg-white border-gray-500 text-gray-700',
                  ].join(' ')}
                  aria-hidden="true"
                >
                  {done ? <Check className="w-5 h-5" /> : i + 1}
                </span>
                <span className={`h-1 flex-1 ${i === total - 1 ? 'invisible' : i < index ? 'bg-blue-700' : 'bg-gray-300'}`} aria-hidden="true" />
              </div>
              <span className={`mt-1.5 px-0.5 text-sm text-center break-words ${active ? 'font-bold text-blue-900 underline underline-offset-4' : 'font-medium text-gray-700'}`}>
                <span className="sr-only">Step {i + 1}: </span>
                <span className="sr-only sm:not-sr-only">{s.label}</span>
                {done && <>{' '}<span className="sr-only">(completed)</span></>}
                {active && !done && <>{' '}<span className="sr-only">(current step)</span></>}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/* ---------------- Step building blocks ---------------- */

/**
 * The page's single <h1>. It can take keyboard focus (tabIndex -1) so that
 * moving to a new step puts screen-reader and keyboard users at its top.
 */
export function StepHeading({ children, describedByProgress = true, className = '' }: {
  children: ReactNode; describedByProgress?: boolean; className?: string;
}) {
  return (
    <h1
      id="reg-step-heading"
      tabIndex={-1}
      aria-describedby={describedByProgress ? 'reg-progress-text' : undefined}
      className={`text-3xl sm:text-4xl font-extrabold text-gray-900 tracking-tight ${className}`}
    >
      {children}
    </h1>
  );
}

export function StepCard({ title, subtitle, problems = 0, onSubmit, children }: {
  title: string;
  subtitle?: ReactNode;
  /** How many fields failed the last check; shown as a short summary. */
  problems?: number;
  /** When given the step is a real form, so pressing Enter in a box moves on. */
  onSubmit?: () => void;
  children: ReactNode;
}) {
  const submit = (e: FormEvent) => { e.preventDefault(); onSubmit?.(); };
  return (
    <section className="bg-white rounded-2xl shadow-sm border border-gray-200 p-5 sm:p-10">
      <StepHeading>{title}</StepHeading>
      {subtitle && <p className="mt-3 text-lg text-gray-700">{subtitle}</p>}
      {problems > 0 && (
        <p role="alert" className="mt-5 text-lg font-semibold text-red-800 flex items-start gap-2">
          <AlertCircle className="w-6 h-6 shrink-0 mt-0.5" aria-hidden="true" />
          {problems === 1 ? 'Please check the item marked below.' : `Please check the ${problems} items marked below.`}
        </p>
      )}
      {onSubmit
        ? <form noValidate onSubmit={submit} className="mt-8 space-y-6">{children}</form>
        : <div className="mt-8 space-y-6">{children}</div>}
    </section>
  );
}

export function StepNav({ onBack, onNext, backLabel = 'Back', nextLabel = 'Continue', submit = false }: {
  onBack: () => void;
  /** Leave out when `submit` is set: the surrounding form handles it. */
  onNext?: () => void;
  backLabel?: string;
  nextLabel?: string;
  /** The primary button submits the surrounding form. */
  submit?: boolean;
}) {
  return (
    <div className="mt-10 pt-6 border-t border-gray-200 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 print:hidden">
      <button type="button" onClick={onBack} className="btn-xl-secondary">
        <ChevronLeft className="w-5 h-5" aria-hidden="true" />
        {backLabel}
      </button>
      <button type={submit ? 'submit' : 'button'} onClick={submit ? undefined : onNext} className="btn-xl-primary">
        {nextLabel}
        <ChevronRight className="w-5 h-5" aria-hidden="true" />
      </button>
    </div>
  );
}

export function FieldError({ id, message }: { id?: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="error-text">
      <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </p>
  );
}

interface BigShell {
  /** Also the id of the control, so a problem can move the keyboard to it. */
  id: string;
  label: string;
  help?: ReactNode;
  error?: string;
  /** Adds "(optional)" to the label. */
  optional?: boolean;
  /** The box must be filled in (announced to screen readers). */
  required?: boolean;
  /** Mark the box as wrong because of a problem described elsewhere (pass that text's id as `describedBy`). */
  invalid?: boolean;
  /** Id of extra text that describes this box. */
  describedBy?: string;
  className?: string;
}

function describedByIds(id: string, help: ReactNode, error: string | undefined, extra?: string): string | undefined {
  return [help ? `${id}-help` : '', error ? `${id}-error` : '', extra ?? ''].filter(Boolean).join(' ') || undefined;
}

function BigLabel({ id, label, optional }: Pick<BigShell, 'id' | 'label' | 'optional'>) {
  return (
    <label htmlFor={id} className="label-lg">
      {label}{optional && <span className="font-normal text-gray-700"> (optional)</span>}
    </label>
  );
}

type BigFieldProps = BigShell & Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'className' | 'required'>;

/** Large labelled text box for the registration wizard, with help and error text wired up. */
export function BigField({ id, label, help, error, optional, required, invalid, describedBy, className, ...input }: BigFieldProps) {
  const bad = !!error || !!invalid;
  return (
    <div className={className}>
      <BigLabel id={id} label={label} optional={optional} />
      <input
        {...input}
        id={id}
        className={`input-lg ${bad ? 'input-lg-error' : ''}`}
        aria-invalid={bad || undefined}
        aria-required={required || undefined}
        aria-describedby={describedByIds(id, help, error, describedBy)}
      />
      <FieldError id={`${id}-error`} message={error} />
      {help && <p id={`${id}-help`} className="help-text">{help}</p>}
    </div>
  );
}

type BigSelectProps = BigShell & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id' | 'className' | 'required'> & { children: ReactNode };

export function BigSelect({ id, label, help, error, optional, required, invalid, describedBy, className, children, ...select }: BigSelectProps) {
  const bad = !!error || !!invalid;
  return (
    <div className={className}>
      <BigLabel id={id} label={label} optional={optional} />
      <select
        {...select}
        id={id}
        className={`input-lg ${bad ? 'input-lg-error' : ''}`}
        aria-invalid={bad || undefined}
        aria-required={required || undefined}
        aria-describedby={describedByIds(id, help, error, describedBy)}
      >
        {children}
      </select>
      <FieldError id={`${id}-error`} message={error} />
      {help && <p id={`${id}-help`} className="help-text">{help}</p>}
    </div>
  );
}

/** A tick-marked line in the welcome screen's short list. */
export function ChecklistItem({ children }: { children: ReactNode }) {
  return (
    <li className="flex items-start gap-3 text-lg text-gray-900">
      <span className="mt-0.5 w-7 h-7 rounded-full bg-green-100 text-green-800 flex items-center justify-center shrink-0" aria-hidden="true">
        <Check className="w-4 h-4" />
      </span>
      <span>{children}</span>
    </li>
  );
}
