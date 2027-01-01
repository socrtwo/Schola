/** Whether the server sends the school's emails now, and asking it to. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { describeError } from '../../../core/errors';
import { PROBLEM_WORDS } from '../../../core/mail/needs';
import type { MailRequest, MailService, MailStatus, SendOutcome } from '../../../core/mail/types';
import { useMail } from '../../../core/react';
import { useToast } from '../../../ui';

export interface Sending {
  /** null: in this storage mode staff send emails from their own program. */
  mail: MailService | null;
  status: MailStatus | null;
  /** Switched on, as far as is known. */
  on: boolean;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

export function useSending(): Sending {
  const mail = useMail();
  const [state, setState] = useState<{ status: MailStatus | null; error: string | null; loading: boolean }>({ status: null, error: null, loading: !!mail });
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!mail) return;
    let alive = true;
    mail.status().then(
      status => { if (alive) setState({ status, error: null, loading: false }); },
      err => { if (alive) setState({ status: null, error: describeError(err), loading: false }); },
    );
    return () => { alive = false; };
  }, [mail, round]);
  return { mail, ...state, on: !!state.status?.on, reload: useCallback(() => setRound(n => n + 1), []) };
}

export const emails = (n: number): string => `${n} ${n === 1 ? 'email' : 'emails'}`;

/** "Ana Sample (no email address), Ben Sample (does not want email) and 3 more". */
export function cannotWords(cannot: SendOutcome['cannot'], most = 4): string {
  const words = cannot.slice(0, most).map(c => `${c.name} (${PROBLEM_WORDS[c.why].replace(/\.$/, '').replace(/^./, x => x.toLowerCase())})`);
  const more = cannot.length - words.length;
  return more > 0 ? `${words.join(', ')} and ${more} more` : words.join(', ');
}

export function outcomeWords({ queued, cannot }: SendOutcome): string {
  const left = cannot.length ? ` Not emailed: ${cannotWords(cannot)}.` : '';
  if (!queued) return `Nothing was sent.${left || ' There is nobody to send it to.'}`;
  return `${emails(queued)} ${queued === 1 ? 'is' : 'are'} on the way. You can follow ${queued === 1 ? 'it' : 'them'} on the Emails screen.${left}`;
}

/** Hands a request to the server and says what came of it; null when it was refused. */
export function useSend(after?: () => void): { busy: boolean; send: (request: MailRequest) => Promise<SendOutcome | null> } {
  const mail = useMail();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const done = useRef(after);
  done.current = after;
  const send = useCallback(async (request: MailRequest) => {
    if (!mail) return null;
    setBusy(true);
    try {
      const outcome = await mail.send(request);
      if (outcome.queued) toast.success(outcomeWords(outcome)); else toast.info(outcomeWords(outcome));
      done.current?.();
      return outcome;
    } catch (err) {
      toast.error(describeError(err), 'Not sent.');
      return null;
    } finally {
      setBusy(false);
    }
  }, [mail, toast]);
  return { busy, send };
}
