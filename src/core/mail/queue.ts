/**
 * Every email that is on its way. An email leaves the queue only when the mail
 * account accepted it, refused it, or it is too late for it. The server keeps
 * the queue in its own tables (supabase/migrations/*_mail.sql), not among the
 * school's records: a backup does not hold it, so restoring one never sends
 * anything a second time.
 *
 * Each mailing has one entry in the collection `messages` with the same id.
 */
import { newId } from '../ids';
import type { ID, Message, NewRecord, Timestamp } from '../model';
import type { DataStore } from '../store';
import { UNCERTAIN } from './smtp';
import { PRIORITY_OF, PURPOSE_OF, type Delivery, type MailContent, type MailKind, type Recipient } from './types';

export interface NewMailing {
  /** Planned only once under this name, whoever asks and however often. */
  key: string;
  kind: MailKind;
  content: MailContent;
  /** To people on the mailing list, who can leave it. */
  news: boolean;
  /** Not sent after this. */
  expiresAt: Timestamp | null;
  termId: ID | null;
  offeringIds: ID[];
  userId: ID | null;
  to: (Recipient & { registrationId?: ID | null })[];
}

export interface Claimed {
  id: ID;
  mailingId: ID;
  kind: MailKind;
  news: boolean;
  content: MailContent;
  personId: ID | null;
  registrationId: ID | null;
  name: string;
  email: string;
  /** How often it was tried before. */
  attempts: number;
}

export type Settled =
  | { status: 'sent' }
  | { status: 'failed'; error: string }
  /** `counted`: this address was the trouble, not the mail account. */
  | { status: 'waiting'; nextTryAt: Timestamp; error: string; counted: boolean };

export interface MailState {
  on: boolean;
  since: Timestamp | null;
  siteUrl: string | null;
}

export interface Queue {
  state(): Promise<MailState>;
  /** What happened in this run; `problem` null = the mail account took everything. */
  report(run: { at: Timestamp; problem: string | null }): Promise<void>;
  /** false = it was planned before under this key, and nothing changed. */
  add(m: NewMailing): Promise<boolean>;
  known(keys: readonly string[]): Promise<Set<string>>;
  /** Takes the next ones, which nobody else gets then. `newsToo` false = only what may not wait. */
  claim(limit: number, opts: { newsToo: boolean; now: Timestamp }): Promise<Claimed[]>;
  settle(id: ID, s: Settled, now: Timestamp): Promise<void>;
  sentSince(at: Timestamp): Promise<number>;
  /** The secret part of the link with which this person leaves the mailing list. */
  leaveToken(personId: ID): Promise<string>;
}

export const TOO_LATE = 'Not sent in time. The most likely reasons are the daily limit and a mail account that did not work.';
/** "3 of 40 could not be delivered." */
export const someFailed = (failed: number, all: number): string => `${failed} of ${all} could not be delivered.`;

/** An entry of the history, as it is when the mailing was just planned. */
export const messageOf = (m: NewMailing): NewRecord<Message> => ({
  channel: 'email', purpose: PURPOSE_OF[m.kind], subject: m.content.subject, recipientCount: m.to.length,
  termId: m.termId, offeringIds: m.offeringIds, status: 'scheduled', sentAt: null, sentByUserId: m.userId,
});

interface Row extends Claimed {
  status: Delivery['status'];
  nextTryAt: Timestamp;
  expiresAt: Timestamp | null;
  takenAt: Timestamp | null;
  sentAt: Timestamp | null;
  error?: string;
}

/** The reference implementation: tests check that the database does the same. */
export class MemoryQueue implements Queue {
  rows: Row[] = [];
  keys = new Map<string, ID>();
  current: MailState = { on: true, since: null, siteUrl: null };
  reports: { at: Timestamp; problem: string | null }[] = [];

  constructor(private readonly store: DataStore) {}

  async state() { return { ...this.current }; }
  async report(run: { at: Timestamp; problem: string | null }) { this.reports.push(run); }

  async add(m: NewMailing): Promise<boolean> {
    if (this.keys.has(m.key)) return false;
    const id = newId();
    this.keys.set(m.key, id);
    await this.store.collection('messages').insert({ ...messageOf(m), id });
    for (const t of m.to) {
      this.rows.push({
        id: newId(), mailingId: id, kind: m.kind, news: m.news, content: m.content, personId: t.personId, registrationId: t.registrationId ?? null,
        name: t.name, email: t.email, attempts: 0, status: 'waiting', nextTryAt: '', expiresAt: m.expiresAt, takenAt: null, sentAt: null,
      });
    }
    return true;
  }

  async known(keys: readonly string[]) { return new Set(keys.filter(k => this.keys.has(k))); }

  async claim(limit: number, { newsToo, now }: { newsToo: boolean; now: Timestamp }): Promise<Claimed[]> {
    const lost = new Date(Date.parse(now) - 10 * 60_000).toISOString();
    for (const r of this.rows) {
      if (r.status === 'sending' && r.takenAt! < lost) await this.settle(r.id, { status: 'failed', error: UNCERTAIN }, now);
      if (r.status === 'waiting' && r.expiresAt && r.expiresAt < now) await this.settle(r.id, { status: 'failed', error: TOO_LATE }, now);
    }
    const next = this.rows
      .map((r, i) => ({ r, i }))
      .filter(({ r }) => r.status === 'waiting' && r.nextTryAt <= now && (newsToo || !r.news))
      .sort((a, b) => PRIORITY_OF[a.r.kind] - PRIORITY_OF[b.r.kind] || a.i - b.i)
      .slice(0, limit);
    for (const { r } of next) { r.status = 'sending'; r.takenAt = now; }
    return next.map(({ r }) => ({ ...r }));
  }

  async settle(id: ID, s: Settled, now: Timestamp): Promise<void> {
    const r = this.rows.find(x => x.id === id);
    if (!r) return;
    r.status = s.status;
    r.takenAt = null;
    r.error = s.status === 'sent' ? undefined : s.error;
    if (s.status === 'sent') r.sentAt = now;
    if (s.status === 'waiting') { r.nextTryAt = s.nextTryAt; if (s.counted) r.attempts += 1; }
    const all = this.rows.filter(x => x.mailingId === r.mailingId);
    if (all.some(x => x.status === 'waiting' || x.status === 'sending')) return;
    const failed = all.filter(x => x.status !== 'sent').length;
    await this.store.collection('messages').update(r.mailingId, {
      status: failed === all.length ? 'failed' : 'sent', sentAt: failed === all.length ? null : now,
      error: !failed ? undefined : all.length === 1 ? r.error : someFailed(failed, all.length),
    });
  }

  async sentSince(at: Timestamp) { return this.rows.filter(r => r.sentAt && r.sentAt >= at).length; }
  async leaveToken(personId: ID) { return `token-${personId}`; }
}
