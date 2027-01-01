/**
 * Snow and emergencies (#/admin/call-off): call off some or all of a day's
 * classes at once, and tell the people who registered. The website shows it straight away.
 */
import { useMemo, useState } from 'react';
import { CloudSnow, Copy, Mail } from 'lucide-react';
import { peopleToEmail } from '../../core/mail/group';
import { NAME_MARK } from '../../core/mail/marks';
import { calledOffEmail } from '../../core/mail/notices';
import type { ID, SessionLog } from '../../core/model';
import { personName } from '../../core/people';
import { useAuth, usePermission, useQuery, useStore } from '../../core/react';
import { addDays, formatShortDate, formatTime, nextMeetingDay } from '../../core/schedule';
import { meetingsOn } from '../../core/site';
import { formatPhone, isISODate, localISODate } from '../../core/text';
import { CheckboxField, ConfirmDialog, EmptyState, Notice, PageHeader, TextField, useSave, useToast } from '../../ui';
import { callBackOn, callOffMeetings } from './calloff/callOff';
import { SendDialog } from './mail/SendDialog';
import { useMailRecords } from './mail/useMailRecords';
import { useSending } from './mail/useSending';
import { logHandedOff } from './reminders/logMessage';
import { ExportButton, LoadError, offeringLabel, TableCard, TD, TH, useCsvExport } from './reports/shared';

