import type { SignedInUser } from '../../../core/auth';
import { recordAudit } from '../../../core/audit';
import type { ID, Message } from '../../../core/model';
import type { DataStore } from '../../../core/store';

export interface HandOffInput {
  subject: string;
  recipientCount: number;
  termId: ID | null;
  offeringIds: ID[];
}

/**
 * Records that a staff member sent the weekly email from their own email
 * program. Schola did not send it, so the message is stored with status
 * 'handed-off' (never 'sent') and no send time. An audit entry is added;
 * `audited` is false when that entry could not be written (the message
 * record itself was saved).
 */
export async function logHandedOffWeekly(
  store: DataStore, user: SignedInUser | null, input: HandOffInput,
): Promise<{ message: Message; audited: boolean }> {
  const message = await store.collection('messages').insert({
    channel: 'email',
    purpose: 'weekly',
    subject: input.subject,
    recipientCount: input.recipientCount,
    termId: input.termId,
    offeringIds: input.offeringIds,
    status: 'handed-off',
    sentAt: null,
    sentByUserId: user?.userId ?? null,
  });
  const audited = await recordAudit(store, user, {
    action: 'create',
    collection: 'messages',
    recordId: message.id,
    summary: `Weekly email “${input.subject}” recorded as sent by staff from their own email program to ${input.recipientCount} ${input.recipientCount === 1 ? 'person' : 'people'} (Schola did not send it).`,
  });
  return { message, audited };
}

export const STATUS_WORDS: Record<Message['status'], string> = {
  'handed-off': 'Sent by staff from their own email program. Schola did not send it.',
  sent: 'Sent by Schola.',
  scheduled: 'Waiting to be sent automatically.',
  failed: 'Could not be sent.',
};

export const PURPOSE_WORDS: Record<Message['purpose'], string> = {
  weekly: 'Weekly email',
  confirmation: 'Registration confirmation',
  cancellation: 'Cancellation notice',
  reminder: 'Reminder',
  custom: 'Message',
};
