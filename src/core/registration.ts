/**
 * Registration service: applies the registration rules in docs/ARCHITECTURE.md
 * for staff entry (paper, phone, door) and for the public pages in modes
 * without a server (browser, file, memory).
 *
 * Placeholder. Owner: screens-registration agent. Keep these exported names.
 */
import { DomainError } from './errors';
import type { PublicRegistrationApi } from './publicRegistration';
import type { DataStore } from './store';

/** The public catalog/registration API over a local DataStore. */
export function createLocalPublicApi(_store: DataStore): PublicRegistrationApi {
  const notYet = () => Promise.reject(new DomainError('not-built', 'Online registration is not built yet.'));
  return { schoolInfo: notYet, listOfferings: notYet, submit: notYet };
}
