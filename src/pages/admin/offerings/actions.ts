/** Changes to offerings that more than one dialog makes, each with its audit entry. */
import type { SignedInUser } from '../../../core/auth';
import { recordAudit } from '../../../core/audit';
import { DomainError } from '../../../core/errors';
import type { Offering, OfferingStatus } from '../../../core/model';
import type { DataStore } from '../../../core/store';
import { STATUS_SHORT } from './shared';

/** 105 “Birds of the Valley” (or just the title when there is no number). */
export function offeringLabel(o: Pick<Offering, 'number' | 'title'>): string {
  return `${o.number.trim() ? `${o.number.trim()} ` : ''}“${o.title}”`;
}

export function statusChangeText(from: OfferingStatus, to: OfferingStatus): string {
  return `status changed from ${STATUS_SHORT[from]} to ${STATUS_SHORT[to]}`;
}

/** Moves an offering to a new status, refusing if someone changed it meanwhile. */
export async function changeStatus(
  store: DataStore, user: SignedInUser | null, offering: Offering, next: OfferingStatus,
): Promise<Offering> {
  const saved = await store.collection('offerings').update(offering.id, { status: next }, { expectedVersion: offering.version });
  await recordAudit(store, user, {
    action: 'update', collection: 'offerings', recordId: offering.id,
    summary: `Offering ${offeringLabel(offering)}: ${statusChangeText(offering.status, next)}.`,
  });
  return saved;
}

/** Enrollments (any status), payments, expenses and meetings that point at an offering. */
export async function offeringUsage(store: DataStore, offeringId: string): Promise<{ total: number; text: string }> {
  const [enrollments, payments, expenses, sessions] = await Promise.all([
    store.collection('enrollments').count({ where: { offeringId } }),
    store.collection('payments').count({ where: { offeringId } }),
    store.collection('expenses').count({ where: { offeringId } }),
    store.collection('sessions').count({ where: { offeringId } }),
  ]);
  const parts = [
    enrollments && `${enrollments} enrollment${enrollments === 1 ? '' : 's'}`,
    payments && `${payments} payment${payments === 1 ? '' : 's'}`,
    expenses && `${expenses} expense${expenses === 1 ? '' : 's'}`,
    sessions && `${sessions} recorded meeting${sessions === 1 ? '' : 's'}`,
  ].filter(Boolean);
  return { total: enrollments + payments + expenses + sessions, text: parts.join(', ') };
}

/** Deletes an offering that nothing points at. Anything in use must be archived instead. */
export async function deleteOffering(store: DataStore, user: SignedInUser | null, offering: Offering): Promise<void> {
  const usage = await offeringUsage(store, offering.id);
  if (usage.total > 0) {
    throw new DomainError('in-use', `${offeringLabel(offering)} cannot be deleted because it has ${usage.text}. Archive it instead.`);
  }
  await store.collection('offerings').remove(offering.id, { expectedVersion: offering.version });
  await recordAudit(store, user, {
    action: 'delete', collection: 'offerings', recordId: offering.id, summary: `Deleted offering ${offeringLabel(offering)}.`,
  });
}
