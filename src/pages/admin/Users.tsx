/**
 * Users and roles (#/admin/users, permission users.manage).
 *
 * Accounts are managed through the storage mode's sign-in provider
 * (auth.createUser / setRoles / setActive). Where a mode cannot manage
 * accounts the screen says so. This screen records the audit entries for
 * adding people, role changes, presenter links and (de)activation, the same
 * way in every mode; the local lock records its own password changes.
 */
import { useState } from 'react';
import { CheckCircle2, KeyRound, ShieldCheck, UserPlus, UserX } from 'lucide-react';
import { localLockOf } from '../../app/localLock';
import { approvalState } from '../../core/access';
import { recordAudit } from '../../core/audit';
import { limitsFor } from '../../core/catalog/limits';
import type { AppUser } from '../../core/model';
import { useAction, useAuth, useQuery, useStore } from '../../core/react';
import { formatDate } from '../../core/text';
import { accountChangeProblem } from '../../core/roles';
import { ConfirmDialog, EmptyState, Notice, PageHeader, useToast } from '../../ui';
import { RoleTable } from './users/RoleTable';
import { cannotDeactivate, roleLabels } from './users/rules';
import { TurnOnLock } from './users/TurnOnLock';
import { AddUserDialog, EditRolesDialog, SetPasswordDialog } from './users/UserDialogs';

type Dialog =
  | { kind: 'add' }
  | { kind: 'roles'; user: AppUser }
  | { kind: 'password'; user: AppUser }
  | { kind: 'deactivate'; user: AppUser }
  | null;

