// The function school-mail (src/server) against a real database: who may call it, what it queues and sends, and
// what it writes back. The mail account is a stand-in: nothing is sent.
import { beforeAll, describe, expect, it } from 'vitest';
import { schoolMail, type ServerParts } from '../../src/server/schoolMail';
import type { Nodemailer } from '../../src/server/smtp';
import { SupabaseMail } from '../../src/storage/supabase/mail';
import { HAS_POSTGREST, NO_POSTGREST_MESSAGE, anonToken, makeAccount, makeJwt, makeTestClient, sql, sqlJson } from './support';

const suite = HAS_POSTGREST ? describe : describe.skip;
if (!HAS_POSTGREST) it.skip(NO_POSTGREST_MESSAGE, () => undefined);

type Sent = { to: { name: string; address: string } | string; subject: string; text: string; headers: Record<string, string>; attachments?: unknown[]; from: unknown; replyTo?: string };

suite('school-mail', () => {
  const sent: Sent[] = [];
  let refuse: Record<string, unknown> | null = null;
  let login: Record<string, unknown> | null = null;
  const work: Promise<unknown>[] = [];
  const nodemailer: Nodemailer = {
    createTransport: () => ({
      async sendMail(m) { if (refuse) throw Object.assign(new Error('refused'), refuse); sent.push(m as Sent); },
      async verify() { if (login) throw Object.assign(new Error('refused'), login); },
      close: () => undefined,
    }),
  };
  const parts: ServerParts = {
    url: 'https://schola.test', publicKey: 'public', secretKey: 'secret', nodemailer,
    account: { host: 'mail.example.org', port: 465, user: 'school@example.org', password: 'x', from: 'school@example.org' },
    client: (key, authorization) => makeTestClient(key === 'secret' ? makeJwt({ role: 'service_role' }) : authorization ? authorization.replace(/^Bearer /, '') : anonToken()),
    background: w => { work.push(w); },
  };
  const post = async (token: string | null, body: unknown, headers: Record<string, string> = {}, p = parts) => {
    const res = await schoolMail(p)(new Request('https://schola.test/functions/v1/school-mail', {
      method: 'POST', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: JSON.stringify(body),
    }));
    await Promise.all(work.splice(0));
    return { status: res.status, body: await res.json().catch(() => null) as Record<string, unknown> };
  };
  const clock = () => post(null, { action: 'run' }, { 'x-schola-clock': sql('select clock_key from public.schola_mail_state') });

  let admin: string; let registrar: string; let publicity: string; let assistant: string; let treasurer: string;
  let ana: string;

  beforeAll(() => {
    sql('delete from public.schola_mailings; delete from public.messages; delete from public.registrations; delete from public.enrollments; delete from public.people; delete from public.offerings; delete from public.settings; update public.schola_mail_state set is_on = false, since = null, busy_until = null, problem = null, last_run_at = null');
    sql('select schola_test.seed_settings()');
    sql(`update public.settings set org = '{"name": "Example School", "email": "office@example.org", "phone": "5555550100"}', timezone = 'America/New_York'`);
    [admin, registrar, publicity, assistant, treasurer] = [['admin'], ['registrar'], ['publicity'], ['assistant-registrar'], ['treasurer']].map(r => makeAccount(r).token);
    ana = sql(`select schola_test.make_person('Ana', 'Sample', 'ana@example.org', '555-0100')`);
  });
  const addClass = () => sql(`insert into public.offerings (title, number, kind, status, fee_cents, presenter_ids, schedule)
      values ('Painting', '101', 'course', 'published', 8500, '[]', '{"kind": "weekly", "firstDate": "2099-09-08", "everyNWeeks": 1, "count": 6, "until": null, "skipDates": [], "start": "10:00", "end": "12:00"}') returning id`);

  function register(source = 'paper', email = true): { reg: string; enr: string } {
    const person = email ? ana : sql(`select schola_test.make_person('Ben', 'Sample', null, '555-0101')`);
    const code = `X${Math.random().toString(36).slice(2, 8)}`;
    const reg = sql(`insert into public.registrations (person_id, source, status, confirmation_code, submitted_at, total_cents, confirmation)
      values ('${person}', '${source}', 'submitted', '${code}', now(), 8500, '{"emailedAt": null, "textedAt": null, "mailedAt": null, "printedAt": null}') returning id`);
    const enr = sql(`insert into public.enrollments (registration_id, person_id, offering_id, price_cents, status) values ('${reg}', '${person}', '${addClass()}', 8500, 'enrolled') returning id`);
    return { reg, enr };
  }

  it('answers nobody without a sign-in, a role or the key of the clock', async () => {
    expect(await post(null, { action: 'run' })).toMatchObject({ status: 401, body: { code: 'signed-out' } });
    expect(await post('not.a.token', { action: 'run' })).toMatchObject({ status: 401 });
    expect(await post(anonToken(), { action: 'run' })).toMatchObject({ status: 401 });
    expect(await post(treasurer, { action: 'run' })).toMatchObject({ status: 403 });
    expect(await post(registrar, { action: 'on', siteUrl: null })).toMatchObject({ status: 403 });
    expect(await post(null, {}, { 'x-schola-clock': 'guessed' })).toMatchObject({ status: 401, body: { code: 'wrong-key' } });
    expect(await post(null, {}, {}, { ...parts, secretKey: '' })).toMatchObject({ status: 500, body: { code: 'not-configured' } });
  });

  it('is switched on by an administrator, after signing in to the mail account', async () => {
    expect(await post(registrar, { action: 'send', request: { kind: 'group', audience: { who: 'news' }, subject: 'a', text: 'b' } })).toMatchObject({ status: 400, body: { code: 'sending-off' } });
    expect(await post(admin, { action: 'server' }, {}, { ...parts, account: null })).toMatchObject({ body: { state: 'no-account' } });
    expect(await post(admin, { action: 'on' }, {}, { ...parts, account: null })).toMatchObject({ status: 400, body: { code: 'no-account' } });
    login = { code: 'EAUTH', responseCode: 535, response: '535 Username and Password not accepted' };
    const no = await post(admin, { action: 'on' });
    expect(no).toMatchObject({ status: 400, body: { code: 'account-refused' } });
    expect(no.body.error).toContain('did not accept the name or the password');
    login = null;
    expect(sql('select is_on from public.schola_mail_state')).toBe('f');
    expect(await post(admin, { action: 'on', siteUrl: 'https://school.example.org/schola/#/admin/settings' })).toMatchObject({ status: 200 });
    expect(sqlJson('select to_jsonb(s) from public.schola_mail_state s')[0]).toMatchObject({
      is_on: true, site_url: 'https://school.example.org/schola/', function_url: 'https://schola.test/functions/v1/school-mail', mail_from: 'school@example.org', busy_until: null,
    });
  });

  it('confirms a paper registration by the clock, and writes it down', async () => {
    const { reg } = register();
    sql(`alter table public.registrations disable trigger schola_90_stamp; update public.registrations set created_at = now() - interval '5 minutes';
         update public.schola_mail_state set since = now() - interval '1 hour'; alter table public.registrations enable trigger schola_90_stamp`);
    sent.length = 0;
    expect(await clock()).toMatchObject({ status: 202 });
    expect(sql('select problem from public.schola_mail_state')).toBe('');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ from: { name: 'Example School', address: 'school@example.org' }, to: { name: 'Ana Sample', address: 'ana@example.org' }, replyTo: 'office@example.org' });
    expect(sent[0].text).toContain('101  Painting ($85)');
    expect(sent[0].attachments).toHaveLength(1);
    expect(sent[0].headers).toEqual({ 'Auto-Submitted': 'auto-generated' });
    expect(sql(`select confirmation ->> 'emailedAt' is not null from public.registrations where id = '${reg}'`)).toBe('t');
    expect(sqlJson(`select to_jsonb(m) from public.messages m`)).toMatchObject([{ status: 'sent', purpose: 'confirmation', recipient_count: 1 }]);
    await clock();
    expect(sent).toHaveLength(1);
  });

  it('does for each role what it may ask for', async () => {
    const { reg, enr } = register('phone');
    sent.length = 0;
    expect(await post(assistant, { action: 'send', request: { kind: 'confirmation', registrationIds: [reg] } })).toMatchObject({ status: 200, body: { queued: 1, cannot: [] } });
    expect(sent).toHaveLength(1);
    expect(sql(`select count(*) from public.messages where sent_by_user_id is not null`)).toBe('1');
    expect(await post(publicity, { action: 'send', request: { kind: 'cancelled', enrollmentIds: [enr] } })).toMatchObject({ status: 403 });
    expect(await post(assistant, { action: 'send', request: { kind: 'group', audience: { who: 'news' }, subject: 'a', text: 'b' } })).toMatchObject({ status: 403 });
    expect(await post(publicity, { action: 'send', request: { kind: 'test', to: 'a@example.org' } })).toMatchObject({ status: 403 });
    for (const bad of [null, {}, { kind: 'weekly', weekStart: 'x' }, { kind: 'group', audience: { who: 'all' }, subject: 'a', text: 'b' }, { kind: 'confirmation', registrationIds: 'x' }]) {
      expect(await post(admin, { action: 'send', request: bad })).toMatchObject({ status: 400, body: { code: 'bad-request' } });
    }
    const none = register('door', false);
    expect(await post(registrar, { action: 'send', request: { kind: 'confirmation', registrationIds: [none.reg] } })).toMatchObject({ body: { queued: 0, cannot: [{ name: 'Ben Sample', why: 'no-address' }] } });
  });

  it('gives the mailing list a working way out, which opening the link alone does not use', async () => {
    sent.length = 0;
    await post(publicity, { action: 'send', request: { kind: 'group', audience: { who: 'news' }, subject: 'News', text: 'Hello.' } });
    expect(sent).toHaveLength(1);
    const link = sent[0].headers['List-Unsubscribe'].slice(1, -1);
    expect(link).toMatch(/^https:\/\/schola\.test\/functions\/v1\/school-mail\?leave=[0-9a-f]{64}$/);
    expect(sent[0].headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(sent[0].text).toContain(`https://school.example.org/schola/#/leave-list/${link.split('=')[1]}`);
    const open = (url: string, method: string) => schoolMail(parts)(new Request(url, { method }));
    const look = await open(link, 'GET');
    expect([look.status, look.headers.get('Location')]).toEqual([302, `https://school.example.org/schola/#/leave-list/${link.split('=')[1]}`]);
    expect(sql(`select contact_prefs ->> 'weekly' is null from public.people where id = '${ana}'`)).toBe('t');
    expect((await open(`${link}0`, 'POST')).status).toBe(404);
    expect((await open(link, 'POST')).status).toBe(200);
    expect(sql(`select contact_prefs ->> 'weekly' from public.people where id = '${ana}'`)).toBe('false');
    expect(await post(publicity, { action: 'send', request: { kind: 'group', audience: { who: 'news' }, subject: 'More', text: 'Hello.' } })).toMatchObject({ body: { queued: 0 } });
  });

  it('keeps what the mail account refuses, tells staff why, and sends it later', async () => {
    sent.length = 0;
    refuse = { code: 'EAUTH', responseCode: 535, response: '535 no' };
    const { reg } = register('staff');
    await post(registrar, { action: 'send', request: { kind: 'confirmation', registrationIds: [reg] } });
    const mail = new SupabaseMail(makeTestClient(registrar));
    const status = await mail.status();
    expect(status).toMatchObject({ on: true, clock: true, waiting: 1, from: 'school@example.org', siteUrl: 'https://school.example.org/schola/' });
    expect(status.problem).toContain('did not accept the name or the password');
    refuse = null;
    const entry = sql(`select id from public.messages where status = 'scheduled'`);
    expect(await mail.deliveries(entry)).toMatchObject([{ name: 'Ana Sample', email: 'ana@example.org', status: 'waiting' }]);
    expect((await mail.content(entry))!.subject).toContain('Your registration with');
    expect(await mail.stop(entry)).toBe(1);
    expect(await mail.retry(entry)).toBe(1);
    await clock();
    expect(sent).toHaveLength(1);
    expect(await mail.status()).toMatchObject({ problem: null, waiting: 0 });
    await expect(new SupabaseMail(makeTestClient(treasurer)).deliveries(entry)).rejects.toThrow('may not do this');
    await expect(mail.switchOff()).rejects.toThrow('may not do this');
    await new SupabaseMail(makeTestClient(admin)).switchOff();
    register();
    sent.length = 0;
    await clock();
    expect(sent).toHaveLength(0);
  });
});
