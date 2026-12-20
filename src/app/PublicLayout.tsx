import { Suspense, useRef } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { GraduationCap, LogIn } from 'lucide-react';
import { DisplaySettingsButton } from './DisplaySettings';
import { useFocusMainOnNavigate, usePageTitle } from './pageChrome';
import { usePublicSchool } from './schoolStatus';
import { PageErrorBoundary, PageLoading } from './ShellPages';

const TITLES: Record<string, string> = {
  '/': 'Offerings',
  '/register': 'Register',
  '/signin': 'Staff sign-in',
  '/reset-password': 'Choose a new password',
  '/setup': 'Set up Schola',
};

const headerLink = 'inline-flex items-center gap-2 min-h-[44px] px-3 rounded-lg font-semibold text-white ' +
  'hover:bg-white/10 underline-offset-4 hover:underline focus:outline-none focus-visible:ring-4 focus-visible:ring-white/70';

/** Pages for the public and for signing in: the school's name, the offerings, and the way in for staff. */
export function PublicLayout() {
  const school = usePublicSchool();
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  useFocusMainOnNavigate(main);
  usePageTitle(TITLES[pathname] ?? null, school.name);
  const name = school.name ?? 'Schola';

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <header className="bg-schola-navy text-white print:hidden" style={{ paddingTop: 'var(--sat)' }}>
        <div className="max-w-5xl mx-auto px-4 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <Link to="/" className="flex items-center gap-3 min-h-[44px] rounded-lg focus:outline-none focus-visible:ring-4 focus-visible:ring-white/70">
            <GraduationCap className="w-8 h-8 shrink-0" aria-hidden="true" />
            <span className="text-xl font-bold leading-tight">{name}</span>
          </Link>
          <nav aria-label="Site" className="flex flex-wrap items-center gap-1">
            <Link to="/" className={headerLink}>Offerings</Link>
            <Link to="/register" className={headerLink}>Register</Link>
            {pathname !== '/signin' && (
              <Link to="/admin" className={headerLink}>
                <LogIn className="w-5 h-5" aria-hidden="true" /> Staff sign-in
              </Link>
            )}
            <DisplaySettingsButton tone="dark" />
          </nav>
        </div>
      </header>
      <main id="main" ref={main} tabIndex={-1} className="flex-1 w-full max-w-5xl mx-auto px-4 py-6 sm:py-8 outline-none">
        <PageErrorBoundary key={pathname}>
          <Suspense fallback={<PageLoading />}>
            <Outlet />
          </Suspense>
        </PageErrorBoundary>
      </main>
      <footer className="text-center text-sm text-gray-700 py-4 print:hidden" style={{ paddingBottom: 'calc(1rem + var(--sab))' }}>
        {name !== 'Schola' ? `${name} · ` : ''}Powered by Schola
      </footer>
    </div>
  );
}
