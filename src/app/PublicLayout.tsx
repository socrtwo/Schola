import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { CloudSnow, ExternalLink, GraduationCap, HeartHandshake, LogIn, Menu, PencilLine, X } from 'lucide-react';
import { formatShortDate, formatTime } from '../core/schedule';
import type { CalledOffMeeting } from '../core/site';
import { PublicPicture } from '../pages/public/PublicFiles';
import { DisplaySettingsButton } from './DisplaySettings';
import { useFocusMainOnNavigate, usePageTitle } from './pageChrome';
import { hasHome, homePage, PublicSiteProvider, siteMenu, usePublicSite } from './publicSite';
import { usePublicSchool } from './schoolStatus';
import { PageErrorBoundary, PageLoading } from './ShellPages';

const TITLES: Record<string, string> = {
  '/': 'Classes and events',
  '/classes': 'Classes and events',
  '/register': 'Register online',
  '/signin': 'Staff sign-in',
  '/reset-password': 'Choose a new password',
  '/setup': 'Set up Schola',
};
/** Pages for staff or for one task: no menu of the website, no notices. */
const PLAIN = ['/signin', '/reset-password', '/setup'];

const onNavy = 'focus:outline-none focus-visible:ring-4 focus-visible:ring-white/70';
const headerLink = `inline-flex items-center justify-center gap-2 min-h-[44px] px-3 rounded-lg font-semibold text-white hover:bg-white/10 underline-offset-4 hover:underline ${onNavy}`;
const mainButton = 'inline-flex items-center justify-center gap-2 min-h-[44px] px-2 sm:px-4 rounded-lg font-semibold border-2 max-sm:flex-auto';
/** The one thing most people come for stands out. */
const registerButton = `${mainButton} bg-[var(--site-accent)] border-[var(--site-accent)] text-gray-950 hover:bg-[var(--site-accent-2)] ${onNavy}`;
const otherButton = `${mainButton} border-white/60 text-white hover:bg-white/10 ${onNavy}`;
const menuLink = 'inline-flex items-center min-h-[48px] sm:min-h-[44px] px-3 sm:px-2.5 rounded-lg font-semibold text-[var(--site-deep)] text-lg sm:text-base ' +
  'hover:bg-[var(--site-tint)] underline-offset-4 hover:underline aria-[current=page]:bg-[var(--site-tint)] aria-[current=page]:shadow-[inset_0_-3px_var(--site-main)] focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-300';

/** Pages for the public and for signing in: the school's name, the offerings, and the way in for staff. */
export function PublicLayout() {
  const school = usePublicSchool();
  const ready = school.state === 'ready';
  return (
    <PublicSiteProvider when={ready}>
      <Shell schoolName={school.name} shortName={ready ? school.shortName : null} logoKey={ready ? school.logoKey : null} />
    </PublicSiteProvider>
  );
}

