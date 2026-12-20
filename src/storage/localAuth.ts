/**
 * Sign-in for modes without a server (browser, Schola file): an optional
 * convenience lock, not security (anyone with the device or file can read
 * the data). AuthProvider.enforced is false and the UI says so.
 *
 * Placeholder. Owner: auth-roles-shell agent. Keep this exported name.
 */
import { OpenAccessAuth, type AuthProvider } from '../core/auth';
import type { DataStore } from '../core/store';

export function createLocalAuth(_store: DataStore): AuthProvider {
  return new OpenAccessAuth();
}