export default function CallOff() {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const today = localISODate();
  const offerings = useQuery('offerings');
  const sessions = useQuery('sessions', { where: { held: false } });
  const [date, setDate] = useState(today);
  const [picked, setPicked] = useState<ID[]>([]);
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [backOn, setBackOn] = useState<SessionLog | null>(null);

  const real = isISODate(date);
  const meetings = real ? meetingsOn(offerings.data, date) : [];
  const next = real && meetings.length === 0 ? nextMeetingDay(offerings.data, date) : null;
  const offNow = new Map(sessions.data.filter(s => s.date === date).map(s => [s.offeringId, s]));
  const stillOn = meetings.filter(o => !offNow.has(o.id));
  const chosen = stillOn.filter(o => picked.includes(o.id));
  const upcoming = sessions.data.filter(s => s.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  const titleOf = (id: ID) => { const o = offerings.data.find(x => x.id === id); return o ? offeringLabel(o) : 'An offering that no longer exists'; };
  const error = offerings.error ?? sessions.error;
  const startOf = (o: (typeof meetings)[number]) => ('start' in o.schedule ? formatTime(o.schedule.start) : '') || 'Time not set';

  return (
    <div className="space-y-6">
      <PageHeader title="Snow and emergencies" description="Call off classes for a day. The website, the weekly email and the mealtime announcements show it at once. Then tell the people who registered: nobody is called or emailed by itself." />
      {error && <LoadError what="the classes" error={error} />}
      <section className="card space-y-4" aria-labelledby="calloff-day">
        <h2 id="calloff-day" className="text-xl font-semibold">Which day?</h2>
        <div className="flex flex-wrap items-end gap-3">
          <TextField label="Day" type="date" value={date} onChange={e => { setDate(e.target.value); setPicked([]); }} error={real ? undefined : 'Enter a real date.'} />
          <button type="button" className="btn-secondary" onClick={() => { setDate(today); setPicked([]); }}>Today</button>
          <button type="button" className="btn-secondary" onClick={() => { setDate(addDays(today, 1)); setPicked([]); }}>Tomorrow</button>
        </div>
        {offerings.loading || sessions.loading ? <p role="status">Loading…</p> : meetings.length === 0 ? (
          <EmptyState icon={<CloudSnow className="w-10 h-10" />} title={`Nothing is planned for ${real ? formatShortDate(date) : 'that day'}`}
            action={next && <button type="button" className="btn-secondary" onClick={() => { setDate(next); setPicked([]); }}>Go to the next day with classes, {formatShortDate(next)}</button>} />
        ) : (
          <>
            <fieldset>
              <legend className="field-label">Classes and events on {formatShortDate(date)}</legend>
              {stillOn.length > 1 && (
                <CheckboxField label={<strong>All of them</strong>} checked={chosen.length === stillOn.length} onChange={e => setPicked(e.target.checked ? stillOn.map(o => o.id) : [])} />
              )}
              {meetings.map(o => offNow.has(o.id)
                ? <p key={o.id} className="py-2 text-base text-gray-800">{startOf(o)}: {offeringLabel(o)} <strong>(called off)</strong></p>
                : <CheckboxField key={o.id} label={`${startOf(o)}: ${offeringLabel(o)}`} checked={picked.includes(o.id)}
                    onChange={e => setPicked(p => (e.target.checked ? [...p, o.id] : p.filter(x => x !== o.id)))} />)}
            </fieldset>
            {stillOn.length > 0 && (
              <>
                <TextField label="Reason" optional value={reason} onChange={e => setReason(e.target.value)} help="The public sees this, for example: Snow. We will add a meeting at the end of the term." />
                <button type="button" className="btn-danger" disabled={chosen.length === 0} onClick={() => setConfirming(true)}>
                  Call off {chosen.length === 0 ? '…' : chosen.length === 1 ? 'this class' : `these ${chosen.length} classes`}
                </button>
              </>
            )}
          </>
        )}
      </section>

      {offNow.size > 0 && real && <WhomToTell date={date} off={[...offNow.values()]} titleOf={titleOf} />}

      {upcoming.length > 0 && (
        <TableCard id="calloff-list" title="Called off from today on">
          <table className="min-w-full">
            <caption className="sr-only">Classes called off from today on</caption>
            <thead className="bg-gray-50"><tr>{['Day', 'Class', 'Reason'].map(h => <th key={h} scope="col" className={TH}>{h}</th>)}<th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody className="divide-y divide-gray-200">
              {upcoming.map(s => (
                <tr key={s.id}>
                  <td className={`${TD} whitespace-nowrap`}>{formatShortDate(s.date)}</td>
                  <td data-main className={TD}>{titleOf(s.offeringId)}</td>
                  <td className={TD}>{s.calledOffReason || 'None given'}</td>
                  <td className={TD}><button type="button" className="btn-secondary" onClick={() => setBackOn(s)}>It takes place after all<span className="sr-only">: {titleOf(s.offeringId)}, {formatShortDate(s.date)}</span></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableCard>
      )}

      {confirming && (
        <ConfirmDialog title={`Call off ${chosen.length === 1 ? `“${chosen[0].title}”` : `${chosen.length} classes`} on ${formatShortDate(date)}?`}
          confirmLabel="Yes, call off" cancelLabel="No, go back" destructive onCancel={() => setConfirming(false)}
          onConfirm={async () => {
            const out = await save(() => callOffMeetings(store, user, chosen, date, reason),
              n => `${n === 1 ? 'The class is' : `${n} classes are`} called off. Now tell the people who registered: they are listed below.`);
            if (out.ok) { setPicked([]); setConfirming(false); }
          }}>
          <ul className="list-disc pl-6">{chosen.map(o => <li key={o.id}>{offeringLabel(o)}</li>)}</ul>
          <p>Only this day is called off. The other meetings stay as planned.</p>
        </ConfirmDialog>
      )}
      {backOn && (
        <ConfirmDialog title={`Does ${titleOf(backOn.offeringId)} take place after all?`} confirmLabel="Yes, it takes place" cancelLabel="No, still called off"
          onCancel={() => setBackOn(null)}
          onConfirm={async () => { if ((await save(() => callBackOn(store, user, backOn, titleOf(backOn.offeringId)), 'It takes place after all. Tell the people you had already told.')).ok) setBackOn(null); }}>
          <p>The notice for {formatShortDate(backOn.date)} disappears from the website.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

function WhomToTell({ date, off, titleOf }: { date: string; off: SessionLog[]; titleOf: (id: ID) => string }) {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const sending = useSending();
  const { records } = useMailRecords();
  const maySend = [usePermission('offerings.callOff'), usePermission('communications.send')].some(Boolean);
  const mayLog = usePermission('communications.send');
  const [writing, setWriting] = useState(false);
  const offeringIds = off.map(s => s.offeringId);
  const mayContact = usePermission('people.viewContact');
  const toast = useToast();
  const exportCsv = useCsvExport();
  const enrollments = useQuery('enrollments', { where: { status: 'enrolled' } });
  const people = useQuery('people');
  const rows = useMemo(() => {
    const byPerson = new Map<ID, ID[]>();
    for (const e of enrollments.data) if (offeringIds.includes(e.offeringId)) byPerson.set(e.personId, [...(byPerson.get(e.personId) ?? []), e.offeringId]);
    return people.data.filter(p => byPerson.has(p.id)).map(p => ({ p, classes: byPerson.get(p.id)! })).sort((a, b) => personName(a.p).localeCompare(personName(b.p)));
  }, [enrollments.data, people.data, offeringIds.join()]);
  const emails = [...new Set(rows.map(r => r.p.email?.trim()).filter((x): x is string => !!x))];
  const copy = async () => {
    try { await navigator.clipboard.writeText(emails.join(', ')); toast.success(`Copied ${emails.length} email addresses. Paste them in the Bcc box of an email, so people do not see each other's addresses.`); }
    catch { toast.error('This device did not allow copying. Use Download instead.'); }
  };
  if (enrollments.loading || people.loading) return <p role="status">Loading the people to tell…</p>;
  const classes = records ? off.flatMap(s => { const offering = records.offerings.get(s.offeringId); return offering ? [{ offering, reason: s.calledOffReason }] : []; }) : [];
  const write = maySend && (sending.on || mayContact) && (
    <button type="button" className="btn-primary" disabled={!classes.length} onClick={() => setWriting(true)}><Mail className="w-5 h-5" aria-hidden="true" />Email these people</button>
  );
  const dialog = writing && records && (
    <SendDialog title={`Called off on ${formatShortDate(date)}`} sending={sending} withNote to={mayContact ? peopleToEmail(rows.map(r => r.p)) : null}
      content={note => calledOffEmail(NAME_MARK, date, classes, note, records)}
      request={note => ({ kind: 'called-off', date, offeringIds, note })}
      onOwn={async () => !mayLog || (await save(() => logHandedOff(store, user, 'cancellation', {
        subject: calledOffEmail('', date, classes, '', records).subject, recipientCount: rows.length, termId: records.settings.currentTermId, offeringIds,
      }), 'Noted in the history of emails.')).ok}
      onClose={() => setWriting(false)} />
  );
  if (!mayContact) {
    return (
      <Notice title="Whom to tell" action={write || undefined}>
        Your account does not show phone numbers and email addresses. {sending.on ? 'The email goes to everybody with a place who can be emailed; ask the registrar to call the others.' : 'Ask the registrar to tell the people who registered.'}
        {dialog}
      </Notice>
    );
  }
  if (enrollments.error || people.error) return <LoadError what="the people to tell" error={(enrollments.error ?? people.error)!} />;
  const noEmail = rows.filter(r => !r.p.email?.trim()).length;
  return (
    <TableCard id="calloff-tell" title={`Whom to tell (${rows.length})`}
      description={rows.length ? `Everyone with a place in a class called off on ${formatShortDate(date)}.${noEmail ? ` ${noEmail} ${noEmail === 1 ? 'has' : 'have'} no email address: call them.` : ''}` : 'Nobody had registered.'}
      actions={rows.length > 0 && <>
        {write}
        {emails.length > 0 && <button type="button" className="btn-secondary" onClick={() => void copy()}><Copy className="w-5 h-5" aria-hidden="true" />Copy email addresses</button>}
        <ExportButton onClick={() => exportCsv(`called-off-${date}`, [['Name', 'Phone', 'Email', 'Classes'], ...rows.map(r => [personName(r.p), r.p.phone, r.p.email, r.classes.map(titleOf).join('; ')])])} />
      </>}>
      {rows.length > 0 && (
        <table className="min-w-full">
          <caption className="sr-only">People to tell</caption>
          <thead className="bg-gray-50"><tr>{['Name', 'Phone', 'Email', 'Class'].map(h => <th key={h} scope="col" className={TH}>{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-gray-200">
            {rows.map(({ p, classes }) => (
              <tr key={p.id}>
                <td className={`${TD} font-semibold`}>{personName(p)}</td>
                <td className={`${TD} whitespace-nowrap`}>{p.phone ? <a className="underline text-blue-800" href={`tel:${p.phone.replace(/[^\d+]/g, '')}`}>{formatPhone(p.phone)}</a> : 'None'}</td>
                <td className={TD}>{p.email || 'None'}</td>
                <td className={TD}>{classes.map(titleOf).join('; ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {dialog}
    </TableCard>
  );
}
