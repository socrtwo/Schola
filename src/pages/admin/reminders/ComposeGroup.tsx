/** An email to a group: the mailing list, everybody in a term or in some classes, or the presenters. */
import { useEffect, useMemo, useState } from 'react';
import { Send } from 'lucide-react';
import { groupEmail, groupOf, type Audience } from '../../../core/mail/group';
import { DAILY_LIMIT, daysForNews } from '../../../core/mail/types';
import type { ID, Settings } from '../../../core/model';
import { useAuth, useCanSeeEmail, usePermission, useQuery, useStore } from '../../../core/react';
import { newestTermsFirst } from '../../../core/termOrder';
import { CheckboxField, Notice, SelectField, TextAreaField, TextField, useSave } from '../../../ui';
import { MailPreview } from '../mail/MailPreview';
import { SendDialog } from '../mail/SendDialog';
import { useMailRecords } from '../mail/useMailRecords';
import { emails, type Sending } from '../mail/useSending';
import { byNumber, offeringLabel } from '../reports/shared';
import { logHandedOff } from './logMessage';

type Who = Audience['who'];

export function ComposeGroup({ settings, sending, cancelled = null }: { settings: Settings; sending: Sending; /** An offering that was cancelled: its people are chosen, and a letter is ready. */ cancelled?: ID | null }) {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const canSeeEmail = useCanSeeEmail();
  const maySeePlaces = usePermission('registrations.view');
  const terms = useQuery('terms');
  const people = useQuery('people');
  const offerings = useQuery('offerings');
  const enrollments = useQuery('enrollments');
  const presenters = useQuery('presenters');
  const { records } = useMailRecords();

  const [who, setWho] = useState<Who>('news');
  const [termChoice, setTermChoice] = useState<ID | null>(null);
  const [picked, setPicked] = useState<ID[]>([]);
  const [waitlist, setWaitlist] = useState(false);
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);

  const off = cancelled ? offerings.data.find(o => o.id === cancelled) : undefined;
  useEffect(() => {
    if (!off) return;
    setWho('offerings');
    setTermChoice(off.termId);
    setPicked([off.id]);
    setSubject(`${off.title} is cancelled`);
    setText(`We are sorry to tell you that ${offeringLabel(off)} is cancelled and will not take place.\n\nIf you have paid for it, please contact us about your money, or about another class you would like instead.`);
    // Only when it arrives: what staff write afterwards stays.
  }, [off?.id]);

  const termId = termChoice ?? settings.currentTermId ?? newestTermsFirst(terms.data)[0]?.id ?? '';
  const inTerm = useMemo(() => offerings.data.filter(o => o.termId === termId && (o.status === 'published' || o.status === 'cancelled')).sort(byNumber), [offerings.data, termId]);
  const audience = useMemo<Audience>(() => (who === 'news' ? { who } : who === 'offerings' ? { who, offeringIds: picked, waitlist } : { who, termId }), [who, termId, picked, waitlist]);
  const group = useMemo(() => groupOf(audience, { people: people.data, offerings: offerings.data, enrollments: enrollments.data, presenters: presenters.data }),
    [audience, people.data, offerings.data, enrollments.data, presenters.data]);
  const loading = people.loading || offerings.loading || enrollments.loading || presenters.loading || !records;
  const n = group.to.length;
  const ready = !!subject.trim() && !!text.trim();
  const limit = settings.communications.dailyLimit ?? DAILY_LIMIT;
  const days = who === 'news' ? daysForNews(n, limit) : Math.ceil(n / limit);
  // Without the right to see who is registered, an empty class and a hidden one look the same.
  const blind = (who === 'term' || who === 'offerings') && !maySeePlaces;
  const content = () => (records ? groupEmail(subject.trim(), text.trim(), audience, records, sending.on && !!sending.status?.siteUrl) : null);

  return (
    <div className="space-y-6">
      <section className="card space-y-4" aria-labelledby="group-who">
        <h2 id="group-who" className="text-xl font-semibold text-gray-900">1. Who gets it?</h2>
        <SelectField label="Send to" className="max-w-lg" value={who} onChange={e => setWho(e.target.value as Who)}>
          <option value="news">The mailing list (everybody who gets the weekly email)</option>
          <option value="term">Everybody with a place in a term</option>
          <option value="offerings">Everybody in certain classes</option>
          <option value="presenters">The presenters of a term</option>
        </SelectField>
        {who !== 'news' && (
          <SelectField label="Term" className="max-w-lg" value={termId} onChange={e => { setTermChoice(e.target.value); setPicked([]); }}>
            {newestTermsFirst(terms.data).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </SelectField>
        )}
        {who === 'offerings' && (
          <>
            <fieldset>
              <legend className="field-label">Classes and events</legend>
              {inTerm.length === 0 ? <p className="text-base">There are none in this term.</p> : (
                <div className="max-h-80 overflow-y-auto border border-gray-300 rounded-lg p-3 space-y-1">
                  {inTerm.map(o => <CheckboxField key={o.id} label={offeringLabel(o)} checked={picked.includes(o.id)} onChange={e => setPicked(p => (e.target.checked ? [...p, o.id] : p.filter(x => x !== o.id)))} />)}
                </div>
              )}
            </fieldset>
            <CheckboxField label="Also people on the waitlist" checked={waitlist} onChange={e => setWaitlist(e.target.checked)} />
          </>
        )}
        {blind ? <Notice tone="info">Your account does not show who is registered. {sending.on ? 'You can send it all the same; afterwards you see how many it went to.' : 'Ask the registrar to send this one.'}</Notice>
          : <p className="text-base text-gray-900" aria-live="polite">{loading ? 'Counting…' : <><strong>{n} {n === 1 ? 'address' : 'addresses'}</strong>{group.cannot.length ? `; ${group.cannot.length} more ${group.cannot.length === 1 ? 'person' : 'people'} cannot be emailed` : ''}. People who share an address get one copy.</>}</p>}
        {sending.on && days > 1 && <Notice tone="info">The school's email account sends at most {limit} emails a day, so this takes {days} days.</Notice>}
      </section>

      <section className="card space-y-4" aria-labelledby="group-what">
        <h2 id="group-what" className="text-xl font-semibold text-gray-900">2. What do you want to say?</h2>
        <TextField label="Subject" value={subject} onChange={e => setSubject(e.target.value)} autoComplete="off" />
        <TextAreaField label="Text" rows={8} value={text} onChange={e => setText(e.target.value)} help="It begins with “Dear” and each person's name, and ends with the school's address. Leave an empty line between paragraphs." />
      </section>

      <section className="card space-y-4" aria-labelledby="group-look">
        <h2 id="group-look" className="text-xl font-semibold text-gray-900">3. Look at it and send it</h2>
        {ready && records ? <MailPreview content={content()!} /> : <p className="text-base">Write a subject and a text first.</p>}
        {!canSeeEmail && !sending.on ? <Notice tone="info">Your account is not allowed to see email addresses. Ask the registrar to send it.</Notice> : (
          <button type="button" className="btn-primary" disabled={!ready || loading || (blind ? !sending.on || (who === 'offerings' && !picked.length) : n === 0)} onClick={() => setOpen(true)}>
            <Send className="w-5 h-5" aria-hidden="true" />{blind ? 'Send it…' : sending.on ? `Send ${emails(n)}…` : 'Send it from my email program…'}
          </button>
        )}
      </section>

      {open && records && (
        <SendDialog title={`Send “${subject.trim()}”?`} sending={sending} to={blind ? null : group} content={content}
          request={() => ({ kind: 'group', audience, subject: subject.trim(), text: text.trim() })}
          onOwn={async () => (await save(() => logHandedOff(store, user, 'custom', {
            subject: subject.trim(), recipientCount: n, termId: who === 'news' ? settings.currentTermId : termId, offeringIds: who === 'offerings' ? picked : [],
          }), 'Noted in the history.')).ok}
          onSent={() => { setSubject(''); setText(''); }}
          onClose={() => setOpen(false)} />
      )}
    </div>
  );
}
