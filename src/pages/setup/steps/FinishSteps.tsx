import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Upload } from 'lucide-react';
import { recordAudit } from '../../../core/audit';
import type { AuthProvider, SignedInUser } from '../../../core/auth';
import type { BackupFile } from '../../../core/backup';
import { DomainError, describeError } from '../../../core/errors';
import { formatCents } from '../../../core/money';
import { formatShortDate } from '../../../core/schedule';
import { hasErrors, validateNewAdmin, type FieldErrors } from '../../../core/settingsRules';
import { seriesPreview, termSystemLabel } from '../../../core/termTemplates';
import { parseBackup } from '../../../storage/backup';
import { hasLegacyV1Data } from '../../../storage/legacyV1';
import { Notice, TextField, useSave } from '../../../ui';
import { RadioGroup, ErrorSummary, showFirstProblem } from '../../admin/settings/fields';
import { numberingLabel, STEPS, type StartData, type StepId } from '../wizardDraft';
import type { StepProps } from './types';

// ── Step 8: first administrator ──────────────────────────────────────────────

/** The sign-in page, coming back to the setup afterwards. */
export const SIGN_IN_FOR_SETUP = `/signin?next=${encodeURIComponent('/setup')}`;

export type AdminSituation = 'can-create' | 'no-sign-in' | 'already';

/** What the administrator step can offer with this sign-in provider. */
export function adminSituation(auth: AuthProvider, user: SignedInUser | null, adminExists: boolean): AdminSituation {
  if (adminExists || (user && auth.enforced && user.roles.includes('admin'))) return 'already';
  return typeof auth.createFirstAdmin === 'function' ? 'can-create' : 'no-sign-in';
}

