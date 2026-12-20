/**
 * #/reset-password: where a password-reset link leads. Where the storage mode
 * supports it (Supabase), the person types a new password twice. Elsewhere
 * there are no reset links, and the page says what to do instead.
 */
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { useAction, useAuth } from '../../core/react';
import { PasswordField } from '../../ui/PasswordField';
import { MIN_PASSWORD_LENGTH, newPasswordProblems } from './passwordRules';

export default function ResetPassword() {
  const { auth } = useAuth();
  const run = useAction();
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [problems, setProblems] = useState<{ password?: string; repeat?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  if (!auth.completePasswordReset) {
    return (
      <div className="max-w-xl mx-auto card space-y-3">
        <h1 className="text-2xl font-bold text-gray-900">Choose a new password</h1>
        <p className="text-base text-gray-800">
          Password-reset links only work when the school keeps its data online in Supabase. Here, sign-in
          passwords are kept on this device only.
        </p>
        <ul className="list-disc pl-6 text-base text-gray-800 space-y-1">
          <li>An administrator who can sign in can set a new password for you in <strong>Users &amp; roles</strong>.</li>
          <li>If nobody can sign in, use <strong>Forgot password?</strong> on the sign-in page to remove the sign-in lock on this device. School records are not changed.</li>
        </ul>
        <Link to="/signin" className="btn-primary">Go to sign-in</Link>
      </div>
    );
  }

  if (done) {
    return (
      <div className="max-w-xl mx-auto card space-y-3" role="status">
        <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
          <CheckCircle2 className="w-7 h-7 text-green-700" aria-hidden="true" /> Your new password is set
        </h1>
        <p className="text-base text-gray-800">Use it the next time you sign in.</p>
        <Link to="/admin" className="btn-primary">Continue to the editors' screens</Link>
      </div>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const p = newPasswordProblems(password, repeat);
    setProblems(p ?? {});
    if (p) return;
    setBusy(true);
    setError(null);
    const outcome = await run(() => auth.completePasswordReset!(password));
    setBusy(false);
    if (!outcome.ok) {
      setError(`${outcome.error ?? 'Your password was not changed.'} If the link has expired, ask for a new one from the sign-in page.`);
      return;
    }
    setDone(true);
  };

  return (
    <form onSubmit={submit} noValidate className="max-w-xl mx-auto card space-y-4">
      <h1 className="text-2xl font-bold text-gray-900">Choose a new password</h1>
      <p className="text-base text-gray-700">Use at least {MIN_PASSWORD_LENGTH} characters. A short sentence is easy to remember.</p>
      {error && <p role="alert" className="text-base font-semibold text-red-700 border-2 border-red-600 rounded-lg px-3 py-2">{error}</p>}
      <PasswordField label="New password" autoComplete="new-password" value={password}
        onChange={e => setPassword(e.target.value)} error={problems.password} />
      <PasswordField label="Type the new password again" autoComplete="new-password" value={repeat}
        onChange={e => setRepeat(e.target.value)} error={problems.repeat} />
      <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save my new password'}</button>
    </form>
  );
}
