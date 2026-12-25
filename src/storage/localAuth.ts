/**
 * Sign-in for modes without a server (this browser, a Schola file): an
 * optional convenience LOCK, not security. Anyone who has the device (or a
 * copy of the data) can read the school's records without a password, so
 * AuthProvider.enforced is false and the screens say so. Never describe this
 * lock as "secure".
 *
 * How it behaves
 *  - No passwords set on this device: open access, exactly like
 *    OpenAccessAuth. current() returns a built-in administrator.
 *  - createFirstAdmin() sets the first password and turns the lock on. From
 *    then on the editors' screens ask for an email and password.
 *  - Account records (AppUser) live in the `users` collection like in every
 *    other mode, so roles travel with backups and storage switches.
 *
 * Where the passwords go, and why
 *  Password hashes are NOT kept in the data model. They are stored per device
 *  in localStorage under `schola:local-credentials`, keyed by user id:
 *   - the lock only guards this device, so the hashes belong to this device;
 *   - backups and storage switches copy the collections, and a hash must never
 *     travel into a backup file or into Supabase (where real accounts are
 *     handled by Supabase Auth and a stray hash would only be a liability);
 *   - removing the lock (recovery) can then forget the passwords without
 *     touching a single school record.
 *  Each password is hashed with PBKDF2-SHA256 (WebCrypto), at least 210,000
 *  iterations and a random 16-byte salt per user. Passwords are never stored
 *  in plain text and never logged.
 *
 * Audit: this provider records the lock changes it alone knows about
 * (first administrator, password set or changed, lock removed, sign-in and
 * sign-out). Adding people, role changes and activation changes are recorded
 * by the Users screen, the same way in every storage mode.
 */
import { OPEN_ACCESS_USER_ID, type AuthMethod, type AuthProvider, type NewUserInput, type SignedInUser } from '../core/auth';
import { recordAudit } from '../core/audit';
import { DomainError, PermissionError, ValidationError } from '../core/errors';
import { newId, nowISO } from '../core/ids';
import type { AppUser, ID } from '../core/model';
import { SETTINGS_ID } from '../core/model';
import { accountChangeProblem, can, isRole, type Role } from '../core/roles';
import type { DataStore } from '../core/store';
import { isValidEmail, normalizeEmail } from '../core/text';

export const LOCAL_CREDENTIALS_KEY = 'schola:local-credentials';
const SESSION_KEY = 'schola:local-session';
export const PBKDF2_ITERATIONS = 210_000;
export const MIN_PASSWORD_LENGTH = 8;
/** What to type to remove the lock when the school has no name yet. */
export const FALLBACK_RECOVERY_PHRASE = 'remove the lock';

export interface StoredCredential {
  algorithm: 'PBKDF2-SHA256';
  iterations: number;
  /** base64 */
  salt: string;
  /** base64 of the 32-byte derived key */
  hash: string;
  updatedAt: string;
}

type CredentialMap = Record<ID, StoredCredential>;

/** The built-in user while no lock is set (same as OpenAccessAuth). */
const OPEN_ACCESS_USER: SignedInUser = Object.freeze({
  userId: OPEN_ACCESS_USER_ID, email: '', displayName: 'Administrator', roles: ['admin'] as Role[], presenterId: null,
}) as SignedInUser;

const OPEN_NOTICE = 'No sign-in is set up. Anyone who opens Schola on this device can use every screen.';
const LOCK_NOTICE = 'Sign-in on this device is a lock, not security. It keeps casual visitors out of the ' +
  "editors' screens, but anyone who can use this device (or a copy of its data) can still read the school's records.";

const WRONG_PASSWORD = "That email address and password don't match an account on this device. Check them and try again.";

// ── Hashing ──────────────────────────────────────────────────────────────────

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) {
    throw new DomainError('no-webcrypto',
      'This device cannot set or check passwords. Open Schola in a current web browser, or from a secure (https) address.');
  }
  return s;
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromBase64(text: string): Uint8Array {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const key = await subtle().importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle().deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, key, 256,
  );
  return new Uint8Array(bits);
}

/** Hashes a password with a fresh random salt. */
export async function hashPassword(password: string, iterations: number = PBKDF2_ITERATIONS): Promise<StoredCredential> {
  const salt = new Uint8Array(16);
  globalThis.crypto.getRandomValues(salt);
  const hash = await derive(password, salt, Math.max(iterations, PBKDF2_ITERATIONS));
  return { algorithm: 'PBKDF2-SHA256', iterations: Math.max(iterations, PBKDF2_ITERATIONS), salt: toBase64(salt), hash: toBase64(hash), updatedAt: nowISO() };
}

