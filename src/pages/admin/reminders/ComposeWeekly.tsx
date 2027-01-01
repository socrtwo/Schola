import { useMemo, useState } from 'react';
import { CheckCircle2, Mail, Pin, Send } from 'lucide-react';
import { Link } from 'react-router-dom';
import { nextWeekly } from '../../../core/mail/due';
import { sendableAddress } from '../../../core/mail/needs';
import { UNSUBSCRIBE_MARK } from '../../../core/mail/marks';
import { DAILY_LIMIT } from '../../../core/mail/types';
import { SETTINGS_ID, type Settings } from '../../../core/model';
import { useAction, useAuth, useCanSeeEmail, useQuery, useStore } from '../../../core/react';
import { formatShortDate, formatTime, weekContaining } from '../../../core/schedule';
import { isISODate, localISODate } from '../../../core/text';
import {
  buildWeeklyEmail, defaultEmailWeek, mailtoHref, weekLabel, weeklyRecipients,
} from '../../../core/weekly';
import { ConfirmDialog, Notice, TextAreaField, TextField, useSave, useToast } from '../../../ui';
import { MailPreview } from '../mail/MailPreview';
import { SendDialog } from '../mail/SendDialog';
import type { Sending } from '../mail/useSending';
import { LongList } from '../mail/LongList';
import { registerAddress } from '../posters/registerAddress';
import { fileSlug } from '../../../core/text';
import { ExportButton, LoadError, useCsvExport } from '../reports/shared';
import { CopyBox, CopyButton } from './CopyBox';
import { logHandedOffWeekly } from './logMessage';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** Above this many addresses a mailto: link is not offered (mail programs choke on long links). */
const MAILTO_MAX_PEOPLE = 50;

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

/**
 * "This week at <school>": choose the week, check the wording, and send it
 * from the school's account when the server sends emails. Otherwise copy the
 * addresses and the text into your own email program, then record that you
 * sent it: Schola never claims to have sent what it did not.
 */
