/**
 * Every screen, its address and who may open it. The shell (src/app/) builds
 * the navigation and the route guards from this table; screens never check
 * routing themselves.
 *
 * Addresses (HashRouter):
 *   #/                public: the school's welcome page, or the offerings when it has none
 *   #/classes         public: offerings open for registration (#/offerings is Schola 1's staff address)
 *   #/page/<slug>, #/who-we-are, #/directions, #/recordings, #/awards, #/donate   public: the school's website
 *   #/register        public: online registration
 *   #/leave-list/<code>   public: leaving the mailing list, from the link in the weekly email
 *   #/signin          editors' sign-in ("the editors' URL" is #/admin)
 *   #/setup           first-run setup wizard (admins)
 *   #/admin/...       editors' screens below
 */
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import {
  Armchair, BadgeCheck, BarChart3, BookOpen, CalendarCheck2, CalendarDays, ClipboardList, CloudSnow, Database, FileText,
  FolderOpen, Globe, GraduationCap, HeartHandshake, History, Home, Image, Landmark, Mail, MailCheck, MapPin, Megaphone, Mic, NotebookText, Palette, Receipt, Scale, ScrollText, Settings as SettingsIcon, ShieldCheck, Users,
  Wallet, type LucideIcon,
} from 'lucide-react';
import type { Permission } from '../core/roles';

export type NavGroup = 'Program' | 'Registration' | 'Money' | 'Publicity' | 'Council' | 'Reports' | 'Administration';

export interface AdminRoute {
  /** Path under /admin, e.g. 'offerings'. */
  path: string;
  label: string;
  icon: LucideIcon;
  group: NavGroup;
  /** Needed to see the screen at all; with several, any one of them is enough. */
  permission: Permission | readonly Permission[];
  component: LazyExoticComponent<ComponentType>;
  /** Not listed in the navigation (reached from another screen). */
  hidden?: boolean;
}

const page = (load: () => Promise<{ default: ComponentType }>) => lazy(load);

export const PUBLIC_PAGES = {
  catalog: page(() => import('../pages/public/PublicCatalog')),
  home: page(() => import('../pages/public/SitePages').then(m => ({ default: m.Home }))),
  onePage: page(() => import('../pages/public/SitePages').then(m => ({ default: m.OnePage }))),
  whoWeAre: page(() => import('../pages/public/SitePages').then(m => ({ default: m.WhoWeAre }))),
  directions: page(() => import('../pages/public/SitePages').then(m => ({ default: m.Directions }))),
  recordings: page(() => import('../pages/public/SitePages').then(m => ({ default: m.Recordings }))),
  awards: page(() => import('../pages/public/SitePages').then(m => ({ default: m.AwardsPage }))),
  donate: page(() => import('../pages/public/SitePages').then(m => ({ default: m.Donate }))),
  register: page(() => import('../pages/public/PublicRegister')),
  leaveList: page(() => import('../pages/public/LeaveList')),
  signIn: page(() => import('../pages/auth/SignIn')),
  resetPassword: page(() => import('../pages/auth/ResetPassword')),
  setup: page(() => import('../pages/setup/SetupWizard')),
};

