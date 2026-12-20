import { useEffect, useState } from 'react';
import { useAction } from '../../core/react';
import type { LocalLock } from '../../app/localLock';
import { TextField, useToast } from '../../ui';

/**
 * "Remove the sign-in lock on this device": because the local sign-in is only
 * a lock, anyone at the device may remove it by typing the school's name.
 * Only the passwords kept on this device are forgotten; every school record
 * stays exactly as it is. The removal is recorded in the audit trail.
 */
export function LockRecovery({ lock, onRemoved }: { lock: LocalLock; onRemoved: () => void }) {
  const run = useAction();
  const toast = useToast();
  const [phrase, setPhrase] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    lock.recoveryPhrase().then(p => { if (live) setPhrase(p); }, () => { if (live) setPhrase(''); });
    return () => { live = false; };
  }, [lock]);

  const matches = !!phrase && typed.trim() === phrase;

  const remove = async () => {
    setBusy(true);
    setError(null);
    const outcome = await run(() => lock.removeLock(typed));
    setBusy(false);
    if (!outcome.ok) { setError(outcome.error ?? 'The lock was not removed.'); return; }
    toast.success('The sign-in lock on this device was removed. No school records were changed.');
    onRemoved();
  };

  return (
    <section aria-labelledby="lock-recovery-title" className="space-y-3">
      <h2 id="lock-recovery-title" className="text-xl font-bold text-gray-900">Forgot the password on this device?</h2>
      <p className="text-base text-gray-800">
        Passwords for this device are kept only on this device, so there is no email reset. An administrator who
        can still sign in can set a new password for you in <strong>Users &amp; roles</strong>.
      </p>
      <p className="text-base text-gray-800">
        If nobody can sign in, you can remove the sign-in lock on this device:
      </p>
      <ul className="list-disc pl-6 text-base text-gray-800 space-y-1">
        <li>Every school record stays exactly as it is. Only the passwords kept on this device are forgotten.</li>
        <li>Afterwards anyone using this device can open the editors' screens, until an administrator turns the lock on again.</li>
        <li>The removal is noted in the audit trail.</li>
      </ul>
      {phrase === null ? (
        <p role="status" className="text-base text-gray-700">Loading…</p>
      ) : (
        <>
          <TextField
            label={phrase === 'remove the lock' ? 'To confirm, type: remove the lock' : `To confirm, type the school's name: ${phrase}`}
            help="Type it exactly as shown, including capital letters."
            value={typed}
            onChange={e => { setTyped(e.target.value); setError(null); }}
            autoComplete="off"
          />
          {error && <p role="alert" className="field-error">{error}</p>}
          <button type="button" className="btn-danger" disabled={!matches || busy} onClick={remove}>
            {busy ? 'Removing the lock…' : 'Remove the sign-in lock on this device'}
          </button>
        </>
      )}
    </section>
  );
}
