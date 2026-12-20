/**
 * Sign-in for Supabase mode. Accounts (email + password) are kept by Supabase
 * Auth; each has a row in app_users with the person's Schola roles, and the
 * database checks those roles on every request (enforced = true).
 *
 * - The signed-in person is SignedInUser.userId = their app_users id.
 * - A login without an app_users row, or with a turned-off row, is signed out
 *   again with a message saying what to do (see `notice`).
 * - The first administrator signs up here; the database function
 *   claim_first_admin() makes them administrator only while Schola has none.
 * - Adding accounts needs the service_role key, which must never be in the
 *   app, so it goes through the Edge Function supabase/functions/admin-users.
 */
import type { AuthChangeEvent, Session, SupabaseClient } from '@supabase/supabase-js';
import type { AuthMethod, AuthProvider, NewUserInput, SignedInUser } from '../../core/auth';
import { DomainError, PermissionError, StorageError, ValidationError } from '../../core/errors';
import type { AppUser, ID } from '../../core/model';
import { isRole, type Role } from '../../core/roles';
import { takePendingLink, webBaseUrl, type PendingLink } from './client';
import { ERROR_KEY, OFFLINE_MESSAGE, PAUSED_MESSAGE, isNetworkFailure, looksPaused, toScholaError } from './errors';
import { TABLE_SPECS } from './fields';
import { patchToRow, rowToRecord, type Row } from './mapping';

export const FIRST_ADMIN_FLAG = 'schola_first_admin';
export const ADMIN_FUNCTION = 'admin-users';

export const NO_ACCOUNT_MESSAGE =
  'You signed in, but this login is not a Schola account yet. Ask a Schola administrator to add you on the Users screen.';
export const TURNED_OFF_MESSAGE =
  'Your Schola account has been turned off. Ask a Schola administrator if you need it again.';
export const WRONG_PASSWORD_MESSAGE =
  'The email address or the password is not right. Check both and try again (passwords are case-sensitive).';
export const LINK_EXPIRED_MESSAGE =
  'This link has expired or was already used. On the sign-in screen, choose "Forgot password" to get a new one.';
export const ADMIN_EXISTS_MESSAGE = 'Schola already has an administrator. Sign in, or ask the administrator to add you.';

/** Supabase refused the call before the function ran (its "Verify JWT" check). */
export const GATEWAY_REFUSED_MESSAGE =
  'Supabase did not accept your sign-in for the "admin-users" function. Sign out and sign in again; if it still ' +
  'happens, turn off "Verify JWT" for that function as described in the Supabase setup guide.';

export const FUNCTION_MISSING_MESSAGE =
  'Adding accounts needs Schola\'s "admin-users" function in Supabase, and it is not answering. Deploy it as ' +
  'described in the Supabase setup guide, or add the person in the Supabase dashboard (Authentication → Users), ' +
  'then try again.';

interface AuthErrorLike { message?: string; status?: number; code?: string; name?: string }

const USER_COLUMNS = 'id,version,created_at,updated_at,extra,email,display_name,roles,active,presenter_id,last_sign_in_at';

function authError(err: AuthErrorLike | null | undefined): Error {
  const msg = err?.message ?? '';
  const code = err?.code ?? '';
  if (isNetworkFailure(err?.status, { message: msg }) || err?.name === 'AuthRetryableFetchError' && !err?.status) {
    return new StorageError('unavailable', OFFLINE_MESSAGE, ERROR_KEY);
  }
  if (looksPaused(err?.status, { message: msg })) return new StorageError('unavailable', PAUSED_MESSAGE, ERROR_KEY);
  if (code === 'invalid_credentials' || /Invalid login credentials/i.test(msg)) return new DomainError('sign-in-failed', WRONG_PASSWORD_MESSAGE);
  if (code === 'email_not_confirmed' || /Email not confirmed/i.test(msg)) {
    return new DomainError('email-not-confirmed',
      'This email address has not been confirmed yet. Open the confirmation email from Supabase (check the spam folder too), then sign in.');
  }
  if (code === 'weak_password' || /Password should|password is too weak|weak password/i.test(msg)) {
    return new ValidationError('Please choose a longer password.', {
      password: `Supabase did not accept this password: ${msg || 'it is too weak'}. Use at least 8 characters; a short sentence works well.`,
    });
  }
  if (code === 'same_password' || /should be different from the old password/i.test(msg)) {
    return new ValidationError('Please choose a new password.', { password: 'The new password must be different from the old one.' });
  }
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || err?.status === 429) {
    return new DomainError('too-many', 'Too many requests in a short time. Please wait a few minutes and try again.');
  }
  if (code === 'user_already_exists' || code === 'email_exists' || /already (been )?registered/i.test(msg)) {
    return new DomainError('account-exists', 'There is already a login with this email address.');
  }
  if (code === 'signup_disabled' || /Signups not allowed/i.test(msg)) {
    return new DomainError('signup-disabled',
      'New sign-ups are switched off in this Supabase project (Authentication → Sign In / Providers → "Allow new users to sign up"). Switch it on to create the first administrator, then off again.');
  }
  if (code === 'session_not_found' || code === 'session_expired' || /Auth session missing/i.test(msg)) {
    return new PermissionError('Your sign-in has expired. Please sign in again. Nothing was saved.');
  }
  return new DomainError('auth-failed', `Supabase did not accept this: ${msg || 'unknown error'}.`);
}

