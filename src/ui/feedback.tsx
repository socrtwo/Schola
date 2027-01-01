import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { useAction, type ActionResult } from '../core/react';

type Kind = 'success' | 'error' | 'info';
interface Toast { id: number; kind: Kind; text: string; lead?: string }

interface ToastApi {
  success(text: string): void;
  /** `lead`: the first words, when it was not about saving, e.g. 'Not sent.' */
  error(text: string, lead?: string): void;
  info(text: string): void;
}

const ToastContext = createContext<ToastApi | null>(null);

/** How long a message stays up. Errors stay until dismissed. */
const LIFETIME_MS: Record<Kind, number> = { success: 7000, info: 9000, error: 0 };

/**
 * Messages that confirm what just happened ("Saved", "Could not save").
 * They are announced to screen readers and stay long enough to be read.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    setToasts(list => list.filter(t => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) { clearTimeout(timer); timers.current.delete(id); }
  }, []);

  const push = useCallback((kind: Kind, text: string, lead?: string) => {
    const id = nextId.current++;
    setToasts(list => [...list.filter(t => t.text !== text).slice(-3), { id, kind, text, lead }]);
    if (LIFETIME_MS[kind] > 0) timers.current.set(id, setTimeout(() => dismiss(id), LIFETIME_MS[kind]));
  }, [dismiss]);

  useEffect(() => {
    const pending = timers.current;
    return () => { pending.forEach(clearTimeout); pending.clear(); };
  }, []);

  const api = useMemo<ToastApi>(() => ({
    success: text => push('success', text),
    error: (text, lead) => push('error', text, lead),
    info: text => push('info', text),
  }), [push]);

  const style: Record<Kind, string> = {
    success: 'bg-green-800 text-white',
    error: 'bg-red-700 text-white',
    info: 'bg-schola-navy text-white',
  };
  const Icon = { success: CheckCircle2, error: AlertTriangle, info: Info };

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="fixed z-[70] bottom-[calc(1rem+var(--sab))] inset-x-4 sm:inset-x-auto sm:right-4 sm:w-[26rem] flex flex-col gap-2 print:hidden">
        {/* Two live regions: polite for confirmations, assertive for failures. */}
        <div role="status" aria-live="polite" className="flex flex-col gap-2">
          {toasts.filter(t => t.kind !== 'error').map(t => {
            const I = Icon[t.kind];
            return (
              <div key={t.id} className={`${style[t.kind]} rounded-xl shadow-lg px-4 py-3 flex items-start gap-3 text-base`}>
                <I className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />
                <p className="flex-1">{t.text}</p>
                <button type="button" onClick={() => dismiss(t.id)} className="shrink-0 min-h-[44px] min-w-[44px] -my-2.5 -mr-3 flex items-center justify-center rounded hover:bg-white/20" aria-label="Dismiss message">
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
        <div role="alert" className="flex flex-col gap-2">
          {toasts.filter(t => t.kind === 'error').map(t => (
            <div key={t.id} className={`${style.error} rounded-xl shadow-lg px-4 py-3 flex items-start gap-3 text-base`}>
              <AlertTriangle className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />
              <p className="flex-1"><span className="font-semibold">{t.lead ?? 'Not saved.'} </span>{t.text}</p>
              <button type="button" onClick={() => dismiss(t.id)} className="shrink-0 min-h-[44px] min-w-[44px] -my-2.5 -mr-3 flex items-center justify-center rounded hover:bg-white/20" aria-label="Dismiss message">
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast must be used inside <ToastProvider>');
  return api;
}

/**
 * Save a change and tell the person the truth about it: the success message
 * is shown only when the store confirmed the write; otherwise the reason it
 * failed is shown. Returns the outcome so the caller can close a form on
 * success and keep it open (with the person's input intact) on failure.
 */
export function useSave(): <T>(work: () => Promise<T>, successMessage?: string | ((value: T) => string)) => Promise<ActionResult<T>> {
  const toast = useToast();
  const run = useAction();
  return useCallback(async <T,>(work: () => Promise<T>, successMessage?: string | ((value: T) => string)) => {
    const outcome = await run(work);
    if (outcome.ok) {
      const text = typeof successMessage === 'function' ? successMessage(outcome.value as T) : successMessage;
      if (text) toast.success(text);
    } else if (outcome.error) {
      toast.error(outcome.error);
    }
    return outcome;
  }, [toast, run]);
}
