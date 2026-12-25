/**
 * Which editors' screens a person may open, built from ADMIN_ROUTES and the
 * permission table. The navigation lists only these; the route guard
 * refuses the rest.
 */
import { can, type Role } from '../core/roles';
import { ADMIN_ROUTES, type AdminRoute, type NavGroup } from './routes';

export const NAV_GROUPS: readonly NavGroup[] = ['Program', 'Registration', 'Money', 'Publicity', 'Council', 'Reports', 'Administration'];

export interface NavSection {
  group: NavGroup;
  routes: AdminRoute[];
}

export function canOpen(roles: readonly Role[], route: Pick<AdminRoute, 'permission'>): boolean {
  const any = typeof route.permission === 'string' ? [route.permission] : route.permission;
  return any.some(p => can(roles, p));
}

/** Menu sections for these roles: only permitted, listed screens; empty groups left out. */
export function navSectionsFor(roles: readonly Role[], routes: readonly AdminRoute[] = ADMIN_ROUTES): NavSection[] {
  return NAV_GROUPS
    .map(group => ({ group, routes: routes.filter(r => r.group === group && !r.hidden && canOpen(roles, r)) }))
    .filter(s => s.routes.length > 0);
}

/** Where #/admin should take this person: the dashboard if allowed, else their first screen. */
export function homePathFor(roles: readonly Role[], routes: readonly AdminRoute[] = ADMIN_ROUTES): string | null {
  const dash = routes.find(r => r.path === 'dashboard');
  if (dash && canOpen(roles, dash)) return dash.path;
  return navSectionsFor(roles, routes)[0]?.routes[0]?.path ?? null;
}

export function findAdminRoute(path: string, routes: readonly AdminRoute[] = ADMIN_ROUTES): AdminRoute | undefined {
  return routes.find(r => r.path === path);
}
