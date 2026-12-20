import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ClipboardCheck, Mail, MessageSquare, RotateCcw, UserPlus } from 'lucide-react';
import { isISODate } from '../../domain/text';
import type { ReminderLog } from '../../domain/types';
import { listAttachments } from '../../store/attachments';
import { activeCourses, enrolledCount } from '../../store/enrollments';
import { useDb } from '../../store/hooks';
import { logReminder } from '../../store/misc';
import {
  CheckboxField, ConfirmDialog, EmptyState, Notice, SelectField, Stat, TextAreaField, TextField, useSave,
} from '../../ui';
import { byTitle, dayTimeLabel } from '../offerings/shared';
import { CopyBox, CopyFromField } from './CopyBox';
import {
  buildMailtoLinks, buildRecipients, CHANNEL_WORDS, contactDetails, distinctLabels, mondayOf, phoneGroups,
  searchPeople, smsHref, sourceWords, suggest, TEMPLATES, uniqueEmails,
  type FileNames, type Recipient, type TemplateId,
} from './recipients';

type Channel = ReminderLog['channel'];
type Files = { state: 'loading' } | { state: 'ready'; names: FileNames } | { state: 'failed' };

const people = (n: number): string => `${n} ${n === 1 ? 'person' : 'people'}`;

/** What was prepared, in the words used on the button and in the log. */
const PREPARED_WORDS: Record<Channel, string> = {
  email: 'an email',
  sms: 'a text message',
  both: 'an email and a text message',
};

/**
 * Prepare a reminder: who it is for, what it says, and the links that hand it
 * to this device's own mail and messages apps. Nothing is sent from here, and
 * the application never learns whether anything was sent.
 */
