/**
 * The booking grid (#/admin/bookings): presenters and dates being arranged
 * for a term. Members of the curriculum committee enter and change their own;
 * the program chair reserves dates, authorizes pay and accepts.
 */
import { useState } from 'react';
import { CalendarCheck2, CheckCircle2, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { BOOKING_STATUS_LABELS, bookingDateText, mayEditBooking, missingForCatalog, missingForReserving, sortBookings, usesOfDate } from '../../core/bookings';
import type { Booking, BookingStatus, Presenter } from '../../core/model';
import { formatCents } from '../../core/money';
import { useAuth, usePermission, useQuery, useSettings, useStore } from '../../core/react';
import { formatTime } from '../../core/schedule';
import { formatDate, localISODate, normalizeName } from '../../core/text';
import { ConfirmDialog, EmptyState, Modal, Notice, PageHeader, SelectField, TextAreaField, useSave } from '../../ui';
import { BookingForm } from './bookings/BookingForm';
import { acceptBooking, authorizePay, decideBooking, type Decision } from './bookings/bookingActions';
import { fileSlug } from './reports/csv';
import { ExportButton, LoadError, TableCard, TD, TERM_NONE, TermSelect, TH, sortTerms, termName, useCsvExport } from './reports/shared';

const BADGE: Record<BookingStatus, string> = {
  proposed: 'bg-blue-100 text-blue-950 border-blue-300', tentative: 'bg-amber-100 text-amber-950 border-amber-400',
  accepted: 'bg-green-100 text-green-900 border-green-300', declined: 'bg-gray-200 text-gray-900 border-gray-400', withdrawn: 'bg-gray-200 text-gray-900 border-gray-400',
};
type Show = 'open' | 'waiting' | 'all';

export default function Bookings() {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const exportCsv = useCsvExport();
  const mayPropose = usePermission('bookings.propose');
  const mayDecide = usePermission('bookings.decide');
  const mayAdd = mayPropose || mayDecide;
  const settings = useSettings();
  const bookings = useQuery('bookings');
  const terms = useQuery('terms');
  const offerings = useQuery('offerings');
  const presenters = useQuery('presenters');
  const venues = useQuery('venues');
  const hosts = useQuery('hosts');
  const [termChoice, setTermChoice] = useState<string | null>(null);
  const [show, setShow] = useState<Show>('open');
  const [form, setForm] = useState<{ booking: Booking | null } | null>(null);
  const [accepting, setAccepting] = useState<Booking | null>(null);
  const [asking, setAsking] = useState<{ booking: Booking; decision: Decision } | null>(null);
  const [note, setNote] = useState('');
  const today = localISODate();

  // Bookings are for what comes next, so the newest term is shown first.
  const termKey = termChoice ?? sortTerms(terms.data.filter(t => t.status !== 'archived'))[0]?.id ?? TERM_NONE;
  const inTerm = bookings.data.filter(b => (termKey === TERM_NONE ? b.termId === null : b.termId === termKey));
  const waiting = (b: Booking) => b.status === 'proposed' || b.status === 'tentative';
  const list = sortBookings(inTerm.filter(b => show === 'all' || (show === 'waiting' ? waiting(b) : waiting(b) || b.status === 'accepted')));
  const count = (s: BookingStatus) => inTerm.filter(b => b.status === s).length;
  const venueName = (b: Booking) => { const v = venues.data.find(x => x.id === b.venueId); return v ? [v.name, v.room].filter(Boolean).join(', ') : ''; };
  const time = (b: Booking) => (b.start ? `${formatTime(b.start)}${b.end ? ` to ${formatTime(b.end)}` : ''}` : '');
  const pay = (b: Booking) => (b.honorariumCents === 0 ? 'None' : formatCents(b.honorariumCents));
  const needs = (b: Booking) => (b.status === 'proposed' ? missingForReserving(b) : b.status === 'tentative' ? missingForCatalog(b) : []);

  const decide = async (b: Booking, decision: Decision, why = '') => {
    const done = { reserve: 'The date is reserved.', decline: 'The booking was declined.', withdraw: 'The booking was withdrawn.', reopen: 'The booking is open again.' }[decision];
    return (await save(() => decideBooking(store, user, b, decision, why, today), done)).ok;
  };
  const download = () => exportCsv(`bookings-${fileSlug(termName(terms.data, termKey))}`, [
    ['Date', 'Starts', 'Ends', 'Title', 'Presenter', 'Email', 'Phone', 'Room', 'Pay', 'Pay authorized', 'Booked by', 'Status', 'Still needed'],
    ...list.map(b => [b.date, b.start, b.end, b.title, b.presenterName, b.presenterEmail, b.presenterPhone, venueName(b), (b.honorariumCents / 100).toFixed(2),
      b.honorariumCents ? b.honorariumAuthorizedOn ?? 'No' : '', b.bookedByName, BOOKING_STATUS_LABELS[b.status], needs(b).join('; ')]),
  ]);

  const loading = bookings.loading || terms.loading || settings.loading;
  const error = bookings.error ?? terms.error ?? offerings.error;
  return (
    <div className="space-y-6">
      <PageHeader title="Booking grid"
        description="Presenters and dates being arranged for a term. A booking is proposed, then its date is reserved, and it is accepted once everything for the catalog is there."
        actions={mayAdd && (
          <button type="button" className="btn-primary" onClick={() => setForm({ booking: null })}><Plus className="w-5 h-5" aria-hidden="true" />Add a booking</button>
        )} />
      {error && <LoadError what="the bookings" error={error} />}
      {loading && !error && <p role="status" className="text-base">Loading bookings…</p>}
      {!loading && !error && (
        <>
          <div className="card grid gap-4 sm:grid-cols-2">
            <TermSelect terms={terms.data} value={termKey} onChange={setTermChoice} showNone={bookings.data.some(b => b.termId === null)} />
            <SelectField label="Show" value={show} onChange={e => setShow(e.target.value as Show)}>
              <option value="open">Proposed, tentative and accepted</option>
              <option value="waiting">Only what is not accepted yet</option>
              <option value="all">All, with declined and withdrawn</option>
            </SelectField>
          </div>
          {list.length === 0 ? (
            <EmptyState icon={<CalendarCheck2 className="w-10 h-10" />} title="No bookings here yet"
              action={mayAdd && <button type="button" className="btn-primary" onClick={() => setForm({ booking: null })}>Add a booking</button>}>
              Add a presenter as soon as you have a name and an idea. The rest can follow.
            </EmptyState>
          ) : (
            <TableCard id="bookings-table" title={`Bookings for ${termName(terms.data, termKey)}`}
              description={`${count('proposed')} proposed, ${count('tentative')} tentative, ${count('accepted')} accepted`}
              actions={<ExportButton onClick={download} />}>
              <table className="min-w-full">
                <caption className="sr-only">Bookings by date</caption>
                <thead className="bg-gray-50"><tr>{['Date', 'Title and presenter', 'Pay', 'Status', 'What to do'].map(h => <th key={h} scope="col" className={TH}>{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-gray-200">
                  {list.map(b => {
                    const missing = needs(b);
                    const others = b.date && waiting(b) ? usesOfDate(b.date, bookings.data, offerings.data, b.id) : [];
                    const mine = mayEditBooking(user, b);
                    return (
                      <tr key={b.id}>
                        <td className={TD}>
                          <span className="font-semibold whitespace-nowrap">{bookingDateText(b)}</span>
                          {time(b) && <span className="block whitespace-nowrap">{time(b)}</span>}
                          {venueName(b) && <span className="block">{venueName(b)}</span>}
                          {others.length > 0 && <span className="block text-amber-900 font-semibold">Also that day: {others.map(o => o.label).join('; ')}</span>}
                        </td>
                        <td className={`${TD} min-w-[14rem]`}>
                          <span className="font-semibold">{b.title}</span>
                          <span className="block">{b.presenterName}</span>
                          <span className="block text-gray-700">Booked by {b.bookedByName}</span>
                        </td>
                        <td className={TD}>
                          {pay(b)}
                          {b.honorariumCents > 0 && <span className="block text-gray-700">{b.honorariumAuthorizedOn ? `Authorized ${formatDate(b.honorariumAuthorizedOn)}` : 'Not authorized yet'}</span>}
                        </td>
                        <td className={TD}>
                          <span className={`badge text-sm border ${BADGE[b.status]}`}>{BOOKING_STATUS_LABELS[b.status]}</span>
                          {b.decisionNote && b.status !== 'proposed' && <span className="block mt-1">{b.decisionNote}</span>}
                        </td>
                        <td className={`${TD} min-w-[16rem]`}>
                          {missing.length > 0 && <p className="mb-2">Still needed: {missing.join(', ')}.</p>}
                          <div className="flex flex-wrap gap-2">
                            {mayDecide && b.status === 'proposed' && missing.length === 0 && (
                              <button type="button" className="btn-primary" onClick={() => void decide(b, 'reserve')}>Reserve the date<span className="sr-only"> for {b.title}</span></button>
                            )}
                            {mayDecide && waiting(b) && b.honorariumCents > 0 && !b.honorariumAuthorizedOn && (
                              <button type="button" className="btn-secondary" onClick={() => void save(() => authorizePay(store, user, b, today), `Authorized ${formatCents(b.honorariumCents)} for ${b.presenterName}.`)}>
                                Authorize pay<span className="sr-only"> for {b.title}</span>
                              </button>
                            )}
                            {mayDecide && b.status === 'tentative' && missing.length === 0 && (
                              <button type="button" className="btn-primary" onClick={() => setAccepting(b)}><CheckCircle2 className="w-5 h-5" aria-hidden="true" />Accept<span className="sr-only"> {b.title}</span></button>
                            )}
                            {mine && <button type="button" className="btn-secondary" onClick={() => setForm({ booking: b })}>Change<span className="sr-only"> {b.title}</span></button>}
                            {mayDecide && waiting(b) && <button type="button" className="btn-ghost" onClick={() => { setNote(''); setAsking({ booking: b, decision: 'decline' }); }}>Decline<span className="sr-only"> {b.title}</span></button>}
                            {!mayDecide && mine && waiting(b) && <button type="button" className="btn-ghost" onClick={() => setAsking({ booking: b, decision: 'withdraw' })}>Withdraw<span className="sr-only"> {b.title}</span></button>}
                            {mine && (b.status === 'withdrawn' || (mayDecide && b.status === 'declined')) && (
                              <button type="button" className="btn-secondary" onClick={() => void decide(b, 'reopen')}>Open again<span className="sr-only">: {b.title}</span></button>
                            )}
                            {b.offeringId && offerings.data.some(o => o.id === b.offeringId) && <Link className="btn-secondary" to="/admin/offerings">Go to offerings</Link>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableCard>
          )}
        </>
      )}
      {form && (
        <BookingForm booking={form.booking} termId={termKey === TERM_NONE ? null : termKey} terms={terms.data} venues={venues.data} hosts={hosts.data}
          presenters={presenters.data} kinds={settings.data?.offeringKinds ?? []} categories={settings.data?.categories ?? []}
          bookings={bookings.data} offerings={offerings.data} onClose={() => setForm(null)} />
      )}
      {asking && (
        <ConfirmDialog title={asking.decision === 'decline' ? `Decline “${asking.booking.title}”?` : `Withdraw “${asking.booking.title}”?`}
          confirmLabel={asking.decision === 'decline' ? 'Decline it' : 'Withdraw it'} destructive onCancel={() => setAsking(null)}
          onConfirm={async () => { if (await decide(asking.booking, asking.decision, asking.decision === 'decline' ? note : '')) setAsking(null); }}>
          <p>The date becomes free again. The booking stays in the list and can be opened again.</p>
          {asking.decision === 'decline' && <TextAreaField label="Why" optional rows={2} value={note} onChange={e => setNote(e.target.value)} />}
        </ConfirmDialog>
      )}
      {accepting && (
        <AcceptDialog booking={accepting} presenters={presenters.data} onClose={() => setAccepting(null)}
          onAccept={async id => {
            const out = await save(() => acceptBooking(store, user, accepting, id, settings.data?.offeringKinds ?? [], today),
              `Accepted. “${accepting.title}” is now a draft offering: give it a number and a price on the Offerings screen.`);
            if (out.ok) setAccepting(null);
          }} />
      )}
    </div>
  );
}

/** Two people can have the same name, so Schola asks which presenter it is instead of guessing. */
function AcceptDialog({ booking, presenters, onAccept, onClose }: {
  booking: Booking; presenters: readonly Presenter[]; onAccept: (presenterId: string) => Promise<void>; onClose: () => void;
}) {
  const same = presenters.filter(p => normalizeName(p.name) === normalizeName(booking.presenterName));
  const [choice, setChoice] = useState(booking.presenterId ?? (same.length ? '' : 'new'));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const linked = presenters.find(p => p.id === booking.presenterId);
  const options = linked && !same.includes(linked) ? [linked, ...same] : same;
  const accept = async () => {
    if (!choice) { setError('Choose who this presenter is.'); return; }
    setBusy(true);
    await onAccept(choice);
    setBusy(false);
  };
  return (
    <Modal title={`Accept “${booking.title}”`} onClose={onClose} dismissible={!busy}
      footer={<>
        <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="btn-primary" onClick={() => void accept()} disabled={busy}>{busy ? 'Saving…' : 'Accept the booking'}</button>
      </>}>
      <div className="space-y-4 text-base">
        <p>Schola makes a draft offering from this booking. The public does not see it until it is published.</p>
        {options.length > 0 && (
          <>
            {same.length > 0 && !linked && <Notice tone="warning">There is already a presenter called {booking.presenterName}. Is it the same person?</Notice>}
            <SelectField label="Presenter" value={choice} error={error} onChange={e => { setChoice(e.target.value); setError(null); }}>
              <option value="">Choose…</option>
              {options.map(p => <option key={p.id} value={p.id}>{p.name}{p.email || p.phone ? ` (${p.email || p.phone})` : ''}, already in the list</option>)}
              <option value="new">A different person: add {booking.presenterName}</option>
            </SelectField>
          </>
        )}
      </div>
    </Modal>
  );
}
