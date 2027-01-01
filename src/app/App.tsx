/**
 * Schola 2 shell: every address, its layout and its guard.
 *
 *   #/                  welcome page or offerings  #/classes    offerings
 *   #/register          online registration        #/page/<slug>, #/who-we-are, #/directions, #/recordings, #/awards, #/donate
 *   #/leave-list/<code>  leaving the mailing list
 *   #/signin?next=…     editors' sign-in          #/reset-password
 *   #/setup             first-run setup wizard
 *   #/admin             → #/admin/dashboard (or the person's first permitted screen)
 *   #/admin/<path>      screens from ADMIN_ROUTES, each behind its permission
 *
 * The router itself (HashRouter) and the providers are added in src/main.tsx,
 * so tests can render <App /> inside a MemoryRouter.
 */
import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AdminLayout } from './AdminLayout';
import { StorageBanner } from './Banners';
import { AdminHome, LazyPage, RequirePermission, RequireSignIn, SetupGuard } from './guards';
import { focusMain } from './pageChrome';
import { PublicLayout } from './PublicLayout';
import { ADMIN_ROUTES, PUBLIC_PAGES } from './routes';
import { usePublicSchool } from './schoolStatus';
import { NotFound, NotSetUp, PageLoading } from './ShellPages';
import { LEAVE_PATH } from '../core/mail/links';
import { Notice } from '../ui';

/** Addresses from Schola 1.x (bookmarks, app shortcuts) and where they live now. */
const V1_ADDRESSES: Record<string, string> = {
  dashboard: '/admin/dashboard',
  students: '/admin/people',
  schedule: '/admin/schedule',
  transactions: '/admin/payments',
  rosters: '/admin/rosters',
  offerings: '/admin/offerings',
  posters: '/admin/posters',
  reminders: '/admin/reminders',
  reports: '/admin/reports',
  batches: '/admin/batches',
  'paper-form': '/admin/paper-form',
  data: '/admin/data',
  settings: '/admin/settings',
};

/** Public pages that only make sense once the school is set up. */
function WhenSetUp({ children }: { children: ReactNode }) {
  const school = usePublicSchool();
  if (school.state === 'loading') return <PageLoading />;
  if (school.state === 'not-set-up') return <NotSetUp />;
  if (school.state === 'error') {
    return (
      <Notice
        tone="danger"
        title="The school's information could not be loaded right now"
        action={<button type="button" className="btn-primary" onClick={school.retry}>Try again</button>}
      >
        {school.message} Check this device's internet connection, then try again.
      </Notice>
    );
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <div className="flex flex-col min-h-full">
      <button type="button" className="skip-link" onClick={focusMain}>Skip to main content</button>
      <StorageBanner />
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<WhenSetUp><LazyPage component={PUBLIC_PAGES.home} /></WhenSetUp>} />
          <Route path="classes" element={<WhenSetUp><LazyPage component={PUBLIC_PAGES.catalog} /></WhenSetUp>} />
          <Route path="page/:slug" element={<WhenSetUp><LazyPage component={PUBLIC_PAGES.onePage} /></WhenSetUp>} />
          <Route path="who-we-are" element={<WhenSetUp><LazyPage component={PUBLIC_PAGES.whoWeAre} /></WhenSetUp>} />
          <Route path="directions" element={<WhenSetUp><LazyPage component={PUBLIC_PAGES.directions} /></WhenSetUp>} />
          <Route path="recordings" element={<WhenSetUp><LazyPage component={PUBLIC_PAGES.recordings} /></WhenSetUp>} />
          <Route path="awards" element={<WhenSetUp><LazyPage component={PUBLIC_PAGES.awards} /></WhenSetUp>} />
          <Route path="donate" element={<WhenSetUp><LazyPage component={PUBLIC_PAGES.donate} /></WhenSetUp>} />
          <Route path="register" element={<WhenSetUp><LazyPage component={PUBLIC_PAGES.register} /></WhenSetUp>} />
          <Route path={`${LEAVE_PATH}/:code`} element={<WhenSetUp><LazyPage component={PUBLIC_PAGES.leaveList} /></WhenSetUp>} />
          <Route path="signin" element={<LazyPage component={PUBLIC_PAGES.signIn} />} />
          <Route path="reset-password" element={<LazyPage component={PUBLIC_PAGES.resetPassword} />} />
          <Route path="setup" element={<SetupGuard><LazyPage component={PUBLIC_PAGES.setup} /></SetupGuard>} />
          {Object.entries(V1_ADDRESSES).map(([from, to]) => (
            <Route key={from} path={from} element={<Navigate to={to} replace />} />
          ))}
          <Route path="*" element={<NotFound />} />
        </Route>
        <Route path="admin" element={<RequireSignIn><AdminLayout /></RequireSignIn>}>
          <Route index element={<AdminHome />} />
          {ADMIN_ROUTES.map(r => (
            <Route key={r.path} path={r.path} element={<RequirePermission route={r} />} />
          ))}
          <Route path="*" element={<NotFound admin />} />
        </Route>
      </Routes>
    </div>
  );
}
