/**
 * First-run setup (#/setup; also "Run setup again" in Settings).
 *
 * Ten short steps with big Back/Next buttons. Answers are kept in this tab's
 * sessionStorage after every change, so the person can leave and come back,
 * and so the wizard carries on after restarting into a newly chosen storage
 * mode. Nothing about the school is written until "Finish setup" (except the
 * first administrator account, which is created on its own step, and the
 * storage choice, which is saved on this device before restarting).
 *
 * Who may run it: anyone with settings.manage, or anyone at all before setup
 * has finished while no administrator account exists (first run).
 *
 * In a mode where a server checks who is signed in (Supabase), nobody is
 * signed in on the first run, so the server refuses to show the settings and
 * records. The wizard then asks the public school information whether the
 * school is set up yet, and the administrator step (before anything about the
 * school is written) creates the account that everything after it is saved as.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, GraduationCap, RotateCcw } from 'lucide-react';
import { usePublicSchool } from '../../app/schoolStatus';
import { recordAudit } from '../../core/audit';
import { ConflictError, describeError } from '../../core/errors';
import type { NumberingSeries, Settings, Term } from '../../core/model';
import { SETTINGS_ID } from '../../core/model';
import { useAuth, usePermission, useQuery, useSettings, useStore } from '../../core/react';
import { hasErrors, validateSupabaseInput, type FieldErrors } from '../../core/settingsRules';
import type { DataStore, StorageConfig } from '../../core/store';
import { termsByTime } from '../../core/termOrder';
import { loadConnector, saveStorageConfig } from '../../storage/registry';
import { Notice, useSave, useToast } from '../../ui';
import { ErrorSummary, showFirstProblem } from '../admin/settings/fields';
import { now, reloadApp, today } from './appEnv';
import { finishSetup, writeManualSetup, type FinishResult } from './commit';
import { ProfileStep, StartStep, StorageStep } from './steps/BasicsSteps';
import { AdminStep, adminSituation, DataStep, SummaryStep, type ChosenBackup } from './steps/FinishSteps';
import { KindsStep, NumberingStep, RegistrationStep, TermsStep } from './steps/ProgramSteps';
import type { DraftUpdate, WizardContext } from './steps/types';
import {
  clearWizardProgress, initialDraft, loadWizardDraft, rebaseDraft, saveWizardDraft, stepIndex, STEPS,
  stepsWithProblems, validateStep, type StepId, type WizardDraft,
} from './wizardDraft';

/** Centered page used before the staff screens exist. */
function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-full bg-gray-50 flex items-start justify-center p-4 sm:p-8 text-lg">
      <div className="w-full max-w-3xl space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 bg-blue-800 rounded-xl flex items-center justify-center shrink-0" aria-hidden="true">
            <GraduationCap className="w-7 h-7 text-white" />
          </div>
          <h1 className="text-3xl font-bold text-gray-900">Set up Schola</h1>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * Whether the store holds the school's records yet (null while counting).
 * Counted again when someone signs in. When the count is refused because
 * nobody is signed in to an online mode yet, the answer is null (not known)
 * rather than "yes".
 */
function useHasSchoolData(store: DataStore, userId: string | null, anonymousOnline: boolean): boolean | null {
  const [has, setHas] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    setHas(null);
    Promise.all((['offerings', 'people', 'registrations', 'payments'] as const).map(c => store.collection(c).count()))
      .then(counts => { if (live) setHas(counts.some(n => n > 0)); })
      .catch(() => { if (live) setHas(anonymousOnline ? null : true); });
    return () => { live = false; };
  }, [store, userId, anonymousOnline]);
  return has;
}

function SignInToSetUp({ title, tone = 'warning', children }: { title: string; tone?: 'warning' | 'info'; children: ReactNode }) {
  return (
    <Frame>
      <Notice tone={tone} title={title}>{children}</Notice>
      <div className="flex flex-wrap gap-3">
        <Link to="/signin" className="btn-xl-primary">Sign in</Link>
        <Link to="/classes" className="btn-xl-secondary">Back to the catalog</Link>
      </div>
    </Frame>
  );
}