export const ADMIN_ROUTES: AdminRoute[] = [
  { path: 'dashboard', label: 'Dashboard', icon: Home, group: 'Program', permission: 'offerings.view', component: page(() => import('../pages/admin/Dashboard')) },
  { path: 'offerings', label: 'Offerings', icon: BookOpen, group: 'Program', permission: 'offerings.view', component: page(() => import('../pages/admin/Offerings')) },
  { path: 'schedule', label: 'Schedule', icon: CalendarDays, group: 'Program', permission: 'offerings.view', component: page(() => import('../pages/admin/Schedule')) },
  { path: 'bookings', label: 'Booking grid', icon: CalendarCheck2, group: 'Program', permission: 'bookings.view', component: page(() => import('../pages/admin/Bookings')) },
  { path: 'presenters', label: 'Presenters', icon: Mic, group: 'Program', permission: 'presenters.edit', component: page(() => import('../pages/admin/Presenters')) },
  { path: 'hosts-venues', label: 'Hosts & venues', icon: MapPin, group: 'Program', permission: 'hosts.edit', component: page(() => import('../pages/admin/HostsVenues')) },
  { path: 'rooms', label: 'Room setups', icon: Armchair, group: 'Program', permission: 'rooms.edit', component: page(() => import('../pages/admin/RoomSetups')) },
  { path: 'call-off', label: 'Snow & emergencies', icon: CloudSnow, group: 'Program', permission: 'offerings.callOff', component: page(() => import('../pages/admin/CallOff')) },
  { path: 'terms', label: 'Terms & numbering', icon: CalendarDays, group: 'Program', permission: 'terms.edit', component: page(() => import('../pages/admin/Terms')) },
  { path: 'rosters', label: 'Rosters & attendance', icon: ClipboardList, group: 'Program', permission: 'rosters.view', component: page(() => import('../pages/admin/Rosters')) },
  { path: 'people', label: 'People', icon: Users, group: 'Registration', permission: 'people.view', component: page(() => import('../pages/admin/People')) },
  { path: 'registrations', label: 'Registrations', icon: ScrollText, group: 'Registration', permission: 'registrations.view', component: page(() => import('../pages/admin/Registrations')) },
  { path: 'paper-entry', label: 'Enter paper form', icon: FileText, group: 'Registration', permission: 'registrations.enter', component: page(() => import('../pages/admin/PaperEntry')) },
  { path: 'confirmations', label: 'Confirmations', icon: MailCheck, group: 'Registration', permission: ['registrations.edit', 'registrations.enter'], component: page(() => import('../pages/admin/Confirmations')) },
  { path: 'paper-form', label: 'Printable form', icon: FileText, group: 'Registration', permission: 'registrations.view', component: page(() => import('../pages/admin/PaperForm')) },
  { path: 'payments', label: 'Payments', icon: Wallet, group: 'Money', permission: 'payments.view', component: page(() => import('../pages/admin/Payments')) },
  { path: 'batches', label: 'Deposit batches', icon: Landmark, group: 'Money', permission: 'batches.manage', component: page(() => import('../pages/admin/Batches')) },
  { path: 'expenses', label: 'Expenses', icon: Receipt, group: 'Money', permission: 'expenses.view', component: page(() => import('../pages/admin/Expenses')) },
  { path: 'finance', label: 'Treasurer’s report', icon: Scale, group: 'Money', permission: ['reports.finance', 'finance.setup'], component: page(() => import('../pages/admin/TreasurersReport')) },
  { path: 'thanks', label: 'Thank donors', icon: HeartHandshake, group: 'Money', permission: 'donors.thank', component: page(() => import('../pages/admin/ThankDonors')) },
  { path: 'catalog', label: 'Catalog', icon: NotebookText, group: 'Publicity', permission: ['catalog.edit', 'catalog.cover.edit', 'offerings.edit'], component: page(() => import('../pages/admin/Catalog')) },
  { path: 'cover', label: 'Catalog cover', icon: Palette, group: 'Publicity', permission: 'catalog.cover.edit', component: page(() => import('../pages/admin/Cover')) },
  { path: 'website', label: 'Website', icon: Globe, group: 'Publicity', permission: 'site.edit', component: page(() => import('../pages/admin/Website')) },
  { path: 'announcements', label: 'Mealtime announcements', icon: Megaphone, group: 'Publicity', permission: 'publicity.edit', component: page(() => import('../pages/admin/Announcements')) },
  { path: 'posters', label: 'Posters', icon: Image, group: 'Publicity', permission: ['publicity.edit', 'posters.approve'], component: page(() => import('../pages/admin/Posters')) },
  { path: 'reminders', label: 'Emails', icon: Mail, group: 'Publicity', permission: 'communications.send', component: page(() => import('../pages/admin/Reminders')) },
  { path: 'records', label: 'Council records', icon: FolderOpen, group: 'Council', permission: 'records.view', component: page(() => import('../pages/admin/Records')) },
  { path: 'awards', label: 'Awards', icon: GraduationCap, group: 'Council', permission: 'awards.view', component: page(() => import('../pages/admin/Awards')) },
  { path: 'access', label: 'Approve access', icon: BadgeCheck, group: 'Council', permission: 'users.approve', component: page(() => import('../pages/admin/AccessApprovals')) },
  { path: 'reports', label: 'Reports', icon: BarChart3, group: 'Reports', permission: 'reports.view', component: page(() => import('../pages/admin/Reports')) },
  { path: 'users', label: 'Users & roles', icon: ShieldCheck, group: 'Administration', permission: 'users.manage', component: page(() => import('../pages/admin/Users')) },
  { path: 'settings', label: 'Settings', icon: SettingsIcon, group: 'Administration', permission: 'settings.manage', component: page(() => import('../pages/admin/Settings')) },
  { path: 'data', label: 'Data & storage', icon: Database, group: 'Administration', permission: 'data.export', component: page(() => import('../pages/admin/DataStorage')) },
  { path: 'audit', label: 'Audit trail', icon: History, group: 'Administration', permission: 'audit.view', component: page(() => import('../pages/admin/AuditLog')) },
];
