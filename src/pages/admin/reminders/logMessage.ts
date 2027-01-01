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
 * Records that a staff member sent an email from their own program. Schola
 * did not send it, so the message is stored with status 'handed-off' (never
 * 'sent') and no send time. An audit entry is added; `audited` is false when
 * that entry could not be written (the message record itself was saved).
 */
export async function logHandedOff(
  store: DataStore, user: SignedInUser | null, purpose: Message['purpose'], input: HandOffInput,
): Promise<{ message: Message; audited: boolean }> {
  const message = await store.collection('messages').insert({
    channel: 'email',
    purpose,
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
    summary: `${PURPOSE_WORDS[purpose]} “${input.subject}” recorded as sent by staff from their own email program to ${input.recipientCount} ${input.recipientCount === 1 ? 'person' : 'people'} (Schola did not send it).`,
  });
  return { message, audited };
}

export const logHandedOffWeekly = (store: DataStore, user: SignedInUser | null, input: HandOffInput) => logHandedOff(store, user, 'weekly', input);

export const STATUS_WORDS: Record<Message['status'], string> = {
  'handed-off': 'Sent by staff from their own email program. Schola did not send it.',
  sent: 'Sent by Schola.',
  scheduled: 'On its way.',
  failed: 'Could not be sent.',
};

export const PURPOSE_WORDS: Record<Message['purpose'], string> = {
  weekly: 'Weekly email',
  confirmation: 'Registration confirmation',
  cancellation: 'Cancellation notice',
  reminder: 'Reminder',
  custom: 'Message',
};
