/** The council's approval of who may use the system, and with which roles. */
import type { AppUser } from './model';

export type ApprovalState = 'approved' | 'changed' | 'none';

/** 'changed' = the roles are no longer the ones that were approved. */
export function approvalState(u: Pick<AppUser, 'roles' | 'accessApproval'>): ApprovalState {
  if (!u.accessApproval) return 'none';
  const key = (roles: readonly string[]) => [...roles].sort().join();
  return key(u.roles) === key(u.accessApproval.roles) ? 'approved' : 'changed';
}
