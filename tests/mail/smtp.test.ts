// The real mail library against a small mail server on this computer (TLS, with a certificate made for the test).
// Nothing leaves the computer.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type Server } from 'node:tls';
import nodemailer from 'nodemailer';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultSettings } from '../../src/core/defaults';
import { UNCERTAIN } from '../../src/core/mail/smtp';
import { projectKey } from '../../src/server/keys';
import { accountFrom, smtpMailer, type MailAccount, type Nodemailer } from '../../src/server/smtp';

const hasOpenssl = (() => { try { execFileSync('openssl', ['version'], { stdio: 'ignore' }); return true; } catch { return false; } })();

describe('the secrets of the function', () => {
  const from = (o: Record<string, string>) => accountFrom(n => o[n]);
  it('need a name, a password and a server, which is known for Gmail', () => {
    expect(from({})).toBeNull();
    expect(from({ MAIL_USER: 'a@example.org', MAIL_PASSWORD: 'x' })).toBeNull();
    expect(from({ MAIL_USER: 'a@gmail.com', MAIL_PASSWORD: 'abcd efgh ijkl mnop' })).toEqual({ host: 'smtp.gmail.com', port: 465, user: 'a@gmail.com', password: 'abcdefghijklmnop', from: 'a@gmail.com' });
    expect(from({ MAIL_USER: 'login7', MAIL_PASSWORD: 'x y', MAIL_HOST: 'mail.example.org' })).toBeNull();
    expect(from({ MAIL_USER: 'login7', MAIL_PASSWORD: 'x y', MAIL_HOST: 'mail.example.org', MAIL_FROM: 'school@example.org', MAIL_PORT: '2465' }))
      .toEqual({ host: 'mail.example.org', port: 2465, user: 'login7', password: 'x y', from: 'school@example.org' });
  });
  it('take the new keys of a project first, and the older ones while there are any', () => {
    const key = (o: Record<string, string>) => projectKey(n => o[n], 'LIST', 'OLD');
    expect(key({ LIST: '{"default": "new", "other": "x"}', OLD: 'old' })).toBe('new');
    expect(key({ LIST: '{"mine": "new"}' })).toBe('new');
    expect(key({ LIST: 'nonsense', OLD: 'old' })).toBe('old');
    expect(key({})).toBe('');
  });
});

