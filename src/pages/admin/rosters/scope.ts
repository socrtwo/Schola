import type { SignedInUser } from '../../../core/auth';
import type { ID, Offering } from '../../../core/model';
import { ROLE_INFO, type Permission } from '../../../core/roles';

/**
 * Which offerings the signed-in user may see for a permission:
 *  - 'all'  : at least one of their roles grants it without a limit;
 *  - 'own'  : only roles limited to their own offerings grant it (presenters):
 *             offerings whose presenterIds include user.presenterId;
 *  - 'none' : no role grants it.
 */
export type OfferingScope = 'all' | 'own' | 'none';

export function offeringScope(user: SignedInUser | null, permission: Permission): OfferingScope {
  if (!user) return 'none';
  let own = false;
  for (const role of user.roles) {
    const info = ROLE_INFO[role];
    if (!info?.permissions.includes(permission)) continue;
    if (!info.scope) return 'all';
    own = true;
  }
  return own ? 'own' : 'none';
}

export function inScope(o: Pick<Offering, 'presenterIds'>, scope: OfferingScope, presenterId: ID | null | undefined): boolean {
  if (scope === 'all') return true;
  if (scope === 'own') return !!presenterId && o.presenterIds.includes(presenterId);
  return false;
}
