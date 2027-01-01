/** What an answer of the mail account means for the emails that are still to go. */
export type SendResult =
  | { result: 'sent' }
  /** This address does not take it, now or later. */
  | { result: 'refused'; error: string }
  /** This one again after a while. */
  | { result: 'later'; error: string }
  /** The connection broke while the account was taking the email: it may have gone out. */
  | { result: 'uncertain'; error: string }
  /** Nothing can be sent at the moment; the others would fail too. */
  | { result: 'stop'; error: string };

interface SmtpError { code?: string; responseCode?: number; response?: string; message?: string }

export const UNCERTAIN = 'The connection broke off while this email was being sent. It may or may not have arrived.';

const line = (e: SmtpError) => (e.response || e.message || 'unknown problem').replace(/:?\s*https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, 300);

/** From an error of nodemailer. `handedOver`: the whole email had gone to the mail account when it happened. */
export function smtpResult(err: unknown, handedOver = false): SendResult {
  const e = (err ?? {}) as SmtpError;
  const code = e.responseCode ?? 0;
  const said = line(e);
  if (e.code === 'EAUTH' || [530, 534, 535, 538].includes(code)) {
    return { result: 'stop', error: `The mail account did not accept the name or the password. (${said})` };
  }
  if (/(daily|sending|hourly|message|rate|recipient)[^.]{0,40}(limit|quota)|too many|limit exceeded|quota exceeded|5\.4\.5|4\.7\.28/i.test(said)) {
    return { result: 'stop', error: `The mail account does not send more emails for now. (${said})` };
  }
  if (code >= 500) return { result: 'refused', error: said };
  if (code === 421) return { result: 'stop', error: `The mail account is not ready. (${said})` };
  if (code >= 400) return { result: 'later', error: said };
  if (handedOver) return { result: 'uncertain', error: UNCERTAIN };
  if (e.code === 'EENVELOPE' || e.code === 'EMESSAGE') return { result: 'refused', error: said };
  return { result: 'stop', error: `The mail account could not be reached. (${said})` };
}