export default function SetupWizard() {
  const { auth, user } = useAuth();
  const canManage = usePermission('settings.manage');
  const settingsQ = useSettings();
  const termsQ = useQuery('terms');
  const existingTerms = useMemo(() => termsByTime(termsQ.data), [termsQ.data]);
  const seriesQ = useQuery('series');
  const usersQ = useQuery('users');
  const school = usePublicSchool();
  // Nobody signed in yet where a server checks who is signed in: the server refuses every read.
  const anonymousOnline = auth.enforced && !user;
  const wizardShown = useRef(false);

  if (settingsQ.loading || termsQ.loading || seriesQ.loading || usersQ.loading) {
    return <Frame><p role="status">Loading…</p></Frame>;
  }
  // Right after the administrator account is created (and signed in) on the administrator step, the
  // reads refused a moment before are being repeated: keep the wizard, and its answers, on screen.
  const settingsUnreadable = !!settingsQ.error && !settingsQ.data && !wizardShown.current;
  if (settingsUnreadable && !anonymousOnline) {
    return (
      <Frame>
        <Notice tone="danger" title="Schola cannot read its settings">{settingsQ.error}</Notice>
        <button type="button" className="btn-xl-secondary" onClick={settingsQ.refresh}>Try again</button>
      </Frame>
    );
  }
  if (settingsUnreadable) {
    // The public school information says whether the school is set up yet.
    if (school.state === 'loading') return <Frame><p role="status">Loading…</p></Frame>;
    if (school.state === 'error') {
      return (
        <Frame>
          <Notice tone="danger" title="Schola cannot tell whether the school is set up">
            {school.message} Check this device's internet connection, then try again.
          </Notice>
          <button type="button" className="btn-xl-secondary" onClick={school.retry}>Try again</button>
        </Frame>
      );
    }
    if (school.state === 'ready') {
      // For example a new device of a school that is already online: there is nothing to set up.
      return (
        <SignInToSetUp tone="info" title="This school is already set up">
          {school.name} is already set up here. Sign in with your own account to start working. Only an
          administrator can change the setup (Settings, then Run setup again).
        </SignInToSetUp>
      );
    }
  }
  const firstRun = !settingsQ.data?.setupCompletedAt;
  // A failed read of the accounts (e.g. not signed in to an online mode) counts as "none visible";
  // the server still refuses a second first administrator.
  const adminExists = usersQ.data.some(u => u.active && u.roles.includes('admin'));
  if (!canManage && !(firstRun && !adminExists)) {
    return (
      <SignInToSetUp title="Only an administrator can run the setup">
        Sign in with an administrator account, or ask your administrator to make the change.
      </SignInToSetUp>
    );
  }
  wizardShown.current = true;
  return (
    <Wizard
      settings={settingsQ.data}
      existingTerms={existingTerms}
      existingSeries={seriesQ.data}
      adminExists={adminExists}
      firstRun={firstRun}
    />
  );
}

