/**
 * An administrator can limit a catalog editor to some parts of the catalog:
 * the offerings of some kinds, and some sections. The database checks the
 * same rules (schola_catalog_limits and the guards in supabase/migrations).
 */
import type { AppUser, Offering } from '../model';
import { ROLE_INFO, type Permission, type Role } from '../roles';
import type { CatalogLimits } from './types';

/**
 * The limits that apply to this account for a permission; null = none. They
 * count only while the catalog editor's role is the one that gives the
 * permission: a program chair who also edits the catalog is not limited.
 */
export function limitsFor(user: Pick<AppUser, 'roles' | 'catalogLimits'> | null, permission: Permission = 'catalog.edit'): CatalogLimits | null {
  if (!user?.catalogLimits) return null;
  const elsewhere = user.roles.some((r: Role) => r !== 'catalog-editor' && !ROLE_INFO[r]?.scope && ROLE_INFO[r]?.permissions.includes(permission));
  return elsewhere ? null : user.catalogLimits;
}

export const withinKinds = (limits: CatalogLimits | null, offering: Pick<Offering, 'kind'>): boolean => !limits || limits.kinds.includes(offering.kind);
export const withinSections = (limits: CatalogLimits | null, section: { key: string }): boolean => !limits || limits.sections.includes(section.key);

/** An editor with limits corrects what is said about the presenters of the offerings they have. */
export function withinPresenters(limits: CatalogLimits | null, presenterId: string, offerings: readonly Pick<Offering, 'kind' | 'presenterIds'>[]): boolean {
  return !limits || offerings.some(o => o.presenterIds.includes(presenterId) && limits.kinds.includes(o.kind));
}
