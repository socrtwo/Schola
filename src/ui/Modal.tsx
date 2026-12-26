import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Buttons shown at the bottom, right-aligned. */
  footer?: ReactNode;
  size?: 'md' | 'lg' | 'xl';
  /** When false, clicking outside and pressing Escape do nothing (use while saving). */
  dismissible?: boolean;
}

/**
 * Accessible modal dialog: labelled by its title, traps keyboard focus,
 * closes on Escape, and returns focus to whatever opened it.
 */
export function Modal({ title, onClose, children, footer, size = 'md', dismissible = true }: ModalProps) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const node = panel.current;
    const first = node?.querySelector<HTMLElement>('[data-autofocus]') ?? node?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? node)?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && dismissible) { e.stopPropagation(); closeRef.current(); return; }
    if (e.key !== 'Tab' || !panel.current) return;
    const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(el => el.offsetParent !== null || el === document.activeElement);
    if (items.length === 0) { e.preventDefault(); return; }
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  const width = { md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }[size];
  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4 print:hidden"
      onMouseDown={e => { if (e.target === e.currentTarget && dismissible) onClose(); }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className={`bg-white w-full ${width} max-h-[min(92vh,100%)] flex flex-col rounded-t-2xl sm:rounded-2xl shadow-2xl outline-none`}
      >
        <div className="flex items-start justify-between gap-4 px-4 sm:px-6 pt-5 pb-3 short:pt-3 short:pb-2 border-b border-gray-200">
          <h2 id={titleId} className="text-xl font-bold text-gray-900">{title}</h2>
          {dismissible && (
            <button type="button" onClick={onClose} className="shrink-0 min-h-[44px] min-w-[44px] -m-2 flex items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100" aria-label="Close">
              <X className="w-6 h-6" aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="px-4 sm:px-6 py-4 overflow-y-auto">{children}</div>
        {footer && (
          <div className="px-4 sm:px-6 pt-4 pb-[calc(1rem+var(--sab))] sm:pb-4 short:pt-2 short:pb-2 border-t border-gray-200 flex flex-wrap justify-end gap-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

interface ConfirmProps {
  title: string;
  /** What will happen, in plain words. */
  children: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** Red confirm button for actions that remove or replace data. */
  destructive?: boolean;
  /** May return a promise: the buttons stay disabled until it settles, so a double click acts once. */
  onConfirm: () => void | Promise<unknown>;
  onCancel: () => void;
}

/** Ask before doing something that is hard to undo. Replaces window.confirm(). */
export function ConfirmDialog({ title, children, confirmLabel, cancelLabel = 'Cancel', destructive, onConfirm, onCancel }: ConfirmProps) {
  const busy = useRef(false);
  const [working, setWorking] = useState(false);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);
  const confirm = async () => {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    try {
      await onConfirm();
    } finally {
      busy.current = false;
      if (mounted.current) setWorking(false);
    }
  };
  return (
    <Modal
      title={title}
      onClose={() => { if (!busy.current) onCancel(); }}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onCancel} disabled={working} data-autofocus>{cancelLabel}</button>
          <button type="button" className={destructive ? 'btn-danger' : 'btn-primary'} onClick={() => { void confirm(); }} disabled={working} aria-busy={working || undefined}>
            {working ? 'Working…' : confirmLabel}
          </button>
        </>
      }
    >
      <div className="text-base text-gray-800 space-y-3">{children}</div>
    </Modal>
  );
}