export function ComposeTab() {
  const db = useDb();
  const save = useSave();
  const findRef = useRef<HTMLDivElement>(null);

  const [selected, setSelected] = useState<string[]>([]);
  const [includeContacts, setIncludeContacts] = useState(true);
  /** Keys of people added one at a time. */
  const [extraKeys, setExtraKeys] = useState<string[]>([]);
  /** Keys of people left out by unticking them. */
  const [excluded, setExcluded] = useState<string[]>([]);
  const [findText, setFindText] = useState('');
  const [findNote, setFindNote] = useState('');
  const [weekStart, setWeekStart] = useState(() => mondayOf());
  const [template, setTemplate] = useState<TemplateId>('weekly');
  const [askTemplate, setAskTemplate] = useState<TemplateId | null>(null);
  // null = follow the suggested wording as the choices above change.
  const [subjectDraft, setSubjectDraft] = useState<string | null>(null);
  const [bodyDraft, setBodyDraft] = useState<string | null>(null);
  const [smsDraft, setSmsDraft] = useState<string | null>(null);
  const [channel, setChannel] = useState<Channel>('email');
  const [recordError, setRecordError] = useState<string | null>(null);
  const [recorded, setRecorded] = useState<string | null>(null);
  const [opened, setOpened] = useState<string[]>([]);
  const [files, setFiles] = useState<Files>({ state: 'loading' });
  const lastRecord = useRef<{ key: string; at: number } | null>(null);

  // Names of the files attached to offerings, to mention them in the message.
  useEffect(() => {
    let alive = true;
    listAttachments()
      .then(all => {
        if (!alive) return;
        const names: FileNames = {};
        for (const a of [...all].reverse()) (names[a.courseId] ??= []).push(a.name);
        setFiles({ state: 'ready', names });
      })
      .catch(() => { if (alive) setFiles({ state: 'failed' }); });
    return () => { alive = false; };
  }, []);

  const offerings = useMemo(() => activeCourses(db).sort(byTitle), [db]);
  const chosen = useMemo(() => offerings.filter(c => selected.includes(c.id)), [offerings, selected]);
  const chosenIds = useMemo(() => chosen.map(c => c.id), [chosen]);
  const useContacts = includeContacts && db.contacts.length > 0;

  /** Everyone the choices cover, ticked or not. */
  const candidates = useMemo(
    () => buildRecipients(db, { courseIds: chosenIds, includeContacts: useContacts, extraKeys }),
    [db, chosenIds, useContacts, extraKeys],
  );
  const labels = useMemo(() => distinctLabels(candidates), [candidates]);
  const recipients = useMemo(() => candidates.filter(r => !excluded.includes(r.key)), [candidates, excluded]);
  const leftOut = candidates.length - recipients.length;

  const withEmail = recipients.filter(r => r.email);
  const withPhone = recipients.filter(r => r.smsNumber);
  const noEmail = recipients.filter(r => !r.email);
  const noPhone = recipients.filter(r => !r.smsNumber);
  const neither = recipients.filter(r => !r.email && !r.smsNumber);
  const addresses = useMemo(() => uniqueEmails(recipients), [recipients]);
  const numbers = useMemo(() => phoneGroups(recipients, labels), [recipients, labels]);

  const found = useMemo(() => searchPeople(db, findText), [db, findText]);
  const foundLabels = useMemo(() => distinctLabels(found.matches), [found]);

  const fileNames = useMemo<FileNames>(() => (files.state === 'ready' ? files.names : {}), [files]);
  const chosenFileCount = chosen.reduce((n, c) => n + (fileNames[c.id]?.length ?? 0), 0);

  const suggested = useMemo(
    () => suggest(template, db.settings, chosen, weekStart, fileNames),
    [template, db.settings, chosen, weekStart, fileNames],
  );
  const subject = subjectDraft ?? suggested.subject;
  const body = bodyDraft ?? suggested.body;
  const sms = smsDraft ?? suggested.sms;
  const edited = subjectDraft !== null || bodyDraft !== null || smsDraft !== null;

  const plan = useMemo(() => buildMailtoLinks(addresses, subject, body), [addresses, subject, body]);

  /** Any change to who or what makes the last "recorded" confirmation out of date. */
  const touched = () => { setRecorded(null); setRecordError(null); };

  const toggleOffering = (id: string, on: boolean) => {
    setSelected(list => (on ? [...list.filter(x => x !== id), id] : list.filter(x => x !== id)));
    touched();
  };

  const togglePerson = (key: string, on: boolean) => {
    setExcluded(list => (on ? list.filter(k => k !== key) : [...list.filter(k => k !== key), key]));
    touched();
  };

  const addPerson = (r: Recipient, label: string) => {
    setExtraKeys(list => (list.includes(r.key) ? list : [...list, r.key]));
    setExcluded(list => list.filter(k => k !== r.key));
    setFindText('');
    setFindNote(`Added ${label}. They are ticked in the list of people chosen below.`);
    touched();
    findRef.current?.querySelector<HTMLElement>('input')?.focus();
  };

  const resetWording = () => { setSubjectDraft(null); setBodyDraft(null); setSmsDraft(null); };

  const chooseTemplate = (id: TemplateId) => {
    if (id === template) return;
    if (edited) setAskTemplate(id);
    else setTemplate(id);
  };

  const markOpened = (href: string) => setOpened(list => (list.includes(href) ? list : [...list, href]));

  const record = () => {
    setRecorded(null);
    if (recipients.length === 0) {
      setRecordError('There is nobody to record yet. Choose who the reminder is for in step 1.');
      return;
    }
    if (!isISODate(weekStart)) {
      setRecordError('Enter the week the reminder is for, in step 2.');
      return;
    }
    const count = channel === 'email' ? withEmail.length : channel === 'sms' ? withPhone.length : recipients.length - neither.length;
    if (count === 0) {
      setRecordError(channel === 'email'
        ? 'None of the people chosen has a usable email address, so there is no email to record.'
        : channel === 'sms'
          ? 'None of the people chosen has a usable phone number, so there is no text message to record.'
          : 'None of the people chosen has an email address or a phone number, so there is nothing to record.');
      return;
    }
    // A double click must not write the same entry twice.
    const key = JSON.stringify([weekStart, chosenIds, channel, count]);
    if (lastRecord.current && lastRecord.current.key === key && Date.now() - lastRecord.current.at < 3000) return;

    const out = save(
      draft => logReminder(draft, { weekStart, courseIds: chosenIds, recipientCount: count, channel }),
      `Added to the reminder log: ${PREPARED_WORDS[channel]} prepared for ${people(count)}.`,
    );
    if (out.ok) {
      lastRecord.current = { key, at: Date.now() };
      setRecordError(null);
      setRecorded(`Recorded: ${PREPARED_WORDS[channel]} prepared for ${people(count)}. It is now on the Reminder log tab.`);
    } else {
      setRecordError(`This was not recorded. ${out.error}`);
    }
  };

  if (offerings.length === 0 && db.contacts.length === 0 && db.students.length === 0) {
    return (
      <EmptyState
        icon={<Mail className="w-10 h-10" />}
        title="Nobody to remind yet"
        action={<Link to="/offerings" className="btn-primary">Go to Offerings</Link>}
      >
        Reminders are prepared for the people enrolled in active offerings, for people in the directory and for
        the walk-in contact list. All three are empty.
      </EmptyState>
    );
  }

  return (
    <div className="space-y-8">
      {/* ---------- 1. Who ---------- */}
      <section aria-labelledby="rem-who" className="space-y-4">
        <h2 id="rem-who" className="text-xl font-bold text-gray-900">1. Who is it for?</h2>
        <div className="card space-y-5">
          <fieldset>
            <legend className="field-label">Whole classes</legend>
            <p className="field-help">Everyone enrolled in the offerings you tick is included. A person in two of them is counted once.</p>
            {offerings.length === 0 ? (
              <p className="text-base text-gray-800">
                There are no active offerings. Add or restore one on the{' '}
                <Link to="/offerings" className="underline font-semibold text-blue-800">Offerings page</Link>.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap gap-2 mb-3">
                  <button type="button" className="btn-secondary" onClick={() => { setSelected(offerings.map(c => c.id)); touched(); }}>
                    Tick all classes
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => { setSelected([]); touched(); }}>
                    Untick all classes
                  </button>
                </div>
                <ul className="grid grid-cols-1 lg:grid-cols-2 gap-x-6 gap-y-3">
                  {offerings.map(c => (
                    <li key={c.id}>
                      <CheckboxField
                        label={c.title}
                        help={`${dayTimeLabel(c) || 'Day and time to be announced'} · ${enrolledCount(db, c.id)} enrolled`}
                        checked={selected.includes(c.id)}
                        onChange={e => toggleOffering(c.id, e.target.checked)}
                      />
                    </li>
                  ))}
                </ul>
              </>
            )}
          </fieldset>

          <div className="border-t border-gray-200 pt-4">
            <CheckboxField
              label={`Also include the walk-in contact list (${people(db.contacts.length)})`}
              help={db.contacts.length === 0
                ? 'The list is empty. Add people on the Contact list tab.'
                : 'People who pay at the door and are not in the directory.'}
              checked={includeContacts}
              onChange={e => { setIncludeContacts(e.target.checked); touched(); }}
            />
          </div>

          <div ref={findRef} className="border-t border-gray-200 pt-4 space-y-3">
            <TextField
              className="max-w-xl"
              label="Add one person"
              optional
              type="search"
              help="Type part of a name, an email address or a phone number to find someone in the directory or on the walk-in contact list."
              value={findText}
              onChange={e => { setFindText(e.target.value); setFindNote(''); }}
              autoComplete="off"
            />
            <p role="status" aria-live="polite" className="text-base text-gray-900">
              {findText.trim().length >= 2
                ? found.total === 0
                  ? `Nobody in the directory or on the contact list matches “${findText.trim()}”.`
                  : `${people(found.total)} ${found.total === 1 ? 'matches' : 'match'}${found.total > found.matches.length ? `; the first ${found.matches.length} are shown. Type more to narrow it down.` : '.'}`
                : findNote}
            </p>
            {found.matches.length > 0 && (
              <ul className="divide-y divide-gray-200 border border-gray-300 rounded-xl max-w-3xl" aria-label="People found">
                {found.matches.map(r => {
                  const label = foundLabels.get(r.key) ?? r.name;
                  const already = recipients.some(x => x.key === r.key);
                  return (
                    <li key={r.key} className="p-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                      <div className="min-w-0 text-base">
                        <p className="font-semibold text-gray-900">{r.name}</p>
                        <p className="text-sm text-gray-800 break-words">
                          {contactDetails(r)}{r.kind === 'contact' && ' · walk-in contact'}
                        </p>
                      </div>
                      {already ? (
                        <span className="text-base font-semibold text-gray-900">Already chosen</span>
                      ) : (
                        <button type="button" className="btn-secondary" aria-label={`Add ${label}`} onClick={() => addPerson(r, label)}>
                          <UserPlus className="w-5 h-5" aria-hidden="true" />Add
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="border-t border-gray-200 pt-4">
            <fieldset>
              <legend className="field-label">People chosen</legend>
              <p className="field-help">
                Untick anyone who should not get this reminder. People with the same name are shown with their
                email address so you can tell them apart.
              </p>
              {candidates.length === 0 ? (
                <p className="text-base text-gray-900">
                  Nobody yet. Tick a class above, include the contact list, or add one person.
                </p>
              ) : (
                <>
                  {leftOut > 0 && (
                    <div className="mb-3">
                      <button type="button" className="btn-secondary" onClick={() => { setExcluded([]); touched(); }}>
                        Tick everyone again ({leftOut} left out)
                      </button>
                    </div>
                  )}
                  <ul
                    className="divide-y divide-gray-200 border border-gray-300 rounded-xl max-h-96 overflow-y-auto"
                    aria-label="People chosen"
                  >
                    {candidates.map(r => (
                      <li key={r.key} className="p-3">
                        <CheckboxField
                          label={labels.get(r.key) ?? r.name}
                          help={[contactDetails(r), sourceWords(r)].filter(Boolean).join(' — ')}
                          checked={!excluded.includes(r.key)}
                          onChange={e => togglePerson(r.key, e.target.checked)}
                        />
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </fieldset>
          </div>
        </div>

        <div aria-live="polite" className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Stat label="People chosen" value={recipients.length} hint={leftOut > 0 ? `${leftOut} unticked and left out` : 'each counted once'} />
            <Stat label="Can be reached by email" value={withEmail.length} />
            <Stat label="Can be reached by text" value={withPhone.length} hint="texts only reach mobile phones" />
            <Stat label="Cannot be reached either way" value={neither.length} hint={neither.length > 0 ? 'named in steps 3 and 4' : undefined} />
          </div>
        </div>
      </section>

      {/* ---------- 2. Message ---------- */}
      <section aria-labelledby="rem-message" className="space-y-4">
        <h2 id="rem-message" className="text-xl font-bold text-gray-900">2. The message</h2>
        <div className="card space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <SelectField
              label="Start from"
              help="Suggested wording, written from the classes you ticked and the school details in Settings."
              value={template}
              onChange={e => chooseTemplate(e.target.value as TemplateId)}
            >
              {TEMPLATES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
            </SelectField>
            <TextField
              label="Week the reminder is for"
              help="The Monday of that week. Used in the message and in the reminder log."
              type="date"
              value={weekStart}
              onChange={e => { setWeekStart(e.target.value); touched(); }}
            />
          </div>
          {!db.settings.orgName.trim() && (
            <Notice tone="info">
              The message does not name your school, because no name has been entered yet. Add it
              in <Link to="/settings" className="underline font-semibold">Settings</Link>, or type it into the message below.
            </Notice>
          )}
          {edited && (
            <Notice
              tone="info"
              action={
                <button type="button" className="btn-secondary" onClick={resetWording}>
                  <RotateCcw className="w-5 h-5" aria-hidden="true" />Use the suggested wording again
                </button>
              }
            >
              You have changed the wording, so the parts you changed no longer update when you tick different classes.
            </Notice>
          )}
          <TextField
            label="Email subject"
            value={subject}
            onChange={e => setSubjectDraft(e.target.value)}
            autoComplete="off"
          />
          <CopyFromField text={body} buttonLabel="Copy message" copiedMessage="The email message was copied. Paste it into your mail app.">
            <TextAreaField
              label="Email message"
              rows={12}
              value={body}
              onChange={e => setBodyDraft(e.target.value)}
            />
          </CopyFromField>

          {files.state === 'failed' && (
            <Notice tone="warning">
              The names of files attached to offerings could not be read on this device, so the message does not list them.
            </Notice>
          )}
          {chosenFileCount > 0 && (
            <Notice tone="info" title="Files are not attached automatically.">
              The classes you ticked have {chosenFileCount} attached {chosenFileCount === 1 ? 'file' : 'files'}, named in
              the weekly reminder wording. Schola cannot attach a file to an email for you. To include one, download it
              from Offerings (Files), then attach it yourself in your mail app.
            </Notice>
          )}

          <CopyFromField text={sms} buttonLabel="Copy text message" copiedMessage="The text message was copied. Paste it into your messages app.">
            <TextAreaField
              label="Text message (short version)"
              help={`${sms.length} characters. Phones split a text longer than about 160 characters into several messages.`}
              rows={4}
              value={sms}
              onChange={e => setSmsDraft(e.target.value)}
            />
          </CopyFromField>
        </div>
      </section>

      {/* ---------- 3. Email ---------- */}
      <section aria-labelledby="rem-email" className="space-y-4">
        <h2 id="rem-email" className="text-xl font-bold text-gray-900">3. Email: hand it to your mail app</h2>
        <div className="card space-y-5">
          {addresses.length === 0 ? (
            <p className="text-base text-gray-900">
              {recipients.length === 0
                ? 'Choose who the reminder is for in step 1 first.'
                : 'None of the people chosen has a usable email address on file, so there is no email to prepare.'}
            </p>
          ) : (
            <>
              <p className="text-base text-gray-900">
                {plan.links.length === 1
                  ? 'This button opens a new email in the mail app on this device, with the addresses and the message filled in.'
                  : `A link can only carry so many addresses, so they are split into ${plan.links.length} emails. Each button opens one email in the mail app on this device.`}
                {' '}Nothing goes out until you check it and press <strong>Send</strong> in the mail app
                {plan.links.length > 1 && ' — once for each email'}. The addresses go on the BCC line, so nobody sees
                anyone else's address.
                {addresses.length !== withEmail.length && ` (${people(withEmail.length)} share ${addresses.length} different addresses.)`}
              </p>

              {!plan.bodyIncluded && (
                <Notice tone="warning" title="The message is too long to be filled in automatically.">
                  The {plan.links.length === 1 ? 'email opens' : 'emails open'} with the addresses
                  {plan.subjectIncluded ? ' and the subject' : ''} only. Press “Copy message” in step 2, then paste
                  it into {plan.links.length === 1 ? 'the email' : 'each email'}.
                </Notice>
              )}

              <ul className="flex flex-wrap gap-x-4 gap-y-3">
                {plan.links.map((link, i) => (
                  <li key={link.href}>
                    <a href={link.href} className="btn-primary" onClick={() => markOpened(link.href)}>
                      <Mail className="w-5 h-5" aria-hidden="true" />
                      {plan.links.length === 1 ? 'Open the email in your mail app' : `Open email ${i + 1} of ${plan.links.length} in your mail app`}
                    </a>
                    <p className="text-sm text-gray-900 mt-1">
                      {link.addresses.length} {link.addresses.length === 1 ? 'address' : 'addresses'}
                      {opened.includes(link.href) && (
                        <span className="font-semibold"> · handed to your mail app. Schola cannot tell whether you pressed Send there.</span>
                      )}
                    </p>
                  </li>
                ))}
              </ul>

              <CopyBox
                label={`All ${addresses.length} email ${addresses.length === 1 ? 'address' : 'addresses'}`}
                help="Mail apps limit how long a link can be, and some do not open from a button at all. If that happens, start an email yourself and paste these on the BCC line."
                text={addresses.join(', ')}
                buttonLabel="Copy addresses"
                copiedMessage={`Copied ${addresses.length} email ${addresses.length === 1 ? 'address' : 'addresses'}. Paste them on the BCC line.`}
              />
            </>
          )}
          <Unreachable who={noEmail} labels={labels} missing="email" />
        </div>
      </section>

      {/* ---------- 4. Text ---------- */}
      <section aria-labelledby="rem-text" className="space-y-4">
        <h2 id="rem-text" className="text-xl font-bold text-gray-900">4. Text message: hand it to your messages app</h2>
        <div className="card space-y-5">
          {numbers.length === 0 ? (
            <p className="text-base text-gray-900">
              {recipients.length === 0
                ? 'Choose who the reminder is for in step 1 first.'
                : 'None of the people chosen has a usable phone number on file, so there is no text message to prepare.'}
            </p>
          ) : (
            <>
              <p className="text-base text-gray-900">
                Each “Text” link opens the messages app on this device with one person's number and the short
                message filled in. Nothing goes out until you press <strong>Send</strong> there. It is one person
                at a time because phones do not agree on how to open a group text. This works on a phone, or on a
                computer that is set up to send texts. Schola cannot tell a mobile number from a home phone.
              </p>
              <ul
                className="divide-y divide-gray-200 border border-gray-300 rounded-xl max-h-96 overflow-y-auto"
                aria-label="Text message links, one for each phone number"
              >
                {numbers.map(g => (
                  <li key={g.smsNumber} className="p-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    <div className="text-base min-w-0">
                      <p className="font-semibold text-gray-900">{g.names.join(' and ')}</p>
                      <p className="text-gray-900">
                        {g.phone}
                        {opened.includes(`sms:${g.smsNumber}`) && <span className="font-semibold"> · handed to your messages app</span>}
                      </p>
                    </div>
                    <a
                      href={smsHref(g.smsNumber, sms)}
                      className="btn-secondary"
                      aria-label={`Text ${g.names.join(' and ')} at ${g.phone}`}
                      onClick={() => markOpened(`sms:${g.smsNumber}`)}
                    >
                      <MessageSquare className="w-5 h-5" aria-hidden="true" />Text
                    </a>
                  </li>
                ))}
              </ul>
              <CopyBox
                label={`All ${numbers.length} phone ${numbers.length === 1 ? 'number' : 'numbers'}`}
                help="To use a group-texting tool instead, paste these numbers into it."
                text={numbers.map(g => g.phone).join(', ')}
                buttonLabel="Copy numbers"
                copiedMessage={`Copied ${numbers.length} phone ${numbers.length === 1 ? 'number' : 'numbers'}.`}
              />
            </>
          )}
          <Unreachable who={noPhone} labels={labels} missing="phone" />
        </div>
      </section>

      {/* ---------- 5. Record ---------- */}
      <section aria-labelledby="rem-record" className="space-y-4">
        <h2 id="rem-record" className="text-xl font-bold text-gray-900">5. Keep a record</h2>
        <div className="card space-y-4">
          <p className="text-base text-gray-900">
            Schola cannot tell whether a message went out: that happens in your mail or messages app. What it can
            record is that a reminder was prepared here, when, and for how many people. Recording it lets the next
            volunteer see when the last reminder was prepared, and moves the “next reminder due” date on.
          </p>
          <fieldset>
            <legend className="field-label">What did you prepare?</legend>
            <div className="flex flex-wrap gap-x-6 gap-y-2 mt-1">
              {(['email', 'sms', 'both'] as Channel[]).map(c => (
                <label key={c} className="inline-flex items-center gap-2 min-h-[44px] text-base text-gray-900 cursor-pointer">
                  <input
                    type="radio"
                    name="reminder-channel"
                    value={c}
                    checked={channel === c}
                    onChange={() => { setChannel(c); touched(); }}
                    className="h-5 w-5 accent-blue-700"
                  />
                  {CHANNEL_WORDS[c]}
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <button type="button" className="btn-primary" onClick={record}>
              <ClipboardCheck className="w-5 h-5" aria-hidden="true" />Record this reminder as prepared
            </button>
          </div>
          {recordError && <p role="alert" className="field-error items-start">{recordError}</p>}
          <div role="status" aria-live="polite">
            {recorded && (
              <p className="text-base font-semibold text-green-900 flex items-start gap-2">
                <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />{recorded}
              </p>
            )}
          </div>
        </div>
      </section>

      {askTemplate && (
        <ConfirmDialog
          title="Replace the wording you changed?"
          confirmLabel="Replace my wording"
          cancelLabel="Keep my wording"
          destructive
          onConfirm={() => { setTemplate(askTemplate); resetWording(); setAskTemplate(null); }}
          onCancel={() => setAskTemplate(null)}
        >
          <p>
            Choosing “{TEMPLATES.find(t => t.id === askTemplate)?.label}” writes a new subject, email message and
            text message. The changes you typed will be lost.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}

/**
 * The people chosen who have no usable email address (or phone number): named,
 * with whatever other way there is to reach them, rather than quietly left out.
 */
function Unreachable({ who, labels, missing }: { who: Recipient[]; labels: Map<string, string>; missing: 'email' | 'phone' }) {
  if (who.length === 0) return null;
  const byEmail = missing === 'email';
  return (
    <Notice
      tone="warning"
      title={`${people(who.length)} cannot be reached this way: no usable ${byEmail ? 'email address' : 'phone number'} on file.`}
    >
      <p>
        {who.length === 1 ? 'This person is' : 'These people are'} not included in the {byEmail ? 'email' : 'text message'}.
        Reach them another way, or add {byEmail ? 'an email address' : 'a phone number'} on
        the <Link to="/students" className="underline font-semibold">Students page</Link> (walk-in contacts: the Contact list tab).
      </p>
      <ul className="mt-2 list-disc pl-6 space-y-1">
        {who.map(r => (
          <li key={r.key}>
            <span className="font-semibold">{labels.get(r.key) ?? r.name}</span>
            {' — '}
            {byEmail
              ? (r.badEmail ? `the email address on file, “${r.badEmail}”, is not a valid address; ` : '')
                + (r.phone ? `phone ${r.phone}` : 'no phone number either')
              : (r.email ? <>email <span className="break-all">{r.email}</span></> : 'no email address either')}
          </li>
        ))}
      </ul>
    </Notice>
  );
}
