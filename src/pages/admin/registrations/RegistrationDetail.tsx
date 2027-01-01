/**
 * One registration: who, which places, amounts (read only; payments and
 * refunds belong on the Payments screen), notes, the confirmation (email,
 * letter and what was sent), and a printable receipt. Cancelling a seat offers
 * it to the first person on the waitlist. Nobody is told of a change by itself:
 * staff are offered the email to send.
 */
import { useEffect, useState } from 'react';
import { ArrowLeft, FileText, Mail, Printer } from 'lucide-react';
import { describeError } from '../../../core/errors';
import { confirmationEmail } from '../../../core/mail/confirmation';
import { confirmationFacts, type MailRecords } from '../../../core/mail/facts';
import { peopleToEmail } from '../../../core/mail/group';
import { emailProblem, PROBLEM_WORDS } from '../../../core/mail/needs';
import { cancelledEmail, placeEmail } from '../../../core/mail/notices';
import type { AppUser, Enrollment, ID, Offering, Payment, Person, Registration, Settings, Term } from '../../../core/model';
import { formatCents, sumCents } from '../../../core/money';
import { personName } from '../../../core/people';
import { useAuth, useCanSeeEmail, usePermission, useStore } from '../../../core/react';
import {
  cancelEnrollment, cancelRegistration, promoteFromWaitlist, spotsLeft, updateRegistration, type ConfirmationChannel,
} from '../../../core/registration';
import { describeSchedule } from '../../../core/schedule';
import { formatDate, formatPhone, localISODate } from '../../../core/text';
import { ConfirmDialog, Notice, TableBox, TextAreaField, useToast } from '../../../ui';
import { PDF_TYPE, useSaveFile } from '../../../ui/download';
import { lettersPdf } from '../mail/letterFiles';
import { SendDialog } from '../mail/SendDialog';
import { useMailRecords } from '../mail/useMailRecords';
import { useSending, type Sending } from '../mail/useSending';
import { logHandedOff } from '../reminders/logMessage';
import { giveOverpayment } from '../payments/recordPayment';
import { howToPay, priceText, staffErrorMessage } from '../../shared/registration/text';
import { enrollmentStatus, formatMoment, SOURCE_LABEL, STATUS_LABEL, STATUS_TONE } from './labels';

interface Props {
  registration: Registration;
  /** To name the confirmation code of somebody who gets a place. */
  registrations: readonly Registration[];
  person: Person | null;
  /** Every enrollment of every offering (to count free seats). */
  allEnrollments: readonly Enrollment[];
  offerings: readonly Offering[];
  people: readonly Person[];
  /** null when the signed-in user may not see payments. */
  payments: readonly Payment[] | null;
  terms: readonly Term[];
  users: readonly AppUser[];
  settings: Settings;
  onBack: () => void;
}

interface Offer { offeringId: ID; enrollment: Enrollment }
/** A change that the person does not know about yet. */
interface News { kind: 'cancelled' | 'place'; personId: ID; enrollments: Enrollment[] }

const CHANNELS: { key: ConfirmationChannel; field: keyof Registration['confirmation']; label: string }[] = [
  { key: 'emailed', field: 'emailedAt', label: 'Emailed' },
  { key: 'texted', field: 'textedAt', label: 'Texted' },
  { key: 'mailed', field: 'mailedAt', label: 'Mailed' },
  { key: 'printed', field: 'printedAt', label: 'Printed' },
];