function formatWhen(ts: string | null): string {
  if (!ts) return 'Never';
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? 'Unknown' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

export default function Users() {
  const { auth, user: me } = useAuth();
  const store = useStore();
  const run = useAction();
  const toast = useToast();
  const users = useQuery('users', { orderBy: [{ field: 'displayName' }] });
  const presenters = useQuery('presenters', { orderBy: [{ field: 'name' }] });
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const lock = localLockOf(auth);
  const lockOff = !!lock && !lock.lockSet;
  const canAdd = typeof auth.createUser === 'function' && !lockOff;
  const canSetActive = typeof auth.setActive === 'function';
  const canSetRoles = typeof auth.setRoles === 'function';
  const list = users.data;

  const setActive = async (target: AppUser, active: boolean) => {
    setBusyId(target.id);
    const outcome = await run(() => auth.setActive!(target.id, active));
    setBusyId(null);
    if (!outcome.ok) { toast.error(outcome.error ?? 'Nothing was changed.'); return false; }
    await recordAudit(store, me, {
      action: 'update', collection: 'users', recordId: target.id,
      summary: active ? `Reactivated ${target.displayName}; they can sign in again.` : `Deactivated ${target.displayName}; they can no longer sign in.`,
    });
    toast.success(active ? `${target.displayName} can sign in again.` : `${target.displayName} can no longer sign in.`);
    return true;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users and roles"
        description="Who can sign in to the editors' screens, and what each person can do."
        actions={canAdd && (
          <button type="button" className="btn-primary" onClick={() => setDialog({ kind: 'add' })}>
            <UserPlus className="w-5 h-5" aria-hidden="true" /> Add a person
          </button>
        )}
      />

      {lock && lock.lockSet && (
        <Notice title="Sign-in on this device is a lock, not security">
          Passwords are kept on this device only and work only here. Anyone who can use this device (or a copy
          of its data) can still read the school's records.
        </Notice>
      )}
      {lockOff && typeof auth.createFirstAdmin === 'function' && <TurnOnLock auth={auth} />}
      {!lock && typeof auth.createUser !== 'function' && (
        <Notice title="Accounts cannot be managed here">
          Schola has no sign-in accounts to add or change in the current storage mode: {store.label}.
          {!auth.enforced && ' Anyone using Schola here can open every screen.'}
        </Notice>
      )}

      {users.error && <Notice tone="danger" title="The list of people could not be loaded">{users.error}</Notice>}

      <section aria-labelledby="people-who-sign-in" className="space-y-3">
        <h2 id="people-who-sign-in" className="text-xl font-bold text-gray-900">People who can sign in</h2>
        {users.loading ? (
          <p role="status" className="text-base text-gray-700">Loading…</p>
        ) : list.length === 0 ? (
          <EmptyState icon={<ShieldCheck className="w-10 h-10" />} title="Nobody has an account yet">
            {lockOff
              ? 'Turn on the sign-in lock above to create the first administrator account.'
              : canAdd ? 'Use "Add a person" to give someone access.' : 'Accounts appear here once they exist.'}
          </EmptyState>
        ) : (
          <ul className="grid gap-3 lg:grid-cols-2">
            {list.map(u => {
              const blocked = cannotDeactivate(u, list, me?.userId ?? null, lock);
              const isMe = me?.userId === u.id;
              const notMine = accountChangeProblem(me, u, u.roles);
              return (
                <li key={u.id} className="card space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-lg font-bold text-gray-900 break-words">
                        {u.displayName}{isMe && <span className="font-normal text-gray-700"> (you)</span>}
                      </h3>
                      <p className="text-base text-gray-800 break-all">{u.email}</p>
                    </div>
                    {u.active
                      ? <span className="badge text-sm bg-green-100 text-green-900 border border-green-300"><CheckCircle2 className="w-4 h-4 mr-1" aria-hidden="true" />Active</span>
                      : <span className="badge text-sm bg-gray-200 text-gray-900 border border-gray-400"><UserX className="w-4 h-4 mr-1" aria-hidden="true" />Deactivated</span>}
                  </div>
                  <dl className="text-base text-gray-800 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                    <dt className="font-semibold">Roles</dt>
                    <dd>{roleLabels(u.roles)}</dd>
                    {u.roles.includes('presenter') && (
                      <>
                        <dt className="font-semibold">Presenter</dt>
                        <dd>{presenters.data.find(p => p.id === u.presenterId)?.name ?? 'Not linked yet'}</dd>
                      </>
                    )}
                    {limitsFor(u) && (
                      <>
                        <dt className="font-semibold">Catalog</dt>
                        <dd>Only some parts (see Change roles)</dd>
                      </>
                    )}
                    {lock && lock.lockSet && (
                      <>
                        <dt className="font-semibold">Password here</dt>
                        <dd>{lock.hasPassword(u.id) ? 'Set' : 'Not set (cannot sign in on this device)'}</dd>
                      </>
                    )}
                    <dt className="font-semibold">Council approval</dt>
                    <dd>{{ approved: `Yes, ${formatDate(u.accessApproval?.on)}, by ${u.accessApproval?.by}`, changed: 'Roles changed since it was given', none: 'Not yet' }[approvalState(u)]}</dd>
                    <dt className="font-semibold">Last signed in</dt>
                    <dd>{formatWhen(u.lastSignInAt)}</dd>
                  </dl>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {canSetRoles && !notMine && (
                      <button type="button" className="btn-secondary" onClick={() => setDialog({ kind: 'roles', user: u })}>
                        <ShieldCheck className="w-5 h-5" aria-hidden="true" /> Change roles
                        <span className="sr-only"> for {u.displayName}</span>
                      </button>
                    )}
                    {lock && lock.lockSet && (isMe || !accountChangeProblem(me, u, null)) && (
                      <button type="button" className="btn-secondary" onClick={() => setDialog({ kind: 'password', user: u })}>
                        <KeyRound className="w-5 h-5" aria-hidden="true" /> Set password
                        <span className="sr-only"> for {u.displayName}</span>
                      </button>
                    )}
                    {canSetActive && !accountChangeProblem(me, u, null) && (u.active ? (
                      <button type="button" className="btn-secondary" disabled={!!blocked || busyId === u.id}
                        onClick={() => setDialog({ kind: 'deactivate', user: u })}>
                        <UserX className="w-5 h-5" aria-hidden="true" /> Deactivate
                        <span className="sr-only"> {u.displayName}</span>
                      </button>
                    ) : (
                      <button type="button" className="btn-secondary" disabled={busyId === u.id} onClick={() => void setActive(u, true)}>
                        Reactivate<span className="sr-only"> {u.displayName}</span>
                      </button>
                    ))}
                  </div>
                  {notMine && <p className="text-sm text-gray-700">{notMine}</p>}
                  {canSetActive && u.active && blocked && !notMine && <p className="text-sm text-gray-700">{blocked}</p>}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <RoleTable />

      {dialog?.kind === 'add' && (
        <AddUserDialog auth={auth} me={me} presenters={presenters.data} passwordRequired={!!lock} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'roles' && (
        <EditRolesDialog auth={auth} me={me} target={dialog.user} users={list} presenters={presenters.data} lock={lock}
          onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'password' && lock && (
        <SetPasswordDialog lock={lock} target={dialog.user} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'deactivate' && (
        <ConfirmDialog
          title={`Deactivate ${dialog.user.displayName}?`}
          confirmLabel="Deactivate"
          destructive
          onCancel={() => setDialog(null)}
          onConfirm={async () => {
            const target = dialog.user;
            setDialog(null);
            await setActive(target, false);
          }}
        >
          <p>They will no longer be able to sign in. Their account and everything they entered stay as they are.</p>
          <p>You can reactivate them at any time.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
