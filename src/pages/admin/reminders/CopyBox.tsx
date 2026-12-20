import { useId, useRef, useState, type ReactNode } from 'react';
import { Copy } from 'lucide-react';
import { useToast } from '../../../ui';
import { copyHtml, copyText } from './clipboard';

const MANUAL_COPY =
  'Copying is not available on this device. The text is selected in the box: press Ctrl+C (or ⌘C on a Mac) to copy it, or select it yourself.';

/** A button that copies text (or formatted text) and says truthfully whether it worked. */
export function CopyButton({ label, text, html, copiedMessage, onFail }: {
  label: string; text: string; html?: string; copiedMessage: string; onFail?: () => void;
}) {
  const toast = useToast();
  const [failed, setFailed] = useState(false);
  const copy = async () => {
    const ok = html !== undefined ? await copyHtml(html, text) : await copyText(text);
    if (ok) { setFailed(false); toast.success(copiedMessage); }
    else { setFailed(true); onFail?.(); }
  };
  return (
    <div>
      <button type="button" className="btn-secondary" onClick={() => { void copy(); }}>
        <Copy className="w-5 h-5" aria-hidden="true" />{label}
      </button>
      {failed && (
        <p role="alert" className="field-error items-start">
          {html !== undefined ? 'Copying with formatting is not available on this device. Use “Copy the email text” instead, or select the preview and copy it yourself.' : MANUAL_COPY}
        </p>
      )}
    </div>
  );
}

/** Read-only text in a box people can select by hand, with a copy button. */
export function CopyBox({ label, help, text, buttonLabel, copiedMessage, rows = 4 }: {
  label: string; help?: ReactNode; text: string; buttonLabel: string; copiedMessage: string; rows?: number;
}) {
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const selectAll = () => { box.current?.focus(); box.current?.select(); };
  return (
    <div className="space-y-2">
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
        className="input h-auto py-2 bg-gray-50 font-mono text-base"
      />
      <CopyButton label={buttonLabel} text={text} copiedMessage={copiedMessage} onFail={selectAll} />
    </div>
  );
}
