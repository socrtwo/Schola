/**
 * Editors' sign-in (#/signin?next=/admin/…).
 *  - email + password, with "Show" for the password and plain error messages;
 *  - "Forgot password?": an emailed link where the mode can send one
 *    (Supabase), otherwise the local lock's recovery (remove the lock on
 *    this device), otherwise "ask an administrator";
 *  - "Sign in with Google" only where the mode offers it.
 */
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { LogIn } from 'lucide-react';
import { isOpenAccess, localLockOf } from '../../app/localLock';
import { safeNext } from '../../app/guards';
import { useAction, useAuth } from '../../core/react';
import { isValidEmail } from '../../core/text';
import { Notice, TextField } from '../../ui';
import { PasswordField } from '../../ui/PasswordField';
import { LockRecovery } from './LockRecovery';

export default function SignIn() {
  const { auth, user } = useAuth();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const navigate = useNavigate();
  const run = useAction();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [forgot, setForgot] = useState(false);

  if (user && isOpenAccess(auth)) {
    return (
      <div className="max-w-xl mx-auto card space-y-4">
        <h1 className="text-2xl font-bold text-gray-900">No sign-in is needed on this device</h1>
        <p className="text-base text-gray-800">
          There is no sign-in here, so anyone who opens Schola on this device can use every editors' screen.
          {localLockOf(auth) && <> An administrator can turn on a sign-in lock in <strong>Users &amp; roles</strong>.</>}
        </p>
        <Link to={next} className="btn-primary">Continue to the editors' screens</Link>
      </div>
    );
  }
  if (user) return <Navigate to={next} replace />;

  const google = auth.methods.includes('google') && typeof auth.signInWithGoogle === 'function';
  const lock = localLockOf(auth);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problems: { email?: string; password?: string } = {};
    if (!isValidEmail(email)) problems.email = 'Enter your email address, like name@example.org.';
    if (!password) problems.password = 'Enter your password.';
    setFieldErrors(problems);
    if (Object.keys(problems).length) { setError(null); return; }
    setBusy(true);
    setError(null);
    const outcome = await run(() => auth.signIn(email.trim(), password));
    setBusy(false);
    if (!outcome.ok) { setError(outcome.error ?? 'You are not signed in. Try again.'); return; }
    navigate(next, { replace: true });
  };

  const withGoogle = async () => {
    setError(null);
    const outcome = await run(() => auth.signInWithGoogle!());
    if (!outcome.ok) { setError(outcome.error ?? 'You are not signed in. Try again.'); return; }
    navigate(next, { replace: true });
  };

  return (
    <div className="max-w-xl mx-auto space-y-5">
      <div className="card space-y-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Staff sign-in</h1>
          <p className="text-base text-gray-700 mt-1">
            For the school's staff and volunteers. To sign up for an offering, go to the{' '}
            <Link to="/classes" className="text-blue-800 underline font-semibold">list of offerings</Link>.
          </p>
        </div>

        {!auth.enforced ? (
          <Notice title="Sign-in on this device is a lock, not security">
            It keeps casual visitors out of the editors' screens, but anyone who can use this device (or a copy of its
            data) can still read the school's records.
          </Notice>
        ) : auth.notice ? <Notice>{auth.notice}</Notice> : null}

        <div role="alert">
          {error && <p className="text-base font-semibold text-red-700 border-2 border-red-600 rounded-lg px-3 py-2">{error}</p>}
        </div>

        <form onSubmit={submit} noValidate className="space-y-4">
          <TextField
            label="Email address"
            type="email"
            autoComplete="username"
            inputMode="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            error={fieldErrors.email}
          />
          <PasswordField
            label="Password"
            autoComplete="current-password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            error={fieldErrors.password}
          />
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <button type="submit" className="btn-primary" disabled={busy}>
              <LogIn className="w-5 h-5" aria-hidden="true" />
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
            <button type="button" className="btn-ghost" aria-expanded={forgot} onClick={() => setForgot(f => !f)}>
              Forgot password?
            </button>
          </div>
        </form>

        {google && (
          <div className="border-t border-gray-200 pt-4">
            <button type="button" className="btn-secondary w-full sm:w-auto" onClick={withGoogle}>
              Sign in with Google
            </button>
          </div>
        )}
      </div>

      {forgot && (
        <div className="card">
          {auth.requestPasswordReset
            ? <EmailReset initialEmail={email} send={address => auth.requestPasswordReset!(address)} />
            : lock
              ? <LockRecovery lock={lock} onRemoved={() => navigate(next, { replace: true })} />
              : (
                <section className="space-y-2">
                  <h2 className="text-xl font-bold text-gray-900">Forgot your password?</h2>
                  <p className="text-base text-gray-800">
                    Ask an administrator of your school to set a new password for you.
                  </p>
                </section>
              )}
        </div>
      )}
    </div>
  );
}

function EmailReset({ initialEmail, send }: { initialEmail: string; send: (email: string) => Promise<void> }) {
  const run = useAction();
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isValidEmail(email)) { setError('Enter your email address, like name@example.org.'); return; }
    setBusy(true);
    setError(null);
    const outcome = await run(() => send(email.trim()));
    setBusy(false);
    if (!outcome.ok) { setError(outcome.error ?? 'The email was not sent. Try again.'); return; }
    setSentTo(email.trim());
  };

  if (sentTo) {
    return (
      <section className="space-y-2" role="status">
        <h2 className="text-xl font-bold text-gray-900">Check your email</h2>
        <p className="text-base text-gray-800">
          If <strong>{sentTo}</strong> has an account, a link to choose a new password is on its way. It can take a
          few minutes; look in the spam or junk folder too. The link opens a page where you type your new password.
        </p>
      </section>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3" aria-labelledby="email-reset-title">
      <h2 id="email-reset-title" className="text-xl font-bold text-gray-900">Forgot your password?</h2>
      <p className="text-base text-gray-800">We will email you a link to choose a new one.</p>
      <TextField label="Email address" type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} />
      {error && <p role="alert" className="field-error">{error}</p>}
      <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Email me a link'}</button>
    </form>
  );
}
