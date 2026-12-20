/**
 * The few things the setup wizard needs from its surroundings, in one place
 * so tests can replace them (vi.mock('…/pages/setup/appEnv')).
 */
import { nowISO } from '../../core/ids';
import { localISODate } from '../../core/text';

/** Restarts the app so it opens with the storage mode just saved. */
export function reloadApp(): void {
  window.location.reload();
}

/** Today in the device's calendar, 'YYYY-MM-DD'. */
export function today(): string {
  return localISODate();
}

export function now(): string {
  return nowISO();
}
