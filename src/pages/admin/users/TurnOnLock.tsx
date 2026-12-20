import { useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import type { AuthProvider } from '../../../core/auth';
import { useAction } from '../../../core/react';
import { isValidEmail } from '../../../core/text';
import { TextField, useToast } from '../../../ui';
import { PasswordField } from '../../../ui/PasswordField';
import { MIN_PASSWORD_LENGTH, newPasswordProblems } from '../../auth/passwordRules';

/**
 * Browser and file modes with no sign-in yet: create your own administrator
 * account with a password, which turns on the sign-in lock for this device.
 */
export function TurnOnLock({ auth }: { auth: AuthProvider }) {
  const run = useAction();
  const toast = useToast();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const f: Record<string, string> = {};
    if (!displayName.trim()) f.displayName = 'Enter your name.';
    if (!isValidEmail(email)) f.email = 'Enter your email address, like name@example.org.';
    const p = newPasswordProblems(password, repeat);
    if (p?.password) f.password = p.password;
    if (p?.repeat) f.repeat = p.repeat;
    setFields(f);
    if (Object.keys(f).length) { setError('Please check the highlighted fields.'); return; }
    setBusy(true);
    setError(null);
    const outcome = await run(() => auth.createFirstAdmin!({ displayName: displayName.trim(), email: email.trim(), password }));
    setBusy(false);
    if (!outcome.ok) { setError(outcome.error ?? 'The sign-in lock was not turned on.'); return; }
    toast.success(`The sign-in lock is on. You are signed in as ${outcome.value?.displayName ?? displayName.trim()}.`);
  };

  return (
    <section aria-labelledby="turn-on-lock-title" className="card space-y-4">
      <h2 id="turn-on-lock-title" className="text-xl font-bold text-gray-900 flex items-center gap-2">
        <Lock className="w-6 h-6" aria-hidden="true" /> Turn on a sign-in lock for this device
      </h2>
      <p className="text-base text-gray-800">
        Right now anyone who opens Schola on this device can use every editors' screen. A sign-in lock asks for an
        email address and password first. You become the first administrator; then you can add other people and
        choose their roles.
      </p>
      <p className="text-base text-gray-800">
        <strong>It is a lock, not security.</strong> Anyone who can use this device (or a copy of its data or
        backups) can still read the school's records. Write your password down somewhere safe. If every
        administrator forgets their password, the lock can be removed from the sign-in page; no records are lost.
      </p>
      <form onSubmit={submit} noValidate className="space-y-4 max-w-xl">
        <div role="alert">
          {error && <p className="text-base font-semibold text-red-700 border-2 border-red-600 rounded-lg px-3 py-2">{error}</p>}
        </div>
        <TextField label="Your name" value={displayName} onChange={e => setDisplayName(e.target.value)} error={fields.displayName} autoComplete="name" />
        <TextField label="Your email address" type="email" value={email} onChange={e => setEmail(e.target.value)} error={fields.email} autoComplete="username" />
        <PasswordField label="Choose a password" help={`At least ${MIN_PASSWORD_LENGTH} characters.`} autoComplete="new-password"
          value={password} onChange={e => setPassword(e.target.value)} error={fields.password} />
        <PasswordField label="Type the password again" autoComplete="new-password"
          value={repeat} onChange={e => setRepeat(e.target.value)} error={fields.repeat} />
        <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Turning on the lock…' : 'Turn on the sign-in lock'}</button>
      </form>
    </section>
  );
}