function Wizard({ settings, existingTerms, existingSeries, adminExists, firstRun }: {
  settings: Settings | null;
  existingTerms: Term[];
  existingSeries: NumberingSeries[];
  adminExists: boolean;
  firstRun: boolean;
}) {
  const store = useStore();
  const { auth, user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const save = useSave();
  const todayStr = useMemo(() => today(), []);
  const anonymousOnline = auth.enforced && !user;
  const hasData = useHasSchoolData(store, user?.userId ?? null, anonymousOnline);
  const fresh = useCallback(() => initialDraft({ settings, existingTerms, existingSeries, storeKind: store.kind, today: todayStr }),
    [settings, existingTerms, existingSeries, store.kind, todayStr]);
  const [draft, setDraft] = useState<WizardDraft>(() => {
    const saved = loadWizardDraft();
    return saved ? rebaseDraft(saved, store.kind, settings) : fresh();
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ message: string; conflict: boolean } | null>(null);
  const [done, setDone] = useState<FinishResult | null>(null);
  const [backup, setBackup] = useState<ChosenBackup | null>(null);
  const [kept, setKept] = useState(true);
  const finished = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstStepShown = useRef(true);
  const cardRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!finished.current) setKept(saveWizardDraft(draft));
  }, [draft]);

  useEffect(() => {
    if (firstStepShown.current) { firstStepShown.current = false; return; }
    headingRef.current?.focus();
  }, [draft.step]);

  useEffect(() => {
    if (hasErrors(errors)) showFirstProblem(cardRef.current);
  }, [errors]);

  const update: DraftUpdate = useCallback(change => {
    setDraft(d => (typeof change === 'function' ? change(d) : { ...d, ...change }));
  }, []);

  const goTo = useCallback((step: StepId) => {
    setErrors({});
    setFailure(null);
    setDraft(d => ({ ...d, step }));
  }, []);

  // Before anyone signs in online the records cannot be counted; the school is not set up there, and
  // choosing another place only changes this device's choice, so switching is allowed.
  const canSwitchStorage = firstRun && existingTerms.length === 0 && existingSeries.length === 0
    && (hasData === false || (anonymousOnline && hasData === null));
  const ctx: WizardContext = {
    store, settings, existingTerms, existingSeries, today: todayStr, hasData, canSwitchStorage, goTo,
  };
  const situation = adminSituation(auth, user, adminExists);
  const idx = stepIndex(draft.step);
  const stepInfo = STEPS[idx];

  // ── Manual setup ───────────────────────────────────────────────────────────
  const runManual = async () => {
    setBusy(true);
    setFailure(null);
    const r = await save(() => writeManualSetup(store, now()), 'Schola is set up with its standard settings. Change them here.');
    setBusy(false);
    if (!r.ok) {
      setFailure({ message: r.error ?? 'Nothing was saved.', conflict: false });
      return;
    }
    await recordAudit(store, user, { action: 'settings', collection: 'settings', recordId: SETTINGS_ID, summary: 'Chose to set up Schola by hand (manual setup)' });
    finished.current = true;
    clearWizardProgress();
    navigate('/admin/settings');
  };

  const chooseManual = () => {
    // Where a server checks permissions, nothing can be saved before an administrator signs in.
    if (auth.enforced && !user && situation === 'can-create') {
      setErrors({});
      setDraft(d => ({ ...d, mode: 'manual', step: 'admin' }));
      return;
    }
    update({ mode: 'manual' });
    void runManual();
  };

  // ── Storage choice ─────────────────────────────────────────────────────────
  const chooseStorage = async (): Promise<boolean> => {
    const kind = draft.storage.kind;
    if (kind === store.kind) return true;
    if (!canSwitchStorage) {
      setErrors({ kind: 'This school already has records here. Keep this choice; you can move the records later from Data & storage.' });
      return false;
    }
    const url = draft.storage.supabaseUrl.trim();
    const anonKey = draft.storage.supabaseKey.trim();
    if (kind === 'supabase') {
      const e = validateSupabaseInput(url, anonKey);
      if (hasErrors(e)) { setErrors(e); return false; }
    }
    setBusy(true);
    try {
      const connector = await loadConnector(kind);
      if (!connector.available()) {
        setErrors({ kind: 'That place cannot be used in this version of Schola on this device yet. Choose another one.' });
        return false;
      }
      const config: StorageConfig = { kind, chosenAt: now(), ...(kind === 'supabase' ? { supabase: { url, anonKey } } : {}) };
      if (!saveStorageConfig(config)) {
        setErrors({ kind: 'This device did not keep your choice, so Schola cannot restart with it. Check that the browser allows this site to store data, then try again.' });
        return false;
      }
      const next: WizardDraft = { ...draft, step: 'profile', storage: { ...draft.storage, switchedTo: kind } };
      saveWizardDraft(next);
      finished.current = true; // keep exactly this draft for after the restart
      reloadApp();
      return false;
    } catch (err) {
      setErrors({ kind: describeError(err) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  // ── Finish ─────────────────────────────────────────────────────────────────
  const problems = stepsWithProblems(draft, { existingTerms });
  const finish = async () => {
    if (problems.length) {
      setFailure({ message: 'Some answers need attention first (listed above).', conflict: false });
      return;
    }
    if (draft.startData === 'backup' && !backup) {
      setFailure({ message: 'Choose the backup file again on the "What to start with" step.', conflict: false });
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      const result = await finishSetup({
        store, user, draft, existingTerms, now: now(), today: todayStr, backup: backup?.file ?? null,
      });
      finished.current = true;
      clearWizardProgress();
      if (result.problem) {
        toast.info('Setup is saved. One part did not work; see the message on the screen.');
        setDone(result);
      } else {
        toast.success('Setup is finished. Welcome to Schola!');
        navigate('/admin/dashboard');
      }
    } catch (err) {
      const message = describeError(err);
      toast.error(message);
      setFailure({ message, conflict: err instanceof ConflictError });
    } finally {
      setBusy(false);
    }
  };

  const adoptLatestSettings = async () => {
    try {
      const latest = await store.collection('settings').get(SETTINGS_ID);
      update({ baseSettingsVersion: latest?.version ?? null });
      setFailure(null);
    } catch (err) {
      setFailure({ message: describeError(err), conflict: false });
    }
  };

  const adminError = (): string | null => {
    if (draft.admin !== 'pending' || situation !== 'can-create') return null;
    return auth.enforced
      ? 'Create the administrator account first. Without it nothing can be saved.'
      : 'Create the administrator account, or choose "Skip: no sign-in for now".';
  };

  const next = async () => {
    setFailure(null);
    const step = draft.step;
    if (step === 'storage') {
      if (!(await chooseStorage())) return;
    } else if (step === 'admin') {
      const e = adminError();
      if (e) { setErrors({ admin: e }); return; }
      if (draft.mode === 'manual') { await runManual(); return; }
      if (draft.admin === 'pending') update({ admin: 'not-needed' });
    } else if (step === 'data') {
      if (draft.startData === 'backup' && !backup) { setErrors({ backup: 'Choose the backup file first.' }); return; }
    } else if (step === 'summary') {
      await finish();
      return;
    } else {
      const e = validateStep(step, draft, { existingTerms });
      if (hasErrors(e)) { setErrors(e); return; }
    }
    goTo(STEPS[Math.min(idx + 1, STEPS.length - 1)].id);
  };

  const back = () => {
    if (draft.mode === 'manual' && draft.step === 'admin') { setDraft(d => ({ ...d, mode: null, step: 'start' })); return; }
    goTo(STEPS[Math.max(0, idx - 1)].id);
  };

  const startOver = () => {
    clearWizardProgress();
    setBackup(null);
    setErrors({});
    setFailure(null);
    setDraft(fresh());
  };

  if (done) {
    return (
      <Frame>
        <Notice tone="warning" title="Setup is saved, with one problem">{done.problem}</Notice>
        {done.notes.length > 0 && <ul className="list-disc pl-6 text-base">{done.notes.map(n => <li key={n}>{n}</li>)}</ul>}
        <button type="button" className="btn-xl-primary" onClick={() => navigate('/admin/dashboard')}>Go to the dashboard</button>
      </Frame>
    );
  }

  const adminText = draft.admin === 'created' ? 'Account created.'
    : draft.admin === 'skipped' ? 'Skipped: no sign-in for now.'
      : situation === 'already' ? 'An administrator account already exists.'
        : situation === 'no-sign-in' ? 'No sign-in to set up in this storage mode.'
          : 'Not created yet.';

  const stepErrors = Object.entries(errors).filter(([k]) => k !== 'admin').map(([, v]) => v);
  const nextLabel = draft.step === 'summary' ? (busy ? 'Saving…' : 'Finish setup')
    : draft.step === 'admin' && draft.mode === 'manual' ? (busy ? 'Saving…' : 'Finish and open Settings')
      : busy ? 'Please wait…' : 'Next';

  let body: ReactNode;
  const props = { draft, update, errors, ctx };
  switch (draft.step) {
    case 'start':
      body = (
        <StartStep
          ctx={ctx}
          busy={busy}
          onWizard={() => { setDraft(d => ({ ...d, mode: 'wizard' })); goTo('storage'); }}
          onManual={chooseManual}
          manualNote={auth.enforced && !user && situation === 'can-create' ? 'You create the administrator account first.' : undefined}
        />
      );
      break;
    case 'storage': body = <StorageStep {...props} />; break;
    case 'profile': body = <ProfileStep {...props} />; break;
    case 'terms': body = <TermsStep {...props} />; break;
    case 'numbering': body = <NumberingStep {...props} />; break;
    case 'registration': body = <RegistrationStep {...props} />; break;
    case 'kinds': body = <KindsStep {...props} />; break;
    case 'admin': body = <AdminStep {...props} auth={auth} user={user} situation={situation} />; break;
    case 'data': body = <DataStep {...props} backup={backup} onBackup={b => { setBackup(b); setErrors({}); }} />; break;
    case 'summary': body = <SummaryStep draft={draft} ctx={ctx} problems={problems} backup={backup} adminText={adminText} />; break;
  }

  const pct = Math.round(((idx + 1) / STEPS.length) * 100);
  return (
    <Frame>
      <div className="space-y-2">
        <p className="text-lg font-semibold text-gray-900">Step {idx + 1} of {STEPS.length}: {stepInfo.short}</p>
        <div
          role="progressbar"
          aria-label="Setup progress"
          aria-valuemin={1}
          aria-valuemax={STEPS.length}
          aria-valuenow={idx + 1}
          aria-valuetext={`Step ${idx + 1} of ${STEPS.length}: ${stepInfo.title}`}
          className="h-3 w-full bg-gray-200 rounded-full overflow-hidden"
        >
          <div className="h-3 bg-blue-700 rounded-full" style={{ width: `${pct}%` }} />
        </div>
        <ol className="hidden md:flex flex-wrap gap-x-3 gap-y-1 text-sm text-gray-700" aria-label="All steps">
          {STEPS.map((s, i) => (
            <li key={s.id} aria-current={i === idx ? 'step' : undefined} className={i === idx ? 'font-bold text-blue-900' : i < idx ? 'text-gray-900' : ''}>
              {i + 1}. {s.short}
            </li>
          ))}
        </ol>
      </div>

      <section ref={cardRef} aria-labelledby="setup-step-heading" className="card space-y-5">
        <h2 id="setup-step-heading" ref={headingRef} tabIndex={-1} className="text-2xl font-bold text-gray-900 outline-none">
          {stepInfo.title}
        </h2>
        {draft.step === 'admin' && draft.mode === 'manual' && (
          <Notice>Manual setup: create the administrator account first, then Schola saves its standard settings.</Notice>
        )}
        <ErrorSummary errors={stepErrors} />
        {body}
        {failure && (
          <Notice
            tone="danger"
            title={failure.conflict ? 'Someone else changed the settings' : 'Nothing was saved'}
            action={failure.conflict && (
              <button type="button" className="btn-secondary" onClick={adoptLatestSettings}>Keep my answers and use the latest settings</button>
            )}
          >
            {failure.message}
            {failure.conflict && ' Your answers are still here. Press the button below, then Finish setup again to save your answers over the other changes.'}
          </Notice>
        )}
      </section>

      {draft.step !== 'start' && (
        <div className="flex flex-col-reverse sm:flex-row sm:justify-between gap-3">
          <button type="button" className="btn-xl-secondary" onClick={back} disabled={busy}>
            <ArrowLeft className="w-6 h-6" aria-hidden="true" /> Back
          </button>
          <button type="button" className="btn-xl-primary" onClick={() => void next()} disabled={busy}>
            {nextLabel} {draft.step !== 'summary' && <ArrowRight className="w-6 h-6" aria-hidden="true" />}
          </button>
        </div>
      )}

      <div className="text-base text-gray-700 flex flex-wrap items-center gap-x-4 gap-y-2">
        <p>
          {kept
            ? 'Your answers are kept in this browser window until you finish, so you can leave and come back.'
            : 'This browser will not keep your answers if you leave this page.'}
        </p>
        {draft.step !== 'start' && (
          <button type="button" className="btn-ghost" onClick={startOver} disabled={busy}>
            <RotateCcw className="w-4 h-4" aria-hidden="true" /> Start over
          </button>
        )}
      </div>
    </Frame>
  );
}
