/**
 * Emails that Schola writes and, in a storage mode with a server, sends.
 *
 *   content    confirmation.ts, notices.ts, group.ts and ../weekly.ts write the
 *              subject, the plain text and the formatted text. The screens show
 *              and the server sends exactly the same.
 *   who        needs.ts says who can be emailed and who still needs a letter.
 *   queue      queue.ts keeps every email until the school's mail account
 *              accepted it; engine.ts fills the queue and empties it.
 *   service    MailService is what the screens use. Without one (this browser,
 *              a file) staff send the prepared text from their own program.
 */
import type { ID, ISODate, Message, Timestamp } from '../model';
import type { Audience } from './group';

export type MailKind =
  | 'confirmation' | 'cancelled' | 'place' | 'called-off' | 'reminder' | 'weekly' | 'group' | 'printer' | 'test';

export const PURPOSE_OF: Record<MailKind, Message['purpose']> = {
  confirmation: 'confirmation', place: 'confirmation', cancelled: 'cancellation', 'called-off': 'cancellation',
  reminder: 'reminder', weekly: 'weekly', group: 'custom', printer: 'custom', test: 'custom',
};

/** What may not wait goes first; news goes last. */
export const PRIORITY_OF: Record<MailKind, number> = {
  test: 0, 'called-off': 1, confirmation: 2, cancelled: 2, place: 2, printer: 3, reminder: 4, group: 5, weekly: 6,
};

/** A small file made on the spot (a calendar), or one kept with the school's files. */
export type MailAttachment =
  | { name: string; type: string; text: string }
  | { name: string; type: string; blobKey: string };

export interface MailContent {
  subject: string;
  text: string;
  html: string;
  attachments?: MailAttachment[];
}

export interface Recipient {
  /** null for somebody who is not among the people, e.g. a presenter or the printer. */
  personId: ID | null;
  name: string;
  email: string;
}

/** What staff can ask the server to send. */
export type MailRequest =
  | { kind: 'confirmation'; registrationIds: ID[] }
  | { kind: 'cancelled'; enrollmentIds: ID[]; note?: string }
  | { kind: 'place'; enrollmentIds: ID[]; note?: string }
  | { kind: 'called-off'; date: ISODate; offeringIds: ID[]; note?: string }
  | { kind: 'weekly'; weekStart: ISODate; note?: string }
  | { kind: 'group'; audience: Audience; subject: string; text: string }
  | { kind: 'printer'; subject: string; text: string; attachmentIds: ID[] }
  | { kind: 'test'; to: string };

export interface CannotEmail { personId: ID | null; name: string; why: EmailProblem }
export type EmailProblem = 'no-person' | 'no-address' | 'bad-address' | 'no-email-wanted' | 'nothing-to-say';

export interface SendOutcome {
  /** How many emails were put in the queue. */
  queued: number;
  cannot: CannotEmail[];
}

export type DeliveryStatus = 'waiting' | 'sending' | 'sent' | 'failed' | 'stopped';
export interface Delivery {
  id: ID;
  name: string;
  email: string;
  status: DeliveryStatus;
  sentAt: Timestamp | null;
  error?: string;
}

export interface MailStatus {
  /** An administrator switched sending on. */
  on: boolean;
  /** Since when: registrations from before then are not confirmed by themselves. */
  since: Timestamp | null;
  /** The address the emails come from, as it was when sending was switched on. */
  from: string | null;
  /** What the mail account said last, when it did not accept an email. */
  problem: string | null;
  waiting: number;
  failed: number;
  sentLastDay: number;
  /** When the server last looked for something to send; null = never. */
  lastRunAt: Timestamp | null;
  /** The clock that wakes the server every minute: false = it is not set in the database. */
  clock: boolean;
  /** The school's website, for links in emails. */
  siteUrl: string | null;
}

/** What is installed on the server. */
export type MailServer =
  | { state: 'ready'; from: string }
  /** The function is there, but its mail account was not entered. */
  | { state: 'no-account' }
  | { state: 'missing' };

export interface MailService {
  status(): Promise<MailStatus>;
  /** Administrators: looks whether everything is installed. */
  server(): Promise<MailServer>;
  /** Administrators. Signs in to the mail account first. `siteUrl`: for the links in the emails; null = no links. */
  switchOn(siteUrl: string | null): Promise<void>;
  switchOff(): Promise<void>;
  send(request: MailRequest): Promise<SendOutcome>;
  /** Who a mailing went to, for its entry in the history. */
  deliveries(messageId: ID): Promise<Delivery[]>;
  content(messageId: ID): Promise<MailContent | null>;
  /** Tries the ones that failed again, or stops the ones still waiting. Returns how many. */
  retry(messageId: ID): Promise<number>;
  stop(messageId: ID): Promise<number>;
}

/** Free accounts at Google allow 500 emails a day; this leaves room for what the school sends by hand. */
export const DAILY_LIMIT = 400;
/** Kept free of news, so that a long mailing list never holds up a confirmation. */
export const reserve = (limit: number): number => Math.min(50, Math.ceil(limit / 10));
export const newsPerDay = (limit: number): number => Math.max(1, limit - reserve(limit));
/** How many days an email to the whole mailing list takes. */
export const daysForNews = (addresses: number, limit: number): number => Math.max(1, Math.ceil(addresses / newsPerDay(limit)));
