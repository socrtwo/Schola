/**
 * Extra abilities of the per-device sign-in lock (src/storage/localAuth.ts),
 * which the shared AuthProvider contract does not cover: setting a password
 * for an existing account, and removing the lock when nobody can sign in.
 * Screens reach them through localLockOf(auth) so they never import a
 * storage module.
 */
import type { AuthProvider } from '../core/auth';
import type { ID } from '../core/model';

export interface LocalLock {
  /** True when at least one password is set on this device. */
  readonly lockSet: boolean;
  /** Whether this account has a password on this device. */
  hasPassword(userId: ID): boolean;
  setPassword(userId: ID, newPassword: string): Promise<void>;
  /** What must be typed to remove the lock (the school's name). */
  recoveryPhrase(): Promise<string>;
  /** Forgets this device's passwords; school records are untouched. */
  removeLock(typed: string): Promise<void>;
}

/** The lock's extra abilities, or null when the auth provider is not the local lock. */
export function localLockOf(auth: AuthProvider): (AuthProvider & LocalLock) | null {
  const a = auth as Partial<LocalLock> & AuthProvider;
  return !auth.enforced && typeof a.removeLock === 'function' && typeof a.setPassword === 'function'
    && typeof a.hasPassword === 'function' && typeof a.recoveryPhrase === 'function' && 'lockSet' in a
    ? (a as AuthProvider & LocalLock)
    : null;
}

/** True when a sign-in lock (not real security) guards the editors' screens. */
export function isLockOnly(auth: AuthProvider): boolean {
  return !auth.enforced && auth.methods.includes('password');
}

/** True when nobody needs to sign in (no lock, no server accounts). */
export function isOpenAccess(auth: AuthProvider): boolean {
  return !auth.enforced && auth.methods.includes('none');
}
