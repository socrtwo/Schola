/** Decisions on bookings (bookings.decide). Every step is audited; accepting is all or nothing. */
import { recordAudit } from '../../../core/audit';
import type { SignedInUser } from '../../../core/auth';
import { missingForCatalog, missingForReserving, offeringFromBooking, presenterFromBooking } from '../../../core/bookings';
import { DomainError, NotFoundError } from '../../../core/errors';
import { runAllOrNothing } from '../../../core/merge';
import type { Booking, ID, ISODate, Offering, OfferingKind, RecordPatch } from '../../../core/model';
import { formatCents } from '../../../core/money';
import type { DataStore } from '../../../core/store';

const whoDecided = (user: SignedInUser | null, today: ISODate) => ({ decidedOn: today, decidedBy: user?.displayName || user?.email || 'Staff' });

function complete(missing: string[], toDo: string): void {
  if (missing.length) throw new DomainError('incomplete', `${toDo}, Schola still needs ${missing.join(', ')}. Nothing was saved.`);
}

export type Decision = 'reserve' | 'decline' | 'withdraw' | 'reopen';

export async function decideBooking(
  store: DataStore, user: SignedInUser | null, b: Booking, decision: Decision, note: string, today: ISODate,
): Promise<Booking> {
  if (decision === 'reserve') complete(missingForReserving(b), 'Before the date can be reserved');
  const status = ({ reserve: 'tentative', decline: 'declined', withdraw: 'withdrawn', reopen: 'proposed' } as const)[decision];
  const patch: RecordPatch<Booking> = { status };
  // Withdrawing and reopening are open to whoever booked; only decisions carry a date and a name.
  if (decision === 'reserve' || decision === 'decline') Object.assign(patch, whoDecided(user, today), { decisionNote: note.trim() || undefined });
  const saved = await store.collection('bookings').update(b.id, patch, { expectedVersion: b.version });
  const did = { reserve: 'Reserved the date of', decline: 'Declined', withdraw: 'Withdrew', reopen: 'Reopened' }[decision];
  await recordAudit(store, user, {
    action: 'update', collection: 'bookings', recordId: b.id, summary: `${did} the booking “${b.title}”${note.trim() ? `: ${note.trim()}` : '.'}`,
  });
  return saved;
}

export async function authorizePay(store: DataStore, user: SignedInUser | null, b: Booking, today: ISODate): Promise<Booking> {
  const saved = await store.collection('bookings').update(b.id, {
    honorariumAuthorizedOn: today, honorariumAuthorizedBy: user?.displayName || user?.email || 'Staff',
  }, { expectedVersion: b.version });
  await recordAudit(store, user, {
    action: 'update', collection: 'bookings', recordId: b.id, summary: `Authorized ${formatCents(b.honorariumCents)} to be paid to the presenter of “${b.title}”.`,
  });
  return saved;
}

/**
 * Accept a booking: makes the draft offering (and the presenter's record,
 * unless one was chosen), and marks the booking accepted.
 */
export async function acceptBooking(
  store: DataStore, user: SignedInUser | null, b: Booking, presenterId: ID | 'new', kinds: readonly OfferingKind[], today: ISODate,
): Promise<Offering> {
  complete(missingForCatalog(b), 'Before the booking can be accepted');
  const offering = await runAllOrNothing(store, async ops => {
    const now = await ops.store.collection('bookings').get(b.id);
    if (!now) throw new NotFoundError('bookings', b.id);
    if (now.offeringId) throw new DomainError('already-accepted', 'This booking has already been accepted. Reload the page. Nothing was saved.');
    let id = presenterId;
    if (id === 'new') {
      id = (await ops.insert('presenters', presenterFromBooking(b))).id;
    } else {
      const p = await ops.store.collection('presenters').get(id);
      if (!p) throw new NotFoundError('presenters', id);
      if (!p.bio.trim()) await ops.update('presenters', p.id, { bio: b.bio.trim() }, p.version);
    }
    const made = await ops.insert('offerings', offeringFromBooking(b, id, kinds));
    await ops.update('bookings', b.id, { status: 'accepted', presenterId: id, offeringId: made.id, ...whoDecided(user, today) }, b.version);
    return made;
  });
  await recordAudit(store, user, {
    action: 'update', collection: 'bookings', recordId: b.id, summary: `Accepted the booking “${b.title}” and made the draft offering from it.`,
  });
  return offering;
}
