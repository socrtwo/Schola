import type { Settings } from '../../../core/model';
import type { StoreCapabilities } from '../../../core/store';

export interface RegisterAddress {
  /** The online registration page (#/register) on this site, or null when it cannot be offered. */
  url: string | null;
  /** Why there is no address, in plain words; null when there is one. */
  reason: string | null;
}

/**
 * The address people can use to register online, for posters and the weekly
 * email. It is only offered when it would really work for someone at home:
 *  - the storage mode accepts registrations from the public (online mode);
 *  - the online form is switched on in Settings;
 *  - Schola is running on a public web address (not this computer's own
 *    address, a desktop app or a phone app).
 */
export function registerAddress(
  loc: Pick<Location, 'protocol' | 'host' | 'pathname'>,
  capabilities: Pick<StoreCapabilities, 'publicRegistration'>,
  settings: Pick<Settings, 'registration'> | null,
): RegisterAddress {
  if (!capabilities.publicRegistration) {
    return {
      url: null,
      reason: 'Online registration from other people’s own devices needs the online (Supabase) storage mode, so no web address is shown. People are asked to call instead.',
    };
  }
  if (settings && !settings.registration.publicFormEnabled) {
    return { url: null, reason: 'The online registration form is switched off in Settings, so no web address is shown.' };
  }
  if (!/^https?:$/.test(loc.protocol) || /^(localhost|127\.|\[::1\]|0\.0\.0\.0)/i.test(loc.host)) {
    return {
      url: null,
      reason: 'This copy of Schola is not running on a public web address, so a link to it would not work for anyone else. No web address is shown.',
    };
  }
  return { url: `${loc.protocol}//${loc.host}${loc.pathname}#/register`, reason: null };
}