function toSignedIn(row: Row, session: Session): SignedInUser {
  const roles = (Array.isArray(row.roles) ? row.roles : []).filter(isRole) as Role[];
  return {
    userId: String(row.id),
    email: String(row.email || session.user.email || ''),
    displayName: String(row.display_name || row.email || session.user.email || ''),
    roles,
    presenterId: (row.presenter_id as ID | null) ?? null,
  };
}

export interface SupabaseAuthOptions {
  /** Where emails (password reset, invitations) send people back to; default: this page in a browser. Undefined: the project's Site URL. */
  baseUrl?: string;
  /** Called whenever the signed-in account changes (the store re-reads what screens show: permissions differ). */
  onAccountChange?: () => void;
}

export class SupabaseAuth implements AuthProvider {
  readonly enforced = true;
  readonly methods: readonly AuthMethod[] = ['password'];
  private user: SignedInUser | null = null;
  private message: string | undefined;
  private readonly listeners = new Set<(user: SignedInUser | null) => void>();
  private readonly baseUrl: string | undefined;
  private readonly onAccountChange: (() => void) | undefined;
  /** Resolves once the saved session (or a link from an email) has been looked at. */
  readonly ready: Promise<void>;

  constructor(private readonly client: SupabaseClient, options: SupabaseAuthOptions = {}) {
    this.baseUrl = 'baseUrl' in options ? options.baseUrl : webBaseUrl();
    this.onAccountChange = options.onAccountChange;
    this.ready = this.start();
    client.auth.onAuthStateChange((event: AuthChangeEvent, session: Session | null) => {
      // Supabase asks not to call other Supabase functions inside this callback.
      if (event === 'INITIAL_SESSION') return;
      setTimeout(() => { void this.refresh(session); }, 0);
    });
  }

  /** Shown on the sign-in screen: why someone was signed out, or a problem with an email link. */
  get notice(): string | undefined {
    return this.message;
  }

  current(): SignedInUser | null {
    return this.user;
  }