/** True when the password matches; compares every byte so timing does not depend on where it differs. */
export async function verifyPassword(password: string, cred: StoredCredential): Promise<boolean> {
  if (cred.algorithm !== 'PBKDF2-SHA256' || !(cred.iterations >= 1)) return false;
  const expected = fromBase64(cred.hash);
  const actual = await derive(password, fromBase64(cred.salt), cred.iterations);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

function checkNewPassword(password: string, field = 'password'): void {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new ValidationError(`Choose a password of at least ${MIN_PASSWORD_LENGTH} characters.`,
      { [field]: `Use at least ${MIN_PASSWORD_LENGTH} characters.` });
  }
}

// ── Per-device storage ───────────────────────────────────────────────────────

function local(): Storage | null {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}
function session(): Storage | null {
  try { return globalThis.sessionStorage ?? null; } catch { return null; }
}

function readCredentials(): CredentialMap {
  try {
    const raw = local()?.getItem(LOCAL_CREDENTIALS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as CredentialMap) : {};
  } catch {
    return {};
  }
}

/** Writes the map and reads it back; throws if the device refused. */
function writeCredentials(map: CredentialMap): void {
  const text = JSON.stringify(map);
  const ls = local();
  try {
    if (!ls) throw new Error('no localStorage');
    if (Object.keys(map).length === 0) ls.removeItem(LOCAL_CREDENTIALS_KEY);
    else ls.setItem(LOCAL_CREDENTIALS_KEY, text);
    const back = ls.getItem(LOCAL_CREDENTIALS_KEY);
    if (Object.keys(map).length === 0 ? back !== null : back !== text) throw new Error('read-back mismatch');
  } catch {
    throw new DomainError('credentials-not-saved',
      'This device would not let Schola store the password, so the sign-in lock was not changed. ' +
      'Leave private browsing or free some space, then try again.');
  }
}

function toSignedIn(u: AppUser): SignedInUser {
  return { userId: u.id, email: u.email, displayName: u.displayName, roles: [...u.roles], presenterId: u.presenterId ?? null };
}

