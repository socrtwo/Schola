import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { AlertCircle, Eye, EyeOff } from 'lucide-react';

type Props = {
  label: string;
  help?: ReactNode;
  error?: string | null;
  className?: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className' | 'id'>;

/**
 * Password box with a visible label and a large "Show" / "Hide" button, so
 * people can check what they typed. The value is never logged or stored here.
 */
export function PasswordField({ label, help, error, className, ...input }: Props) {
  const id = useId();
  const [show, setShow] = useState(false);
  const helpId = help ? `${id}-help` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [helpId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className="field-label">{label}</label>
      {help && <p id={helpId} className="field-help">{help}</p>}
      <div className="flex gap-2">
        <input
          {...input}
          id={id}
          type={show ? 'text' : 'password'}
          className={`input flex-1 min-w-0 ${error ? 'input-error' : ''}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          required={input.required ?? true}
        />
        <button
          type="button"
          className="btn-secondary shrink-0"
          onClick={() => setShow(s => !s)}
        >
          {show ? <EyeOff className="w-5 h-5" aria-hidden="true" /> : <Eye className="w-5 h-5" aria-hidden="true" />}
          {show ? 'Hide' : 'Show'}
          <span className="sr-only"> {label.toLowerCase()}</span>
        </button>
      </div>
      {error && (
        <p id={errorId} className="field-error">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />{error}
        </p>
      )}
    </div>
  );
}
