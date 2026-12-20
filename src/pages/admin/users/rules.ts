/**
 * The Users screen's own checks, mirroring what the sign-in provider refuses,
 * so buttons can be disabled with a reason before anyone tries.
 */
import type { AppUser, ID } from '../../../core/model';
import { ROLE_INFO, type Role } from '../../../core/roles';

export interface PasswordCheck {
  lockSet: boolean;
  hasPassword(userId: ID): boolean;
}

/** Active administrators; with a local lock on, only those who can sign in on this device count. */
export function activeAdmins(users: readonly AppUser[], lock: PasswordCheck | null): AppUser[] {
  return users.filter(u => u.active && u.roles.includes('admin') && (!lock || !lock.lockSet || lock.hasPassword(u.id)));
}

/** True when this person is the only active administrator left. */
export function isLastActiveAdmin(target: AppUser, users: readonly AppUser[], lock: PasswordCheck | null): boolean {
  const admins = activeAdmins(users, lock);
  return admins.length === 1 && admins[0].id === target.id;
}

/** Why this person cannot be deactivated by me, or null. */
export function cannotDeactivate(target: AppUser, users: readonly AppUser[], meId: ID | null, lock: PasswordCheck | null): string | null {
  if (meId && target.id === meId) return 'You cannot deactivate yourself.';
  if (isLastActiveAdmin(target, users, lock)) return 'They are the only active administrator.';
  return null;
}

export function roleLabels(roles: readonly Role[]): string {
  return roles.map(r => ROLE_INFO[r]?.label ?? r).join(', ') || 'No roles';
}
