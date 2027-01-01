/** The queue in the database, for the function school-mail (supabase/migrations/*_mail.sql; MemoryQueue has the same rules). */
import type { SupabaseClient } from '@supabase/supabase-js';
import { messageOf, type Claimed, type MailState, type NewMailing, type Queue, type Settled } from '../core/mail/queue';
import { PRIORITY_OF } from '../core/mail/types';
import type { ID, Timestamp } from '../core/model';

export class SupabaseQueue implements Queue {
  constructor(private readonly db: SupabaseClient) {}

  private async call<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await this.db.rpc(name, args);
    if (error) throw new Error(`The database answered: ${error.message}`);
    return data as T;
  }

  state = () => this.call<MailState & { clockKey: string }>('schola_mail_get_state');
  begin = () => this.call<boolean>('schola_mail_begin');
  async report({ problem }: { at: Timestamp; problem: string | null }) { await this.call('schola_mail_report', { run_problem: problem ?? '' }); }
  add = (m: NewMailing) => {
    const { purpose } = messageOf(m);
    return this.call<boolean>('schola_mail_add', { mailing: { ...m, purpose, priority: PRIORITY_OF[m.kind] } });
  };
  known = async (keys: readonly string[]) => new Set(keys.length ? await this.call<string[]>('schola_mail_known', { keys }) : []);
  claim = (limit: number, { newsToo }: { newsToo: boolean }) => this.call<Claimed[]>('schola_mail_claim', { how_many: limit, news_too: newsToo });
  async settle(id: ID, outcome: Settled) { await this.call('schola_mail_settle', { delivery: id, outcome }); }
  sentSince = (at: Timestamp) => this.call<number>('schola_mail_sent_since', { at });
  leaveToken = (personId: ID) => this.call<string>('schola_mail_token', { person: personId });
  async switchOn(site: string | null, functionAddress: string, sender: string) {
    await this.call('schola_mail_switch_on', { site, function_address: functionAddress, sender });
  }
  /** null = the link is not known. */
  leave = (token: string) => this.call<{ left: boolean } | null>('public_leave_list', { token, leave: true });
}
