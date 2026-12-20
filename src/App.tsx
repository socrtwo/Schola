import { useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Menu } from 'lucide-react';
import CheckBatches from './components/CheckBatches';
import ClassRosters from './components/ClassRosters';
import CourseSchedule from './components/CourseSchedule';
import Dashboard from './components/Dashboard';
import DataBackup from './components/DataBackup';
import Navigation from './components/Navigation';
import OfferingsManager from './components/OfferingsManager';
import PaperForm from './components/PaperForm';
import Posters from './components/Posters';
import Registration from './components/Registration';
import Reminders from './components/Reminders';
import Reports from './components/Reports';
import SettingsPage from './components/Settings';
import StudentDirectory from './components/StudentDirectory';
import Transactions from './components/Transactions';
import { DemoBanner, FileSaveFailureNotice, LoadIssuesBanner, MigrationNotice, StorageFailureBanner } from './components/shell/Banners';
import { DataTooNew, FirstRun, RegistrationNotSetUp, StorageUnavailable } from './components/shell/FirstRun';
import { useDb, useStoreStatus } from './store/hooks';
import { ToastProvider } from './ui';

/** Page names, used for the browser tab title and announced to screen readers on navigation. */
export const PAGE_TITLES: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/students': 'Students',
  '/schedule': 'Class schedule',
  '/rosters': 'Rosters and attendance',
  '/transactions': 'Payments ledger',
  '/batches': 'Deposits',
  '/offerings': 'Offerings',
  '/posters': 'Posters',
  '/reminders': 'Reminders',
  '/reports': 'Reports',
  '/paper-form': 'Paper registration form',
  '/data': 'Data and backup',
  '/settings': 'Settings',
  '/register': 'Registration',
};

export default function App() {
  return (
    <ToastProvider>
      <Shell />
    </ToastProvider>
  );
}

function Shell() {
  const status = useStoreStatus();
  const db = useDb();
  const { pathname } = useLocation();
  const title = PAGE_TITLES[pathname];

  // Text size is a per-device preference stored with the settings.
  const scale = status === 'ready' ? db.settings.textScale : 'normal';
  useEffect(() => {
    if (scale === 'normal') delete document.documentElement.dataset.textScale;
    else document.documentElement.dataset.textScale = scale;
  }, [scale]);

  useEffect(() => {
    document.title = title ? `${title} – Schola` : 'Schola';
  }, [title]);

  if (status === 'unavailable') return <StorageUnavailable />;
  if (status === 'too-new') return <DataTooNew />;
  if (status === 'uninitialized') {
    return pathname === '/register' ? <RegistrationNotSetUp /> : <FirstRun />;
  }

  return (
    <div className="flex flex-col h-full print:block print:h-auto">
      <StorageFailureBanner />
      <FileSaveFailureNotice />
      <div className="flex-1 min-h-0 print:min-h-fit">
        <Routes>
          {/* Public, senior-facing registration: no staff navigation around it. */}
          <Route path="/register" element={<Registration />} />
          <Route path="/*" element={<AdminLayout title={title} />} />
        </Routes>
      </div>
    </div>
  );
}

function AdminLayout({ title }: { title?: string }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const firstRender = useRef(true);

  // After moving to another page, start at its top and put keyboard focus in
  // the page content, so people using a keyboard or screen reader do not have
  // to pass through the menu again.
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    const main = mainRef.current;
    if (!main) return;
    main.scrollTop = 0;
    main.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <div className="flex h-full bg-gray-50 print:block print:h-auto print:bg-white">
      <button type="button" className="skip-link" onClick={() => mainRef.current?.focus()}>
        Skip to main content
      </button>
      <Navigation isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="flex flex-col flex-1 min-w-0 overflow-hidden print:block print:overflow-visible">
        <header className="md:hidden flex items-center justify-between bg-schola-navy px-2 py-2 pt-[calc(0.5rem+var(--sat))] print:hidden">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="text-white min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md hover:bg-white/10
                       focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            aria-label="Open menu"
            aria-expanded={sidebarOpen}
            aria-controls="site-menu"
          >
            <Menu className="w-6 h-6" aria-hidden="true" />
          </button>
          <span className="text-white font-semibold text-lg">Schola</span>
          <div className="w-11" aria-hidden="true" />
        </header>

        <LoadIssuesBanner />
        <DemoBanner />
        <MigrationNotice />

        <p className="sr-only" aria-live="polite" aria-atomic="true">{title ? `${title} page` : ''}</p>

        <main id="main" ref={mainRef} tabIndex={-1}
          className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8 outline-none print:overflow-visible print:p-0">
          <Routes>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/students" element={<StudentDirectory />} />
            <Route path="/schedule" element={<CourseSchedule />} />
            <Route path="/transactions" element={<Transactions />} />
            <Route path="/rosters" element={<ClassRosters />} />
            <Route path="/offerings" element={<OfferingsManager />} />
            <Route path="/posters" element={<Posters />} />
            <Route path="/reminders" element={<Reminders />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/batches" element={<CheckBatches />} />
            <Route path="/paper-form" element={<PaperForm />} />
            <Route path="/data" element={<DataBackup />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}