describe.skipIf(!hasOpenssl)('handing emails to a mail account', () => {
  const dir = mkdtempSync(join(tmpdir(), 'schola-smtp-'));
  let server: Server;
  const got: { to: string; body: string }[] = [];
  const account: MailAccount = { host: 'localhost', port: 465, user: 'school@example.org', password: 'right', from: 'school@example.org' };
  const settings = { ...defaultSettings(), org: { name: 'Example School', email: 'office@example.org' } };
  const content = { subject: 'Hello', text: 'Dear Ana', html: '<p>Dear Ana</p>' };

  beforeAll(async () => {
    const openssl = (...args: string[]) => execFileSync('openssl', args, { cwd: dir, stdio: 'ignore' });
    writeFileSync(join(dir, 'ext'), 'subjectAltName=DNS:localhost\nbasicConstraints=CA:FALSE\n');
    openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '2', '-subj', '/CN=Test only');
    openssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'key.pem', '-out', 'csr.pem', '-subj', '/CN=localhost');
    openssl('x509', '-req', '-in', 'csr.pem', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'cert.pem', '-days', '2', '-extfile', 'ext');
    server = createServer({ key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) }, socket => {
      let text = '';
      let to = '';
      let inBody = false;
      const say = (t: string) => socket.write(`${t}\r\n`);
      socket.on('error', () => undefined);
      say('220 test');
      socket.on('data', d => {
        text += d.toString('latin1');
        for (;;) {
          const end = text.indexOf(inBody ? '\r\n.\r\n' : '\r\n');
          if (end < 0) return;
          const line = text.slice(0, end);
          text = text.slice(end + (inBody ? 5 : 2));
          if (inBody) {
            inBody = false;
            if (to.includes('cut@')) { socket.destroy(); return; }
            got.push({ to, body: line });
            say('250 ok');
          } else if (/^EHLO/i.test(line)) socket.write('250-localhost\r\n250 AUTH PLAIN\r\n');
          else if (/^AUTH/i.test(line)) say(Buffer.from(line.split(' ')[2], 'base64').toString().endsWith('\0right') ? '235 ok' : '535 5.7.8 Username and Password not accepted');
          else if (/^RCPT/i.test(line)) {
            to = line;
            say(to.includes('gone@') ? '550 5.1.1 no such user' : to.includes('busy@') ? '450 4.2.1 busy' : to.includes('limit@') ? '550 5.4.5 Daily user sending limit exceeded' : '250 ok');
          } else if (/^DATA/i.test(line)) {
            if (to.includes('early@')) { socket.destroy(); return; }
            inBody = true;
            say('354 go');
          } else say('250 ok');
        }
      });
    });
    await new Promise<void>(done => { server.listen(0, '127.0.0.1', done); });
  });
  afterAll(() => { server?.close(); rmSync(dir, { recursive: true }); });

  /** The library as the function uses it, but to the server on this computer. */
  const here: Nodemailer = {
    createTransport: o => (nodemailer as Nodemailer).createTransport({ ...o, host: '127.0.0.1', port: (server.address() as AddressInfo).port, tls: { ca: readFileSync(join(dir, 'ca.pem')), servername: 'localhost' } }),
  };
  const mailer = (password = 'right') => smtpMailer(here, { ...account, password }, async key => (key === 'k1' ? new TextEncoder().encode('%PDF') : null));

  it('sends with the school as sender, both forms of the text, files, and a way out for the mailing list', async () => {
    const m = mailer();
    expect(await m.verify()).toEqual({ result: 'sent' });
    expect(await m.send({
      to: { name: 'Ana Sample', email: 'ana@example.org' }, settings, unsubscribe: { web: 'https://a.example.org/#/x', oneClick: 'https://b.example.org/?leave=t' },
      content: { ...content, attachments: [{ name: 'my-classes.ics', type: 'text/calendar; charset=utf-8; method=PUBLISH', text: 'BEGIN:VCALENDAR' }, { name: 'posters.pdf', type: 'application/pdf', blobKey: 'k1' }] },
    })).toEqual({ result: 'sent' });
    const { body } = got.at(-1)!;
    for (const t of ['From: Example School <school@example.org>', 'To: Ana Sample <ana@example.org>', 'Reply-To: office@example.org', 'List-Unsubscribe: <https://b.example.org/?leave=t>',
      'List-Unsubscribe-Post: List-Unsubscribe=One-Click', 'text/plain', 'text/html', 'filename=my-classes.ics', 'method=PUBLISH', 'filename=posters.pdf', 'JVBERg==']) expect(body).toContain(t);
    expect(await m.send({ to: { name: '', email: 'ana@example.org' }, settings, unsubscribe: null, content: { ...content, attachments: [{ name: 'a.pdf', type: 'application/pdf', blobKey: 'gone' }] } }))
      .toEqual({ result: 'later', error: 'The file “a.pdf” is no longer there.' });
    m.close();
  });

  it('tells apart what is refused, busy, over the limit, certainly not sent, and not certain', async () => {
    const m = mailer();
    const to = async (name: string) => (await m.send({ to: { name: '', email: `${name}@example.org` }, settings, unsubscribe: null, content }));
    expect(await to('gone')).toMatchObject({ result: 'refused' });
    expect(await to('busy')).toMatchObject({ result: 'later' });
    expect(await to('limit')).toMatchObject({ result: 'stop' });
    expect(await to('early')).toMatchObject({ result: 'stop' });
    expect(await to('cut')).toEqual({ result: 'uncertain', error: UNCERTAIN });
    expect(await to('ana')).toEqual({ result: 'sent' });
    m.close();
  });

  it('says that the password is wrong, or that no account was entered', async () => {
    const m = mailer('wrong');
    const r = await m.verify();
    expect(r.result === 'stop' && r.error).toContain('did not accept the name or the password');
    m.close();
    expect(await smtpMailer(here, null, async () => null).verify()).toMatchObject({ result: 'stop', error: expect.stringContaining('MAIL_PASSWORD') as string });
  });
});
