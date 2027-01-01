/** Everything needed to send an email from one's own email program, where Schola does not send it. */
import { Mail } from 'lucide-react';
import { personalize } from '../../../core/mail/marks';
import type { MailContent, Recipient } from '../../../core/mail/types';
import { mailtoHref, MAILTO_LIMIT } from '../../../core/weekly';
import { CopyBox, CopyButton } from '../reminders/CopyBox';

/** A letter to one person may go in the "To" line; several people must not see each other's addresses. */
function href(to: readonly Recipient[], subject: string, text: string): string | null {
  if (to.length !== 1) return mailtoHref(to.map(t => t.email), subject, text);
  const link = `mailto:${encodeURIComponent(to[0].email).replace(/%40/g, '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text.replace(/\r?\n/g, '\r\n'))}`;
  return link.length <= MAILTO_LIMIT ? link : null;
}

export function OwnProgram({ content, to }: { content: MailContent; to: readonly Recipient[] }) {
  const { subject, text, html } = personalize(content, to.length === 1 ? to[0].name : 'friends', null);
  const link = href(to, subject, text);
  const one = to.length === 1;
  return (
    <div className="space-y-4">
      {link
        ? <a href={link} className="btn-primary"><Mail className="w-5 h-5" aria-hidden="true" />Open in my email program</a>
        : <p className="text-base text-gray-800">This is too long to open in your email program in one step. Copy the parts one by one instead.</p>}
      <CopyBox label={one ? 'Email address' : 'Email addresses'} rows={one ? 1 : 3} text={to.map(t => t.email).join(', ')}
        help={one ? undefined : 'Paste these into the BCC (blind copy) box, so people do not see each other\'s addresses.'}
        buttonLabel={one ? 'Copy the address' : 'Copy the addresses'} copiedMessage={one ? 'The address is copied.' : `${to.length} addresses are copied. Paste them into the BCC box.`} />
      <CopyBox label="Subject" rows={1} text={subject} buttonLabel="Copy the subject" copiedMessage="The subject is copied." />
      <CopyBox label="Text" rows={8} text={text} buttonLabel="Copy the text" copiedMessage="The text is copied. Paste it into your email." />
      <CopyButton label="Copy the text with its formatting" text={text} html={html} copiedMessage="The formatted text is copied. Paste it into your email." />
    </div>
  );
}