export function AdminStep({ draft, update, ctx, auth, user, situation, errors: stepErrors }: StepProps & {
  auth: AuthProvider;
  user: SignedInUser | null;
  situation: AdminSituation;
}) {
  const save = useSave();
  const [form, setForm] = useState({ displayName: '', email: '', password: '', confirm: '' });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  /** The login was made; its email address must be confirmed before it can be used. */
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (failure || confirmEmail || hasErrors(errors)) showFirstProblem(box.current);
  }, [failure, confirmEmail, errors]);

  if (draft.admin === 'created') {
    return (
      <Notice tone="success" title="The administrator account is ready">
        {user ? <>You are signed in as {user.displayName}{user.email ? ` (${user.email})` : ''}.</> : 'You can sign in with it now.'}
        {!auth.enforced && ' Remember: on this device the sign-in is a lock, not security.'}
      </Notice>
    );
  }
  if (situation === 'already') {
    return (
      <Notice title="An administrator account already exists">
        {user ? <>You are signed in as {user.displayName || user.email}. </> : null}
        Add more staff accounts later in Users &amp; roles.
      </Notice>
    );
  }
  if (situation === 'no-sign-in') {
    return (
      <Notice title="Nothing to set up here">
        {auth.notice ?? 'This storage mode has no sign-in of its own.'} You can choose staff accounts or a sign-in lock later
        in Users &amp; roles, where the storage mode allows it.
      </Notice>
    );
  }

  const set = (k: keyof typeof form, v: string) => setForm(f => ({ ...f, [k]: v }));
  const create = async () => {
    const e = validateNewAdmin(form);
    setErrors(e);
    setFailure(null);
    setConfirmEmail(null);
    if (hasErrors(e)) return;
    setBusy(true);
    let toConfirm: string | null = null;
    const r = await save(
      async () => {
        try {
          return await auth.createFirstAdmin!({ email: form.email.trim(), displayName: form.displayName.trim(), password: form.password });
        } catch (err) {
          if (!(err instanceof DomainError && err.code === 'confirm-email')) throw err;
          toConfirm = err.message; // not a failure: one step is left
          return null;
        }
      },
      who => (who ? 'The administrator account was created.' : ''),
    );
    setBusy(false);
    if (toConfirm) { setConfirmEmail(toConfirm); return; }
    if (!r.ok) { setFailure(r.error ?? 'The account was not created.'); return; }
    await recordAudit(ctx.store, r.value ?? null, {
      action: 'create', collection: 'users', recordId: r.value?.userId, summary: `Created the first administrator account (${form.email.trim()}) during setup`,
    });
    setForm({ displayName: '', email: '', password: '', confirm: '' });
    update({ admin: 'created' });
  };

  return (
    <div ref={box} className="space-y-5">
      <p>
        The first administrator can use every screen and add accounts for the other staff. Use your own name and an
        email address you can read.
      </p>
      {!auth.enforced && (
        <Notice tone="warning" title="This is a lock for this device, not security">
          It keeps casual visitors out of the staff screens. Anyone who has this device, or a copy of its records, can
          still read them. You may skip this and add a lock later.
        </Notice>
      )}
      {draft.admin === 'skipped' && <Notice>You chose to skip this. You can still create the account here, or press Next.</Notice>}
      {stepErrors.admin && <p role="alert" className="field-error">{stepErrors.admin}</p>}
      {confirmEmail && (
        <div role="alert">
          <Notice
            tone="info"
            title="One more step: confirm your email address"
            action={<Link to={SIGN_IN_FOR_SETUP} className="btn-primary">I followed the link: sign in</Link>}
          >
            {confirmEmail} Then come back to this window. Your answers are kept, and the setup carries on.
          </Notice>
        </div>
      )}
      {failure && (
        <Notice
          tone="danger"
          title="The account was not created"
          action={auth.enforced && !user && <Link to={SIGN_IN_FOR_SETUP} className="btn-secondary">Sign in instead</Link>}
        >
          {failure}
          {auth.enforced && !user && ' If you already have an administrator account here (or have just confirmed its email address), sign in with it; the setup carries on afterwards.'}
        </Notice>
      )}
      <form noValidate className="space-y-4" onSubmit={e => { e.preventDefault(); void create(); }}>
        <ErrorSummary errors={Object.values(errors)} />
        <TextField label="Your name" autoComplete="name" value={form.displayName} onChange={e => set('displayName', e.target.value)} error={errors.displayName} />
        <TextField label="Email address" type="email" autoComplete="username" value={form.email} onChange={e => set('email', e.target.value)} error={errors.email} />
        <TextField label="Password" type="password" autoComplete="new-password" help="At least 8 characters. A short sentence is easy to remember."
          value={form.password} onChange={e => set('password', e.target.value)} error={errors.password} />
        <TextField label="Type the password again" type="password" autoComplete="new-password"
          value={form.confirm} onChange={e => set('confirm', e.target.value)} error={errors.confirm} />
        <div className="flex flex-wrap gap-3">
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Creating the account…' : 'Create the administrator account'}</button>
          {!auth.enforced && (
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => { update({ admin: 'skipped' }); setErrors({}); }}>
              Skip: no sign-in for now
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

// ── Step 9: what to start with ───────────────────────────────────────────────

export interface ChosenBackup {
  name: string;
  file: BackupFile;
}

function safeHasLegacy(): boolean {
  try { return hasLegacyV1Data(); } catch { return false; }
}

export function DataStep({ draft, update, ctx, errors, backup, onBackup }: StepProps & {
  backup: ChosenBackup | null;
  onBackup: (b: ChosenBackup | null) => void;
}) {
  const legacy = safeHasLegacy();
  const [readError, setReadError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const occupied = ctx.hasData === true;

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setReadError(null);
    onBackup(null);
    setReading(true);
    try {
      onBackup({ name: f.name, file: parseBackup(await f.text()) });
    } catch (err) {
      setReadError(describeError(err));
    } finally {
      setReading(false);
    }
  };

  const options: { value: StartData; label: string; description: ReactNode; disabled?: boolean }[] = [
    { value: 'empty', label: 'Start empty', description: 'For real use. Add your own offerings and people.' },
    {
      value: 'demo', label: 'Load the demonstration school',
      description: occupied
        ? 'Only possible while the school has no offerings or people yet.'
        : 'For trying Schola out: made-up offerings and people, each marked "Demo". There is no button to remove them again. If you will use this school for real later, choose Start empty, download a backup, and then add the demonstration data from Data & storage; restoring that backup takes it out.',
      disabled: occupied && draft.startData !== 'demo',
    },
  ];
  if (legacy) {
    options.push({
      value: 'legacy', label: 'Bring over the records from Schola 1.x',
      description: 'This browser holds records from the earlier version of Schola. They are copied; the old records are not changed.',
    });
  }
  options.push({
    value: 'backup', label: 'Restore a backup file',
    description: 'A file whose name starts with schola-backup, made on this or another device.',
  });

  const counts = backup?.file.counts ?? {};
  return (
    <div className="space-y-5">
      <RadioGroup legend="What would you like to start with?" name="startData" value={draft.startData}
        onChange={startData => update({ startData })} options={options} error={errors.startData} />
      {draft.startData === 'backup' && (
        <div className="border-2 border-gray-300 rounded-xl p-4 space-y-4">
          <input ref={fileRef} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1}
            aria-label="Backup file to restore" onChange={onFile} />
          <button type="button" className="btn-secondary" onClick={() => fileRef.current?.click()} disabled={reading}>
            <Upload className="w-5 h-5" aria-hidden="true" /> {reading ? 'Reading the file…' : backup ? 'Choose a different file…' : 'Choose the backup file…'}
          </button>
          {readError && <Notice tone="danger" title="This file cannot be restored">{readError}</Notice>}
          {errors.backup && !backup && <p role="alert" className="field-error">{errors.backup}</p>}
          {backup && (
            <div className="space-y-2 text-base text-gray-900" role="group" aria-label="The chosen backup">
              <p className="font-semibold flex items-center gap-2"><CheckCircle2 className="w-5 h-5 text-green-700" aria-hidden="true" />{backup.name}</p>
              <p>
                Made {backup.file.createdAt ? formatShortDate(backup.file.createdAt.slice(0, 10)) : 'at an unknown time'} from{' '}
                {backup.file.source?.label ?? 'an unknown place'}. It holds {counts.offerings ?? 0} offerings, {counts.people ?? 0} people,{' '}
                {counts.registrations ?? 0} registrations, {counts.payments ?? 0} payments and {counts.terms ?? 0} terms.
              </p>
              <Notice tone="warning" title="Restoring replaces everything">
                {ctx.store.capabilities.enforcesPermissions ? (
                  <>
                    When you finish, everything in {ctx.store.label} is replaced by the backup, including settings and terms.
                    Staff accounts are not restored: here each person signs in with their own online account. Add the other
                    staff on the Users &amp; roles page afterwards.
                  </>
                ) : (
                  <>
                    When you finish, everything in {ctx.store.label} is replaced by the backup, including settings, terms and
                    staff accounts.
                  </>
                )}
                {' '}The answers you gave in this wizard are then not used.
              </Notice>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Step 10: summary ─────────────────────────────────────────────────────────

const START_LABELS: Record<StartData, string> = {
  empty: 'Start empty',
  demo: 'The demonstration school',
  legacy: 'The records from Schola 1.x',
  backup: 'A backup file',
};

export function SummaryStep({ draft, ctx, problems, backup, adminText }: Pick<StepProps, 'draft' | 'ctx'> & {
  problems: StepId[];
  backup: ChosenBackup | null;
  adminText: string;
}) {
  const r = draft.registration;
  const allTerms = [...ctx.existingTerms, ...(draft.addTerms && draft.termSystem !== 'none' ? draft.terms : [])];
  const current = allTerms.find(t => t.id === draft.currentTermId);
  const previewTerm = draft.termSystem === 'none' ? null : current ?? allTerms[0] ?? null;
  const deadlines = r.deadlineMode === 'none' ? 'No deadlines'
    : r.deadlineMode === 'term' ? 'One deadline for each term'
      : `Closes ${r.daysBeforeFirstSession} day${r.daysBeforeFirstSession === 1 ? '' : 's'} before each offering starts`;
  const late = r.deadlineMode === 'none' ? null
    : r.allowLateRegistration ? `Late registration accepted${r.lateFeeCents ? ` with a ${formatCents(r.lateFeeCents)} late fee` : ''}` : 'No late registration';

  const rows: { step: StepId; label: string; value: ReactNode }[] = [
    {
      step: 'storage', label: 'Records kept in',
      value: draft.storage.kind === ctx.store.kind ? ctx.store.label : `${ctx.store.label} (the new choice is used after restarting)`,
    },
    { step: 'profile', label: 'School', value: <>{draft.org.name || '(no name yet)'}{draft.org.city ? `, ${draft.org.city}` : ''} · {draft.timezone.replace(/_/g, ' ')}</> },
    {
      step: 'terms', label: 'Terms',
      value: (
        <>
          {termSystemLabel(draft.termSystem)}.{' '}
          {draft.termSystem !== 'none' && (draft.addTerms
            ? <>Terms to add: {draft.terms.map(t => t.name).join(', ') || 'none'}. </>
            : <>No new terms. </>)}
          {draft.termSystem !== 'none' && <>Current term: {current?.name ?? 'none'}.</>}
        </>
      ),
    },
    {
      step: 'numbering', label: 'Offering numbers',
      value: (
        <>
          {numberingLabel(draft.numbering)}.
          {draft.numbering !== 'none' && draft.addSeries && (
            <ul className="list-disc pl-6">
              {draft.series.map(s => {
                const p = seriesPreview(s, previewTerm);
                return <li key={s.id}>{s.name || '(no name)'}: {'error' in p ? p.error : `${p.first}${p.last ? ` to ${p.last}` : ' and up'}`}{previewTerm && !('error' in p) ? ` in ${previewTerm.name}` : ''}</li>;
              })}
            </ul>
          )}
          {draft.numbering !== 'none' && !draft.addSeries && ' Your existing numbering series are kept; no new ones are added.'}
        </>
      ),
    },
    {
      step: 'registration', label: 'Registration',
      value: [deadlines, late, r.waitlistEnabled ? 'waiting list' : 'no waiting list', r.walkInsAllowed ? 'walk-ins allowed' : 'no walk-ins',
        r.publicFormEnabled ? 'online form offered' : 'no online form'].filter(Boolean).join('; ') + '.',
    },
    {
      step: 'kinds', label: 'Kinds and subjects',
      value: <>{draft.offeringKinds.map(k => k.label).join(', ')}. Subjects: {draft.categories.filter(c => c.trim()).join(', ') || 'none'}.</>,
    },
    { step: 'admin', label: 'Administrator', value: adminText },
    { step: 'data', label: 'Start with', value: draft.startData === 'backup' && backup ? `${START_LABELS.backup}: ${backup.name}` : START_LABELS[draft.startData] },
  ];

  return (
    <div className="space-y-5">
      {problems.length > 0 && (
        <Notice tone="danger" title="Some answers need attention before you can finish">
          <ul className="list-disc pl-6">
            {problems.map(p => (
              <li key={p}>
                <button type="button" className="underline font-semibold" onClick={() => ctx.goTo(p)}>
                  {STEPS.find(s => s.id === p)?.title}
                </button>
              </li>
            ))}
          </ul>
        </Notice>
      )}
      <p>Nothing has been saved yet. Check your answers; press <strong>Finish setup</strong> to save them.</p>
      <dl className="divide-y divide-gray-200 border-y border-gray-200">
        {rows.map(row => (
          <div key={row.step} className="py-3 grid gap-2 sm:grid-cols-[12rem_1fr_auto] sm:items-start">
            <dt className="font-semibold text-gray-900">{row.label}</dt>
            <dd className="text-gray-800 text-base">{row.value}</dd>
            <dd>
              <button type="button" className="btn-ghost" onClick={() => ctx.goTo(row.step)}>
                Change{' '}<span className="sr-only">{row.label.toLowerCase()}</span>
              </button>
            </dd>
          </div>
        ))}
      </dl>
      {draft.startData === 'backup' && (
        <Notice tone="warning">Finishing replaces everything in {ctx.store.label} with the backup file.</Notice>
      )}
    </div>
  );
}
