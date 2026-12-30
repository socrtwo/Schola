/**
 * Dialogs of the Users screen. Each one reports honestly: the dialog closes
 * and "Saved" is shown only after the sign-in provider (and store) confirmed
 * the change; otherwise the dialog stays open with the person's input and
 * the reason. Changes to accounts are added to the audit trail.
 */
import { useState, type FormEvent } from 'react';
import type { LocalLock } from '../../../app/localLock';
import { recordAudit } from '../../../core/audit';
import type { AuthProvider, SignedInUser } from '../../../core/auth';
import type { AppUser, ID, Presenter } from '../../../core/model';
import { useAction, useStore } from '../../../core/react';
import { accountChangeProblem, type Role } from '../../../core/roles';
import { isValidEmail } from '../../../core/text';
import { Modal, SelectField, TextField, useToast } from '../../../ui';
import { PasswordField } from '../../../ui/PasswordField';
import { MIN_PASSWORD_LENGTH, newPasswordProblems } from '../../auth/passwordRules';
import type { CatalogLimits } from '../../../core/catalog/types';
import { CatalogLimitsField, sameLimits } from './CatalogLimitsField';
import { RolesChecklist } from './RolesChecklist';
import { activeAdmins, roleLabels } from './rules';

function DialogError({ text }: { text: string | null }) {
  return (
    <div role="alert">
      {text && <p className="text-base font-semibold text-red-700 border-2 border-red-600 rounded-lg px-3 py-2 mb-3">{text}</p>}
    </div>
  );
}

function PresenterSelect({ presenters, value, onChange }: {
  presenters: readonly Presenter[]; value: ID | null; onChange: (id: ID | null) => void;
}) {
  return (
    <SelectField
      label="Presenter record"
      optional
      help="Which presenter is this person? Presenters see only their own offerings and class lists."
      value={value ?? ''}
      onChange={e => onChange(e.target.value || null)}
    >
      <option value="">Not linked yet</option>
      {presenters.map(p => <option key={p.id} value={p.id}>{p.name}{p.active ? '' : ' (inactive)'}</option>)}
    </SelectField>
  );
}

export function AddUserDialog({ auth, me, presenters, passwordRequired, onClose }: {
  auth: AuthProvider;
  me: SignedInUser | null;
  presenters: readonly Presenter[];
  /** Local lock: there is no email invitation, so a first password must be chosen. */
  passwordRequired: boolean;
  onClose: () => void;
}) {
  const store = useStore();
  const run = useAction();
  const toast = useToast();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [roles, setRoles] = useState<Role[]>([]);
  const [presenterId, setPresenterId] = useState<ID | null>(null);
  const [limits, setLimits] = useState<CatalogLimits | null>(null);
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const f: Record<string, string> = {};
    if (!displayName.trim()) f.displayName = 'Enter the person\'s name.';
    if (!isValidEmail(email)) f.email = 'Enter an email address like name@example.org.';
    if (roles.length === 0) f.roles = 'Choose at least one role.';
    if (passwordRequired || password || repeat) {
      const p = newPasswordProblems(password, repeat);
      if (p?.password) f.password = p.password;
      if (p?.repeat) f.repeat = p.repeat;
    }
    setFields(f);
    if (Object.keys(f).length) { setError('Please check the highlighted fields.'); return; }
    setBusy(true);
    setError(null);
    const outcome = await run(() => auth.createUser!({
      displayName: displayName.trim(),
      email: email.trim(),
      roles,
      presenterId: roles.includes('presenter') ? presenterId : null,
      initialPassword: password || undefined,
    }));
    setBusy(false);
    if (!outcome.ok || !outcome.value) { setError(outcome.error ?? 'The person was not added.'); return; }
    const created = outcome.value;
    await recordAudit(store, me, {
      action: 'create', collection: 'users', recordId: created.id,
      summary: `Added ${created.displayName} (${created.email}) as: ${roleLabels(created.roles)}.`,
    });
    if (limits && created.roles.includes('catalog-editor')) {
      const limited = await run(() => store.collection('users').update(created.id, { catalogLimits: limits }));
      if (!limited.ok) {
        toast.error(`${created.displayName} was added, but may still change the whole catalog: ${limited.error} Open “Change roles” for them and tick the parts again.`);
        onClose();
        return;
      }
      await recordAudit(store, me, { action: 'update', collection: 'users', recordId: created.id, summary: `Limited ${created.displayName} to some parts of the catalog.` });
    }
    toast.success(password
      ? `Added ${created.displayName}. Tell them their password in person.`
      : `Added ${created.displayName}.`);
    onClose();
  };

  return (
    <Modal
      title="Add a person who can sign in"
      onClose={onClose}
      dismissible={!busy}
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="add-user-form" className="btn-primary" disabled={busy}>{busy ? 'Adding…' : 'Add this person'}</button>
        </>
      }
    >
      <form id="add-user-form" onSubmit={submit} noValidate className="space-y-4">
        <DialogError text={error} />
        <TextField label="Name" value={displayName} onChange={e => setDisplayName(e.target.value)} error={fields.displayName} autoComplete="off" />
        <TextField label="Email address" type="email" value={email} onChange={e => setEmail(e.target.value)} error={fields.email}
          help="They use this to sign in." autoComplete="off" />
        <RolesChecklist value={roles} onChange={setRoles} error={fields.roles} withAdmin={!accountChangeProblem(me, null, ['admin'])} />
        {roles.includes('presenter') && <PresenterSelect presenters={presenters} value={presenterId} onChange={setPresenterId} />}
        {roles.includes('catalog-editor') && <CatalogLimitsField value={limits} onChange={setLimits} />}
        <PasswordField
          label={passwordRequired ? 'First password' : 'First password (optional)'}
          help={passwordRequired
            ? `At least ${MIN_PASSWORD_LENGTH} characters. On this device there is no email sign-up, so tell the person their password in person.`
            : 'Leave this empty to send them an email to choose their own password.'}
          autoComplete="new-password"
          value={password}
          onChange={e => setPassword(e.target.value)}
          error={fields.password}
          required={passwordRequired}
        />
        {(passwordRequired || password) && (
          <PasswordField label="Type the first password again" autoComplete="new-password" value={repeat}
            onChange={e => setRepeat(e.target.value)} error={fields.repeat} required={passwordRequired} />
        )}
      </form>
    </Modal>
  );
}

