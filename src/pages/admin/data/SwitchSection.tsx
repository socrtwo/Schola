/**
 * Moving the data to another storage mode: copy, check, remember the choice, reload.
 *
 * Supabase checks every request against the signed-in person, so moving there
 * needs an administrator account in that project: the person signs in with it
 * here (or creates the project's first administrator). The password is used
 * for that sign-in only; it is never saved. Staff accounts are not copied.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRightLeft, RefreshCw } from 'lucide-react';
import type { AuthProvider } from '../../../core/auth';
import { DomainError } from '../../../core/errors';
import { hasErrors, validateNewAdmin } from '../../../core/settingsRules';
import type { StorageConfig, StorageKind } from '../../../core/store';
import { isValidEmail } from '../../../core/text';
import { useAuth, useStore } from '../../../core/react';
import { loadConnector, type ConnectorModule } from '../../../storage/registry';
import { switchStorage } from '../../../storage/switch';
import type { TransferReport } from '../../../storage/backup';
import { ConfirmDialog, Notice, TextField } from '../../../ui';
import { ProgressList, STAFF_ACCOUNTS_NOT_COPIED, Section, explainFailure, totalRecords } from './shared';

/** The storage modes this version offers to move to. The in-memory mode is for tests and is never offered. */
const SWITCH_KINDS: StorageKind[] = ['browser', 'supabase'];

/** What each mode means, in a sentence, shown under its choice. */
const DESCRIPTIONS: Partial<Record<StorageKind, string>> = {
  browser: 'Keeps the data in this web browser on this device only. Works without the internet. Download backups often.',
  supabase: 'Keeps the data in your school’s own Supabase project on the internet, so several staff can work at once and the public can register online.',
};

/** Loads the connectors that can run on this device, leaving out ones that fail to load. */
export async function loadSwitchChoices(kinds: StorageKind[] = SWITCH_KINDS): Promise<ConnectorModule[]> {
  const found: ConnectorModule[] = [];
  for (const kind of kinds) {
    try {
      const c = await loadConnector(kind);
      if (c.available()) found.push(c);
    } catch { /* not offered on this device */ }
  }
  return found;
}

/** Modes where a server checks who is signed in: moving there needs an administrator's sign-in. */
const SIGN_IN_KINDS: StorageKind[] = ['supabase'];

type AccountMode = 'existing' | 'first';

/** The administrator account in the new place. Kept in memory for this move only. */
interface TargetAccount { mode: AccountMode; email: string; password: string; displayName: string }

interface Pending { connector: ConnectorModule; config: StorageConfig; replaceExisting: boolean; account?: TargetAccount }

/** Signs in to the new place before anything is copied (or creates its first administrator). */
export function signInToTarget(account: TargetAccount): (store: unknown, auth: AuthProvider) => Promise<void> {
  return async (_store, auth) => {
    if (account.mode === 'first' && auth.createFirstAdmin) {
      try {
        await auth.createFirstAdmin({ email: account.email, displayName: account.displayName, password: account.password });
        return;
      } catch (err) {
        // Already created (for example on an earlier try): signing in with the same details decides.
        if (!(err instanceof DomainError && err.code === 'admin-exists')) throw err;
        try {
          await auth.signIn(account.email, account.password);
          return;
        } catch {
          throw err;
        }
      }
    }
    await auth.signIn(account.email, account.password);
  };
}

type FieldErrorMap = {
  url?: string; anonKey?: string; kind?: string;
  displayName?: string; email?: string; password?: string; confirm?: string;
};