function Shell({ schoolName, shortName, logoKey }: { schoolName: string | null; shortName: string | null; logoKey: string | null }) {
  const { pathname } = useLocation();
  const { site } = usePublicSite();
  const [menuOpen, setMenuOpen] = useState(false);
  const main = useRef<HTMLElement>(null);
  const menu = siteMenu(site);
  const home = homePage(site);
  const plain = PLAIN.includes(pathname);
  const { donate, tagline, termName, footer } = site.home;
  const title = pathname === '/' && hasHome(site) ? home?.title ?? 'Home'
    : pathname === '/donate' ? donate?.label
    : pathname.startsWith('/page/') ? site.pages.find(p => `/page/${p.slug}` === pathname)?.title
    : TITLES[pathname] ?? menu.find(m => m.to === pathname)?.label;
  useFocusMainOnNavigate(main);
  usePageTitle(title ?? null, schoolName);
  useEffect(() => setMenuOpen(false), [pathname]);
  const name = schoolName ?? 'Schola';
  const current = (to: string) => (pathname === to ? 'page' as const : undefined);

  return (
    <div className="site flex flex-col flex-1 min-h-0" data-colors={site.home.colors ?? 'navy'}>
      <header className="site-header on-dark text-white print:hidden" style={{ paddingTop: 'var(--sat)' }}>
        <div className="max-w-6xl mx-auto px-4 pt-1.5 pb-2.5 sm:py-3 flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-4 gap-y-1.5">
          <div className="max-sm:w-full lg:flex-1 min-w-0 flex flex-wrap items-center justify-between gap-2">
            <Link to="/" className={`flex items-center gap-3 min-h-[44px] min-w-0 max-sm:flex-1 max-sm:basis-28 rounded-lg ${onNavy}`}>
              {logoKey
                ? <PublicPicture fileKey={logoKey} alt="" className="h-11 sm:h-14 max-w-[9rem] shrink-0 rounded-md bg-white p-1 object-contain" />
                : <GraduationCap className="w-8 h-8 sm:w-10 sm:h-10 shrink-0" aria-hidden="true" />}
              <span className="leading-tight min-w-0 break-words">
                <span className={`site-name block text-lg sm:text-2xl font-bold ${shortName && shortName !== name ? 'max-sm:hidden' : ''}`}>{name}</span>
                {shortName && shortName !== name && <span className="site-name block text-xl font-bold sm:hidden">{shortName}</span>}
                {(tagline || termName) && (
                  <span className="block text-sm sm:text-base font-medium text-white/90">
                    {tagline && <span className={termName ? 'max-sm:hidden' : ''}>{tagline}</span>}
                    {termName && !plain && <span className={`font-bold text-[var(--site-accent)] ${tagline ? 'sm:before:content-["_·_"]' : ''}`}>{termName}</span>}
                  </span>
                )}
              </span>
            </Link>
            <span className="sm:hidden flex items-center">
              {!plain && <DisplaySettingsButton tone="dark" signOnly />}
              {!plain && (
                <button type="button" className={`${headerLink} gap-1.5`} aria-expanded={menuOpen} aria-controls="site-more" onClick={() => setMenuOpen(o => !o)}>
                  {menuOpen ? <X className="w-6 h-6" aria-hidden="true" /> : <Menu className="w-6 h-6" aria-hidden="true" />}Menu
                </button>
              )}
            </span>
          </div>
          <nav aria-label="Site" className="max-sm:w-full flex flex-wrap lg:flex-nowrap lg:shrink-0 items-center gap-2">
            <Link to="/classes" className={otherButton} aria-current={current('/classes')}><span>Classes<span className="max-sm:sr-only"> and events</span></span></Link>
            <Link to="/register" className={registerButton} aria-current={current('/register')}><PencilLine className="w-5 h-5 max-sm:hidden" aria-hidden="true" />Register online</Link>
            {donate && <Link to="/donate" className={otherButton} aria-current={current('/donate')}><HeartHandshake className="w-5 h-5 max-sm:hidden" aria-hidden="true" />{donate.label}</Link>}
          </nav>
        </div>
      </header>
      <div id="site-more" className={`bg-white border-b border-gray-300 print:hidden ${menuOpen || plain ? '' : 'max-sm:hidden'}`}>
        <div className="max-w-6xl mx-auto px-2 sm:px-4 py-1 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-x-4">
          {!plain && menu.length > 0 ? (
            <nav aria-label="About the school" className="flex flex-col sm:flex-row sm:flex-wrap gap-x-1">
              {menu.map(m => (m.to !== undefined
                ? <Link key={m.to} to={m.to} className={menuLink} aria-current={current(m.to)}>{m.label}</Link>
                : (
                  <a key={`${m.href} ${m.label}`} href={m.href} target="_blank" rel="noopener noreferrer" className={`${menuLink} gap-1`}>
                    {m.label}<ExternalLink className="w-4 h-4" aria-hidden="true" /><span className="sr-only">(opens in a new tab)</span>
                  </a>
                )))}
            </nav>
          ) : <span />}
          <div className="flex flex-col sm:flex-row sm:items-center gap-x-1 max-sm:border-t max-sm:border-gray-200">
            <span className={plain ? '' : 'max-sm:hidden'}><DisplaySettingsButton tone="link" signOnly={!plain} /></span>
            {pathname !== '/signin' && <Link to="/admin" className={`${menuLink} gap-2`}><LogIn className="w-5 h-5" aria-hidden="true" /> Staff sign-in</Link>}
          </div>
        </div>
      </div>
      <main id="main" ref={main} tabIndex={-1} className="flex-1 w-full max-w-6xl mx-auto px-4 py-5 sm:py-8 outline-none">
        {!plain && <CalledOff meetings={site.calledOff} />}
        <PageErrorBoundary key={pathname}>
          <Suspense fallback={<PageLoading />}>
            <Outlet />
          </Suspense>
        </PageErrorBoundary>
      </main>
      <footer className="site-header mt-6 text-white px-4 py-8 text-center print:hidden" style={{ paddingBottom: 'calc(1.5rem + var(--sab))' }}>
        <div className="max-w-3xl mx-auto space-y-2">
          {!plain && footer && <p className="whitespace-pre-line text-base">{footer}</p>}
          <p className="text-sm text-white/90">{name !== 'Schola' ? `${name} · ` : ''}Powered by Schola</p>
        </div>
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
