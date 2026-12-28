/**
 * Things a volunteer should deal with, each a count with a link to the page
 * where it is put right. Each check is shown only to people allowed to act on it.
 */
import { CheckCircle2 } from 'lucide-react';
import { formatCents } from '../../../core/money';
import { usePermission, useQuery } from '../../../core/react';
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

export function NeedsAttention() {
  const canPayments = usePermission('payments.view');
  const canPeople = usePermission('people.view');
  const canCheck = usePermission('reports.view');
  if (!canPayments && !canPeople) return null;
  return (
    <section className="card" aria-labelledby="dash-attention">
      <h2 id="dash-attention" className="text-xl font-bold text-gray-900 flex items-center gap-2">
        <CheckCircle2 className="w-6 h-6 text-blue-800" aria-hidden="true" />Things needing attention
      </h2>
      <ul className="mt-2 space-y-2 text-base text-gray-900 list-disc pl-6">
        {canPayments && <UndepositedChecks />}
        {canPeople && <PossibleDuplicates />}
        {canCheck && <li>Classes in one room at the same time, missing dates, places nobody was offered and more: <GoLink to="/admin/reports?tab=check">Look for slips in the records</GoLink></li>}
      </ul>
    </section>
  );
}
