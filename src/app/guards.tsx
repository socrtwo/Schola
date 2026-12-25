/**
 * Route guards for the editors' screens. Screens never check routing
 * themselves; this file and ADMIN_ROUTES decide who may open what.
 *
 * In modes without a server these checks only hide screens (the data on the
 * device is readable anyway); with Supabase the database enforces the same
 * permissions.
 */
import { useEffect, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../core/react';
import { can } from '../core/roles';
import { canOpen, homePathFor } from './nav';
import type { AdminRoute } from './routes';
import { useSetupState } from './schoolStatus';
import { NoAccess, PageLoading } from './ShellPages';

const SETUP_OFFERED_KEY = 'schola:setup-offered';

/** "/signin?next=/admin/people" for the current address. */
export function signInPath(pathname: string, search = ''): string {
  return `/signin?next=${encodeURIComponent(pathname + search)}`;
}

/** Only addresses inside this app; anything else goes to the editors' home. */
export function safeNext(next: string | null | undefined, fallback = '/admin'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return fallback;
  if (next.startsWith('/signin')) return fallback;
  return next;
}

/**
 * Signing in is required when a server enforces accounts or a local lock is
 * set: in both cases auth.current() is null until someone signs in. With no
 * lock (open access) current() is the built-in administrator.
 */
export function RequireSignIn({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { pathname, search } = useLocation();
  if (!user) return <Navigate to={signInPath(pathname, search)} replace />;
  return <>{children}</>;
}

export function LazyPage({ component: C }: { component: LazyExoticComponent<ComponentType> }) {
  return <C />;
}

/** Shows the route's screen only when the person's roles allow it. */
export function RequirePermission({ route }: { route: AdminRoute }) {
  const { user } = useAuth();
  if (!user || !canOpen(user.roles, route)) return <NoAccess />;
  const page = <LazyPage component={route.component} />;
  return route.path === 'dashboard' ? <OfferSetup>{page}</OfferSetup> : page;
}

/** #/admin → the dashboard, or the first screen this person may open. */
export function AdminHome() {
  const { user } = useAuth();
  const home = homePathFor(user?.roles ?? []);
  if (!home) return <NoAccess noRoles />;
  return <Navigate to={`/admin/${home}`} replace />;
}

function setupOffered(): boolean {
  try { return globalThis.sessionStorage?.getItem(SETUP_OFFERED_KEY) === '1'; } catch { return true; }
}
function markSetupOffered(): void {
  try { globalThis.sessionStorage?.setItem(SETUP_OFFERED_KEY, '1'); } catch { /* offered once per page load instead */ }
}

/**
 * Until setup is finished, people who can manage settings are taken to the
 * setup wizard the first time they reach the dashboard in a session; after
 * that a banner keeps offering it, so they are never trapped.
 */
function OfferSetup({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const setup = useSetupState();
  const canSetUp = !!user && can(user.roles, 'settings.manage');
  // Decided without side effects during render; remembered once shown.
  const redirect = canSetUp && !setup.loading && !setup.complete && !setup.error && !setupOffered();
  useEffect(() => { if (redirect) markSetupOffered(); }, [redirect]);
  if (!canSetUp) return <>{children}</>;
  if (setup.loading) return <PageLoading />;
  if (redirect) return <Navigate to="/setup" replace />;
  return <>{children}</>;
}

/**
 * The setup wizard (#/setup): for people who may manage settings; and, in
 * modes where a server keeps the accounts (Supabase), for whoever is at the
 * device while the school is not set up yet (first run: no account can exist
 * yet; the wizard creates the first administrator, which the server refuses
 * once one exists). With no lock, everyone is already an administrator.
 */
export function SetupGuard({ children }: { children: ReactNode }) {
  const { auth, user } = useAuth();
  const setup = useSetupState();
  const { pathname } = useLocation();
  if (user && can(user.roles, 'settings.manage')) return <>{children}</>;
  if (setup.loading) return <PageLoading />;
  // Only where a server keeps the accounts: a local lock that is set always has an administrator.
  if (!setup.complete && !user && auth.enforced) return <>{children}</>;
  if (!user) return <Navigate to={signInPath(pathname)} replace />;
  return <NoAccess />;
}
