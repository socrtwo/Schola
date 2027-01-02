import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Compass, Loader2, Lock, Wrench } from 'lucide-react';
import { EmptyState } from '../ui';

/** Shown while a screen's code or data is loading. */
export function PageLoading({ text = 'Loading…' }: { text?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-3 py-10 justify-center text-lg text-gray-800">
      <Loader2 className="w-6 h-6 animate-spin text-blue-700" aria-hidden="true" />
      {text}
    </div>
  );
}

export function NotFound({ admin = false }: { admin?: boolean }) {
  return (
    <EmptyState
      icon={<Compass className="w-10 h-10" />}
      title="We couldn't find that page"
      action={admin
        ? <Link className="btn-primary" to="/admin">Go to the editors' home page</Link>
        : <Link className="btn-primary" to="/classes">Go to the list of offerings</Link>}
    >
      <h1 className="sr-only">Page not found</h1>
      The address may be mistyped, or the page may have moved.
    </EmptyState>
  );
}

export function NoAccess({ noRoles = false }: { noRoles?: boolean }) {
  return (
    <EmptyState icon={<Lock className="w-10 h-10" />} title="You don't have access to this page. Ask an administrator.">
      <h1 className="sr-only">No access</h1>
      {noRoles
        ? 'Your account has no roles yet, so there are no editors\' screens you can open. An administrator can give you a role in Users & roles.'
        : 'Your roles do not include this screen. If you need it for your work, an administrator can change your roles in Users & roles.'}
    </EmptyState>
  );
}

/** Public pages before the school has been set up. */
export function NotSetUp() {
  return (
    <EmptyState
      icon={<Wrench className="w-10 h-10" />}
      title="This school hasn't finished setting up yet"
      action={(
        <span className="flex flex-wrap justify-center gap-3">
          <a className="btn-primary" href="?demo#/">See a demonstration</a>
          <Link className="btn-secondary" to="/setup">Finish setting up (staff)</Link>
        </span>
      )}
    >
      <h1 className="sr-only">Not set up yet</h1>
      Offerings and online registration will appear here once the school's staff have finished setting up Schola.
      Please check back later.
    </EmptyState>
  );
}

interface BoundaryState { error: Error | null }

/** Keeps one broken screen from blanking the whole app; offers a reload. */
export class PageErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Kept on the device's console for whoever helps; never sent anywhere.
    console.error('Schola screen error', error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const chunk = /dynamically imported module|Loading chunk|Failed to fetch/i.test(error.message);
    return (
      <div className="card space-y-3" role="alert">
        <h1 className="text-2xl font-bold text-gray-900">This page could not be shown</h1>
        <p className="text-base text-gray-800">
          {chunk
            ? 'Part of Schola could not be loaded. This can happen after an update or when the internet connection drops.'
            : 'Something went wrong while showing this page. Nothing you saved before has been lost.'}
          {' '}Reload Schola and try again.
        </p>
        <button type="button" className="btn-primary" onClick={() => globalThis.location?.reload()}>Reload Schola</button>
        <details className="text-sm text-gray-700">
          <summary className="cursor-pointer min-h-[44px] flex items-center font-semibold">Technical details</summary>
          <pre className="whitespace-pre-wrap break-words">{error.name}: {error.message}</pre>
        </details>
      </div>
    );
  }
}
