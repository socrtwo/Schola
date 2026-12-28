import { useMemo, useState } from 'react';
import { CheckCircle2, Mail } from 'lucide-react';
import type { Settings } from '../../../core/model';
import { useAction, useAuth, useCanSeeEmail, useQuery, useStore } from '../../../core/react';
import { formatTime, weekContaining } from '../../../core/schedule';
import { isISODate, localISODate } from '../../../core/text';
import {
  buildWeeklyEmail, defaultEmailWeek, mailtoHref, weekLabel, weeklyRecipients,
} from '../../../core/weekly';
import { ConfirmDialog, Notice, TextAreaField, TextField, useToast } from '../../../ui';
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
 * Prepare "This week at <school>": choose the week, check the wording, copy
 * the addresses and the text into your own email program, then record that
 * you sent it. Schola never claims to have sent anything itself.
 */
export function ComposeWeekly({ settings }: { settings: Settings }) {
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
  const [intro, setIntro] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [recorded, setRecorded] = useState<string | null>(null);

  const week = weekDay && isISODate(weekDay) ? weekContaining(weekDay, settings.weekStartsOn) : coming;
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
    registerUrl: register.url,
    intro,
  }), [settings, week.start, week.end, offerings.data, presenters.data, venues.data, sessions.data, register.url, intro]);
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
      <Notice tone="info" title="Schola does not send this email for you yet">
        Copy the addresses and the text below into your own email program and send it from there.
        Automatic sending every {WEEKDAYS[settings.communications.weeklyEmailDay] ?? 'Sunday'} needs the online (Supabase)
        storage mode and will arrive in a later version.
        {settings.communications.weeklyEmailEnabled && ` Your settings ask for it at ${formatTime(settings.communications.weeklyEmailTime)}; until then, please send it by hand.`}
      </Notice>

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
        <TextField label="Subject" value={subject} onChange={e => { setSubjectDraft(e.target.value); setRecorded(null); }} autoComplete="off" />
        <CopyButton label="Copy the subject" text={subject} copiedMessage="The subject is copied. Paste it into the subject line." />
        <TextAreaField label="A note at the top" optional rows={3} value={intro}
          help="For example a reminder about parking or a change of room." onChange={e => setIntro(e.target.value)} />
        <div className="grid gap-6 lg:grid-cols-2">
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
        </div>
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

      <section className="card space-y-4" aria-labelledby="weekly-step-4">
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
      </section>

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