export function ComposeWeekly({ settings, sending }: { settings: Settings; sending: Sending }) {
  const store = useStore();
  const { user } = useAuth();
  const run = useAction();
  const toast = useToast();
  const exportCsv = useCsvExport();
  // Email addresses only (people.viewContact or people.viewEmail): nothing else about people is needed here.
  const canSeeEmail = useCanSeeEmail();
  const today = localISODate();
  const coming = defaultEmailWeek(today, settings.communications.weeklyEmailDay, settings.weekStartsOn);

  const [weekDay, setWeekDay] = useState<string | null>(null);
  const [subjectDraft, setSubjectDraft] = useState<string | null>(null);
  const [introDraft, setIntro] = useState<string | null>(null);
  const [sendNow, setSendNow] = useState(false);
  const save = useSave();
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [recorded, setRecorded] = useState<string | null>(null);

  const week = weekDay && isISODate(weekDay) ? weekContaining(weekDay, settings.weekStartsOn) : coming;
  const { communications } = settings;
  /** Kept for the email that goes out by itself. */
  const kept = communications.weeklyNote?.week === week.start ? communications.weeklyNote.text : '';
  const intro = introDraft ?? kept;
  const next = communications.weeklyEmailEnabled ? nextWeekly(settings, new Date()) : null;
  const offerings = useQuery('offerings', { where: { status: 'published' } });
  const presenters = useQuery('presenters');
  const venues = useQuery('venues');
  const sessions = useQuery('sessions', { where: { date: { gte: week.start, lte: week.end } } });
  const peopleQ = useQuery('people');
  const messages = useQuery('messages', { where: { purpose: 'weekly' } });
  const register = registerAddress(window.location, store.capabilities, settings);

  const email = useMemo(() => buildWeeklyEmail({
    org: settings.org,
    offeringKinds: settings.offeringKinds,
    week,
    offerings: offerings.data,
    presenters: presenters.data,
    venues: venues.data,
    sessions: sessions.data,
    registerUrl: sending.on && sending.status?.siteUrl && settings.registration.publicFormEnabled ? `${sending.status.siteUrl}#/register` : register.url,
    intro,
    ...(sending.on && sending.status?.siteUrl ? { unsubscribeUrl: UNSUBSCRIBE_MARK } : {}),
  }), [settings, sending.on, sending.status?.siteUrl, week.start, week.end, offerings.data, presenters.data, venues.data, sessions.data, register.url, intro]);
  const subject = subjectDraft ?? email.subject;
  const { recipients, skipped } = useMemo(() => weeklyRecipients(peopleQ.data), [peopleQ.data]);
  const addresses = recipients.map(r => r.email);
  const href = canSeeEmail && recipients.length <= MAILTO_MAX_PEOPLE ? mailtoHref(addresses, subject, email.text) : null;
  const alreadyRecorded = messages.data.filter(m => m.subject === subject).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];

  const loadError = offerings.error ?? presenters.error ?? venues.error ?? peopleQ.error ?? sessions.error;
  const skippedTotal = skipped.optedOut + skipped.noEmail + skipped.invalidEmail;

  const record = async () => {
    setSaving(true);
    setFailure(null);
    const outcome = await run(() => logHandedOffWeekly(store, user, {
      subject, recipientCount: recipients.length, termId: settings.currentTermId, offeringIds: email.offeringIds,
    }));
    setSaving(false);
    setConfirming(false);
    if (!outcome.ok || !outcome.value) {
      setFailure(outcome.error ?? 'Something went wrong. Nothing was saved.');
      return;
    }
    const text = `Recorded: you sent “${subject}” to ${people(recipients.length)} from your own email program. It is listed on the History tab.`;
    setRecorded(text);
    toast.success(text);
    if (!outcome.value.audited) toast.info('The note was saved, but the entry in the audit trail could not be written.');
  };

  return (
    <div className="space-y-8">
      {sending.on && next ? (
        <Notice tone="success" title={`It goes out by itself on ${WEEKDAYS[communications.weeklyEmailDay] ?? 'Sunday'}, ${formatShortDate(next.date)} at ${formatTime(communications.weeklyEmailTime)}`}>
          That email is about {weekLabel(next.week)}. If you send it yourself before then, it does not go out a second time. In a week without
          any meetings it is left out, unless you keep a note for it.
        </Notice>
      ) : sending.on ? (
        <Notice tone="info" title="It does not go out by itself">
          Send it here, or ask an administrator to tick “Send the weekly email by itself” in Settings, under Email.
        </Notice>
      ) : (
        <Notice tone="info" title="You send this email yourself">
          Copy the addresses and the text below into your own email program and send it from there.{' '}
          {sending.mail
            ? <>Schola can send it every {WEEKDAYS[communications.weeklyEmailDay] ?? 'Sunday'} by itself once an administrator has switched sending on in <Link to="/admin/settings?tab=communications" className="underline font-semibold">Settings, under Email</Link>.</>
            : `To have it sent every ${WEEKDAYS[communications.weeklyEmailDay] ?? 'Sunday'} by itself, the school's records must be in the online (Supabase) storage mode.`}
        </Notice>
      )}

      {loadError && <LoadError what="what the email needs" error={loadError} />}

      <section className="card space-y-4" aria-labelledby="weekly-step-1">
        <h2 id="weekly-step-1" className="text-xl font-semibold text-gray-900">1. Which week?</h2>
        <TextField
          label="Any day in the week"
          type="date"
          className="max-w-sm"
          help={`The email lists ${weekLabel(week)}. It starts as the coming week.`}
          value={weekDay ?? week.start}
          onChange={e => { setWeekDay(e.target.value); setSubjectDraft(null); setRecorded(null); }}
        />
      </section>

      <section className="card space-y-4" aria-labelledby="weekly-step-2">
        <h2 id="weekly-step-2" className="text-xl font-semibold text-gray-900">2. Check the email</h2>
        <p className="text-base text-gray-800">
          {email.meetingCount === 0
            ? 'Nothing is scheduled that week. The email will say so.'
            : `It lists ${email.meetingCount} ${email.meetingCount === 1 ? 'meeting' : 'meetings'} of ${email.offeringIds.length} ${email.offeringIds.length === 1 ? 'offering' : 'offerings'}, including every meeting of repeating courses. Cancelled offerings are left out.`}
        </p>
        {register.reason && <p className="text-base text-gray-700">{register.reason}</p>}
        {!sending.on && <TextField label="Subject" value={subject} onChange={e => { setSubjectDraft(e.target.value); setRecorded(null); }} autoComplete="off" />}
        {!sending.on && <CopyButton label="Copy the subject" text={subject} copiedMessage="The subject is copied. Paste it into the subject line." />}
        <TextAreaField label="A note at the top" optional rows={3} value={intro}
          help="For example a reminder about parking or a change of room." onChange={e => setIntro(e.target.value)} />
        {sending.on && next?.week.start === week.start && intro.trim() !== kept.trim() && (
          <button type="button" className="btn-secondary" onClick={() => void save(async () => {
            const weeklyNote = intro.trim() ? { week: week.start, text: intro.trim() } : undefined;
            await store.collection('settings').update(SETTINGS_ID, { communications: { ...communications, weeklyNote } }, { expectedVersion: settings.version });
          }, intro.trim() ? 'The note is kept. It will stand at the top of the email that goes out by itself.' : 'The note is taken off the email that goes out by itself.')}>
            <Pin className="w-5 h-5" aria-hidden="true" />{intro.trim() ? 'Keep this note for the email that goes by itself' : 'Take the kept note away'}
          </button>
        )}
        {sending.on && <MailPreview content={email} tall />}
        {!sending.on && <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-2">
            <CopyBox label="The email as plain text" text={email.text} rows={16} buttonLabel="Copy the email text"
              copiedMessage="The email text is copied. Paste it into the body of your email." />
          </div>
          <div className="space-y-2">
            <p className="field-label" id="weekly-html-label">How it looks with formatting</p>
            <iframe title="Formatted preview of the weekly email" sandbox="" srcDoc={email.html}
              className="w-full h-[26rem] border border-gray-400 rounded-lg bg-white" aria-describedby="weekly-html-label" />
            <CopyButton label="Copy with formatting" text={email.text} html={email.html}
              copiedMessage="The formatted email is copied. Paste it into the body of your email." />
          </div>
        </div>}
      </section>

      <section className="card space-y-4" aria-labelledby="weekly-step-3">
        <h2 id="weekly-step-3" className="text-xl font-semibold text-gray-900">3. Who gets it</h2>
        <p className="text-base text-gray-900">
          <strong>{people(recipients.length)}</strong> have an email address and allow email from the school.
          {skippedTotal > 0 && ` Left out: ${[
            skipped.optedOut ? `${skipped.optedOut} asked not to be emailed` : '',
            skipped.noEmail ? `${skipped.noEmail} have no email address` : '',
            skipped.invalidEmail ? `${skipped.invalidEmail} have an email address that is not valid` : '',
          ].filter(Boolean).join(', ')}.`}
          {recipients.some(r => r.sharedWith.length > 0) && ' People who share an address get one copy.'}
        </p>
        {!canSeeEmail ? (
          <Notice tone="info">
            Your account is not allowed to see email addresses, so the list is not shown. Ask the registrar or an
            administrator to send the email, or to copy the addresses for you.
          </Notice>
        ) : recipients.length === 0 ? (
          <Notice tone="info">Nobody can be emailed yet. People need an email address and must allow email (People screen).</Notice>
        ) : sending.on ? (
          <>
          <LongList addresses={recipients.length} limit={communications.dailyLimit ?? DAILY_LIMIT} />
          <button type="button" className="btn-primary" onClick={() => setSendNow(true)}><Send className="w-5 h-5" aria-hidden="true" />Send it now…</button>
          </>
        ) : (
          <>
            <CopyBox
              label="Email addresses"
              help="Paste these into the BCC (blind copy) box, so people do not see each other's addresses."
              text={addresses.join(', ')}
              buttonLabel="Copy the addresses"
              copiedMessage={`${addresses.length} addresses are copied. Paste them into the BCC box.`}
            />
            <div className="flex flex-wrap gap-3">
              {href ? (
                <a href={href} className="btn-primary">
                  <Mail className="w-5 h-5" aria-hidden="true" />Open in my email program
                </a>
              ) : (
                <p className="text-base text-gray-800 max-w-2xl">
                  The list is too long to open in your email program in one step. Copy the addresses and the text instead.
                </p>
              )}
              <ExportButton label="Download the list (CSV)" onClick={() => exportCsv(
                `weekly-email-recipients-${fileSlug(week.start)}`,
                [['Name', 'Email', 'Also for'], ...recipients.map(r => [r.name, r.email, r.sharedWith.join('; ')])],
              )} />
            </div>
            {href && <p className="text-base text-gray-700">“Open in my email program” fills in the BCC addresses, the subject and the plain text. Check them before pressing Send there.</p>}
          </>
        )}
      </section>

      {!sending.on && <section className="card space-y-4" aria-labelledby="weekly-step-4">
        <h2 id="weekly-step-4" className="text-xl font-semibold text-gray-900">4. After you have sent it</h2>
        <p className="text-base text-gray-800">
          Schola cannot tell whether you pressed Send in your email program. When you have sent the email, record it
          here so others can see it went out.
        </p>
        {alreadyRecorded && (
          <p className="text-base text-amber-900">
            An email with this subject was already recorded on {new Date(alreadyRecorded.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}.
          </p>
        )}
        {failure && (
          <div role="alert" className="border rounded-xl px-4 py-3 text-base bg-red-50 border-red-400 text-red-950">
            <p className="font-semibold">This was not recorded.</p>
            <p>{failure} Try again.</p>
          </div>
        )}
        {recorded && (
          <p role="status" className="flex items-start gap-2 text-base font-semibold text-green-900">
            <CheckCircle2 className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />{recorded}
          </p>
        )}
        <button type="button" className="btn-primary" onClick={() => { setFailure(null); setConfirming(true); }} disabled={saving}>
          <CheckCircle2 className="w-5 h-5" aria-hidden="true" />I have sent this email
        </button>
      </section>}

      {sendNow && (
        <SendDialog title={`Send “${email.subject}”?`} sending={sending} content={() => email}
          to={{ to: recipients.filter(r => sendableAddress(r.email)).map(r => ({ personId: r.personId, name: r.name, email: r.email })), cannot: [] }}
          request={() => ({ kind: 'weekly', weekStart: week.start, note: intro.trim() })}
          onOwn={async () => (await save(() => logHandedOffWeekly(store, user, { subject: email.subject, recipientCount: recipients.length, termId: settings.currentTermId, offeringIds: email.offeringIds }), 'Noted in the history.')).ok}
          onClose={() => setSendNow(false)} />
      )}

      {confirming && (
        <ConfirmDialog
          title="Record that you sent this email?"
          confirmLabel={saving ? 'Recording…' : 'Yes, I sent it'}
          cancelLabel="Not yet"
          onConfirm={() => { if (!saving) void record(); }}
          onCancel={() => setConfirming(false)}
        >
          <p>“{subject}” to {people(recipients.length)}, sent by you from your own email program.</p>
          <p>Schola did not send it. This only notes in the history that you did.</p>
          {alreadyRecorded && <p className="font-semibold">This week's email was already recorded once. Record it again only if you sent it a second time.</p>}
        </ConfirmDialog>
      )}
    </div>
  );
}
