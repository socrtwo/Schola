/**
 * One person: their details, registrations, places in offerings, payments,
 * attendance and balance. Each part is shown only to staff allowed to see it.
 */
import { useMemo, useState } from 'react';
import { ArrowLeft, Pencil } from 'lucide-react';
import { personAccount, registrationAccounts, reversedPaymentIds } from '../../../core/ledger';
import { formatCents } from '../../../core/money';
import { useCanSeeEmail, usePermission, useQuery, useRecord, useSettings } from '../../../core/react';
import { formatDate, formatPhone } from '../../../core/text';
import { EmptyState, Notice, Stat, TableBox } from '../../../ui';
import { KIND_LABELS, receiptNumber, tenderLabel } from '../payments/paymentText';
import { customDisplay } from './CustomFields';
import { PersonForm } from './PersonForm';
import { formatDateTime, homeInside, livesInside, MEMBER_STATUS_LABELS, personName, plural, visibleCustomFields } from './shared';

interface Props {
  personId: string;
  onBack: () => void;
  onOpenPerson: (id: string) => void;
}

const SOURCE_LABELS = { online: 'Online', paper: 'Paper form', phone: 'Phone', door: 'At the door', staff: 'Staff', import: 'Imported' } as const;
const REG_STATUS = { submitted: 'Submitted', confirmed: 'Confirmed', cancelled: 'Cancelled' } as const;
const ENROLL_STATUS = { enrolled: 'Enrolled', waitlisted: 'Wait list', cancelled: 'Cancelled' } as const;

