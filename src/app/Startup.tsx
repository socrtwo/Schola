import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Loader2, RefreshCw, HardDrive } from 'lucide-react';
import { nowISO } from '../core/ids';
import { bootstrap, type BootFailed, type BootOptions, type BootReady, type BootResult } from './bootstrap';
import { DisplaySettingsButton } from './DisplaySettings';

type State = { status: 'loading' } | BootResult;

/**
 * Opens the school's data, then renders the app with it. While opening it
 * says so; if the saved online database cannot be opened it explains why and
 * offers Retry or this device's browser storage (for now, nothing deleted).
 */
export function Startup({ children, boot = bootstrap }: {
  children: (ready: BootReady) => ReactNode;
  boot?: (opts?: BootOptions) => Promise<BootResult>;
}) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const started = useRef(false);

  const run = useCallback((opts?: BootOptions) => {
    setState({ status: 'loading' });
    boot(opts).then(setState, (err: unknown) => setState({
      status: 'failed',
      config: { kind: 'browser', chosenAt: nowISO() },
      title: 'Schola',
      message: 'Schola could not start. Nothing has been changed or deleted.',
      details: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
    }));
  }, [boot]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    run();
  }, [run]);

  if (state.status === 'loading') return <Opening />;
  if (state.status === 'failed') {
    return (
      <BootErrorScreen
        failure={state}
        onRetry={() => run()}
        onUseBrowser={() => run({
          override: { kind: 'browser', chosenAt: nowISO() },
          fallbackFrom: { kind: state.config.kind, title: state.title },
        })}
      />
    );
  }
  return <>{children(state)}</>;
}

function Opening() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(t);
  }, []);
  return (
    <main className="min-h-full flex items-center justify-center p-6 bg-gray-50">
      <div role="status" aria-live="polite" className="text-center max-w-md">
        <Loader2 className="w-10 h-10 mx-auto text-blue-700 animate-spin" aria-hidden="true" />
        <p className="mt-4 text-xl font-semibold text-gray-900">Opening Schola…</p>
        {slow && (
          <p className="mt-2 text-base text-gray-700">
            This is taking longer than usual. If your school's data is kept online, check that this device is
            connected to the internet.
          </p>
        )}
      </div>
    </main>
  );
}

export function BootErrorScreen({ failure, onRetry, onUseBrowser }: {
  failure: BootFailed;
  onRetry: () => void;
  onUseBrowser: () => void;
}) {
  // On the school's own website most people are visitors: there is nothing for them in this browser's storage.
  const visitor = failure.config.source === 'site';
  return (
    <div className="min-h-full bg-gray-50">
      <header className="bg-schola-navy text-white px-4 py-3 flex items-center justify-between gap-3">
        <span className="text-xl font-bold">Schola</span>
        <DisplaySettingsButton tone="dark" />
      </header>
      <main id="main" className="max-w-2xl mx-auto p-4 sm:p-8">
        <div className="card space-y-4">
          <h1 className="text-2xl font-bold text-gray-900 flex items-start gap-3">
            <AlertTriangle className="w-8 h-8 text-amber-700 shrink-0" aria-hidden="true" />
            {visitor ? "The school's website can't be opened right now" : "Schola can't open your school's data right now"}
          </h1>
          <p className="text-lg text-gray-900" role="alert">{failure.message}</p>
          <div className="flex flex-col sm:flex-row gap-3">
            <button type="button" className="btn-primary" onClick={onRetry}>
              <RefreshCw className="w-5 h-5" aria-hidden="true" /> Try again
            </button>
            {!visitor && (
              <button type="button" className="btn-secondary" onClick={onUseBrowser}>
                <HardDrive className="w-5 h-5" aria-hidden="true" /> Use this device's browser storage instead
              </button>
            )}
          </div>
          {visitor ? (
            <p className="text-base text-gray-700">
              If it still does not open after a few minutes, please contact the school.
            </p>
          ) : (
            <p className="text-base text-gray-700">
              Using this device's browser storage does not delete anything, and your {failure.title} settings stay
              saved. You will see only what is kept in this browser on this device, which may be different from
              your school's online data. Changes made there do not reach {failure.title}. To try {failure.title}
              {' '}again later, reload Schola.
            </p>
          )}
          <details className="text-base">
            <summary className="cursor-pointer font-semibold text-blue-800 min-h-[44px] flex items-center">
              Technical details (for whoever helps you)
            </summary>
            <pre className="mt-2 whitespace-pre-wrap break-words bg-gray-100 rounded-lg p-3 text-sm text-gray-900">
              {failure.details}
            </pre>
          </details>
        </div>
      </main>
    </div>
  );
}