function sameUser(a: SignedInUser | null, b: SignedInUser | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// ── The provider ─────────────────────────────────────────────────────────────

export class LocalPasswordAuth implements AuthProvider {
  readonly enforced = false;
  private signedIn: SignedInUser | null = null;
  private listeners = new Set<(user: SignedInUser | null) => void>();
  private last: SignedInUser | null;
  private stopWatching: (() => void) | null = null;

  constructor(private readonly store: DataStore) {
    this.signedIn = this.readSession();
    this.last = this.current();
  }

  /** True when at least one password is set on this device. */
  get lockSet(): boolean {
    return Object.keys(readCredentials()).length > 0;
  }

  get methods(): readonly AuthMethod[] {
    return this.lockSet ? ['password'] : ['none'];
  }

  get notice(): string {
    return this.lockSet ? LOCK_NOTICE : OPEN_NOTICE;
  }

  hasPassword(userId: ID): boolean {
    return !!readCredentials()[userId];
  }

  current(): SignedInUser | null {
    if (!this.lockSet) return OPEN_ACCESS_USER;
    return this.signedIn;
  }

  onChange(listener: (user: SignedInUser | null) => void): () => void {
    this.listeners.add(listener);
    if (this.listeners.size === 1) this.startWatching();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.stopWatchingNow();
    };
  }

  async signIn(email: string, password: string): Promise<SignedInUser> {
    if (!this.lockSet) return OPEN_ACCESS_USER;
    const wanted = normalizeEmail(email);
    if (!wanted || !password) throw new ValidationError('Enter your email address and password.');
    const users = await this.store.collection('users').list();
    const user = users.find(u => normalizeEmail(u.email) === wanted);
    const cred = user ? readCredentials()[user.id] : undefined;
    if (!user || !cred || !(await verifyPassword(password, cred))) throw new DomainError('wrong-password', WRONG_PASSWORD);
    if (!user.active) {
      throw new DomainError('inactive', 'This account has been deactivated. Ask an administrator to reactivate it.');
    }
    try {
      await this.store.collection('users').update(user.id, { lastSignInAt: nowISO() });
    } catch { /* the sign-in still counts; only the "last signed in" date was not kept */ }
    this.setSession(toSignedIn(user));
    await recordAudit(this.store, this.signedIn, {
      action: 'sign-in', collection: 'users', recordId: user.id, summary: `${user.displayName} signed in on this device.`,
    });
    return this.signedIn!;
  }

  async signOut(): Promise<void> {
    const who = this.signedIn;
    if (!who) return;
    await recordAudit(this.store, who, {
      action: 'sign-out', collection: 'users', recordId: who.userId, summary: `${who.displayName} signed out on this device.`,
    });
    this.setSession(null);
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    const who = this.signedIn;
    if (!this.lockSet || !who) throw new DomainError('not-signed-in', 'Sign in first, then change your password.');
    const cred = readCredentials()[who.userId];
    if (!cred || !(await verifyPassword(currentPassword, cred))) {
      throw new ValidationError('Your current password is not right.', { currentPassword: 'This is not your current password.' });
    }
    checkNewPassword(newPassword, 'newPassword');
    const next = { ...readCredentials(), [who.userId]: await hashPassword(newPassword) };
    writeCredentials(next);
    await recordAudit(this.store, who, {
      action: 'settings', collection: 'users', recordId: who.userId, summary: `${who.displayName} changed their password on this device.`,
    });
  }

  /**
   * Turns the lock on with the first administrator's password. Refused once
   * an active administrator already has a password on this device. If an
   * account with this email already exists (e.g. restored from a backup), it
   * becomes that administrator instead of a duplicate being made.
   */
  async createFirstAdmin(input: { email: string; displayName: string; password: string }): Promise<SignedInUser> {
    const users = await this.store.collection('users').list();
    const creds = readCredentials();
    if (users.some(u => u.active && u.roles.includes('admin') && creds[u.id])) {
      throw new DomainError('admin-exists',
        'An administrator already has a password on this device. Sign in as that administrator to add people.');
    }
    const displayName = String(input.displayName ?? '').trim();
    const email = String(input.email ?? '').trim();
    const fields: Record<string, string> = {};
    if (!displayName) fields.displayName = 'Enter a name.';
    if (!isValidEmail(email)) fields.email = 'Enter an email address like name@example.org.';
    if (Object.keys(fields).length) throw new ValidationError('Please check the highlighted fields.', fields);
    checkNewPassword(input.password);

    const cred = await hashPassword(input.password);
    const existing = users.find(u => normalizeEmail(u.email) === normalizeEmail(email));
    let saved: AppUser;
    if (existing) {
      saved = await this.store.collection('users').update(existing.id, {
        displayName, active: true, roles: existing.roles.includes('admin') ? existing.roles : ['admin', ...existing.roles],
      }, { expectedVersion: existing.version });
    } else {
      saved = await this.store.collection('users').insert({
        id: newId(), email, displayName, roles: ['admin'], active: true, presenterId: null, lastSignInAt: nowISO(),
      });
    }
    try {
      writeCredentials({ ...readCredentials(), [saved.id]: cred });
    } catch (err) {
      // Undo the account change so nothing is half-done.
      try {
        if (existing) {
          await this.store.collection('users').update(existing.id, {
            displayName: existing.displayName, active: existing.active, roles: existing.roles,
          });
        } else {
          await this.store.collection('users').remove(saved.id);
        }
      } catch { /* the account record stays; it has no password, so the lock is still off */ }
      throw err;
    }
    this.setSession(toSignedIn(saved));
    await recordAudit(this.store, this.signedIn, {
      action: existing ? 'update' : 'create', collection: 'users', recordId: saved.id,
      summary: `${existing ? 'Made' : 'Created'} the administrator account for ${saved.displayName} and turned on the sign-in lock on this device.`,
    });
    return this.signedIn!;
  }

  async createUser(input: NewUserInput): Promise<AppUser> {
    if (!this.lockSet) {
      throw new DomainError('lock-off',
        'First turn on the sign-in lock by creating your own administrator account. Then you can add other people.');
    }
    this.requireManager();
    const displayName = String(input.displayName ?? '').trim();
    const email = String(input.email ?? '').trim();
    const roles = (input.roles ?? []).filter(isRole);
    const fields: Record<string, string> = {};
    if (!displayName) fields.displayName = 'Enter a name.';
    if (!isValidEmail(email)) fields.email = 'Enter an email address like name@example.org.';
    if (roles.length === 0) fields.roles = 'Choose at least one role.';
    if (!input.initialPassword) {
      fields.initialPassword = 'On this device there is no email sign-up, so choose a password and tell the person.';
    } else if (input.initialPassword.length < MIN_PASSWORD_LENGTH) {
      fields.initialPassword = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
    }
    if (Object.keys(fields).length) throw new ValidationError('Please check the highlighted fields.', fields);
    const users = await this.store.collection('users').list();
    if (users.some(u => normalizeEmail(u.email) === normalizeEmail(email))) {
      throw new ValidationError('Someone already has that email address.', { email: 'Someone already has this email address.' });
    }
    this.refuseBeyondOwn(null, roles);
    const cred = await hashPassword(input.initialPassword!);
    const created = await this.store.collection('users').insert({
      id: newId(), email, displayName, roles: [...new Set(roles)], active: true,
      presenterId: input.presenterId ?? null, lastSignInAt: null,
    });
    try {
      writeCredentials({ ...readCredentials(), [created.id]: cred });
    } catch (err) {
      try { await this.store.collection('users').remove(created.id); } catch { /* left without a password: cannot sign in */ }
      throw err;
    }
    return created;
  }

  async setRoles(userId: ID, roles: Role[]): Promise<void> {
    this.requireManager();
    const clean = [...new Set(roles.filter(isRole))];
    if (clean.length === 0) {
      throw new ValidationError('Choose at least one role. To stop someone signing in, deactivate them instead.', { roles: 'Choose at least one role.' });
    }
    const users = await this.store.collection('users').list();
    const target = users.find(u => u.id === userId);
    if (!target) throw new DomainError('no-user', 'That account no longer exists. It may have been removed.');
    this.refuseBeyondOwn(target, clean);
    if (!clean.includes('admin')) this.refuseIfLastAdmin(users, target, 'remove the administrator role from');
    await this.store.collection('users').update(userId, { roles: clean }, { expectedVersion: target.version });
    await this.refresh();
  }

  async setActive(userId: ID, active: boolean): Promise<void> {
    this.requireManager();
    const users = await this.store.collection('users').list();
    const target = users.find(u => u.id === userId);
    if (!target) throw new DomainError('no-user', 'That account no longer exists. It may have been removed.');
    this.refuseBeyondOwn(target, null);
    if (!active) {
      if (this.signedIn?.userId === userId) {
        throw new DomainError('self', 'You cannot deactivate your own account. Ask another administrator.');
      }
      this.refuseIfLastAdmin(users, target, 'deactivate');
    }
    await this.store.collection('users').update(userId, { active }, { expectedVersion: target.version });
    await this.refresh();
  }

  /**
   * Sets a password for an existing account on this device (local modes only;
   * there is no email reset). Needs the lock to be on and an administrator, or
   * the person themselves, signed in.
   */
  async setPassword(userId: ID, newPassword: string): Promise<void> {
    if (!this.lockSet) {
      throw new DomainError('lock-off', 'Turn on the sign-in lock first by creating your own administrator account.');
    }
    if (this.signedIn?.userId !== userId) this.requireManager();
    checkNewPassword(newPassword);
    const target = await this.store.collection('users').get(userId);
    if (!target) throw new DomainError('no-user', 'That account no longer exists. It may have been removed.');
    if (this.signedIn?.userId !== userId) this.refuseBeyondOwn(target, null);
    writeCredentials({ ...readCredentials(), [userId]: await hashPassword(newPassword) });
    await recordAudit(this.store, this.signedIn, {
      action: 'settings', collection: 'users', recordId: userId,
      summary: `Set a new sign-in password for ${target.displayName} on this device.`,
    });
  }

  /** What must be typed to remove the lock: the school's name, or a fixed phrase before setup. */
  async recoveryPhrase(): Promise<string> {
    try {
      const settings = await this.store.collection('settings').get(SETTINGS_ID);
      const name = settings?.org?.name?.trim();
      return name || FALLBACK_RECOVERY_PHRASE;
    } catch {
      return FALLBACK_RECOVERY_PHRASE;
    }
  }

  /**
   * Recovery when nobody can sign in. Because this is only a lock, anyone at
   * the device may remove it by typing the school's name exactly. Only the
   * stored passwords for this device are forgotten: every school record
   * (including the user accounts and their roles) stays as it was. Never
   * clears IndexedDB or other site data.
   */
  async removeLock(typed: string): Promise<void> {
    const phrase = await this.recoveryPhrase();
    if (String(typed ?? '').trim() !== phrase) {
      throw new ValidationError('That does not match. Type the name exactly as shown, including capital letters.',
        { confirm: 'Type it exactly as shown.' });
    }
    if (!this.lockSet) return;
    writeCredentials({});
    this.setSession(null);
    await recordAudit(this.store, null, {
      action: 'settings', collection: 'users',
      summary: 'Removed the sign-in lock on this device from the sign-in page. The passwords kept on this device were forgotten; no school records were changed.',
    });
  }

  // ── internals ──

  private requireManager(): void {
    const who = this.current();
    if (!who || !can(who.roles, 'users.manage')) {
      throw new PermissionError('Only an administrator can manage user accounts. Nothing was changed.', 'users.manage');
    }
  }

  private refuseBeyondOwn(target: AppUser | null, next: readonly Role[] | null): void {
    const why = accountChangeProblem(this.current(), target, next);
    if (why) throw new PermissionError(`${why} Nothing was changed.`, 'users.manage');
  }

  /**
   * Never leave the school without an active administrator. With the lock on,
   * only administrators who can sign in on this device (have a password here) count.
   */
  private refuseIfLastAdmin(users: AppUser[], target: AppUser, what: string): void {
    if (!target.active || !target.roles.includes('admin')) return;
    const creds = readCredentials();
    const lock = Object.keys(creds).length > 0;
    const counts = (u: AppUser) => u.active && u.roles.includes('admin') && (!lock || !!creds[u.id]);
    if (!counts(target)) return;
    const others = users.filter(u => u.id !== target.id && counts(u));
    if (others.length === 0) {
      throw new DomainError('last-admin',
        `You cannot ${what} ${target.displayName}: they are the only active administrator` +
        `${lock ? ' who can sign in on this device' : ''}. Make someone else an administrator first.`);
    }
  }

  private readSession(): SignedInUser | null {
    try {
      const raw = session()?.getItem(SESSION_KEY);
      if (!raw) return null;
      const u = JSON.parse(raw) as SignedInUser;
      if (!u || typeof u.userId !== 'string' || !Array.isArray(u.roles)) return null;
      return { ...u, roles: u.roles.filter(isRole) };
    } catch {
      return null;
    }
  }

  private setSession(user: SignedInUser | null): void {
    this.signedIn = user;
    try {
      if (user) session()?.setItem(SESSION_KEY, JSON.stringify(user));
      else session()?.removeItem(SESSION_KEY);
    } catch { /* staying signed in across a reload is only a convenience */ }
    this.emit();
  }

  private emit(): void {
    const now = this.current();
    if (sameUser(now, this.last)) return;
    this.last = now;
    for (const l of [...this.listeners]) {
      try { l(now); } catch { /* a listener's failure must not break sign-in */ }
    }
  }

  /** Keeps the signed-in user's name and roles in step with their account record. */
  private async refresh(): Promise<void> {
    const who = this.signedIn;
    if (!who) { this.emit(); return; }
    if (!this.lockSet || !readCredentials()[who.userId]) { this.setSession(null); return; }
    try {
      const rec = await this.store.collection('users').get(who.userId);
      if (this.signedIn?.userId !== who.userId) return;
      if (!rec || !rec.active) { this.setSession(null); return; }
      const next = toSignedIn(rec);
      if (!sameUser(next, this.signedIn)) this.setSession(next);
    } catch { /* keep the session; it is checked again on the next change */ }
  }

  private startWatching(): void {
    const offUsers = this.store.subscribe('users', () => { void this.refresh(); });
    const onStorage = (e: StorageEvent) => {
      if (e.key === LOCAL_CREDENTIALS_KEY || e.key === null) void this.refresh();
    };
    globalThis.addEventListener?.('storage', onStorage);
    this.stopWatching = () => { offUsers(); globalThis.removeEventListener?.('storage', onStorage); };
    void this.refresh();
  }

  private stopWatchingNow(): void {
    this.stopWatching?.();
    this.stopWatching = null;
  }
}

export function createLocalAuth(store: DataStore): AuthProvider {
  return new LocalPasswordAuth(store);
}
