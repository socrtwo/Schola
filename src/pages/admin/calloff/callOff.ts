/** Calling meetings off, and back on. The public website, the weekly email and the announcements follow. */
import { recordAudit } from '../../../core/audit';
import type { SignedInUser } from '../../../core/auth';
import { DomainError } from '../../../core/errors';
import { runAllOrNothing } from '../../../core/merge';
import type { ISODate, Offering, SessionLog } from '../../../core/model';
import { formatShortDate } from '../../../core/schedule';
import type { DataStore } from '../../../core/store';

/** All of them or none: nobody should have to guess which classes were called off. */
export async function callOffMeetings(
  store: DataStore, user: SignedInUser | null, offerings: readonly Offering[], date: ISODate, reason: string,
): Promise<number> {
  if (!offerings.length) throw new DomainError('nothing-chosen', 'Tick at least one class.');
  const why = reason.trim() || undefined;
  await runAllOrNothing(store, async ops => {
    const logs = await ops.store.collection('sessions').list({ where: { date } });
    for (const o of offerings) {
      const log = logs.find(l => l.offeringId === o.id);
      if (!log) {
        await ops.insert('sessions', {
          offeringId: o.id, date, held: false, walkInCount: 0, recordedByUserId: user?.userId ?? null, ...(why ? { calledOffReason: why } : {}),
        });
      } else if (log.held && log.walkInCount > 0) {
        throw new DomainError('already-held', `“${o.title}” already has attendance recorded for ${formatShortDate(date)}, so it was held. Nothing was saved.`);
      } else {
        await ops.update('sessions', log.id, { held: false, calledOffReason: why, recordedByUserId: user?.userId ?? null }, log.version);
      }
    }
  });
  await recordAudit(store, user, {
    action: 'update', collection: 'sessions',
    summary: `Called off ${offerings.map(o => `“${o.title}”`).join(', ')} on ${formatShortDate(date)}${why ? `: ${why}` : '.'}`,
  });
  return offerings.length;
}

/** Takes the entry away, or keeps it (as held) when staff had written something else in it. */
export async function callBackOn(store: DataStore, user: SignedInUser | null, log: SessionLog, title: string): Promise<void> {
  if (log.walkInCount === 0 && !log.notes?.trim()) await store.collection('sessions').remove(log.id, { expectedVersion: log.version });
  else await store.collection('sessions').update(log.id, { held: true, calledOffReason: undefined }, { expectedVersion: log.version });
  await recordAudit(store, user, {
    action: 'update', collection: 'sessions', recordId: log.id, summary: `“${title}” on ${formatShortDate(log.date)} takes place after all.`,
  });
}