export function SwitchSection({ reload, reloadDelayMs, loadChoices = loadSwitchChoices }: {
  reload: () => void;
  reloadDelayMs: number;
  /** Which modes to offer; defaults to those of SWITCH_KINDS available here. */
  loadChoices?: () => Promise<ConnectorModule[]>;
}) {
  const store = useStore();
  const { user } = useAuth();
  const [choices, setChoices] = useState<ConnectorModule[] | null>(null);
  const [kind, setKind] = useState<StorageKind | ''>('');
  const [url, setUrl] = useState('');
  const [anonKey, setAnonKey] = useState('');
  const [accountMode, setAccountMode] = useState<AccountMode>('existing');
  const [account, setAccount] = useState({ displayName: '', email: '', password: '', confirm: '' });
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [confirm, setConfirm] = useState<Pending | null>(null);
  const [replaceConfirm, setReplaceConfirm] = useState<{ pending: Pending; message: string } | null>(null);
  const [moving, setMoving] = useState(false);
  const [steps, setSteps] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ title: string; report: TransferReport } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let live = true;
    loadChoices().then(
      list => {
        if (!live) return;
        // Offer every mode except the one in use; a different Supabase project is still a real choice.
        setChoices(list.filter(c => c.kind !== 'memory' && (c.kind !== store.kind || c.kind === 'supabase')));
      },
      () => { if (live) setChoices([]); },
    );
    return () => { live = false; };
  }, [loadChoices, store.kind]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const chosen = choices?.find(c => c.kind === kind) ?? null;
  const needsSignIn = !!chosen && SIGN_IN_KINDS.includes(chosen.kind);
  const setAccountField = (k: keyof typeof account, v: string) => setAccount(a => ({ ...a, [k]: v }));
  const forgetPasswords = () => setAccount(a => ({ ...a, password: '', confirm: '' }));

  /** The administrator account fields, checked; null (with messages) when something is missing. */
  const buildAccount = (errors: FieldErrorMap): TargetAccount | undefined => {
    if (!needsSignIn) return undefined;
    const email = account.email.trim();
    if (accountMode === 'first') {
      const e = validateNewAdmin(account);
      if (hasErrors(e)) Object.assign(errors, e);
      return { mode: 'first', email, password: account.password, displayName: account.displayName.trim() };
    }
    if (!email) errors.email = 'Enter the email address of your administrator account in that project.';
    else if (!isValidEmail(email)) errors.email = 'Enter a whole email address, like name@example.org.';
    if (!account.password) errors.password = 'Enter the password of that account.';
    return { mode: 'existing', email, password: account.password, displayName: '' };
  };

  const buildConfig = (): StorageConfig | null => {
    const errors: FieldErrorMap = {};
    if (!chosen) errors.kind = 'Choose where Schola should keep the data.';
    let config: StorageConfig | null = chosen ? { kind: chosen.kind, chosenAt: new Date().toISOString() } : null;
    if (chosen?.kind === 'supabase') {
      const u = url.trim().replace(/\/+$/, '');
      if (!u) errors.url = 'Enter the project address. It starts with https://';
      else if (!/^https:\/\/[^\s/]+/i.test(u)) errors.url = 'The project address must start with https:// (for example https://abcd1234.supabase.co).';
      if (!anonKey.trim()) errors.anonKey = 'Enter the public (anon) key from the project’s API settings.';
      config = { kind: 'supabase', supabase: { url: u, anonKey: anonKey.trim() }, chosenAt: new Date().toISOString() };
    }
    setFieldErrors(errors);
    return Object.keys(errors).length ? null : config;
  };

  const testConnection = async () => {
    const config = buildConfig();
    if (!config || !chosen?.testConnection) return;
    setTesting(true);
    setTestResult(null);
    try {
      const result = await chosen.testConnection(config);
      setTestResult(result);
      // Supabase also says whether the project has an administrator yet.
      const needsFirstAdmin = (result as { needsFirstAdmin?: boolean }).needsFirstAdmin;
      if (result.ok && typeof needsFirstAdmin === 'boolean') setAccountMode(needsFirstAdmin ? 'first' : 'existing');
    } catch (err) {
      setTestResult({ ok: false, message: explainFailure(err) });
    } finally {
      setTesting(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const config = buildConfig();
    if (!config || !chosen) return;
    const errors: FieldErrorMap = {};
    const target = buildAccount(errors);
    if (Object.keys(errors).length) {
      setFieldErrors(f => ({ ...f, ...errors }));
      return;
    }
    setConfirm({ connector: chosen, config, replaceExisting: false, account: target });
  };

  const move = async (pending: Pending) => {
    setConfirm(null);
    setReplaceConfirm(null);
    setMoving(true);
    setError(null);
    setSteps([]);
    try {
      const report = await switchStorage(store, pending.config, {
        onProgress: m => setSteps(s => [...s, m]),
        replaceExisting: pending.replaceExisting,
        user,
        connector: pending.connector,
        prepareTarget: pending.account ? signInToTarget(pending.account) : undefined,
      });
      setDone({ title: pending.connector.title, report });
      timer.current = setTimeout(reload, reloadDelayMs);
    } catch (err) {
      if (err instanceof DomainError && err.code === 'target-has-data' && !pending.replaceExisting) {
        setReplaceConfirm({ pending: { ...pending, replaceExisting: true }, message: err.message });
      } else {
        // The account now exists but its address must be confirmed first: next time, sign in with it.
        if (err instanceof DomainError && err.code === 'confirm-email') setAccountMode('existing');
        setError(explainFailure(err));
      }
    } finally {
      setMoving(false);
      forgetPasswords();
    }
  };

  if (done) {
    return (
      <Section id="data-switch" icon={<ArrowRightLeft className="w-6 h-6" />} title="Move the data somewhere else">
        <ProgressList steps={steps} busy={false} />
        <Notice
          tone="success"
          title="Moved and checked"
          action={(
            <button type="button" className="btn-primary" onClick={() => { if (timer.current) clearTimeout(timer.current); reload(); }}>
              <RefreshCw className="w-5 h-5" aria-hidden="true" />
              Reload now
            </button>
          )}
        >
          All {totalRecords(done.report.counts)} records{done.report.attachments ? ` and ${done.report.attachments} attached files` : ''} were
          copied to “{done.title}” and checked. Schola will now reload to start using it. The data in “{store.label}” was not
          changed, and it stays on this device as it was.
          {done.report.skipped?.includes('users') && <> {STAFF_ACCOUNTS_NOT_COPIED}</>}
        </Notice>
      </Section>
    );
  }

  return (
    <Section id="data-switch" icon={<ArrowRightLeft className="w-6 h-6" />} title="Move the data somewhere else">
      <p className="text-base text-gray-800">
        Schola copies everything to the new place, reads it back to check it, and only then switches over. The data where it is
        kept now is not changed or removed.
      </p>
      {choices === null ? (
        <p className="text-base text-gray-700">Looking for the choices on this device…</p>
      ) : choices.length === 0 ? (
        <p className="text-base text-gray-700">There is nowhere else to move the data on this device in this version of Schola.</p>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <fieldset aria-describedby={fieldErrors.kind ? 'switch-kind-error' : undefined}>
            <legend className="field-label">Where should Schola keep the data?</legend>
            <div className="space-y-2 mt-1">
              {choices.map(c => (
                <label key={c.kind} className="flex items-start gap-3 min-h-[44px] rounded-lg border border-gray-300 px-3 py-2 cursor-pointer">
                  <input
                    type="radio"
                    name="switch-kind"
                    value={c.kind}
                    checked={kind === c.kind}
                    onChange={() => { setKind(c.kind); setTestResult(null); setError(null); }}
                    disabled={moving}
                    className="mt-1 h-5 w-5"
                  />
                  <span>
                    <span className="block text-base font-semibold text-gray-900">{c.title}</span>
                    {DESCRIPTIONS[c.kind] && <span className="block text-base text-gray-700">{DESCRIPTIONS[c.kind]}</span>}
                  </span>
                </label>
              ))}
            </div>
            {fieldErrors.kind && <p id="switch-kind-error" className="field-error" role="alert">{fieldErrors.kind}</p>}
          </fieldset>

          {chosen?.kind === 'supabase' && (
            <div className="space-y-3">
              <TextField
                label="Project address (URL)"
                help="From the Supabase project's API settings, for example https://abcd1234.supabase.co"
                type="url"
                inputMode="url"
                autoComplete="off"
                value={url}
                onChange={e => { setUrl(e.target.value); setTestResult(null); }}
                error={fieldErrors.url}
                disabled={moving}
              />
              <TextField
                label="Public (anon) key"
                help="Also from the API settings. This key is meant to be public; never enter the service role key here."
                autoComplete="off"
                spellCheck={false}
                value={anonKey}
                onChange={e => { setAnonKey(e.target.value); setTestResult(null); }}
                error={fieldErrors.anonKey}
                disabled={moving}
              />
              {chosen.testConnection && (
                <button type="button" className="btn-secondary" onClick={testConnection} disabled={testing || moving}>
                  {testing ? 'Testing the connection…' : 'Test the connection'}
                </button>
              )}
              {testResult && (
                <Notice tone={testResult.ok ? 'success' : 'danger'} title={testResult.ok ? 'The connection works' : 'The connection did not work'}>
                  {testResult.message}
                </Notice>
              )}
            </div>
          )}

          {needsSignIn && (
            <fieldset className="space-y-3">
              <legend className="field-label">Your administrator account in that project</legend>
              <p className="text-base text-gray-700">
                Supabase checks who is signed in, so Schola signs in there with an administrator account to copy the data.
                The password is used only for this and is not kept. {STAFF_ACCOUNTS_NOT_COPIED}
              </p>
              <div className="space-y-2">
                {([
                  ['existing', 'Sign in with an administrator account that already exists in that project'],
                  ['first', 'The project is new: create its first administrator account now'],
                ] as const).map(([value, label]) => (
                  <label key={value} className="flex items-start gap-3 min-h-[44px] rounded-lg border border-gray-300 px-3 py-2 cursor-pointer">
                    <input
                      type="radio"
                      name="switch-account"
                      value={value}
                      checked={accountMode === value}
                      onChange={() => { setAccountMode(value); setFieldErrors(f => ({ ...f, displayName: undefined, confirm: undefined })); }}
                      disabled={moving}
                      className="mt-1 h-5 w-5"
                    />
                    <span className="text-base text-gray-900">{label}</span>
                  </label>
                ))}
              </div>
              {accountMode === 'first' && (
                <TextField label="Your name" autoComplete="name" value={account.displayName}
                  onChange={e => setAccountField('displayName', e.target.value)} error={fieldErrors.displayName} disabled={moving} />
              )}
              <TextField label="Email address" type="email" autoComplete="username" value={account.email}
                onChange={e => setAccountField('email', e.target.value)} error={fieldErrors.email} disabled={moving} />
              <TextField label="Password" type="password" autoComplete={accountMode === 'first' ? 'new-password' : 'current-password'}
                help={accountMode === 'first' ? 'At least 8 characters. A short sentence is easy to remember.' : undefined}
                value={account.password} onChange={e => setAccountField('password', e.target.value)} error={fieldErrors.password} disabled={moving} />
              {accountMode === 'first' && (
                <TextField label="Type the password again" type="password" autoComplete="new-password" value={account.confirm}
                  onChange={e => setAccountField('confirm', e.target.value)} error={fieldErrors.confirm} disabled={moving} />
              )}
            </fieldset>
          )}

          <button type="submit" className="btn-primary" disabled={moving}>
            <ArrowRightLeft className="w-5 h-5" aria-hidden="true" />
            {moving ? 'Moving the data…' : 'Move the data…'}
          </button>
        </form>
      )}

      <ProgressList steps={steps} busy={moving} />
      {error && <Notice tone="danger" title="The data was not moved">{error}</Notice>}

      {confirm && (
        <ConfirmDialog
          title={`Move the data to “${confirm.connector.title}”?`}
          confirmLabel="Copy, check and switch"
          onCancel={() => setConfirm(null)}
          onConfirm={() => move(confirm)}
        >
          <p>Schola will copy every record and attached file, then read them back to make sure nothing was lost.</p>
          {confirm.account && <p>{STAFF_ACCOUNTS_NOT_COPIED}</p>}
          <p>If everything matches, Schola reloads and uses the new place from then on. If anything goes wrong, nothing is switched.</p>
          <p>Keep this window open until it finishes.</p>
        </ConfirmDialog>
      )}
      {replaceConfirm && (
        <ConfirmDialog
          title="Replace the data that is already there?"
          confirmLabel="Replace it with this data"
          destructive
          onCancel={() => setReplaceConfirm(null)}
          onConfirm={() => move(replaceConfirm.pending)}
        >
          <p>{replaceConfirm.message}</p>
          <p>
            If you continue, everything already kept in “{replaceConfirm.pending.connector.title}” is deleted and replaced with the data
            from “{store.label}”. This cannot be undone. If that data might matter, cancel, switch to it first and download a backup.
          </p>
        </ConfirmDialog>
      )}
    </Section>
  );
}
