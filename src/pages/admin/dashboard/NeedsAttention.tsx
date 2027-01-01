/**
 * Things a volunteer should deal with, each a count with a link to the page
 * where it is put right. Each check is shown only to people allowed to act on it.
 */
import { CheckCircle2 } from 'lucide-react';
import { formatCents } from '../../../core/money';
import { confirmationNeeds } from '../../../core/mail/needs';
import { usePermission, useQuery, useSettings } from '../../../core/react';
import { GoLink } from './Tiles';
import { possibleDuplicatePeople, undepositedChecks } from './stats';

function UndepositedChecks() {
  const canBatch = usePermission('batches.manage');
  const q = useQuery('payments', { where: { method: 'check', batchId: null } });
  if (q.loading) return null;
  if (q.error) return <li role="alert">Checks waiting to be deposited could not be counted: {q.error}</li>;
  const c = undepositedChecks(q.data);
  if (c.count === 0) return <li>All checks received are in a deposit.</li>;
  return (
    <li>
      <strong>{c.count} {c.count === 1 ? 'check is' : 'checks are'} not yet in a deposit</strong> ({formatCents(c.totalCents)} in total).{' '}
      {canBatch ? <GoLink to="/admin/batches">Prepare a deposit</GoLink> : <GoLink to="/admin/payments">See payments</GoLink>}
    </li>
  );
}

function PossibleDuplicates() {
  const q = useQuery('people');
  if (q.loading) return null;
  if (q.error) return <li role="alert">Possible duplicate people could not be checked: {q.error}</li>;
  const n = possibleDuplicatePeople(q.data);
  if (n === 0) return <li>No one appears to be entered twice.</li>;
  return (
    <li>
      <strong>{n} people may be entered twice</strong> (same name, email or phone as someone else). They may be one person
      entered twice, or different people; a person decides.{' '}
      <GoLink to="/admin/people">Review on People</GoLink>
    </li>
  );
}

function LettersToMail() {
  const term = useSettings().data?.currentTermId ?? null;
  const regs = useQuery('registrations');
  const people = useQuery('people');
  const enrollments = useQuery('enrollments');
  const error = regs.error ?? people.error ?? enrollments.error;
  if (regs.loading || people.loading || enrollments.loading) return null;
  if (error) return <li role="alert">Confirmation letters could not be counted: {error}</li>;
  const personById = new Map(people.data.map(p => [p.id, p]));
  const mine = new Map<string, typeof enrollments.data>();
  for (const e of enrollments.data) if (e.registrationId) mine.set(e.registrationId, [...mine.get(e.registrationId) ?? [], e]);
  const n = regs.data.filter(r => (!term || r.termId === term) && confirmationNeeds(r, personById.get(r.personId) ?? null, mine.get(r.id) ?? []).letter === 'needed').length;
  if (n === 0) return <li>Nobody in this term is waiting for a confirmation letter.</li>;
  return (
    <li><strong>{n} confirmation {n === 1 ? 'letter is' : 'letters are'} waiting to be mailed</strong>. <GoLink to="/admin/confirmations">Make the letters</GoLink></li>
  );
}

export function NeedsAttention() {
  const mayConfirm = [usePermission('registrations.edit'), usePermission('registrations.enter')].some(Boolean);
  const canPayments = usePermission('payments.view');
  const canPeople = usePermission('people.view');
  const canCheck = usePermission('reports.view');
  if (!canPayments && !canPeople && !mayConfirm) return null;
  return (
    <section className="card" aria-labelledby="dash-attention">
      <h2 id="dash-attention" className="text-xl font-bold text-gray-900 flex items-center gap-2">
        <CheckCircle2 className="w-6 h-6 text-blue-800" aria-hidden="true" />Things needing attention
      </h2>
      <ul className="mt-2 space-y-2 text-base text-gray-900 list-disc pl-6">
        {mayConfirm && canPeople && <LettersToMail />}
        {canPayments && <UndepositedChecks />}
        {canPeople && <PossibleDuplicates />}
        {canCheck && <li>Classes in one room at the same time, missing dates, places nobody was offered and more: <GoLink to="/admin/reports?tab=check">Look for slips in the records</GoLink></li>}
      </ul>
    </section>
  );
}
