import { Paperclip } from 'lucide-react';
import { htmlPage } from '../../../core/mail/body';
import { personalize } from '../../../core/mail/marks';
import type { MailContent } from '../../../core/mail/types';

/** An email as it will arrive. `name` stands where each person's own name will be. */
export function MailPreview({ content, name = '(their name)', tall }: { content: MailContent; name?: string; tall?: boolean }) {
  const shown = personalize(content, name, 'https://… (their own link)');
  return (
    <div className="space-y-2">
      <p className="text-base"><span className="font-semibold">Subject:</span> {shown.subject}</p>
      <iframe title={`Preview: ${shown.subject}`} sandbox="" srcDoc={htmlPage(shown.subject, shown.html)}
        className={`w-full ${tall ? 'h-[30rem]' : 'h-80'} border border-gray-400 rounded-lg bg-white`} />
      {!!shown.attachments?.length && (
        <p className="text-base text-gray-800 flex items-start gap-2">
          <Paperclip className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />With it: {shown.attachments.map(a => a.name).join(', ')}
        </p>
      )}
    </div>
  );
}
