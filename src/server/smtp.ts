/** Hands emails to the school's own mail account (any provider) over SMTP. */
import type { Transport } from '../core/mail/engine';
import { smtpResult, type SendResult } from '../core/mail/smtp';
import type { MailAttachment } from '../core/mail/types';
import type { Settings } from '../core/model';
import { schoolName } from '../core/weekly';

export interface MailAccount { host: string; port: number; user: string; password: string; from: string }

/** What Schola uses of the library nodemailer. */
export interface Nodemailer {
  createTransport(options: Record<string, unknown>): {
    sendMail(mail: Record<string, unknown>): Promise<unknown>;
    verify(): Promise<unknown>;
    close(): void;
  };
}

/** From the function's secrets; null while they were not entered. */
export function accountFrom(secret: (name: string) => string | undefined): MailAccount | null {
  const get = (name: string) => secret(name)?.trim() ?? '';
  const user = get('MAIL_USER');
  // Google shows its app passwords in four groups, and the spaces get copied along.
  const password = get('MAIL_PASSWORD');
  const host = get('MAIL_HOST') || (/@gmail\.com$/i.test(user) ? 'smtp.gmail.com' : '');
  const from = get('MAIL_FROM') || (user.includes('@') ? user : '');
  if (!user || !password || !host || !from) return null;
  return { host, port: Number(get('MAIL_PORT')) || 465, user, password: /(^|\.)(gmail|googlemail|google)\.com$/i.test(host) ? password.replace(/\s/g, '') : password, from };
}

export const NO_ACCOUNT = 'No mail account was entered yet: the secrets MAIL_USER, MAIL_PASSWORD and MAIL_HOST are missing in Supabase.';

export interface Mailer { send: Transport; verify(): Promise<SendResult>; close(): void }

export function smtpMailer(nodemailer: Nodemailer, account: MailAccount | null, file: (blobKey: string) => Promise<Uint8Array | null>): Mailer {
  if (!account) {
    const stop: SendResult = { result: 'stop', error: NO_ACCOUNT };
    return { send: async () => stop, verify: async () => stop, close: () => undefined };
  }
  // True once the whole email went to the mail account: after that, a broken connection does not mean that it was not sent.
  let handedOver = false;
  const quiet = () => undefined;
  const transport = nodemailer.createTransport({
    host: account.host, port: account.port, secure: account.port === 465, requireTLS: account.port !== 465,
    auth: { user: account.user, pass: account.password },
    pool: true, maxConnections: 1, maxMessages: 100, disableFileAccess: true, disableUrlAccess: true,
    connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
    logger: { level: quiet, trace: quiet, debug: quiet, warn: quiet, error: quiet, fatal: quiet, info: (e: { tnx?: string }) => { if (e?.tnx === 'message') handedOver = true; } },
  });

  const attach = async (a: MailAttachment) => {
    if ('text' in a) return { filename: a.name, contentType: a.type, content: a.text };
    const bytes = await file(a.blobKey);
    if (!bytes) throw new Error(`The file “${a.name}” is no longer there.`);
    return { filename: a.name, contentType: a.type, content: bytes };
  };

  return {
    async send({ to, content, settings, unsubscribe }) {
      let attachments;
      try {
        attachments = await Promise.all((content.attachments ?? []).map(attach));
      } catch (err) {
        return { result: 'later', error: err instanceof Error ? err.message : String(err) };
      }
      const links = [unsubscribe?.oneClick ?? unsubscribe?.web].filter(Boolean).map(l => `<${l}>`);
      handedOver = false;
      try {
        await transport.sendMail({
          from: { name: senderName(settings), address: account.from }, to: to.name ? { name: to.name, address: to.email } : to.email,
          replyTo: settings.communications.replyTo?.trim() || settings.org.email?.trim() || undefined,
          subject: content.subject, text: content.text, html: content.html, attachments,
          headers: {
            // So that "I am away" answers do not come back.
            'Auto-Submitted': 'auto-generated',
            ...(links.length ? { 'List-Unsubscribe': links.join(', ') } : {}),
            ...(unsubscribe?.oneClick ? { 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : {}),
          },
        });
        return { result: 'sent' };
      } catch (err) {
        return smtpResult(err, handedOver);
      }
    },
    async verify() {
      try { await transport.verify(); return { result: 'sent' }; } catch (err) { return smtpResult(err); }
    },
    close: () => transport.close(),
  };
}

const senderName = (s: Settings): string => s.communications.fromName?.trim() || s.org.name?.trim() || schoolName(s.org);
