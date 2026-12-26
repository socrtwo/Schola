/** The council's approval of accounts (#/admin/access): who may sign in, with which roles, and whether the council agreed. */
import { ShieldCheck } from 'lucide-react';
import { approvalState } from '../../core/access';
import { recordAudit } from '../../core/audit';
import type { AppUser } from '../../core/model';
import { useAuth, useQuery, useStore } from '../../core/react';
import { ROLE_INFO, type Role } from '../../core/roles';
import { formatDate, localISODate } from '../../core/text';
import { EmptyState, Notice, PageHeader, useSave } from '../../ui';
import { LoadError } from './reports/shared';

const names = (roles: readonly Role[]) => roles.map(r => ROLE_INFO[r]?.label ?? r).join(', ') || 'None';

export default function AccessApprovals() {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const users = useQuery('users', { orderBy: [{ field: 'displayName' }] });
  const active = users.data.filter(u => u.active);
  const waiting = active.filter(u => approvalState(u) !== 'approved');
  const approved = active.filter(u => approvalState(u) === 'approved');

  const approve = (u: AppUser) => save(async () => {
    await store.collection('users').update(u.id, {
      accessApproval: { roles: [...u.roles], on: localISODate(), by: user?.displayName || user?.email || 'Staff' },
    }, { expectedVersion: u.version });
    await recordAudit(store, user, { action: 'update', collection: 'users', recordId: u.id, summary: `Approved the access of ${u.displayName}: ${names(u.roles)}.` });
  }, `Noted that the access of ${u.displayName} is approved.`);

  const item = (u: AppUser) => {
    const state = approvalState(u);
    return (
      <li key={u.id} className={`card space-y-2 ${state === 'approved' ? '' : 'border-amber-400 bg-amber-50'}`}>
        <h3 className="text-lg font-bold">{u.displayName}</h3>
        <p className="text-base">May do: {names(u.roles)}</p>
        {u.accessApproval && <p className="text-base text-gray-800">{state === 'changed' ? 'The roles changed since. Approved were' : 'Approved'}{state === 'changed' ? `: ${names(u.accessApproval.roles)}` : ''} ({formatDate(u.accessApproval.on)}, by {u.accessApproval.by})</p>}
        {state !== 'approved' && <button type="button" className="btn-primary" onClick={() => void approve(u)}><ShieldCheck className="w-5 h-5" aria-hidden="true" />Approve<span className="sr-only"> the access of {u.displayName}</span></button>}
      </li>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Approve access" description="Everyone who may sign in, and what they may do. Approve each one after the council or its executive committee has agreed." />
      <Notice>This is the council's record of approval. An account already works before it is approved: to stop one, ask an administrator to deactivate it.</Notice>
      {users.error && <LoadError what="the accounts" error={users.error} />}
      {users.loading ? <p role="status">Loading…</p> : active.length === 0 ? <EmptyState title="Nobody has an account yet" /> : (
        <>
          <section aria-labelledby="access-waiting" className="space-y-3">
            <h2 id="access-waiting" className="text-xl font-semibold">Waiting for approval ({waiting.length})</h2>
            {waiting.length === 0 ? <p>None.</p> : <ul className="grid gap-3 lg:grid-cols-2">{waiting.map(item)}</ul>}
          </section>
          {approved.length > 0 && (
            <section aria-labelledby="access-approved" className="space-y-3">
              <h2 id="access-approved" className="text-xl font-semibold">Approved ({approved.length})</h2>
              <ul className="grid gap-3 lg:grid-cols-2">{approved.map(item)}</ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
