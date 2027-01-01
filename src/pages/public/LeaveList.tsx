/**
 * #/leave-list/<code> — the link at the foot of the weekly email. Nothing
 * happens before the button is pressed: mail programs open links by themselves
 * to check them. The code names a person without giving anything else away.
 */
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { MailCheck, MailX } from 'lucide-react';
import type { LeftList } from '../../core/publicRegistration';
import { usePublicApi } from '../../core/react';
import { Notice } from '../../ui';
import { publicErrorMessage } from '../shared/registration/text';
import { PublicLayout, usePublicOrg } from './publicShared';

export default function LeaveList() {
  const { code = '' } = useParams();
  const api = usePublicApi();
  const org = usePublicOrg();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<LeftList | 'unknown' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const change = async (leave: boolean) => {
    setBusy(true);
    setError(null);
    try { setDone(await api!.leaveList!(code, leave) ?? 'unknown'); } catch (err) { setError(publicErrorMessage(err)); }
    setBusy(false);
  };
  const school = org?.name?.trim() || 'the school';
  const ask = org?.phone?.trim() ? `Please call ${org.phone.trim()}.` : `Please ask ${school}.`;

  return (
    <PublicLayout org={org}>
      <section className="bg-white rounded-2xl shadow-sm border border-gray-200 p-5 sm:p-8 space-y-5">
        <h1 className="text-3xl font-extrabold text-gray-900">{done && done !== 'unknown' ? (done.left ? 'You are off the mailing list' : 'You are on the mailing list again') : 'Leave the mailing list?'}</h1>
        {!api?.leaveList || done === 'unknown' ? (
          <Notice tone="warning" title="This link does not work any more">{ask} They can take you off the mailing list.</Notice>
        ) : done ? (
          <>
            <p role="status">{done.left
              ? <><strong>{done.email}</strong> no longer gets the weekly email and other news from {school}. You still get the emails about your own registrations.</>
              : <><strong>{done.email}</strong> gets the weekly email from {school} again.</>}</p>
            <p><button type="button" className="btn-xl-secondary" disabled={busy} onClick={() => void change(!done.left)}>{done.left ? 'That was a mistake: put me back on the list' : 'Take me off the list after all'}</button></p>
          </>
        ) : (
          <>
            <p>You will no longer get the weekly email and other news from {school}. Emails about your own registrations still come.</p>
            <div className="flex flex-col sm:flex-row flex-wrap gap-3">
              <button type="button" className="btn-xl-primary" disabled={busy} onClick={() => void change(true)}><MailX className="w-5 h-5" aria-hidden="true" />{busy ? 'One moment…' : 'Yes, take me off the list'}</button>
              <Link to="/" className="btn-xl-secondary"><MailCheck className="w-5 h-5" aria-hidden="true" />No, keep sending it</Link>
            </div>
          </>
        )}
        {error && <Notice tone="danger" title="That did not work">{error} {ask}</Notice>}
      </section>
    </PublicLayout>
  );
}
