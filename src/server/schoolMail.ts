/**
 * Schola's function "school-mail", which runs inside Supabase and sends the
 * school's emails. scripts/gen-mail-function.mjs puts it, with everything it
 * needs from src/core, into supabase/functions/school-mail/index.ts.
 *
 * Who may call it:
 *   the clock      (the database, every minute) shows a key that only the
 *                  database and this function know
 *   staff          signed in to Schola; the database says what they may do
 *   mail programs  when somebody presses "unsubscribe": the link holds a
 *                  secret of that person and does nothing else
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { DomainError } from '../core/errors';
import { handleRequest, MAY_SEND, runMail, type MailDeps } from '../core/mail/engine';
import { leaveLink, siteAddress } from '../core/mail/links';
import type { MailRequest } from '../core/mail/types';
import type { Permission } from '../core/roles';
import { SupabaseStore } from '../storage/supabase/store';
import { NO_ACCOUNT, smtpMailer, type MailAccount, type Nodemailer } from './smtp';
import { SupabaseQueue } from './supabaseQueue';

export interface ServerParts {
  /** The project's address and keys; '' when Supabase did not give them. */
  url: string;
  publicKey: string;
  secretKey: string;
  account: MailAccount | null;
  nodemailer: Nodemailer;
  /** A client with one of the keys, and for the caller with their own sign-in. */
  client(key: string, authorization?: string): SupabaseClient;
  /** Lets work go on after the answer was given. */
  background(work: Promise<unknown>): void;
  now?: () => Date;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};
const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const refuse = (status: number, code: string, error: string) => reply(status, { code, error });
const say = (status: number, text: string) => new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

/** Compares without telling by its speed how much was right. */
function same(a: string, b: string): boolean {
  let different = a.length ^ b.length;
  for (let i = 0; i < a.length; i += 1) different |= a.charCodeAt(i) ^ b.charCodeAt(i % b.length);
  return different === 0;
}

const isText = (v: unknown, most: number): v is string => typeof v === 'string' && v.length <= most;
const isList = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 2000 && v.every(x => isText(x, 100));

/** A request in the shape the engine expects, or null. */
export function readRequest(v: unknown): MailRequest | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const note = r.note === undefined ? {} : isText(r.note, 5000) ? { note: r.note } : null;
  const day = (x: unknown): x is string => isText(x, 10) && /^\d{4}-\d{2}-\d{2}$/.test(x);
  if (!note) return null;
  switch (r.kind) {
    case 'confirmation': return isList(r.registrationIds) ? { kind: r.kind, registrationIds: r.registrationIds } : null;
    case 'cancelled':
    case 'place': return isList(r.enrollmentIds) ? { kind: r.kind, enrollmentIds: r.enrollmentIds, ...note } : null;
    case 'called-off': return day(r.date) && isList(r.offeringIds) ? { kind: r.kind, date: r.date, offeringIds: r.offeringIds, ...note } : null;
    case 'weekly': return day(r.weekStart) ? { kind: r.kind, weekStart: r.weekStart, ...note } : null;
    case 'test': return isText(r.to, 254) ? { kind: r.kind, to: r.to } : null;
    case 'printer': return isText(r.subject, 300) && isText(r.text, 20_000) && isList(r.attachmentIds)
      ? { kind: r.kind, subject: r.subject, text: r.text, attachmentIds: r.attachmentIds } : null;
    case 'group': {
      const a = (r.audience ?? {}) as Record<string, unknown>;
      const audience = a.who === 'news' ? { who: a.who } as const
        : (a.who === 'term' || a.who === 'presenters') && isText(a.termId, 100) ? { who: a.who, termId: a.termId } as const
          : a.who === 'offerings' && isList(a.offeringIds) ? { who: a.who, offeringIds: a.offeringIds, waitlist: a.waitlist === true } as const : null;
      return audience && isText(r.subject, 300) && isText(r.text, 50_000) ? { kind: r.kind, audience, subject: r.subject, text: r.text } : null;
    }
    default: return null;
  }
}

