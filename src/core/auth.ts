/**
 * Sign-in contract for the editors' screens. Each storage mode supplies an
 * AuthProvider:
 *  - Supabase: email + password accounts kept by Supabase Auth; the database
 *    enforces roles (enforced = true).
 *  - MySQL / PostgreSQL (desktop): accounts checked by the database server.
 *  - Google Sheets: Google sign-in; access follows the sheet's sharing.
 *  - This browser / Schola file: an optional local password lock. It keeps
 *    casual users out of the editors' screens but is NOT security: anyone
 *    with the device or the file can read the data (enforced = false).
 */
import type { AppUser, ID } from './model';
import type { Role } from './roles';

export type AuthMethod = 'password' | 'google' | 'none';

export interface SignedInUser {
  userId: ID;
  email: string;
  displayName: string;
  roles: Role[];
  presenterId: ID | null;
}

export interface NewUserInput {
  email: string;
  displayName: string;
  roles: Role[];
  presenterId?: ID | null;
  /** If omitted, the provider sends an invitation / password-setup email where it can. */
  initialPassword?: string;
}

export interface AuthProvider {
  /** True when a server enforces permissions; false = convenience lock only. */
  readonly enforced: boolean;
  readonly methods: readonly AuthMethod[];
  /** Plain-language note shown on the sign-in screen, e.g. why the lock is not security. */
  readonly notice?: string;
  current(): SignedInUser | null;
  onChange(listener: (user: SignedInUser | null) => void): () => void;
  signIn(email: string, password: string): Promise<SignedInUser>;
  signInWithGoogle?(): Promise<SignedInUser>;
  signOut(): Promise<void>;
  requestPasswordReset?(email: string): Promise<void>;
  changePassword?(currentPassword: string, newPassword: string): Promise<void>;
  /** After following a password-reset link (page #/reset-password): sets the new password. */
  completePasswordReset?(newPassword: string): Promise<void>;
  /**
   * First-run only: creates the first administrator account (and signs them in).
   * Refused once any administrator exists.
   */
  createFirstAdmin?(input: { email: string; displayName: string; password: string }): Promise<SignedInUser>;
  /** Administration; present only where the mode can manage accounts. */
  createUser?(input: NewUserInput): Promise<AppUser>;
  setRoles?(userId: ID, roles: Role[]): Promise<void>;
  setActive?(userId: ID, active: boolean): Promise<void>;
}

/**
 * The id of the built-in administrator used while no sign-in is set up. It is
 * a UUID like every other id, so records that name this user (the audit
 * trail, "entered by", "recorded by") can be copied into any storage mode.
 */
export const OPEN_ACCESS_USER_ID: ID = '00000000-0000-4000-8000-000000000001';

/** Used when no sign-in is configured (browser mode, lock not set): everyone is an administrator. */
export class OpenAccessAuth implements AuthProvider {
  readonly enforced = false;
  readonly methods = ['none'] as const;
  readonly notice = 'No sign-in is set up. Anyone who opens Schola on this device can use every screen.';
  private user: SignedInUser = {
    userId: OPEN_ACCESS_USER_ID, email: '', displayName: 'Administrator', roles: ['admin'], presenterId: null,
  };
  current(): SignedInUser { return this.user; }
  onChange(): () => void { return () => {}; }
  async signIn(): Promise<SignedInUser> { return this.user; }
  async signOut(): Promise<void> {}
}
