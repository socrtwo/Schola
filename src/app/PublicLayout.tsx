import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { CloudSnow, GraduationCap, LogIn, Menu } from 'lucide-react';
import { formatShortDate, formatTime } from '../core/schedule';
import type { CalledOffMeeting } from '../core/site';
import { DisplaySettingsButton } from './DisplaySettings';
import { useFocusMainOnNavigate, usePageTitle } from './pageChrome';
import { homePage, PublicSiteProvider, siteMenu, usePublicSite } from './publicSite';
import { usePublicSchool } from './schoolStatus';
import { PageErrorBoundary, PageLoading } from './ShellPages';

const TITLES: Record<string, string> = {
  '/': 'Offerings',
  '/classes': 'Offerings',
  '/register': 'Register',
  '/signin': 'Staff sign-in',
  '/reset-password': 'Choose a new password',
  '/setup': 'Set up Schola',
};
/** Pages for staff or for one task: no menu of the website, no notices. */
const PLAIN = ['/signin', '/reset-password', '/setup'];

const headerLink = 'inline-flex items-center gap-2 min-h-[44px] px-3 rounded-lg font-semibold text-white ' +
  'hover:bg-white/10 underline-offset-4 hover:underline focus:outline-none focus-visible:ring-4 focus-visible:ring-white/70';
const menuLink = 'inline-flex items-center min-h-[44px] px-3 rounded-lg font-semibold text-blue-900 text-lg sm:text-base ' +
  'hover:bg-blue-50 underline-offset-4 hover:underline aria-[current=page]:bg-blue-100 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-300';

/** Pages for the public and for signing in: the school's name, the offerings, and the way in for staff. */
export function PublicLayout() {
  const school = usePublicSchool();
  return <PublicSiteProvider when={school.state === 'ready'}><Shell schoolName={school.name} /></PublicSiteProvider>;
}

function Shell({ schoolName }: { schoolName: string | null }) {
  const { pathname } = useLocation();
  const { site } = usePublicSite();
  const [menuOpen, setMenuOpen] = useState(false);
  const main = useRef<HTMLElement>(null);
  const menu = siteMenu(site);
  const home = homePage(site);
  const plain = PLAIN.includes(pathname);
  const title = pathname === '/' && home ? home.title
    : pathname.startsWith('/page/') ? site.pages.find(p => `/page/${p.slug}` === pathname)?.title
    : TITLES[pathname] ?? menu.find(m => m.to === pathname)?.label;
  useFocusMainOnNavigate(main);
  usePageTitle(title ?? null, schoolName);
  useEffect(() => setMenuOpen(false), [pathname]);
  const name = schoolName ?? 'Schola';

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <header className="bg-schola-navy text-white print:hidden" style={{ paddingTop: 'var(--sat)' }}>
        <div className="max-w-5xl mx-auto px-4 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <Link to="/" className="flex items-center gap-3 min-h-[44px] rounded-lg focus:outline-none focus-visible:ring-4 focus-visible:ring-white/70">
            <GraduationCap className="w-8 h-8 shrink-0" aria-hidden="true" />
            <span className="text-xl font-bold leading-tight">{name}</span>
          </Link>
          <nav aria-label="Site" className="flex flex-wrap items-center gap-1">
            <Link to="/classes" className={headerLink}>Offerings</Link>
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
      {!plain && menu.length > 0 && (
        <div className="bg-white border-b border-gray-300 print:hidden">
          <div className="max-w-5xl mx-auto px-4 py-1">
            <button type="button" className={`${menuLink} gap-2 sm:hidden`} aria-expanded={menuOpen} aria-controls="site-menu" onClick={() => setMenuOpen(o => !o)}>
              <Menu className="w-6 h-6" aria-hidden="true" />About the school
            </button>
            <nav id="site-menu" aria-label="About the school" className={`${menuOpen ? 'flex' : 'hidden sm:flex'} flex-col sm:flex-row sm:flex-wrap gap-x-1`}>
              {menu.map(m => <Link key={m.to} to={m.to} className={menuLink} aria-current={pathname === m.to ? 'page' : undefined}>{m.label}</Link>)}
            </nav>
          </div>
        </div>
      )}
      <main id="main" ref={main} tabIndex={-1} className="flex-1 w-full max-w-5xl mx-auto px-4 py-6 sm:py-8 outline-none">
        {!plain && <CalledOff meetings={site.calledOff} />}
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

function CalledOff({ meetings }: { meetings: readonly CalledOffMeeting[] }) {
  if (!meetings.length) return null;
  return (
    <section aria-labelledby="called-off-h" className="mb-6 rounded-2xl border-2 border-red-700 bg-red-50 p-4 sm:p-5 text-lg text-gray-900 print:hidden">
      <h2 id="called-off-h" className="flex items-center gap-2 text-xl font-bold text-red-900"><CloudSnow className="w-7 h-7 shrink-0" aria-hidden="true" />Called off</h2>
      <ul className="mt-2 space-y-1">
        {meetings.map(m => (
          <li key={`${m.offeringId}|${m.date}`}>
            <strong>{formatShortDate(m.date)}{m.start ? `, ${formatTime(m.start)}` : ''}:</strong> {m.number ? `${m.number} · ` : ''}{m.title}{m.reason ? `. ${m.reason}` : ''}
          </li>
        ))}
      </ul>
    </section>
  );
}
