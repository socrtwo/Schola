import { useEffect } from 'react';
import { Link, NavLink } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  ClipboardList,
  CreditCard,
  DatabaseBackup,
  FileText,
  FolderOpen,
  GraduationCap,
  Landmark,
  LayoutDashboard,
  Mail,
  Printer,
  Send,
  Settings as SettingsIcon,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { APP_VERSION } from '../store/db';
import { useDb } from '../store/hooks';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

interface LinkDef { to: string; icon: typeof Users; label: string }

const groups: { heading: string; links: LinkDef[] }[] = [
  {
    heading: 'Everyday',
    links: [
      { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
      { to: '/students', icon: Users, label: 'Students' },
      { to: '/rosters', icon: ClipboardList, label: 'Rosters & Attendance' },
      { to: '/transactions', icon: CreditCard, label: 'Payments Ledger' },
      { to: '/batches', icon: Landmark, label: 'Deposits' },
    ],
  },
  {
    heading: 'Classes & Outreach',
    links: [
      { to: '/offerings', icon: FolderOpen, label: 'Offerings' },
      { to: '/schedule', icon: CalendarDays, label: 'Class Schedule' },
      { to: '/posters', icon: Printer, label: 'Posters' },
      { to: '/reminders', icon: Send, label: 'Reminders' },
    ],
  },
  {
    heading: 'Reports & Forms',
    links: [
      { to: '/reports', icon: BarChart3, label: 'Reports' },
      { to: '/paper-form', icon: FileText, label: 'Blank Paper Form' },
    ],
  },
  {
    heading: 'This Device',
    links: [
      { to: '/data', icon: DatabaseBackup, label: 'Data & Backup' },
      { to: '/settings', icon: SettingsIcon, label: 'Settings' },
    ],
  },
];

const DAY = 24 * 60 * 60 * 1000;

/** Plain-words backup status for the menu footer. `overdue` asks for attention. */
export function backupStatus(meta: { dataset: 'demo' | 'own'; lastBackupAt?: number; lastChangeAt?: number }, now = Date.now()): { text: string; overdue: boolean } {
  const { lastBackupAt, lastChangeAt } = meta;
  const changedSince = (lastChangeAt ?? 0) > (lastBackupAt ?? 0);
  if (!lastBackupAt) {
    return { text: 'No backup made yet', overdue: meta.dataset === 'own' && changedSince };
  }
  const days = Math.floor((now - lastBackupAt) / DAY);
  const when = days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
  return { text: `Last backup: ${when}`, overdue: meta.dataset === 'own' && changedSince && days >= 7 };
}

export default function Navigation({ isOpen, onClose }: Props) {
  const db = useDb();
  const backup = backupStatus(db.meta);
  const org = db.settings.orgName || db.settings.orgTagline || 'Continuing Education';

  // The slide-out menu on small screens closes with Escape.
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  return (
    <>
      {isOpen && (
        <div className="fixed inset-0 bg-black/50 z-20 md:hidden print:hidden" onClick={onClose} aria-hidden="true" />
      )}

      <aside
        id="site-menu"
        className={`
          fixed inset-y-0 left-0 z-30 w-72 max-w-[85vw] bg-schola-navy flex flex-col
          transform transition-transform duration-200 ease-in-out
          md:relative md:translate-x-0 md:visible md:w-64 print:hidden
          ${isOpen ? 'translate-x-0 visible' : '-translate-x-full invisible'}
        `}
        style={{ paddingTop: 'var(--sat)' }}
      >
        <div className="flex items-center justify-between px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 bg-blue-600 rounded-lg flex items-center justify-center shrink-0" aria-hidden="true">
              <GraduationCap className="w-6 h-6 text-white" />
            </div>
            <div className="min-w-0">
              <div className="text-white font-bold text-lg leading-tight">Schola</div>
              <div className="text-blue-100 text-sm leading-snug break-words">{org}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="md:hidden text-white min-h-[44px] min-w-[44px] flex items-center justify-center rounded hover:bg-white/10
                       focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            aria-label="Close menu"
          >
            <X className="w-6 h-6" aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="Main menu" className="flex-1 px-3 pb-4 space-y-3 overflow-y-auto">
          {groups.map((group, i) => (
            <div key={group.heading} role="group" aria-labelledby={`nav-group-${i}`} className="space-y-1">
              <div id={`nav-group-${i}`} className="text-blue-100 text-xs font-semibold uppercase tracking-wider px-4 pt-2 pb-1">
                {group.heading}
              </div>
              {group.links.map(({ to, icon: Icon, label }) => (
                <NavLink
                  key={to}
                  to={to}
                  onClick={onClose}
                  className={({ isActive }) => `nav-item ${isActive ? 'nav-item-active' : 'nav-item-inactive'}`}
                >
                  <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                  {label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="px-3 pb-3 space-y-2">
          <Link
            to="/register"
            target="_blank"
            rel="noopener noreferrer"
            onClick={onClose}
            className="flex items-center justify-center gap-2 w-full min-h-[48px] px-3 py-2 rounded-lg text-center
                       bg-amber-400 hover:bg-amber-300 text-schola-navy font-semibold text-sm transition-colors
                       focus:outline-none focus-visible:ring-4 focus-visible:ring-white/70"
          >
            <UserPlus className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>Open public registration <span className="sr-only">(opens in a new window)</span></span>
          </Link>
          <Link
            to="/register?mode=paper"
            onClick={onClose}
            className="flex items-center justify-center gap-2 w-full min-h-[44px] px-3 py-2 rounded-lg text-center
                       bg-white/10 hover:bg-white/20 text-white font-medium text-sm transition-colors
                       focus:outline-none focus-visible:ring-4 focus-visible:ring-white/70"
          >
            <Mail className="w-5 h-5 shrink-0" aria-hidden="true" />
            Enter a paper registration
          </Link>
        </div>

        <div className="px-5 py-3 border-t border-white/20 space-y-1" style={{ paddingBottom: 'calc(0.75rem + var(--sab))' }}>
          <Link to="/data" onClick={onClose}
            className={`flex items-center gap-2 text-sm underline rounded focus:outline-none focus-visible:ring-4 focus-visible:ring-white/70
                        ${backup.overdue ? 'text-amber-200 font-semibold' : 'text-blue-100'}`}>
            {backup.overdue && <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />}
            <span>{backup.text}{backup.overdue ? ' — back up now' : ''}</span>
          </Link>
          <p className="text-blue-100 text-xs">Schola v{APP_VERSION} · © 2026 Paul D Pruitt</p>
        </div>
      </aside>
    </>
  );
}
