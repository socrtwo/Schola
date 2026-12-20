/**
 * Every screen, its address and who may open it. The shell (src/app/) builds
 * the navigation and the route guards from this table; screens never check
 * routing themselves.
 *
 * Addresses (HashRouter):
 *   #/                public: offerings open for registration
 *   #/register        public: online registration
 *   #/signin          editors' sign-in ("the editors' URL" is #/admin)
 *   #/setup           first-run setup wizard (admins)
 *   #/admin/...       editors' screens below
 */
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import {
  BarChart3, BookOpen, CalendarDays, ClipboardList, Database, FileText, History, Home, Image,
  Landmark, Mail, MapPin, Mic, Receipt, ScrollText, Settings as SettingsIcon, ShieldCheck, Users,
  Wallet, type LucideIcon,
} from 'lucide-react';
import type { Permission } from '../core/roles';

export type NavGroup = 'Program' | 'Registration' | 'Money' | 'Publicity' | 'Reports' | 'Administration';

export interface AdminRoute {
  /** Path under /admin, e.g. 'offerings'. */
  path: string;
  label: string;
  icon: LucideIcon;
  group: NavGroup;
  /** Needed to see the screen at all. */
  permission: Permission;
  component: LazyExoticComponent<ComponentType>;
  /** Not listed in the navigation (reached from another screen). */
  hidden?: boolean;
}

const page = (load: () => Promise<{ default: ComponentType }>) => lazy(load);

export const PUBLIC_PAGES = {
  catalog: page(() => import('../pages/public/PublicCatalog')),
  register: page(() => import('../pages/public/PublicRegister')),
  signIn: page(() => import('../pages/auth/SignIn')),
  resetPassword: page(() => import('../pages/auth/ResetPassword')),
  setup: page(() => import('../pages/setup/SetupWizard')),
};

export const ADMIN_ROUTES: AdminRoute[] = [
  { path: 'dashboard', label: 'Dashboard', icon: Home, group: 'Program', permission: 'offerings.view', component: page(() => import('../pages/admin/Dashboard')) },
  { path: 'offerings', label: 'Offerings', icon: BookOpen, group: 'Program', permission: 'offerings.view', component: page(() => import('../pages/admin/Offerings')) },
  { path: 'schedule', label: 'Schedule', icon: CalendarDays, group: 'Program', permission: 'offerings.view', component: page(() => import('../pages/admin/Schedule')) },
  { path: 'presenters', label: 'Presenters', icon: Mic, group: 'Program', permission: 'presenters.edit', component: page(() => import('../pages/admin/Presenters')) },
  { path: 'hosts-venues', label: 'Hosts & venues', icon: MapPin, group: 'Program', permission: 'hosts.edit', component: page(() => import('../pages/admin/HostsVenues')) },
  { path: 'terms', label: 'Terms & numbering', icon: CalendarDays, group: 'Program', permission: 'terms.edit', component: page(() => import('../pages/admin/Terms')) },
  { path: 'rosters', label: 'Rosters & attendance', icon: ClipboardList, group: 'Program', permission: 'rosters.view', component: page(() => import('../pages/admin/Rosters')) },
  { path: 'people', label: 'People', icon: Users, group: 'Registration', permission: 'people.view', component: page(() => import('../pages/admin/People')) },
  { path: 'registrations', label: 'Registrations', icon: ScrollText, group: 'Registration', permission: 'registrations.view', component: page(() => import('../pages/admin/Registrations')) },
  { path: 'paper-entry', label: 'Enter paper form', icon: FileText, group: 'Registration', permission: 'registrations.enter', component: page(() => import('../pages/admin/PaperEntry')) },
  { path: 'paper-form', label: 'Printable form', icon: FileText, group: 'Registration', permission: 'registrations.view', component: page(() => import('../pages/admin/PaperForm')) },
  { path: 'payments', label: 'Payments', icon: Wallet, group: 'Money', permission: 'payments.view', component: page(() => import('../pages/admin/Payments')) },
  { path: 'batches', label: 'Deposit batches', icon: Landmark, group: 'Money', permission: 'batches.manage', component: page(() => import('../pages/admin/Batches')) },
  { path: 'expenses', label: 'Expenses', icon: Receipt, group: 'Money', permission: 'expenses.view', component: page(() => import('../pages/admin/Expenses')) },
  { path: 'posters', label: 'Posters', icon: Image, group: 'Publicity', permission: 'publicity.edit', component: page(() => import('../pages/admin/Posters')) },
  { path: 'reminders', label: 'Weekly email', icon: Mail, group: 'Publicity', permission: 'communications.send', component: page(() => import('../pages/admin/Reminders')) },
  { path: 'reports', label: 'Reports', icon: BarChart3, group: 'Reports', permission: 'reports.view', component: page(() => import('../pages/admin/Reports')) },
  { path: 'users', label: 'Users & roles', icon: ShieldCheck, group: 'Administration', permission: 'users.manage', component: page(() => import('../pages/admin/Users')) },
  { path: 'settings', label: 'Settings', icon: SettingsIcon, group: 'Administration', permission: 'settings.manage', component: page(() => import('../pages/admin/Settings')) },
  { path: 'data', label: 'Data & storage', icon: Database, group: 'Administration', permission: 'data.export', component: page(() => import('../pages/admin/DataStorage')) },
  { path: 'audit', label: 'Audit trail', icon: History, group: 'Administration', permission: 'audit.view', component: page(() => import('../pages/admin/AuditLog')) },
];