export function PersonDetail({ personId, onBack, onOpenPerson }: Props) {
  const canEdit = usePermission('people.edit');
  const showContact = usePermission('people.viewContact');
  // Email addresses only, for viewers without people.viewContact (people.viewEmail).
  const showEmail = useCanSeeEmail();
  const seeRegs = usePermission('registrations.view');
  const seeMoney = usePermission('payments.view');
  const seeAttendance = usePermission('rosters.view');
  const { data: settings } = useSettings();
  const { data: person, loading, error } = useRecord('people', personId);
  const people = useQuery('people');
  const regs = useQuery('registrations', { where: { personId } });
  const enrolls = useQuery('enrollments', { where: { personId } });
  const ownPayments = useQuery('payments', { where: { personId } });
  const regIds = regs.data.map(r => r.id);
  const regPayments = useQuery('payments', { where: { registrationId: { in: regIds } } });
  const marks = useQuery('attendance', { where: { personId } });
  const offerings = useQuery('offerings');
  const terms = useQuery('terms');
  const batches = useQuery('batches');
  const [editing, setEditing] = useState(false);

  const payments = useMemo(() => {
    const byId = new Map([...ownPayments.data, ...regPayments.data].map(p => [p.id, p]));
    return [...byId.values()].sort((a, b) => b.receivedOn.localeCompare(a.receivedOn) || b.createdAt.localeCompare(a.createdAt));
  }, [ownPayments.data, regPayments.data]);
  const offeringById = useMemo(() => new Map(offerings.data.map(o => [o.id, o])), [offerings.data]);
  const termName = (id: string | null) => (id ? terms.data.find(t => t.id === id)?.name ?? '' : '');
  const fields = visibleCustomFields(settings, 'person', showContact);

  if (loading) return <p className="text-base text-gray-700" role="status">Loading…</p>;
  if (error || !person) {
    return (
      <div className="space-y-4">
        <BackButton onBack={onBack} />
        <Notice tone="danger" title="This record could not be opened">{error ?? 'There is no such person. They may have been removed.'}</Notice>
      </div>
    );
  }

  const acc = personAccount(person.id, regs.data, payments);
  const regAcc = registrationAccounts(regs.data, payments);
  const reversed = reversedPaymentIds(payments);
  const mergedInto = person.mergedIntoId ? people.data.find(p => p.id === person.mergedIntoId) : undefined;

  const detailRows: [string, string][] = [
    ['Student ID', person.studentNumber ?? ''],
    ['Membership', MEMBER_STATUS_LABELS[person.memberStatus] ?? person.memberStatus],
    ['Member since', formatDate(person.memberSince ?? '')],
    ...(showEmail ? [['Email', person.email ?? ''] as [string, string]] : []),
    ...(showContact ? [
      ['Date of birth', formatDate(person.birthDate ?? '')],
      ['Phone', person.phone ? formatPhone(person.phone) : ''],
      ['Cell phone', person.cellPhone ? formatPhone(person.cellPhone) : ''],
      ...(livesInside(settings, person) ? [['Building and unit', homeInside(person)]] : []),
      ['Address', [person.street, [person.city, person.state].filter(Boolean).join(', '), person.zip].filter(Boolean).join(' ')],
      ['Emergency contact', [person.emergencyContactName, person.emergencyContactPhone ? formatPhone(person.emergencyContactPhone) : ''].filter(Boolean).join(', ')],
    ] as [string, string][] : []),
    ['Contact by', [person.contactPrefs?.email && (person.contactPrefs.weekly === false ? 'email (not the weekly email and news)' : 'email'), person.contactPrefs?.sms && 'text message', person.contactPrefs?.mail && 'mail'].filter(Boolean).join(', ') || 'No preference recorded'],
    ...(person.unlisted ? [['Online registration list', 'Not on it: they register with staff']] as [string, string][] : []),
    ...(showContact ? [['Accessibility needs', person.accessibilityNeeds ?? ''] as [string, string]] : []),
    ['How they heard about us', person.howHeard ?? ''],
    ...(showContact ? [['Notes', person.notes ?? ''] as [string, string]] : []),
    ...fields.map(f => [f.label, customDisplay(f, person.custom?.[f.key])] as [string, string]),
    ['Added', formatDateTime(person.createdAt)],
  ];

  return (
    <div className="space-y-6">
      <BackButton onBack={onBack} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{personName(person)}</h1>
          <p className="text-base text-gray-700">{MEMBER_STATUS_LABELS[person.memberStatus]}</p>
        </div>
        {canEdit && !person.mergedIntoId && (
          <button type="button" className="btn-primary" onClick={() => setEditing(true)}>
            <Pencil className="w-5 h-5" aria-hidden="true" />Change details
          </button>
        )}
      </div>

      {person.mergedIntoId && (
        <Notice
          tone="warning"
          title="This record was merged into another"
          action={<button type="button" className="btn-secondary" onClick={() => onOpenPerson(person.mergedIntoId!)}>Open {mergedInto ? personName(mergedInto) : 'the record in use'}</button>}
        >
          Everything recorded for this person now belongs to the other record. This one is kept only for history.
        </Notice>
      )}

      {seeMoney && (
        <section aria-labelledby="balance-heading" className="space-y-3">
          <h2 id="balance-heading" className="text-xl font-bold text-gray-900">Balance</h2>
          <div className="stat-grid">
            <Stat label="Charged for registrations" value={formatCents(acc.dueCents)} />
            <Stat label="Paid (after refunds)" value={formatCents(acc.netPaidCents)} hint={acc.otherPaymentsCents ? `Plus ${formatCents(acc.otherPaymentsCents)} in donations and other payments` : undefined} />
            <Stat
              label="Balance"
              value={acc.balanceCents > 0 ? `Owes ${formatCents(acc.balanceCents)}` : acc.balanceCents < 0 ? `Credit ${formatCents(-acc.balanceCents)}` : 'Paid in full'}
            />
          </div>
        </section>
      )}

      <section aria-labelledby="details-heading" className="card">
        <h2 id="details-heading" className="text-xl font-bold text-gray-900 mb-3">Details</h2>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[minmax(10rem,auto)_1fr] text-base">
          {detailRows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="font-semibold text-gray-900">{label}</dt>
              <dd className="text-gray-900 whitespace-pre-wrap break-words">{value || <span className="text-gray-700">Not recorded</span>}</dd>
            </div>
          ))}
        </dl>
        {!showContact && (
          <p className="text-base text-gray-700 mt-3">
            {showEmail
              ? 'Phone numbers, addresses, birth dates and private notes are hidden: your account may see only email addresses.'
              : 'Contact details and private notes are hidden: your account is not allowed to see them.'}
          </p>
        )}
      </section>

      {seeRegs && (
        <section aria-labelledby="regs-heading" className="space-y-3">
          <h2 id="regs-heading" className="text-xl font-bold text-gray-900">Registrations</h2>
          {regs.data.length === 0 ? (
            <EmptyState title="No registrations">This person has not registered for anything yet.</EmptyState>
          ) : (
            <TableBox className="card p-0">
              <table className="w-full min-w-[40rem]">
                <caption className="sr-only">Registrations of {personName(person)}</caption>
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th scope="col" className="table-header">Code</th>
                    <th scope="col" className="table-header">Submitted</th>
                    <th scope="col" className="table-header">Term</th>
                    <th scope="col" className="table-header">How</th>
                    <th scope="col" className="table-header">Status</th>
                    <th scope="col" className="table-header text-right">Total</th>
                    {seeMoney && <th scope="col" className="table-header text-right">Balance</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {[...regs.data].sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)).map(r => {
                    const a = regAcc.get(r.id);
                    return (
                      <tr key={r.id}>
                        <th scope="row" className="table-cell text-base text-left font-mono font-semibold">{r.confirmationCode}</th>
                        <td className="table-cell text-base">{formatDateTime(r.submittedAt)}</td>
                        <td className="table-cell text-base">{termName(r.termId)}</td>
                        <td className="table-cell text-base">{SOURCE_LABELS[r.source] ?? r.source}</td>
                        <td className="table-cell text-base">{REG_STATUS[r.status] ?? r.status}</td>
                        <td className="table-cell text-base text-right tabular-nums">{formatCents(r.totalCents)}</td>
                        {seeMoney && (
                          <td className="table-cell text-base text-right tabular-nums">
                            {a ? (a.balanceCents > 0 ? `Owes ${formatCents(a.balanceCents)}` : a.balanceCents < 0 ? `Credit ${formatCents(-a.balanceCents)}` : 'Paid') : ''}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableBox>
          )}

          <h3 className="text-lg font-semibold text-gray-900">Offerings</h3>
          {enrolls.data.length === 0 ? (
            <p className="text-base text-gray-700">Not enrolled in any offering.</p>
          ) : (
            <TableBox className="card p-0">
              <table className="w-full min-w-[32rem]">
                <caption className="sr-only">Offerings of {personName(person)}</caption>
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th scope="col" className="table-header">Offering</th>
                    <th scope="col" className="table-header">Term</th>
                    <th scope="col" className="table-header">Status</th>
                    <th scope="col" className="table-header text-right">Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {enrolls.data.map(e => {
                    const o = offeringById.get(e.offeringId);
                    return (
                      <tr key={e.id}>
                        <th scope="row" className="table-cell text-base text-left font-normal">{o ? `${o.number} ${o.title}` : 'An offering that no longer exists'}</th>
                        <td className="table-cell text-base">{termName(o?.termId ?? null)}</td>
                        <td className="table-cell text-base">
                          {ENROLL_STATUS[e.status] ?? e.status}
                          {e.status === 'waitlisted' && e.waitlistPosition ? ` (number ${e.waitlistPosition})` : ''}
                        </td>
                        <td className="table-cell text-base text-right tabular-nums">{formatCents(e.priceCents)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableBox>
          )}
        </section>
      )}

      {seeMoney && (
        <section aria-labelledby="payments-heading" className="space-y-3">
          <h2 id="payments-heading" className="text-xl font-bold text-gray-900">Payments</h2>
          {payments.length === 0 ? (
            <p className="text-base text-gray-700">No payments recorded.</p>
          ) : (
            <TableBox className="card p-0">
              <table className="w-full min-w-[40rem]">
                <caption className="sr-only">Payments of {personName(person)}</caption>
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th scope="col" className="table-header">Received</th>
                    <th scope="col" className="table-header">Receipt</th>
                    <th scope="col" className="table-header">For</th>
                    <th scope="col" className="table-header">How</th>
                    <th scope="col" className="table-header text-right">Amount</th>
                    <th scope="col" className="table-header">Deposit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {payments.map(p => {
                    const b = p.batchId ? batches.data.find(x => x.id === p.batchId) : undefined;
                    return (
                      <tr key={p.id}>
                        <td className="table-cell text-base whitespace-nowrap">{formatDate(p.receivedOn)}</td>
                        <td className="table-cell text-base font-mono">{receiptNumber(p)}</td>
                        <td className="table-cell text-base">
                          {KIND_LABELS[p.kind] ?? p.kind}
                          {p.reversesPaymentId && <span className="block text-base text-gray-700">Correcting entry</span>}
                          {reversed.has(p.id) && <span className="block text-base text-gray-700">Corrected later</span>}
                        </td>
                        <td className="table-cell text-base">{tenderLabel(p)}</td>
                        <td className="table-cell text-base text-right tabular-nums">{formatCents(p.amountCents)}</td>
                        <td className="table-cell text-base">{b ? b.label : p.batchId ? 'In a deposit' : ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableBox>
          )}
        </section>
      )}

      {seeAttendance && (
        <section aria-labelledby="attendance-heading" className="space-y-3">
          <h2 id="attendance-heading" className="text-xl font-bold text-gray-900">Attendance</h2>
          {marks.data.length === 0 ? (
            <p className="text-base text-gray-700">No attendance recorded.</p>
          ) : (
            <ul className="card space-y-2">
              {[...groupMarks(marks.data)].map(([offeringId, list]) => {
                const o = offeringById.get(offeringId);
                const present = list.filter(m => m.present);
                return (
                  <li key={offeringId} className="text-base">
                    <span className="font-semibold">{o ? o.title : 'An offering that no longer exists'}:</span>{' '}
                    present at {plural(present.length, 'meeting')} of {list.length} marked
                    {present.length > 0 && (
                      <span className="block text-base text-gray-700">Present on {present.map(m => formatDate(m.date)).join(', ')}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {editing && (
        <PersonForm
          person={person}
          people={people.data}
          onClose={() => setEditing(false)}
          onSaved={() => setEditing(false)}
        />
      )}
    </div>
  );
}

function groupMarks<T extends { offeringId: string; date: string }>(marks: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const m of [...marks].sort((a, b) => a.date.localeCompare(b.date))) {
    const list = out.get(m.offeringId);
    if (list) list.push(m); else out.set(m.offeringId, [m]);
  }
  return out;
}

function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <button type="button" className="btn-ghost min-h-[44px] text-base -ml-3 print:hidden" onClick={onBack}>
      <ArrowLeft className="w-5 h-5" aria-hidden="true" />All people
    </button>
  );
}