export function RegistrationDetail({ registration: reg, registrations, person, allEnrollments, offerings, people, payments, terms, users, settings, onBack }: Props) {
  const store = useStore();
  const { user } = useAuth();
  const toast = useToast();
  const canEdit = usePermission('registrations.edit');
  const canSeeContact = usePermission('people.viewContact');
  // Email addresses only, for people.viewEmail without people.viewContact.
  const canSeeEmail = useCanSeeEmail();
  const [notes, setNotes] = useState(reg.notes ?? '');
  const [notesError, setNotesError] = useState<string | null>(null);
  const [toCancel, setToCancel] = useState<Enrollment | null>(null);
  const [cancelAll, setCancelAll] = useState(false);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [busy, setBusy] = useState(false);
  const [giving, setGiving] = useState(false);
  const canRecordPayments = usePermission('payments.record');
  const canEnter = usePermission('registrations.enter');
  const mayLogMessages = usePermission('communications.send');
  const sending = useSending();
  const { records } = useMailRecords();
  const saveFile = useSaveFile();
  const [news, setNews] = useState<News[]>([]);
  const [writing, setWriting] = useState<News | 'confirmation' | null>(null);

  // Opening another registration starts its notes box afresh.
  useEffect(() => { setNotes(reg.notes ?? ''); setNotesError(null); }, [reg.id]);

  const mine = allEnrollments.filter(e => e.registrationId === reg.id);
  const offering = (id: ID) => offerings.find(o => o.id === id) ?? null;
  const offeringName = (id: ID) => { const o = offering(id); return o ? `${o.number} · ${o.title}` : 'An offering that no longer exists'; };
  const nameOf = (personId: ID) => { const p = people.find(x => x.id === personId); return p ? personName(p) : 'someone'; };
  const enteredBy = reg.enteredByUserId ? users.find(u => u.id === reg.enteredByUserId)?.displayName ?? 'a staff member' : null;
  const term = reg.termId ? terms.find(t => t.id === reg.termId) ?? null : null;

  const enrolledNow = sumCents(mine.filter(e => e.status === 'enrolled').map(e => e.priceCents));
  const paid = payments ? sumCents(payments.map(p => p.amountCents)) : null;
  const balance = paid === null ? null : reg.totalCents - paid;

  /** Runs a change; says "done" only after the store confirmed it, otherwise why it failed. */
  const run = async <T,>(work: () => Promise<T>, message: string): Promise<{ ok: boolean; value?: T; error?: string }> => {
    setBusy(true);
    try {
      const value = await work();
      toast.success(message);
      return { ok: true, value };
    } catch (err) {
      const error = staffErrorMessage(err);
      toast.error(error);
      return { ok: false, error };
    } finally {
      setBusy(false);
    }
  };

  const tellLater = (n: News) => setNews(list => [...list, n]);
  const told = (n: News) => setNews(list => list.filter(x => x !== n));
  const doCancel = async (e: Enrollment) => {
    setToCancel(null);
    const r = await run(() => cancelEnrollment(store, e.id, user, { expectedVersion: e.version }), `Cancelled the place in ${offeringName(e.offeringId)}.`);
    if (!r.ok) return;
    tellLater({ kind: 'cancelled', personId: e.personId, enrollments: [e] });
    if (r.value?.nextOnWaitlist) setOffers(o => [...o, { offeringId: e.offeringId, enrollment: r.value!.nextOnWaitlist! }]);
  };
  const doCancelAll = async () => {
    setCancelAll(false);
    const held = mine.filter(e => e.status !== 'cancelled');
    const r = await run(() => cancelRegistration(store, reg.id, user, { expectedVersion: reg.version }), `Cancelled registration ${reg.confirmationCode}.`);
    if (r.ok && held.length) tellLater({ kind: 'cancelled', personId: reg.personId, enrollments: held });
    if (r.ok && r.value) setOffers(o => [...o, ...r.value!.offers.map(x => ({ offeringId: x.offeringId, enrollment: x.nextOnWaitlist }))]);
  };
  const promote = async (e: Enrollment) => {
    const r = await run(() => promoteFromWaitlist(store, e.id, user),
      `${nameOf(e.personId)} now has a place in ${offeringName(e.offeringId)}. Nothing was sent to them yet: please let them know.`);
    if (!r.ok) return;
    setOffers(o => o.filter(x => x.enrollment.id !== e.id));
    tellLater({ kind: 'place', personId: e.personId, enrollments: [e] });
  };
  const saveNotes = async () => {
    setNotesError(null);
    const r = await run(() => updateRegistration(store, reg, { kind: 'notes', notes }, user), 'Notes saved.');
    if (!r.ok) setNotesError(r.error ?? 'Not saved.');
  };
  const log = (channel: ConfirmationChannel) => run(() => updateRegistration(store, reg, { kind: 'logged', channel }, user), 'Recorded.');
  const makeLetter = async () => {
    if (!records || !person) return;
    setBusy(true);
    try {
      const { bytes, letters } = await lettersPdf([{ registration: reg, person }], { enrollments: allEnrollments, payments }, records, localISODate());
      if (letters.length) await saveFile(`confirmation-${reg.confirmationCode}.pdf`, bytes, PDF_TYPE);
      else toast.info('There is nothing left to confirm in this registration.');
    } catch (err) { toast.error(describeError(err), 'The letter could not be made.'); }
    setBusy(false);
  };
  const noEmail = emailProblem(person);
  const confirm = () => run(() => updateRegistration(store, reg, { kind: 'confirm' }, user), `Registration ${reg.confirmationCode} marked as confirmed.`);

  return (
    <div className="space-y-4">
      <div className="space-y-4 print:hidden">
        <button type="button" className="btn-secondary" onClick={onBack}>
          <ArrowLeft className="w-5 h-5" aria-hidden="true" />Back to the list
        </button>

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Registration {reg.confirmationCode}</h1>
            <p className="text-base text-gray-700 mt-1">
              <span className={`badge ${STATUS_TONE[reg.status]}`}>{STATUS_LABEL[reg.status]}</span>{' '}
              {SOURCE_LABEL[reg.source]} · {formatMoment(reg.submittedAt)}{enteredBy ? ` · entered by ${enteredBy}` : ''}{term ? ` · ${term.name}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary" onClick={() => window.print()}>
              <Printer className="w-5 h-5" aria-hidden="true" />Print receipt
            </button>
            {canEdit && reg.status === 'submitted' && <button type="button" className="btn-primary" onClick={confirm} disabled={busy}>Mark as confirmed</button>}
            {canEdit && reg.status !== 'cancelled' && <button type="button" className="btn-danger" onClick={() => setCancelAll(true)} disabled={busy}>Cancel the whole registration</button>}
          </div>
        </div>

        {offers.length > 0 && (
          <Notice tone="warning" title={offers.length === 1 ? 'A place is free' : 'Places are free'}>
            <ul className="space-y-2">
              {offers.map(o => (
                <li key={o.enrollment.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>{offeringName(o.offeringId)}: first on the waitlist is <strong>{nameOf(o.enrollment.personId)}</strong>.</span>
                  <span className="flex flex-wrap gap-2">
                    <button type="button" className="btn-primary" disabled={busy} onClick={() => promote(o.enrollment)}>Give the place to {nameOf(o.enrollment.personId)}</button>
                    <button type="button" className="btn-secondary" onClick={() => setOffers(x => x.filter(y => y !== o))}>Not now</button>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-sm">Nobody is told by itself. If you give the place, Schola offers you the email to send.</p>
          </Notice>
        )}
        {news.map(n => (
          <Notice key={`${n.kind}-${n.enrollments.map(e => e.id).join()}`} tone="info" title={`Does ${nameOf(n.personId)} know?`}
            action={<span className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary" disabled={!records} onClick={() => setWriting(n)}><Mail className="w-5 h-5" aria-hidden="true" />Write the email</button>
              <button type="button" className="btn-secondary" onClick={() => told(n)}>They know</button>
            </span>}>
            {n.kind === 'place' ? 'They have a place now' : n.enrollments.length === 1 ? 'Their place is cancelled' : 'Their places are cancelled'}: {n.enrollments.map(e => offeringName(e.offeringId)).join('; ')}. Nothing was sent to them yet.
          </Notice>
        ))}

        <section className="card space-y-2" aria-labelledby="reg-person-h">
          <h2 id="reg-person-h" className="text-lg font-bold">Person</h2>
          {person ? (
            <>
              <p className="text-base font-semibold">{personName(person)}{person.mergedIntoId ? ' (record merged into another)' : ''}</p>
              {canSeeContact ? (
                <p className="text-base text-gray-800">
                  {[person.email, person.phone && formatPhone(person.phone), [person.street, person.city, [person.state, person.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(' · ') || 'No contact details on file.'}
                </p>
              ) : canSeeEmail && (
                <p className="text-base text-gray-800">{person.email || 'No email address on file.'}</p>
              )}
              <p className="text-base text-gray-700">Member status: {person.memberStatus.replace('-', ' ')}</p>
            </>
          ) : <p className="text-base">The person record for this registration is missing.</p>}
        </section>

        <section className="card space-y-3" aria-labelledby="reg-places-h">
          <h2 id="reg-places-h" className="text-lg font-bold">Places</h2>
          {mine.length === 0 ? <p className="text-base">This registration has no places.</p> : (
            <TableBox>
              <table className="w-full text-base">
                <caption className="sr-only">Places in this registration</caption>
                <thead>
                  <tr className="border-b border-gray-300 text-left">
                    <th scope="col" className="py-2 pr-3">Offering</th>
                    <th scope="col" className="py-2 pr-3">Status</th>
                    <th scope="col" className="py-2 pr-3 text-right">Price</th>
                    {canEdit && <th scope="col" className="py-2"><span className="sr-only">Actions</span></th>}
                  </tr>
                </thead>
                <tbody>
                  {mine.map(e => {
                    const o = offering(e.offeringId);
                    const free = o ? spotsLeft(o, allEnrollments) : null;
                    return (
                      <tr key={e.id} className="border-b border-gray-200 align-top">
                        <td className="py-2 pr-3">
                          <span className="font-semibold">{offeringName(e.offeringId)}</span>
                          {o && <span className="block text-sm text-gray-700">{describeSchedule(o.schedule)}</span>}
                        </td>
                        <td className="py-2 pr-3">{enrollmentStatus(e)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{priceText(e.priceCents)}</td>
                        {canEdit && (
                          <td className="py-2 text-right whitespace-nowrap">
                            {e.status === 'waitlisted' && (free === null || free > 0) && (
                              <button type="button" className="btn-ghost" disabled={busy} onClick={() => promote(e)}>
                                Give a place{' '}<span className="sr-only">in {offeringName(e.offeringId)}</span>
                              </button>
                            )}
                            {e.status !== 'cancelled' && (
                              <button type="button" className="btn-ghost text-red-800" disabled={busy} onClick={() => setToCancel(e)}>
                                Cancel{' '}<span className="sr-only">the place in {offeringName(e.offeringId)}</span>
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableBox>
          )}
        </section>

        <section className="card space-y-2" aria-labelledby="reg-money-h">
          <h2 id="reg-money-h" className="text-lg font-bold">Amounts</h2>
          <dl className="text-base space-y-1 max-w-md">
            <div className="flex justify-between gap-4"><dt>Charged when registered</dt><dd className="tabular-nums font-semibold">{formatCents(reg.totalCents)}</dd></div>
            <div className="flex justify-between gap-4"><dt>Fees for the places held now</dt><dd className="tabular-nums">{formatCents(enrolledNow)}</dd></div>
            {paid !== null && <div className="flex justify-between gap-4"><dt>Payments recorded</dt><dd className="tabular-nums">{formatCents(paid)}</dd></div>}
            {balance !== null && (
              <div className="flex justify-between gap-4 font-bold border-t border-gray-300 pt-1">
                <dt>{balance > 0 ? 'Still owed' : balance < 0 ? 'Paid more than charged' : 'Balance'}</dt>
                <dd className="tabular-nums">{balance === 0 ? 'Paid in full' : formatCents(Math.abs(balance))}</dd>
              </div>
            )}
          </dl>
          {balance !== null && balance < 0 && canRecordPayments && (
            <p className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => setGiving(true)}>They give it to the school</button>
              <span className="text-base">Otherwise record a refund on the Payments screen.</span>
            </p>
          )}
          {giving && balance !== null && balance < 0 && (
            <ConfirmDialog title={`Book ${formatCents(-balance)} as a donation?`} confirmLabel="Yes, it is a donation" cancelLabel="No, go back" onCancel={() => setGiving(false)}
              onConfirm={async () => { if ((await run(() => giveOverpayment(store, user, reg.id, -balance, localISODate()), 'Booked as a donation. The registration is now paid in full.')).ok) setGiving(false); }}>
              <p>Do this only if {person ? personName(person) : 'the person'} agreed. No money moves: it is taken off this registration and counted as a gift.</p>
            </ConfirmDialog>
          )}
          {payments && payments.length > 0 && (
            <ul className="text-base list-disc pl-6">
              {payments.map(p => (
                <li key={p.id}>{formatDate(p.receivedOn)}: {formatCents(p.amountCents)} by {p.method}{p.checkNumber ? ` #${p.checkNumber}` : ''}</li>
              ))}
            </ul>
          )}
          <p className="text-sm text-gray-700">
            The amount charged is what was due when they registered (with any late fee). It does not change by itself when places change: record refunds and extra payments on the Payments screen.
          </p>
        </section>

        <section className="card space-y-3" aria-labelledby="reg-notes-h">
          <h2 id="reg-notes-h" className="text-lg font-bold">Notes</h2>
          {canEdit ? (
            <form noValidate onSubmit={e => { e.preventDefault(); void saveNotes(); }} className="space-y-2">
              <TextAreaField label="Notes on this registration" optional rows={4} value={notes} onChange={e => setNotes(e.target.value)} error={notesError} />
              <button type="submit" className="btn-primary" disabled={busy || notes === (reg.notes ?? '')}>Save notes</button>
            </form>
          ) : <p className="text-base whitespace-pre-line">{reg.notes || 'No notes.'}</p>}
        </section>

        <section className="card space-y-3" aria-labelledby="reg-log-h">
          <h2 id="reg-log-h" className="text-lg font-bold">Confirmation</h2>
          <p className="text-base text-gray-800">{sending.on
            ? 'Schola emails it by itself and notes that here. Record the other ways in which you sent it.'
            : 'Schola does not send anything by itself here. Record each way you sent it.'}</p>
          {(canEdit || canEnter) && reg.status !== 'cancelled' && person && (
            <p className="flex flex-wrap gap-2">
              <button type="button" className="btn-secondary" disabled={busy || !records || !!noEmail} onClick={() => setWriting('confirmation')}>
                <Mail className="w-5 h-5" aria-hidden="true" />{reg.confirmation.emailedAt ? 'Email it again' : 'Email it'}
              </button>
              <button type="button" className="btn-secondary" disabled={busy || !records} onClick={() => void makeLetter()}>
                <FileText className="w-5 h-5" aria-hidden="true" />Make the letter (PDF)
              </button>
              {noEmail && canSeeEmail && <span className="text-base self-center">{PROBLEM_WORDS[noEmail]}</span>}
            </p>
          )}
          <ul className="space-y-2 text-base">
            {CHANNELS.map(c => (
              <li key={c.key} className="flex flex-wrap items-center gap-3">
                <span className="w-24 font-semibold">{c.label}</span>
                <span>{reg.confirmation[c.field] ? formatMoment(reg.confirmation[c.field]) : 'Not yet'}</span>
                {(canEdit || canEnter) && (
                  <button type="button" className="btn-ghost" disabled={busy} onClick={() => log(c.key)}>
                    Record as {c.label.toLowerCase()} now
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>

      <Receipt reg={reg} person={person} enrollments={mine} offering={offering} payments={payments} settings={settings} />

      {writing && records && person && writing === 'confirmation' && (
        <SendDialog title={`Confirmation for ${personName(person)}`} sending={sending} to={peopleToEmail([person])}
          content={() => { const f = confirmationFacts(reg, person, allEnrollments, payments, records); return f && confirmationEmail(f, records); }}
          request={() => ({ kind: 'confirmation', registrationIds: [reg.id] })}
          onOwn={async () => (await log('emailed')).ok} onClose={() => setWriting(null)} />
      )}
      {writing && records && writing !== 'confirmation' && (
        <NewsDialog news={writing} person={people.find(p => p.id === writing.personId) ?? null}
          code={registrations.find(r => r.id === writing.enrollments[0].registrationId)?.confirmationCode ?? null}
          records={records} sending={sending}
          onOwn={async subject => {
            if (mayLogMessages) {
              const r = await run(() => logHandedOff(store, user, writing.kind === 'place' ? 'confirmation' : 'cancellation', {
                subject, recipientCount: 1, termId: reg.termId, offeringIds: writing.enrollments.map(e => e.offeringId),
              }), 'Noted in the history of emails.');
              if (!r.ok) return false;
            }
            told(writing);
            return true;
          }}
          onClose={sent => { if (sent) told(writing); setWriting(null); }} />
      )}
      {toCancel && (
        <ConfirmDialog title="Cancel this place?" confirmLabel="Cancel the place" cancelLabel="Keep it" destructive
          onConfirm={() => void doCancel(toCancel)} onCancel={() => setToCancel(null)}>
          <p>{person ? personName(person) : 'This person'} will no longer have {toCancel.status === 'waitlisted' ? 'a waitlist place' : 'a place'} in <strong>{offeringName(toCancel.offeringId)}</strong>.</p>
          <p>Payments are not changed. Record any refund on the Payments screen.</p>
        </ConfirmDialog>
      )}
      {cancelAll && (
        <ConfirmDialog title="Cancel the whole registration?" confirmLabel="Cancel the registration" cancelLabel="Keep it" destructive
          onConfirm={() => void doCancelAll()} onCancel={() => setCancelAll(false)}>
          <p>Every place in registration {reg.confirmationCode} will be cancelled.</p>
          <p>Payments are not changed. Record any refund on the Payments screen.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

/** Tells somebody about a place that was cancelled or given. */
function NewsDialog({ news, person, code, records, sending, onOwn, onClose }: {
  news: News; person: Person | null; code: string | null; records: MailRecords; sending: Sending;
  onOwn: (subject: string) => Promise<boolean>; onClose: (sent: boolean) => void;
}) {
  const name = person ? personName(person) : 'Somebody';
  const content = (note: string) => (news.kind === 'place' ? placeEmail(name, code, news.enrollments, note, records) : cancelledEmail(name, news.enrollments, note, records));
  return (
    <SendDialog title={`Tell ${name}`} sending={sending} to={person ? peopleToEmail([person]) : { to: [], cannot: [{ personId: news.personId, name, why: 'no-person' }] }} withNote
      content={content} request={note => ({ kind: news.kind, enrollmentIds: news.enrollments.map(e => e.id), note })}
      onOwn={() => onOwn(content('')?.subject ?? '')} onSent={() => onClose(true)} onClose={() => onClose(false)} />
  );
}

/** Printed only (hidden on screen). */
function Receipt({ reg, person, enrollments, offering, payments, settings }: {
  reg: Registration; person: Person | null; enrollments: Enrollment[]; offering: (id: ID) => Offering | null;
  payments: readonly Payment[] | null; settings: Settings;
}) {
  const org = settings.org;
  const paid = payments ? sumCents(payments.map(p => p.amountCents)) : 0;
  const owed = reg.totalCents - paid;
  const active = enrollments.filter(e => e.status !== 'cancelled');
  return (
    <section className="hidden print:block text-black text-[12pt] space-y-3" aria-hidden="true" data-testid="receipt">
      <header className="border-b-2 border-black pb-2">
        {org.name && <p className="text-[18pt] font-bold">{org.name}</p>}
        <p>{[org.street, [org.city, [org.state, org.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(', ')}</p>
        {org.phone && <p>{org.phone}</p>}
      </header>
      <h2 className="text-[14pt] font-bold">Registration receipt</h2>
      <p>Confirmation code <strong>{reg.confirmationCode}</strong> · {formatMoment(reg.submittedAt)}</p>
      {person && <p>{personName(person)}</p>}
      <table className="w-full border-collapse">
        <tbody>
          {active.map(e => {
            const o = offering(e.offeringId);
            return (
              <tr key={e.id} className="border-b border-gray-500 align-top">
                <td className="py-1 pr-2">{o ? `${o.number} ${o.title}` : 'Offering'}{o && <span className="block text-[10pt]">{describeSchedule(o.schedule)}</span>}</td>
                <td className="py-1 pr-2">{enrollmentStatus(e)}</td>
                <td className="py-1 text-right">{e.status === 'enrolled' ? priceText(e.priceCents) : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p>Charged: {formatCents(reg.totalCents)}{payments ? ` · Received: ${formatCents(paid)}` : ''}</p>
      {payments && owed > 0 && howToPay(org, owed, reg.confirmationCode).map(l => <p key={l}>{l}</p>)}
      {payments && owed <= 0 && <p>Paid in full. Thank you.</p>}
    </section>
  );
}

