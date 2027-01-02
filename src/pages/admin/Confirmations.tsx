/**
 * Confirmations (#/admin/confirmations): an email for everybody who registered
 * and a letter for everybody who registered on paper, by phone or in person, or
 * who cannot be emailed. What is still to be sent is listed here; each entry
 * disappears when it is noted as sent.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, FileText, Mail, MailCheck, Send } from 'lucide-react';
import { emailsByThemselves } from '../../core/mail/due';
import { confirmationEmail } from '../../core/mail/confirmation';
import { confirmationFacts } from '../../core/mail/facts';
import { peopleToEmail } from '../../core/mail/group';
import { confirmationNeeds, isManual, PROBLEM_WORDS, problemWords, type ConfirmationNeeds } from '../../core/mail/needs';
import { describeError } from '../../core/errors';
import type { ID, Person, Registration } from '../../core/model';
import { personName } from '../../core/people';
import { useAuth, usePermission, useQuery, useStore } from '../../core/react';
import { formatDate, localISODate } from '../../core/text';
import { newestTermsFirst } from '../../core/termOrder';
import { CheckboxField, ConfirmDialog, EmptyState, Notice, PageHeader, SelectField, useToast } from '../../ui';
import { PDF_TYPE, useSaveFile } from '../../ui/download';
import { lettersPdf } from './mail/letterFiles';
import { logConfirmations } from './mail/logConfirmations';
import { SendDialog } from './mail/SendDialog';
import { useMailRecords } from './mail/useMailRecords';
import { emails, useSend, useSending } from './mail/useSending';
import { SOURCE_LABEL } from './registrations/labels';
import { LoadError, TableCard, TD, TH } from './reports/shared';

interface Row { reg: Registration; person: Person | null; needs: ConfirmationNeeds }
const ALL = 'all';
const letters = (n: number) => `${n} ${n === 1 ? 'letter' : 'letters'}`;

export default function Confirmations() {
  const store = useStore();
  const { user } = useAuth();
  const toast = useToast();
  const saveFile = useSaveFile();
  const mayChange = [usePermission('registrations.edit'), usePermission('registrations.enter')].some(Boolean);
  const mayPayments = usePermission('payments.view');
  const mayContact = usePermission('people.viewContact');
  const sending = useSending();
  const { records, error: recordsError } = useMailRecords();
  const terms = useQuery('terms');
  const regs = useQuery('registrations');
  const people = useQuery('people');
  const enrollments = useQuery('enrollments');
  const payments = useQuery('payments');
  const settings = records?.settings ?? null;

  const [termChoice, setTermChoice] = useState<string | null>(null);
  const [left, setLeft] = useState<ReadonlySet<ID>>(new Set());
  const [bothSides, setBothSides] = useState(false);
  const [making, setMaking] = useState(false);
  /** In the file that was just made: still to be confirmed as mailed. */
  const [made, setMade] = useState<Registration[] | null>(null);
  const [marking, setMarking] = useState<'ask' | 'busy' | null>(null);
  const [writing, setWriting] = useState<Row | null>(null);
  const [sendAll, setSendAll] = useState(false);
  const { busy, send } = useSend(sending.reload);

  const term = termChoice ?? settings?.currentTermId ?? ALL;
  useEffect(() => { setLeft(new Set()); setMade(null); }, [term]);

  const rows = useMemo<Row[]>(() => {
    const personById = new Map(people.data.map(p => [p.id, p]));
    const mine = new Map<ID, typeof enrollments.data>();
    for (const e of enrollments.data) if (e.registrationId) mine.set(e.registrationId, [...mine.get(e.registrationId) ?? [], e]);
    return regs.data.filter(r => term === ALL || r.termId === term)
      .map(reg => { const person = personById.get(reg.personId) ?? null; return { reg, person, needs: confirmationNeeds(reg, person, mine.get(reg.id) ?? []) }; })
      .sort((a, b) => a.reg.createdAt.localeCompare(b.reg.createdAt));
  }, [regs.data, people.data, enrollments.data, term]);

  const toMail = rows.filter(r => r.needs.letter === 'needed' && r.person);
  const ticked = toMail.filter(r => !left.has(r.reg.id));
  const toEmail = rows.filter(r => r.needs.email === 'needed');
  const since = sending.status?.since ?? null;
  const byThemselves = settings && sending.on ? toEmail.filter(r => emailsByThemselves(settings, r.reg, since, new Date())) : [];
  const byHand = toEmail.filter(r => !byThemselves.includes(r));
  const nobody = rows.filter(r => r.needs.letter === 'impossible');
  const wanted = rows.filter(r => r.needs.email !== 'no');
  const done = wanted.filter(r => r.needs.email !== 'needed' && r.needs.letter !== 'needed' && r.needs.letter !== 'impossible');

  const error = regs.error ?? people.error ?? enrollments.error ?? recordsError;
  const loading = regs.loading || people.loading || enrollments.loading || payments.loading || !records;
  const all = { enrollments: enrollments.data, payments: mayPayments && !payments.error ? payments.data : null };

  const makeLetters = async () => {
    if (!records) return;
    setMaking(true);
    try {
      const { bytes, letters: inFile } = await lettersPdf(ticked.map(r => ({ registration: r.reg, person: r.person! })), all, records, localISODate(), bothSides);
      if (await saveFile(`confirmation-letters-${localISODate()}.pdf`, bytes, PDF_TYPE)) setMade(inFile);
    } catch (err) { toast.error(describeError(err), 'The letters could not be made.'); }
    setMaking(false);
  };
  const mark = async () => {
    setMarking('busy');
    const r = await logConfirmations(store, user, made!, 'mailed');
    setMarking(null);
    setMade(null);
    if (r.done) toast.success(`${letters(r.done)} noted as mailed today.`);
    if (r.failed.length) toast.error(`${r.failed.map(f => `${f.code}: ${f.why}`).join(' ')}`, `${letters(r.failed.length)} could not be noted.`);
  };

  const Who = ({ r }: { r: Row }) => (
    <><Link to={`/admin/registrations?registration=${r.reg.id}`} className="underline text-blue-800 font-semibold">{r.person ? personName(r.person) : 'Somebody who is no longer in the list'}</Link>
      <span className="block text-gray-700">{r.reg.confirmationCode}</span></>
  );
  const Head = ({ names }: { names: string[] }) => <thead className="bg-gray-50"><tr>{names.map(h => <th key={h} scope="col" className={TH}>{h}</th>)}</tr></thead>;
  const entered = (r: Row) => `${SOURCE_LABEL[r.reg.source]}, ${formatDate(r.reg.createdAt.slice(0, 10))}`;

  return (
    <div className="space-y-6">
      <PageHeader title="Confirmations" description="Everybody who registers gets an email. Whoever registered on paper, by phone or in person gets a letter as well, and so does anybody without an email address." />
      {error && <LoadError what="the registrations" error={error} />}
      {!mayContact && <Notice tone="warning">Your account does not show addresses, so some people are listed as having none.</Notice>}
      <SelectField label="Term" className="max-w-sm" value={term} onChange={e => setTermChoice(e.target.value)}>
        <option value={ALL}>All terms</option>
        {newestTermsFirst(terms.data).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
      </SelectField>

      {loading && !error ? <p role="status" className="text-base">Loading the registrations…</p> : !error && (
        <>
          {wanted.length > 0 && <p className="text-base text-gray-900"><strong>{done.length} of {wanted.length}</strong> registrations are confirmed completely.</p>}
          {wanted.length === 0 && (
            <EmptyState icon={<MailCheck className="w-10 h-10" />} title="No registrations to confirm">Registrations of this term appear here as soon as they come in.</EmptyState>
          )}

          {made && made.length > 0 && (
            <Notice tone="success" title={`The file with ${letters(made.length)} was made`}>
              <p>Print it at its full size (“Actual size”, 100%), fold each sheet in three, and use ordinary #10 window envelopes. Try one envelope first.</p>
              <button type="button" className="btn-primary mt-3" disabled={marking !== null} onClick={() => setMarking('ask')}>
                <CheckCircle2 className="w-5 h-5" aria-hidden="true" />They are in the mail
              </button>
            </Notice>
          )}

          {wanted.length > 0 && (
            <TableCard id="letters" title={`Letters to mail (${toMail.length})`}
              description={toMail.length ? 'Made as one PDF. The address shows through the window of the envelope.' : 'No letters are waiting.'}
              actions={toMail.length > 0 && mayChange && (
                <button type="button" className="btn-primary" disabled={making || !ticked.length} onClick={() => void makeLetters()}>
                  <FileText className="w-5 h-5" aria-hidden="true" />{making ? 'Making the letters…' : `Make ${letters(ticked.length)} (PDF)`}
                </button>
              )}>
              {toMail.length > 0 && (
                <>
                  <div className="px-4 md:px-6 py-3"><CheckboxField label="My printer prints on both sides of the paper" help="Then every letter begins on a new sheet." checked={bothSides} onChange={e => setBothSides(e.target.checked)} /></div>
                  <table className="min-w-full">
                    <caption className="sr-only">Letters to mail</caption>
                    <Head names={['Print', 'Person', 'Registered', 'Why a letter']} />
                    <tbody className="divide-y divide-gray-200">
                      {toMail.map(r => (
                        <tr key={r.reg.id}>
                          <td className={TD}><label className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] cursor-pointer"><input type="checkbox" className="checkbox" aria-label={`Letter for ${personName(r.person!)}, ${r.reg.confirmationCode}`} checked={!left.has(r.reg.id)}
                            onChange={e => setLeft(s => { const next = new Set(s); if (e.target.checked) next.delete(r.reg.id); else next.add(r.reg.id); return next; })} /></label></td>
                          <td data-main className={TD}><Who r={r} /></td>
                          <td className={TD}>{entered(r)}</td>
                          <td className={TD}>{isManual(r.reg.source) && 'Did not register online'}{r.needs.emailProblem && <span className="block">No email: {problemWords(r.needs.emailProblem)}</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </TableCard>
          )}

          {wanted.length > 0 && (
            <TableCard id="emails" title={`Emails to send (${toEmail.length})`}
              description={!toEmail.length ? 'No emails are waiting.'
                : sending.on ? [byThemselves.length && `${emails(byThemselves.length)} will go out by ${byThemselves.length === 1 ? 'itself' : 'themselves'} within a few minutes.`,
                  byHand.length && `${emails(byHand.length)} will not go by ${byHand.length === 1 ? 'itself' : 'themselves'}: ${byHand.length === 1 ? 'it was' : 'they were'} entered before sending was switched on, or more than two weeks ago.`].filter(Boolean).join(' ')
                  : sending.mail ? 'Sending is switched off. An administrator can switch it on in Settings, under Email; until then, write them from your own email program.'
                    : 'In this storage mode Schola prepares each email, and you send it from your own email program.'}
              actions={sending.on && mayChange && byHand.length > 1 && (
                <button type="button" className="btn-secondary" disabled={busy} onClick={() => setSendAll(true)}><Send className="w-5 h-5" aria-hidden="true" />Send these {byHand.length}</button>
              )}>
              {byHand.length > 0 && (
                <table className="min-w-full">
                  <caption className="sr-only">Emails to send</caption>
                  <Head names={['Person', 'Registered', 'Email']} />
                  <tbody className="divide-y divide-gray-200">
                    {byHand.map(r => (
                      <tr key={r.reg.id}>
                        <td data-main className={TD}><Who r={r} /></td>
                        <td className={TD}>{entered(r)}</td>
                        <td className={TD}>{mayChange && (
                          <button type="button" className="btn-secondary" onClick={() => setWriting(r)}><Mail className="w-5 h-5" aria-hidden="true" />{sending.on ? 'Look and send' : 'Write the email'}{' '}<span className="sr-only">to {r.person ? personName(r.person) : r.reg.confirmationCode}</span></button>
                        )}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </TableCard>
          )}

          {nobody.length > 0 && (
            <TableCard id="nobody" title={`No address for a letter (${nobody.length})`} description="Call them, or add the address to their record.">
              <table className="min-w-full">
                <caption className="sr-only">People without an address</caption>
                <Head names={['Person', 'Registered', 'Email']} />
                <tbody className="divide-y divide-gray-200">
                  {nobody.map(r => (
                    <tr key={r.reg.id}>
                      <td data-main className={TD}><Who r={r} /></td>
                      <td className={TD}>{entered(r)}</td>
                      <td className={TD}>{r.needs.emailProblem ? PROBLEM_WORDS[r.needs.emailProblem] : r.needs.email === 'done' ? 'Sent' : 'To be sent'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableCard>
          )}
        </>
      )}

      {marking === 'ask' && made && (
        <ConfirmDialog title={`Are ${made.length === 1 ? 'this letter' : `all ${made.length} letters`} in the mail?`} confirmLabel="Yes, note them as mailed" cancelLabel="Not yet" onCancel={() => setMarking(null)} onConfirm={() => void mark()}>
          <p>They then disappear from this list. Each registration shows today as the day of mailing.</p>
        </ConfirmDialog>
      )}
      {sendAll && (
        <ConfirmDialog title={`Send ${emails(byHand.length)} now?`} confirmLabel="Yes, send them" cancelLabel="No, go back" onCancel={() => setSendAll(false)}
          onConfirm={() => { setSendAll(false); void send({ kind: 'confirmation', registrationIds: byHand.map(r => r.reg.id) }); }}>
          <p>Each of these people gets the confirmation of their registration from the school’s email account.</p>
        </ConfirmDialog>
      )}
      {writing && writing.person && records && (
        <SendDialog title={`Confirmation for ${personName(writing.person)}`} sending={sending} to={peopleToEmail([writing.person])}
          content={() => { const f = confirmationFacts(writing.reg, writing.person!, all.enrollments, all.payments, records); return f && confirmationEmail(f, records); }}
          request={() => ({ kind: 'confirmation', registrationIds: [writing.reg.id] })}
          onOwn={async () => {
            const r = await logConfirmations(store, user, [writing.reg], 'emailed');
            if (r.done) toast.success('Noted as emailed.'); else toast.error(r.failed[0].why);
            return r.done > 0;
          }}
          onClose={() => setWriting(null)} />
      )}
    </div>
  );
}