/** Whose sign-in it is. Only used after the database accepted it. */
function loginOf(authorization: string): string | null {
  try {
    const part = authorization.replace(/^Bearer\s+/i, '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return (JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, '='))) as { sub?: string }).sub ?? null;
  } catch {
    return null;
  }
}

export function schoolMail(p: ServerParts): (req: Request) => Promise<Response> {
  const address = `${p.url}/functions/v1/school-mail`;

  function open() {
    const db = p.client(p.secretKey);
    const store = new SupabaseStore(db, { realtime: false, pollIntervalMs: 0, server: true });
    const queue = new SupabaseQueue(db);
    const mailer = smtpMailer(p.nodemailer, p.account, async key => {
      const blob = await store.blobs.get(key);
      return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
    });
    const deps: MailDeps = { store, queue, send: mailer.send, now: p.now, oneClickUrl: token => `${address}?leave=${encodeURIComponent(token)}` };
    return { db, queue, mailer, deps };
  }

  /** Sends what is due, unless another run is doing that already. */
  async function work(): Promise<void> {
    const { queue, mailer, deps } = open();
    try {
      if ((await queue.state()).on && await queue.begin()) await runMail(deps);
    } catch (err) {
      console.error('school-mail:', err instanceof Error ? err.message : err);
    } finally {
      mailer.close();
    }
  }

  async function leave(req: Request, token: string): Promise<Response> {
    const { queue } = open();
    // Looking at the link must not change anything: programs that check emails open every link.
    if (req.method === 'GET') {
      const { siteUrl } = await queue.state();
      return siteUrl ? new Response(null, { status: 302, headers: { Location: leaveLink(siteUrl, token) } })
        : say(200, 'To leave the mailing list, press "Unsubscribe" in your email program, or reply to the email.');
    }
    if (req.method !== 'POST') return say(405, 'Use POST.');
    return await queue.leave(token) ? say(200, 'You are off the mailing list.') : say(404, 'This link is not known.');
  }

  return async req => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
    if (!p.url || !p.publicKey || !p.secretKey) return refuse(500, 'not-configured', 'The function school-mail is missing its Supabase settings.');
    try {
      const token = new URL(req.url).searchParams.get('leave');
      if (token) return await leave(req, token);
      if (req.method !== 'POST') return refuse(405, 'method', 'Use POST.');

      const clock = req.headers.get('x-schola-clock');
      if (clock) {
        const { clockKey } = await open().queue.state();
        if (!same(clock, clockKey)) return refuse(401, 'wrong-key', 'This is not the clock of this project.');
        p.background(work());
        return reply(202, { started: true });
      }

      const authorization = req.headers.get('Authorization') ?? '';
      if (!/^Bearer\s+\S+/i.test(authorization)) return refuse(401, 'signed-out', 'Please sign in again.');
      const caller = p.client(p.publicKey, authorization);
      const may = async (any: readonly Permission[]): Promise<Response | null> => {
        const answers = await Promise.all(any.map(permission => caller.rpc('schola_has_permission', { p: permission })));
        if (answers.every(a => a.error)) return refuse(401, 'signed-out', 'Please sign in again.');
        return answers.some(a => a.data === true) ? null : refuse(403, 'not-allowed', 'Your account may not send this. Nothing was sent.');
      };

      let body: { action?: unknown; siteUrl?: unknown; request?: unknown };
      try { body = await req.json() as typeof body; } catch { return refuse(400, 'bad-request', 'The request was not understood.'); }

      switch (body.action) {
        case 'server': {
          const no = await may(['settings.manage']);
          return no ?? reply(200, p.account ? { state: 'ready', from: p.account.from } : { state: 'no-account' });
        }
        case 'on': {
          const no = await may(['settings.manage']);
          if (no) return no;
          const { queue, mailer } = open();
          if (!p.account) return refuse(400, 'no-account', NO_ACCOUNT);
          const account = await mailer.verify().finally(() => mailer.close());
          if (account.result !== 'sent') return refuse(400, 'account-refused', account.error);
          await queue.switchOn(siteAddress(isText(body.siteUrl, 500) ? body.siteUrl : null), address, p.account.from);
          p.background(work());
          return reply(200, { on: true });
        }
        case 'run': {
          const no = await may(['communications.send', 'registrations.edit']);
          if (no) return no;
          p.background(work());
          return reply(202, { started: true });
        }
        case 'send': {
          const request = readRequest(body.request);
          if (!request) return refuse(400, 'bad-request', 'The request was not understood.');
          const no = await may(MAY_SEND[request.kind]);
          if (no) return no;
          const { db, mailer, deps } = open();
          const login = loginOf(authorization);
          const { data } = await db.from('app_users').select('id').eq('auth_user_id', login).maybeSingle();
          const outcome = await handleRequest(deps, request, (data as { id: string } | null)?.id ?? null).finally(() => mailer.close());
          if (request.kind !== 'test') p.background(work());
          return reply(200, { ...outcome });
        }
        default: return refuse(400, 'bad-request', 'The request was not understood.');
      }
    } catch (err) {
      if (err instanceof DomainError) return refuse(400, err.code, err.message);
      console.error('school-mail:', err instanceof Error ? err.message : err);
      return refuse(500, 'failed', `The function school-mail stopped: ${err instanceof Error ? err.message : 'unknown problem'}`);
    }
  };
}
