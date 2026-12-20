/**
 * Stand-ins for a storage mode that checks every request against the signed-in
 * person (as Supabase does), for tests that run without a database.
 */
import type { AuthProvider, SignedInUser } from '../../src/core/auth';
import { DomainError } from '../../src/core/errors';
import { MemoryStore } from '../../src/core/memoryStore';
import type { StoreCapabilities } from '../../src/core/store';

/** A memory store that, like Supabase, checks who is signed in (and so keeps its own staff accounts). */
export class GuardedStore extends MemoryStore {
  override readonly capabilities: StoreCapabilities = {
    multiUser: true, enforcesPermissions: true, realtime: false, publicRegistration: true,
    scheduledJobs: false, attachments: true, transactions: false, offline: false,
  };
}

export interface StandInLogin { email: string; password: string; user: SignedInUser }

export const STAND_IN_FIRST_ADMIN_ID = '7d0c1d2e-5a3b-4c6d-8e9f-0a1b2c3d4e5f';

/** Stand-in for the online sign-in: a list of logins; creating the first administrator works once. */
export class StandInAuth implements AuthProvider {
  readonly enforced = true;
  readonly methods = ['password'] as const;
  user: SignedInUser | null = null;
  signOuts = 0;
  firstAdminInputs: { email: string; displayName: string; password: string }[] = [];
  constructor(public logins: StandInLogin[] = []) {}
  current() { return this.user; }
  onChange() { return () => {}; }
  async signIn(email: string, password: string) {
    const found = this.logins.find(l => l.email === email && l.password === password);
    if (!found) throw new DomainError('sign-in-failed', 'That email address and password did not match.');
    this.user = found.user;
    return found.user;
  }
  async signOut() { this.user = null; this.signOuts += 1; }
  async createFirstAdmin(input: { email: string; displayName: string; password: string }) {
    this.firstAdminInputs.push(input);
    if (this.logins.some(l => l.user.roles.includes('admin'))) {
      throw new DomainError('admin-exists', 'Schola already has an administrator.');
    }
    const user: SignedInUser = {
      userId: STAND_IN_FIRST_ADMIN_ID, email: input.email, displayName: input.displayName, roles: ['admin'], presenterId: null,
    };
    this.logins.push({ email: input.email, password: input.password, user });
    this.user = user;
    return user;
  }
}