export function EditRolesDialog({ auth, me, target, users, presenters, lock, onClose }: {
  auth: AuthProvider;
  me: SignedInUser | null;
  target: AppUser;
  users: readonly AppUser[];
  presenters: readonly Presenter[];
  lock: LocalLock | null;
  onClose: () => void;
}) {
  const store = useStore();
  const run = useAction();
  const toast = useToast();
  const [roles, setRoles] = useState<Role[]>(target.roles);
  const [presenterId, setPresenterId] = useState<ID | null>(target.presenterId ?? null);
  const [limits, setLimits] = useState<CatalogLimits | null>(target.catalogLimits ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const admins = activeAdmins(users, lock);
  const losingLastAdmin = target.active && admins.length === 1 && admins[0].id === target.id && !roles.includes('admin');
  const isMe = me?.userId === target.id;
  const rolesChanged = roles.length !== target.roles.length || roles.some(r => !target.roles.includes(r));
  const nextPresenter = roles.includes('presenter') ? presenterId : null;
  const presenterChanged = nextPresenter !== (target.presenterId ?? null);
  const nextLimits = roles.includes('catalog-editor') ? limits : null;
  const limitsChanged = !sameLimits(nextLimits, target.catalogLimits ?? null);
  const canEditRoles = typeof auth.setRoles === 'function';

  const save = async () => {
    if (roles.length === 0) { setError('Choose at least one role. To stop someone signing in, deactivate them instead.'); return; }
    if (losingLastAdmin) return;
    if (!rolesChanged && !presenterChanged && !limitsChanged) { onClose(); return; }
    setBusy(true);
    setError(null);
    if (rolesChanged) {
      const outcome = await run(() => auth.setRoles!(target.id, roles));
      if (!outcome.ok) { setBusy(false); setError(outcome.error ?? 'The roles were not changed.'); return; }
      await recordAudit(store, me, {
        action: 'update', collection: 'users', recordId: target.id,
        summary: `Changed roles for ${target.displayName}: ${roleLabels(target.roles)} → ${roleLabels(roles)}.`,
      });
    }
    if (presenterChanged) {
      const outcome = await run(async () => {
        const fresh = await store.collection('users').get(target.id);
        if (!fresh) throw new Error('That account no longer exists.');
        return store.collection('users').update(target.id, { presenterId: nextPresenter }, { expectedVersion: fresh.version });
      });
      if (!outcome.ok) {
        setBusy(false);
        setError(rolesChanged
          ? `The roles were saved, but the presenter link was not: ${outcome.error}`
          : outcome.error ?? 'The presenter link was not changed.');
        return;
      }
      const name = presenters.find(p => p.id === nextPresenter)?.name;
      await recordAudit(store, me, {
        action: 'update', collection: 'users', recordId: target.id,
        summary: nextPresenter
          ? `Linked ${target.displayName} to the presenter record ${name ?? nextPresenter}.`
          : `Removed the presenter link for ${target.displayName}.`,
      });
    }
    if (limitsChanged) {
      const outcome = await run(async () => {
        const fresh = await store.collection('users').get(target.id);
        if (!fresh) throw new Error('That account no longer exists.');
        return store.collection('users').update(target.id, { catalogLimits: nextLimits }, { expectedVersion: fresh.version });
      });
      if (!outcome.ok) {
        setBusy(false);
        setError(`${rolesChanged || presenterChanged ? 'The rest was saved, but what' : 'What'} this person may change in the catalog was not: ${outcome.error}`);
        return;
      }
      await recordAudit(store, me, {
        action: 'update', collection: 'users', recordId: target.id,
        summary: nextLimits ? `Limited ${target.displayName} to some parts of the catalog.` : `${target.displayName} may change the whole catalog.`,
      });
    }
    setBusy(false);
    toast.success(`Saved the roles for ${target.displayName}.`);
    onClose();
  };

  return (
    <Modal
      title={`Roles for ${target.displayName}`}
      onClose={onClose}
      dismissible={!busy}
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className="btn-primary" onClick={save} disabled={busy || losingLastAdmin || !canEditRoles}>
            {busy ? 'Saving…' : 'Save roles'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <DialogError text={error} />
        {!canEditRoles && (
          <p className="text-base text-gray-800">Roles cannot be changed in this storage mode.</p>
        )}
        <RolesChecklist value={roles} onChange={r => { setRoles(r); setError(null); }} withAdmin={!accountChangeProblem(me, null, ['admin'])} />
        {losingLastAdmin && (
          <p className="field-error" role="alert">
            {target.displayName} is the only active administrator{lock?.lockSet ? ' who can sign in on this device' : ''}.
            Make someone else an administrator first.
          </p>
        )}
        {isMe && !losingLastAdmin && target.roles.includes('admin') && !roles.includes('admin') && (
          <p className="text-base text-amber-900 font-semibold">
            You are removing your own administrator role. You will no longer be able to open Users &amp; roles.
          </p>
        )}
        {roles.includes('presenter') && <PresenterSelect presenters={presenters} value={presenterId} onChange={setPresenterId} />}
        {roles.includes('catalog-editor') && <CatalogLimitsField value={limits} onChange={setLimits} />}
      </div>
    </Modal>
  );
}

export function SetPasswordDialog({ lock, target, onClose }: { lock: LocalLock; target: AppUser; onClose: () => void }) {
  const run = useAction();
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [fields, setFields] = useState<{ password?: string; repeat?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const p = newPasswordProblems(password, repeat);
    setFields(p ?? {});
    if (p) return;
    setBusy(true);
    setError(null);
    const outcome = await run(() => lock.setPassword(target.id, password));
    setBusy(false);
    if (!outcome.ok) { setError(outcome.error ?? 'The password was not changed.'); return; }
    toast.success(`New password set for ${target.displayName}. Tell them in person.`);
    onClose();
  };

  return (
    <Modal
      title={`New password for ${target.displayName}`}
      onClose={onClose}
      dismissible={!busy}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="set-password-form" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Set password'}</button>
        </>
      }
    >
      <form id="set-password-form" onSubmit={submit} noValidate className="space-y-4">
        <DialogError text={error} />
        <p className="text-base text-gray-800">
          The password is kept on this device only. It works for signing in here, not on other devices.
        </p>
        <PasswordField label="New password" autoComplete="new-password" value={password}
          onChange={e => setPassword(e.target.value)} error={fields.password} help={`At least ${MIN_PASSWORD_LENGTH} characters.`} />
        <PasswordField label="Type the new password again" autoComplete="new-password" value={repeat}
          onChange={e => setRepeat(e.target.value)} error={fields.repeat} />
      </form>
    </Modal>
  );
}