  onChange(listener: (user: SignedInUser | null) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private set(user: SignedInUser | null): void {
    const before = JSON.stringify(this.user);
    this.user = user;
    if (JSON.stringify(user) !== before) {
      try { this.onAccountChange?.(); } catch { /* ignore */ }
      for (const l of [...this.listeners]) {
        try { l(user); } catch { /* ignore listener errors */ }
      }
    }
  }

  private async start(): Promise<void> {
    try {
      await this.useLink(takePendingLink());
      const { data } = await this.client.auth.getSession();
      await this.refresh(data.session);
    } catch (err) {
      this.message = err instanceof Error ? err.message : String(err);
      this.set(null);
    }
  }

  private async useLink(link: PendingLink | null): Promise<void> {
    if (!link) return;
    if (link.kind === 'error') {
      this.message = link.message;
      return;
    }
    const res = link.kind === 'tokens'
      ? await this.client.auth.setSession({ access_token: link.accessToken, refresh_token: link.refreshToken })
      : link.kind === 'code'
        ? await this.client.auth.exchangeCodeForSession(link.code)
        : await this.client.auth.verifyOtp({ token_hash: link.tokenHash, type: link.type as 'recovery' | 'invite' | 'email' });
    if (res.error) this.message = LINK_EXPIRED_MESSAGE;
  }

  /** Looks up the Schola account for a session; signs out logins without an active account. */
  private async refresh(session: Session | null): Promise<SignedInUser | null> {
    if (!session) {
      this.set(null);
      return null;
    }
    let row = await this.loadAccount(session.user.id);
    if (!row && session.user.user_metadata?.[FIRST_ADMIN_FLAG] === true) {
      const name = String(session.user.user_metadata?.display_name ?? '');
      const claim = await this.client.rpc('claim_first_admin', { display_name: name });
      if (claim.error && claim.error.code !== 'SCH05') throw toScholaError(claim.error, claim.status, { action: 'write' });
      row = await this.loadAccount(session.user.id);
    }
    if (!row || row.active !== true) {
      this.message = row ? TURNED_OFF_MESSAGE : NO_ACCOUNT_MESSAGE;
      await this.client.auth.signOut({ scope: 'local' }).catch(() => undefined);
      this.set(null);
      return null;
    }
    this.message = undefined;
    const user = toSignedIn(row, session);
    this.set(user);
    return user;
  }

  private async loadAccount(authUserId: string): Promise<Row | null> {
    const res = await this.client.from('app_users').select(USER_COLUMNS).eq('auth_user_id', authUserId).maybeSingle();
    if (res.error) throw toScholaError(res.error, res.status, { collection: 'users', action: 'read' });
    if (!res.data) return null;
    // Use the same mapping as the store, so odd values kept in `extra` are honoured.
    const rec = rowToRecord<AppUser>(TABLE_SPECS.users, res.data as unknown as Row);
    return {
      id: rec.id, email: rec.email, display_name: rec.displayName, roles: rec.roles, active: rec.active,
      presenter_id: rec.presenterId ?? null,
    };
  }

  async signIn(email: string, password: string): Promise<SignedInUser> {
    await this.ready;
    const res = await this.client.auth.signInWithPassword({ email: email.trim(), password });
    if (res.error || !res.data.session) throw authError(res.error ?? { message: 'No session' });
    const user = await this.refresh(res.data.session);
    if (!user) throw new DomainError('no-account', this.message ?? NO_ACCOUNT_MESSAGE);
    // Best effort: remember when they last signed in (allowed for one's own account).
    void this.client.from('app_users').update({ last_sign_in_at: new Date().toISOString(), extra: { $patch: true, set: {}, unset: ['last_sign_in_at'] } })
      .eq('id', user.userId).then(() => undefined, () => undefined);
    return user;
  }

  async signOut(): Promise<void> {
    await this.client.auth.signOut({ scope: 'local' }).catch(() => undefined);
    this.message = undefined;
    this.set(null);
  }

  async requestPasswordReset(email: string): Promise<void> {
    const redirectTo = this.baseUrl ? `${this.baseUrl}#/reset-password` : undefined;
    const res = await this.client.auth.resetPasswordForEmail(email.trim(), redirectTo ? { redirectTo } : {});
    if (res.error) throw authError(res.error);
  }

  async completePasswordReset(newPassword: string): Promise<void> {
    await this.ready;
    const { data } = await this.client.auth.getSession();
    if (!data.session) throw new DomainError('link-expired', this.message ?? LINK_EXPIRED_MESSAGE);
    const res = await this.client.auth.updateUser({ password: newPassword });
    if (res.error) throw authError(res.error);
    const user = await this.refresh(data.session);
    if (!user) throw new DomainError('no-account', this.message ?? NO_ACCOUNT_MESSAGE);
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    const { data } = await this.client.auth.getSession();
    const email = data.session?.user.email;
    if (!data.session || !email) throw new PermissionError('Please sign in again first.');
    const check = await this.client.auth.signInWithPassword({ email, password: currentPassword });
    if (check.error) {
      const e = authError(check.error);
      if (e instanceof DomainError && e.code === 'sign-in-failed') {
        throw new ValidationError('The current password is not right.', { currentPassword: 'This is not your current password.' });
      }
      throw e;
    }
    const res = await this.client.auth.updateUser({ password: newPassword });
    if (res.error) throw authError(res.error);
  }

  async createFirstAdmin(input: { email: string; displayName: string; password: string }): Promise<SignedInUser> {
    await this.ready;
    const status = await this.client.rpc('schola_status');
    if (status.error) throw toScholaError(status.error, status.status, { action: 'read' });
    if ((status.data as { hasAdmin?: boolean } | null)?.hasAdmin) {
      throw new DomainError('admin-exists', ADMIN_EXISTS_MESSAGE);
    }
    const email = input.email.trim();
    const res = await this.client.auth.signUp({
      email,
      password: input.password,
      options: {
        data: { [FIRST_ADMIN_FLAG]: true, display_name: input.displayName.trim() },
        ...(this.baseUrl ? { emailRedirectTo: `${this.baseUrl}#/signin` } : {}),
      },
    });
    let session = res.data.session;
    if (res.error) {
      const e = authError(res.error);
      if (!(e instanceof DomainError && e.code === 'account-exists')) throw e;
      // The login exists already (e.g. a first attempt that was interrupted): sign in with it.
      const again = await this.client.auth.signInWithPassword({ email, password: input.password });
      if (again.error) throw authError(again.error);
      session = again.data.session;
    }
    if (!session) {
      throw new DomainError('confirm-email',
        `Supabase has sent an email to ${email} to confirm the address. Open it and follow the link, then sign in ` +
        'here with this email address and password: you will become Schola\'s administrator.');
    }
    const claim = await this.client.rpc('claim_first_admin', { display_name: input.displayName.trim() });
    // SCH05: someone claimed first. If that was this login (the sign-in event claims too), all is well.
    if (claim.error && claim.error.code !== 'SCH05') throw toScholaError(claim.error, claim.status, { action: 'write' });
    const user = await this.refresh(session);
    if (!user) {
      throw claim.error ? toScholaError(claim.error, claim.status, { action: 'write' }) : new DomainError('no-account', this.message ?? NO_ACCOUNT_MESSAGE);
    }
    if (!user.roles.includes('admin')) throw new DomainError('admin-exists', ADMIN_EXISTS_MESSAGE);
    return user;
  }

  async createUser(input: NewUserInput): Promise<AppUser> {
    let res;
    try {
      res = await this.client.functions.invoke(ADMIN_FUNCTION, {
        body: {
          action: 'create',
          email: input.email.trim(),
          displayName: input.displayName.trim(),
          roles: input.roles,
          presenterId: input.presenterId ?? null,
          ...(input.initialPassword ? { password: input.initialPassword } : {}),
          ...(this.baseUrl ? { redirectTo: this.baseUrl } : {}),
        },
      });
    } catch {
      throw new DomainError('function-missing', FUNCTION_MISSING_MESSAGE);
    }
    if (res.error) throw await this.functionError(res.error);
    const row = (res.data as { user?: Row } | null)?.user;
    if (!row) throw new DomainError('function-missing', FUNCTION_MISSING_MESSAGE);
    return rowToRecord<AppUser>(TABLE_SPECS.users, row);
  }

  private async functionError(err: { name?: string; message?: string; context?: unknown }): Promise<Error> {
    const response = err.context instanceof Response ? err.context : null;
    if (err.name === 'FunctionsFetchError' || err.name === 'FunctionsRelayError' || !response || response.status === 404) {
      return new DomainError('function-missing', FUNCTION_MISSING_MESSAGE);
    }
    let body: { error?: string; code?: string } = {};
    try {
      body = await response.json();
    } catch { /* not JSON */ }
    if (response.status === 401 && !body.error) return new PermissionError(GATEWAY_REFUSED_MESSAGE);
    const message = body.error ?? `The admin-users function failed (${response.status}).`;
    if (response.status === 401 || response.status === 403) return new PermissionError(message);
    if (response.status === 400 || response.status === 409) return new DomainError(body.code ?? 'refused', message);
    return new DomainError('function-failed', message);
  }

  private async changeAccount(userId: ID, patch: Partial<AppUser>): Promise<void> {
    const row = patchToRow(TABLE_SPECS.users, patch as Record<string, unknown>);
    const res = await this.client.from('app_users').update(row).eq('id', userId).select('id');
    if (res.error) throw toScholaError(res.error, res.status, { collection: 'users', id: userId, action: 'write' });
    if (!res.data?.length) {
      throw new PermissionError('That account could not be changed: it no longer exists, or your account may not change accounts.');
    }
    if (this.user?.userId === userId) {
      const { data } = await this.client.auth.getSession();
      await this.refresh(data.session);
    }
  }

  async setRoles(userId: ID, roles: Role[]): Promise<void> {
    await this.changeAccount(userId, { roles: roles.filter(isRole) });
  }

  async setActive(userId: ID, active: boolean): Promise<void> {
    await this.changeAccount(userId, { active });
  }
}
