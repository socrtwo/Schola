/**
 * The school's emails in a Supabase project: the function school-mail sends
 * them (src/server/schoolMail.ts); the database keeps the queue and tells
 * staff what became of each one (supabase/migrations/*_mail.sql).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { DomainError, PermissionError } from '../../core/errors';
import type { Delivery, MailContent, MailRequest, MailServer, MailService, MailStatus, SendOutcome } from '../../core/mail/types';
import type { ID } from '../../core/model';
import { fromThrown, toScholaError } from './errors';

export const MAIL_FUNCTION = 'school-mail';
export const MAIL_MISSING_MESSAGE =
  'Sending needs Schola\'s "school-mail" function in Supabase, and it is not answering. The Supabase setup guide, Part 4b, says how to install it. Nothing was sent.';
const GATEWAY_MESSAGE =
  'Supabase did not let Schola call its "school-mail" function. In Supabase, open Edge Functions → school-mail → Details and switch off "Verify JWT" ' +
  '(the function checks by itself who is calling). Nothing was sent.';

export class SupabaseMail implements MailService {
  constructor(private readonly client: SupabaseClient) {}

  private async rpc<T>(name: string, args: Record<string, unknown>, action: 'read' | 'write'): Promise<T> {
    let res;
    try { res = await this.client.rpc(name, args); } catch (err) { throw fromThrown(err, { action }); }
    if (res.error?.code === 'P0001') throw new DomainError('refused', res.error.message);
    if (res.error) throw toScholaError(res.error, res.status, { action });
    return res.data as T;
  }

  private async call<T>(body: Record<string, unknown>): Promise<T> {
    let res;
    try {
      res = await this.client.functions.invoke(MAIL_FUNCTION, { body });
    } catch {
      throw new DomainError('function-missing', MAIL_MISSING_MESSAGE);
    }
    if (!res.error) return res.data as T;
    const err = res.error as { name?: string; context?: unknown };
    const response = err.context instanceof Response ? err.context : null;
    if (err.name !== 'FunctionsHttpError' || !response || response.status === 404) throw new DomainError('function-missing', MAIL_MISSING_MESSAGE);
    const answer = await response.json().catch(() => ({})) as { code?: string; error?: string };
    if (response.status === 401 && !answer.error) throw new PermissionError(GATEWAY_MESSAGE);
    const message = answer.error ?? `The function school-mail failed (${response.status}). Nothing was sent.`;
    throw response.status === 401 || response.status === 403 ? new PermissionError(message) : new DomainError(answer.code ?? 'refused', message);
  }

  status = () => this.rpc<MailStatus>('mail_status', {}, 'read');
  async server(): Promise<MailServer> {
    try {
      return await this.call<MailServer>({ action: 'server' });
    } catch (err) {
      if (err instanceof DomainError && err.code === 'function-missing') return { state: 'missing' };
      throw err;
    }
  }
  async switchOn(siteUrl: string | null) { await this.call({ action: 'on', siteUrl }); }
  async switchOff() { await this.rpc('mail_off', {}, 'write'); }
  send = (request: MailRequest) => this.call<SendOutcome>({ action: 'send', request });
  deliveries = async (messageId: ID) => {
    const list = await this.rpc<(Omit<Delivery, 'error'> & { error: string | null })[]>('mail_deliveries', { message: messageId }, 'read');
    return list.map(({ error, ...d }) => (error ? { ...d, error } : d));
  };
  content = (messageId: ID) => this.rpc<MailContent | null>('mail_content', { message: messageId }, 'read');
  async retry(messageId: ID) {
    const n = await this.rpc<number>('mail_retry', { message: messageId }, 'write');
    // The clock would do it within a minute; this is quicker.
    if (n) await this.call({ action: 'run' }).catch(() => undefined);
    return n;
  }
  stop = (messageId: ID) => this.rpc<number>('mail_stop', { message: messageId }, 'write');
}
