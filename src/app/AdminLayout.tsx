import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { GraduationCap, LogOut, Menu, X } from 'lucide-react';
import { useAuth, usePermission } from '../core/react';
import { ROLE_INFO } from '../core/roles';
import { useToast } from '../ui';
import { LockBanner, SetupBanner, StorageIndicator } from './Banners';
import { DisplaySettingsButton } from './DisplaySettings';
import { isOpenAccess, localLockOf } from './localLock';
import { navSectionsFor, findAdminRoute } from './nav';
import { useFocusMainOnNavigate, usePageTitle } from './pageChrome';
import { useSetupState } from './schoolStatus';
import { PageErrorBoundary, PageLoading } from './ShellPages';
import { describeError } from '../core/errors';

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `nav-item text-base ${isActive ? 'nav-item-active' : 'nav-item-inactive'}`;

/** The editors' screens: header, menu of permitted screens, banners, and the page. */
export function AdminLayout() {
  const { auth, user } = useAuth();
  const setup = useSetupState();
  const canManageUsers = usePermission('users.manage');
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const [menuOpen, setMenuOpen] = useState(false);
  const main = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  const routePath = pathname.replace(/^\/admin\/?/, '').split('/')[0];
  const route = findAdminRoute(routePath);
  const schoolName = setup.name ?? 'Schola';
  useFocusMainOnNavigate(main);
  usePageTitle(route?.label ?? null, setup.name);

  // The slide-out menu on phones and tablets: focus moves into it when it opens; it closes
  // on Escape, on its Close button, by tapping outside, and after choosing a page.
  useEffect(() => { setMenuOpen(false); }, [pathname]);
  const closeMenu = () => { setMenuOpen(false); menuButton.current?.focus(); };
  useEffect(() => {
    if (!menuOpen) return;
    closeButton.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setMenuOpen(false); menuButton.current?.focus(); }
    };
    globalThis.addEventListener('keydown', onKey);
    return () => globalThis.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const sections = navSectionsFor(user?.roles ?? []);
  const open = isOpenAccess(auth);
  /** Browser and file modes can turn on a per-device sign-in lock. */
  const lockable = !!localLockOf(auth);
  const roleNames = (user?.roles ?? []).map(r => ROLE_INFO[r]?.label ?? r).join(', ');

  const signOut = async () => {
    try {
      await auth.signOut();
      navigate('/signin', { replace: true });
    } catch (err) {
      toast.error(`You are still signed in. ${describeError(err)}`);
    }
  };

  const userBox = (
    <div className="text-sm text-blue-100 min-w-0">
      {open ? (
        <>
          <p className="font-semibold text-white">No sign-in on this device</p>
          <p>Anyone using this device can open every screen.</p>
          {canManageUsers && lockable && (
            <Link to="/admin/users" className="underline text-white inline-flex items-center min-h-[44px]">Turn on a sign-in lock</Link>
          )}
        </>
      ) : (
        <>
          <p className="font-semibold text-white break-words">Signed in as {user?.displayName || user?.email}</p>
          {roleNames && <p className="break-words">{roleNames}</p>}
        </>
      )}
    </div>
  );

  const signOutButton = !open && (
    <button type="button" onClick={signOut}
      className="inline-flex items-center gap-2 min-h-[44px] px-3 rounded-lg font-semibold text-white border border-white/40 hover:bg-white/10 focus:outline-none focus-visible:ring-4 focus-visible:ring-white/70">
      <LogOut className="w-5 h-5" aria-hidden="true" /> Sign out
    </button>
  );

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-gray-50 print:bg-white">
      <header className="bg-schola-navy text-white print:hidden" style={{ paddingTop: 'var(--sat)' }}>
        <div className="flex items-center gap-2 px-2 sm:px-4 py-2">
          <button
            ref={menuButton}
            type="button"
            onClick={() => setMenuOpen(o => !o)}
            className="lg:hidden shrink-0 min-h-[44px] min-w-[44px] sm:px-2 flex items-center justify-center gap-1.5 rounded-lg hover:bg-white/10 focus:outline-none focus-visible:ring-4 focus-visible:ring-white/70"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            aria-controls="editors-menu"
          >
            {menuOpen ? <X className="w-6 h-6" aria-hidden="true" /> : <Menu className="w-6 h-6" aria-hidden="true" />}
            <span className="max-sm:hidden font-semibold" aria-hidden="true">Menu</span>
          </button>
          <Link to="/admin" className="flex items-center gap-2 min-h-[44px] min-w-0 rounded-lg focus:outline-none focus-visible:ring-4 focus-visible:ring-white/70">
            <GraduationCap className="w-7 h-7 shrink-0" aria-hidden="true" />
            <span className="text-lg sm:text-xl font-bold leading-tight">{schoolName}</span>
          </Link>
          <div className="flex-1" />
          <div className="hidden lg:block max-w-xs text-right">{userBox}</div>
          <div className="hidden lg:block">{signOutButton}</div>
          <DisplaySettingsButton tone="dark" />
        </div>
      </header>

      <LockBanner />

      <div className="flex flex-1 min-h-0">
        {menuOpen && (
          <div className="fixed inset-0 bg-black/50 z-20 lg:hidden print:hidden" onClick={closeMenu} aria-hidden="true" />
        )}
        <aside
          id="editors-menu"
          className={`fixed inset-y-0 left-0 z-30 w-72 max-w-[85vw] bg-schola-navy flex flex-col overflow-y-auto
            transform transition-transform duration-200 ease-in-out print:hidden
            lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 lg:visible lg:z-auto lg:w-64 lg:shrink-0 lg:transition-none
            ${menuOpen ? 'translate-x-0 visible' : '-translate-x-full invisible'}`}
          style={{ paddingTop: 'var(--sat)' }}
        >
          <div className="px-4 py-3 lg:hidden border-b border-white/20 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-white font-bold text-lg">Menu</span>
              <button ref={closeButton} type="button" onClick={closeMenu}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center gap-1 rounded-lg text-white font-semibold hover:bg-white/10 focus:outline-none focus-visible:ring-4 focus-visible:ring-white/70">
                <X className="w-6 h-6" aria-hidden="true" /> Close<span className="sr-only"> menu</span>
              </button>
            </div>
            {userBox}
            {signOutButton}
          </div>
          <nav aria-label="Editors' menu" className="flex-1 px-3 py-4 space-y-4">
            {sections.map(s => (
              <div key={s.group} role="group" aria-labelledby={`nav-group-${s.group}`} className="space-y-1">
                <p id={`nav-group-${s.group}`} className="text-blue-100 text-sm font-semibold uppercase tracking-wider px-4 pb-1">
                  {s.group}
                </p>
                {s.routes.map(r => {
                  const Icon = r.icon;
                  return (
                    <NavLink key={r.path} to={`/admin/${r.path}`} className={navLinkClass}>
                      <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                      {r.label}
                    </NavLink>
                  );
                })}
              </div>
            ))}
            {sections.length === 0 && (
              <p className="text-blue-100 px-4 text-base">Your account has no roles yet. Ask an administrator.</p>
            )}
          </nav>
          <div className="px-4 py-3 border-t border-white/20 space-y-2" style={{ paddingBottom: 'calc(0.75rem + var(--sab))' }}>
            <StorageIndicator />
            <Link to="/" className="inline-flex items-center min-h-[44px] underline text-white text-sm rounded focus:outline-none focus-visible:ring-4 focus-visible:ring-white/70">
              Public offerings page
            </Link>
          </div>
        </aside>

        <div className="flex-1 min-w-0 flex flex-col">
          <SetupBanner />
          <p className="sr-only" aria-live="polite" aria-atomic="true">{route ? `${route.label} page` : ''}</p>
          <main id="main" ref={main} tabIndex={-1} className="flex-1 p-4 md:p-8 outline-none print:p-0">
            <PageErrorBoundary key={pathname}>
              <Suspense fallback={<PageLoading />}>
                <Outlet />
              </Suspense>
            </PageErrorBoundary>
          </main>
        </div>
      </div>
    </div>
  );
}
