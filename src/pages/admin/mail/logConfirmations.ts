import type { SignedInUser } from '../../../core/auth';
import { describeError } from '../../../core/errors';
import type { Registration } from '../../../core/model';
import { updateRegistration, type ConfirmationChannel } from '../../../core/registration';
import type { DataStore } from '../../../core/store';

/** Notes for each registration how its confirmation went out. Says which could not be noted, and why. */
export async function logConfirmations(
  store: DataStore, user: SignedInUser | null, regs: readonly Registration[], channel: ConfirmationChannel,
): Promise<{ done: number; failed: { code: string; why: string }[] }> {
  let done = 0;
  const failed: { code: string; why: string }[] = [];
  const at = new Date().toISOString();
  for (const r of regs) {
    try {
      // Read again: the email may have gone out in the meantime, which is noted in the same place.
      const now = await store.collection('registrations').get(r.id);
      if (!now) throw new Error('It was removed.');
      await updateRegistration(store, now, { kind: 'logged', channel, at }, user);
      done += 1;
    } catch (err) { failed.push({ code: r.confirmationCode, why: describeError(err) }); }
  }
  return { done, failed };
}
