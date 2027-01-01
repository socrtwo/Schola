/** Sends the school's emails in memory, with the same rules as the server; nothing leaves the test. */
import { handleRequest, runMail, type MailDeps, type OutgoingMail } from '../../src/core/mail/engine';
import { MemoryQueue } from '../../src/core/mail/queue';
import type { SendResult } from '../../src/core/mail/smtp';
import type { MailRequest, MailServer, MailService, MailStatus } from '../../src/core/mail/types';
import type { ID } from '../../src/core/model';
import type { DataStore } from '../../src/core/store';

export class MemoryMail implements MailService {
  readonly queue: MemoryQueue;
  readonly sent: OutgoingMail[] = [];
  readonly requests: MailRequest[] = [];
  readonly answers = new Map<string, SendResult>();
  readonly deps: MailDeps;
  installed: MailServer = { state: 'ready', from: 'school@example.org' };
  over: Partial<MailStatus> = {};

  constructor(store: DataStore, on = true) {
    this.queue = new MemoryQueue(store);
    this.queue.current = { on, since: on ? '2026-08-01T00:00:00.000Z' : null, siteUrl: on ? 'https://school.example.org/' : null };
    this.deps = {
      store, queue: this.queue,
      send: async mail => {
        const r = this.answers.get(mail.to.email) ?? { result: 'sent' as const };
        if (r.result === 'sent') this.sent.push(mail);
        return r;
      },
    };
  }

  /** What the server does every minute. */
  run = () => runMail(this.deps);

  async status(): Promise<MailStatus> {
    const { on, since, siteUrl } = this.queue.current;
    const n = (s: string) => this.queue.rows.filter(r => r.status === s).length;
    return {
      on, since, siteUrl, from: on ? 'school@example.org' : null, problem: null, waiting: n('waiting') + n('sending'), failed: n('failed'), sentLastDay: n('sent'),
      lastRunAt: null, clock: true, ...this.over,
    };
  }
  async server() { return this.installed; }
  async switchOn(siteUrl: string | null) { this.queue.current = { on: true, since: new Date().toISOString(), siteUrl }; }
  async switchOff() { this.queue.current = { ...this.queue.current, on: false }; }
  async send(request: MailRequest) { this.requests.push(request); return handleRequest(this.deps, request, 'test-user'); }
  async deliveries(messageId: ID) { return this.queue.rows.filter(r => r.mailingId === messageId).map(({ id, name, email, status, sentAt, error }) => ({ id, name, email, status, sentAt, error })); }
  async content(messageId: ID) { return this.queue.rows.find(r => r.mailingId === messageId)?.content ?? null; }
  private change(messageId: ID, from: string[], to: 'waiting' | 'stopped') {
    const rows = this.queue.rows.filter(r => r.mailingId === messageId && from.includes(r.status));
    for (const r of rows) { r.status = to; r.error = undefined; r.nextTryAt = ''; }
    return rows.length;
  }
  async retry(messageId: ID) { return this.change(messageId, ['failed', 'stopped'], 'waiting'); }
  async stop(messageId: ID) { return this.change(messageId, ['waiting'], 'stopped'); }
}
