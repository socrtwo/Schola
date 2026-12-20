import { useId, useRef, useState, type ReactNode } from 'react';
import { Copy } from 'lucide-react';
import { useToast } from '../../ui';

/** Put text on the clipboard. False when the device does not allow it (older browsers, some embedded views). */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

const MANUAL_COPY =
  'Copying is not available on this device. The text is selected in the box: press Ctrl+C (or ⌘C on a Mac) to copy it, or select it yourself.';

interface BoxProps {
  label: string;
  help?: ReactNode;
  text: string;
  buttonLabel: string;
  /** Shown only when the device confirmed the copy. */
  copiedMessage: string;
  rows?: number;
}

/**
 * Text for the person to take elsewhere (addresses, phone numbers): shown in
 * a box they can select by hand, with a button that copies it when the device allows.
 */
export function CopyBox({ label, help, text, buttonLabel, copiedMessage, rows = 3 }: BoxProps) {
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const toast = useToast();
  const [failed, setFailed] = useState(false);

  const copy = async () => {
    if (await copyText(text)) {
      setFailed(false);
      toast.success(copiedMessage);
    } else {
      setFailed(true);
      box.current?.focus();
      box.current?.select();
    }
  };

  return (
    <div>
      <label htmlFor={id} className="field-label">{label}</label>
      {help && <p id={`${id}-help`} className="field-help">{help}</p>}
      <textarea
        ref={box}
        id={id}
        readOnly
        rows={rows}
        value={text}
        aria-describedby={help ? `${id}-help` : undefined}
        onFocus={e => e.currentTarget.select()}
        className="input h-auto py-2 bg-gray-50"
      />
      <div className="mt-2">
        <button type="button" className="btn-secondary" onClick={() => { void copy(); }}>
          <Copy className="w-5 h-5" aria-hidden="true" />{buttonLabel}
        </button>
      </div>
      {failed && <p role="alert" className="field-error items-start">{MANUAL_COPY}</p>}
    </div>
  );
}

interface FieldProps {
  /** The text to copy (what is in the field right now). */
  text: string;
  buttonLabel: string;
  copiedMessage: string;
  /** The editable field; its text is selected when copying is not possible. */
  children: ReactNode;
}

/** A "Copy" button for an editable field (the message). */
export function CopyFromField({ text, buttonLabel, copiedMessage, children }: FieldProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const toast = useToast();
  const [failed, setFailed] = useState(false);

  const copy = async () => {
    if (await copyText(text)) {
      setFailed(false);
      toast.success(copiedMessage);
    } else {
      setFailed(true);
      const field = wrap.current?.querySelector<HTMLTextAreaElement | HTMLInputElement>('textarea, input');
      field?.focus();
      field?.select();
    }
  };

  return (
    <div ref={wrap}>
      {children}
      <div className="mt-2">
        <button type="button" className="btn-secondary" onClick={() => { void copy(); }}>
          <Copy className="w-5 h-5" aria-hidden="true" />{buttonLabel}
        </button>
      </div>
      {failed && <p role="alert" className="field-error items-start">{MANUAL_COPY}</p>}
    </div>
  );
}
