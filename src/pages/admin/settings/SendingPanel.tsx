/**
 * The switch for the school's emails, kept by the server and not among the
 * settings: a restored backup never starts sending. Before it is switched on,
 * the screen says exactly what will go out by itself.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Power, RefreshCw, Send } from 'lucide-react';
import { recordAudit } from '../../../core/audit';
import { describeError } from '../../../core/errors';
import { nextWeekly } from '../../../core/mail/due';
import { siteAddress } from '../../../core/mail/links';
import { DAILY_LIMIT, type MailServer } from '../../../core/mail/types';
import type { Settings } from '../../../core/model';
import { useAuth, useQuery, useStore } from '../../../core/react';
import { formatShortDate, formatTime } from '../../../core/schedule';
import { weeklyRecipients } from '../../../core/weekly';
import { ConfirmDialog, Notice, TextField, useSave } from '../../../ui';
import { LongList } from '../mail/LongList';
import { useSend, useSending } from '../mail/useSending';

const moment = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

export function SendingPanel({ settings, unsaved }: { settings: Settings; unsaved: boolean }) {
  const sending = useSending();
  if (!sending.mail) {
    return (
      <Notice tone="info" title="You send the emails yourself">
        Where the school's records are kept now, no server can send emails. Schola prepares every email, and you send it from your own email
        program. For emails that go out by themselves, the records must be in the online (Supabase) storage mode.
      </Notice>
    );
  }
  return <Switch settings={settings} unsaved={unsaved} sending={sending} mail={sending.mail} />;
}

function Switch({ settings, unsaved, sending, mail }: { settings: Settings; unsaved: boolean; sending: ReturnType<typeof useSending>; mail: NonNullable<ReturnType<typeof useSending>['mail']> }) {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const people = useQuery('people');
  const [server, setServer] = useState<MailServer | { state: 'error'; why: string } | null>(null);
  const [asking, setAsking] = useState<'on' | 'off' | null>(null);
  const [busy, setBusy] = useState(false);
  const [testTo, setTestTo] = useState(user?.email ?? '');
  const test = useSend();

  const look = useCallback(async () => {
    setServer(null);
    try { setServer(await mail.server()); } catch (err) { setServer({ state: 'error', why: describeError(err) }); }
  }, [mail]);
  useEffect(() => { void look(); }, [look]);

  const c = settings.communications;
  const { status } = sending;
  const site = siteAddress(typeof window === 'undefined' ? null : window.location.href);
  const list = useMemo(() => weeklyRecipients(people.data).recipients.length, [people.data]);
  const weekly = c.weeklyEmailEnabled ? nextWeekly(settings, new Date()) : null;

  const turn = async (on: boolean) => {
    setAsking(null);
    setBusy(true);
    const r = await save(() => (on ? mail.switchOn(site) : mail.switchOff()), on ? 'Sending is switched on.' : 'Sending is switched off. Nothing goes out any more.');
    if (r.ok) await recordAudit(store, user, { action: 'settings', collection: 'settings', summary: on ? 'Switched the sending of emails on.' : 'Switched the sending of emails off.' });
    setBusy(false);
    sending.reload();
  };

  if (sending.loading) return <p role="status" className="text-base">Asking whether the server can send emails…</p>;
  if (sending.error || !status) return <Notice tone="warning" title="Whether the server sends emails is not known" action={<button type="button" className="btn-secondary" onClick={sending.reload}>Ask again</button>}>{sending.error}</Notice>;

  const ready = server?.state === 'ready';
  return (
    <section className="border-2 border-gray-300 rounded-xl p-4 space-y-4" aria-labelledby="sending-heading">
      <h2 id="sending-heading" className="text-xl font-semibold text-gray-900">Sending is {status.on ? 'on' : 'off'}</h2>
      {status.problem && <Notice tone={status.on ? 'danger' : 'warning'} title={status.on ? 'The mail account did not take the last emails' : 'Why it is off'}>{status.problem}</Notice>}

      {status.on ? (
        <>
          <dl className="text-base grid gap-x-6 gap-y-1 sm:grid-cols-[auto_1fr]">
            {([
              ['Emails come from', status.from ?? 'The school\'s mail account'],
              ['Switched on', status.since ? moment(status.since) : 'Not known'],
              ['Sent in the last 24 hours', `${status.sentLastDay} of at most ${c.dailyLimit ?? DAILY_LIMIT}`],
              ['Waiting', String(status.waiting)],
              ['Could not be delivered', String(status.failed)],
              ['The server last looked', status.lastRunAt ? moment(status.lastRunAt) : 'Not yet; give it two minutes'],
            ] as const).map(([k, v]) => <div key={k} className="contents"><dt className="font-semibold">{k}</dt><dd className="[overflow-wrap:anywhere]">{v}</dd></div>)}
          </dl>
          {!status.clock && (
            <Notice tone="warning" title="Emails do not go out by themselves">
              The clock that wakes the server every minute is not set in this Supabase project. What you send with a button still goes out.
              Part 4b of the Supabase setup guide, step F, says how to set the clock.
            </Notice>
          )}
          {!status.siteUrl && <Notice tone="info">The emails have no links to the school's website, because sending was not switched on from a public web address. To add them, open Schola at its web address, switch sending off and on again.</Notice>}
        </>
      ) : (
        <>
          {server === null && <p role="status" className="text-base">Looking whether everything is installed…</p>}
          {server?.state === 'missing' && <Notice tone="info" title="Not installed yet">The function “school-mail” does not answer in this Supabase project. Part 4b of the Supabase setup guide says, step by step, how to install it. Until then you send the emails yourself.</Notice>}
          {server?.state === 'no-account' && <Notice tone="warning" title="The mail account is missing">The function “school-mail” is installed. Now enter the school's mail account as secrets in Supabase (MAIL_USER and MAIL_PASSWORD): Part 4b of the Supabase setup guide, step D.</Notice>}
          {server?.state === 'error' && <Notice tone="danger" title="The server answered with a problem">{server.why}</Notice>}
          {ready && <p className="text-base">Everything is installed. Emails will come from <strong>{server.from}</strong>. Send yourself a test first.</p>}
        </>
      )}

      {c.weeklyEmailEnabled && (ready || status.on) && <LongList addresses={list} limit={c.dailyLimit ?? DAILY_LIMIT} />}

      {(ready || status.on) && (
        <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); void test.send({ kind: 'test', to: testTo.trim() }); }}>
          <TextField label="Send a test to" type="email" className="w-full sm:w-80" value={testTo} onChange={e => setTestTo(e.target.value)} />
          <button type="submit" className="btn-secondary" disabled={test.busy || !testTo.trim()}><Send className="w-5 h-5" aria-hidden="true" />{test.busy ? 'Sending…' : 'Send the test'}</button>
        </form>
      )}

      <p className="flex flex-wrap items-center gap-3">
        {status.on
          ? <button type="button" className="btn-danger" disabled={busy} onClick={() => setAsking('off')}><Power className="w-5 h-5" aria-hidden="true" />Switch sending off</button>
          : ready && <button type="button" className="btn-primary" disabled={busy || unsaved} onClick={() => setAsking('on')}><Power className="w-5 h-5" aria-hidden="true" />{busy ? 'Trying the mail account…' : 'Switch sending on…'}</button>}
        <button type="button" className="btn-ghost" onClick={() => { sending.reload(); void look(); }}><RefreshCw className="w-5 h-5" aria-hidden="true" />Look again</button>
        {unsaved && !status.on && ready && <span className="text-base">Save your changes first.</span>}
      </p>

      {asking === 'on' && (
        <ConfirmDialog title="Switch sending on?" confirmLabel="Yes, switch it on" cancelLabel="Not yet" onCancel={() => setAsking(null)} onConfirm={() => void turn(true)}>
          <p>From now on the following goes out by itself, to real people:</p>
          <ul className="list-disc pl-6 space-y-1">
            {c.confirmations !== false && <li>A confirmation to everybody who registers from now on, two minutes after the registration comes in.</li>}
            {weekly && <li>The weekly email to {list} {list === 1 ? 'address' : 'addresses'}, next on {formatShortDate(weekly.date)} at {formatTime(c.weeklyEmailTime)}.</li>}
            {!!c.remindDaysBefore && <li>A reminder to everybody with a place, {c.remindDaysBefore === 1 ? 'the day' : `${c.remindDaysBefore} days`} before each meeting.</li>}
            {c.confirmations === false && !weekly && !c.remindDaysBefore && <li>Nothing. Only what staff send with a button.</li>}
          </ul>
          <p>Registrations from before now are not emailed. You can send those on the Confirmations screen.</p>
          {site ? <p>Links in the emails lead to {site}.</p> : <p>This copy of Schola does not run on a public web address, so the emails will have no links, and nobody can leave the mailing list with one press.</p>}
        </ConfirmDialog>
      )}
      {asking === 'off' && (
        <ConfirmDialog title="Switch sending off?" confirmLabel="Yes, switch it off" cancelLabel="No, leave it on" destructive onCancel={() => setAsking(null)} onConfirm={() => void turn(false)}>
          <p>Nothing goes out any more, at once. {status.waiting > 0 && `${status.waiting} waiting ${status.waiting === 1 ? 'email stays' : 'emails stay'} in the queue and would go out when sending is switched on again, unless it is too late for them by then.`}</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
