/** "Payable course details": what was ticked, what it costs, how to pay, and the button that sends the registration. */
import { useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import type { CustomValues } from '../../../core/model';
import { formatCents } from '../../../core/money';
import type { PublicOffering, PublicSchoolInfo } from '../../../core/publicRegistration';
import { priceFor } from '../../../core/registration';
import { describeSchedule } from '../../../core/schedule';
import { localISODate } from '../../../core/text';
import { blankDetails, customValues, orderedProblems, validateDetails } from '../../shared/registration/details';
import { CustomField } from '../../shared/registration/DetailsFields';
import { CheckInput, ErrorSummary } from '../../shared/registration/fields';
import { PolicyText } from '../../shared/registration/PolicyText';
import { availabilityOf, howToPay, priceText } from '../../shared/registration/text';
import { Nav } from './pieces';

interface Props {
  info: PublicSchoolInfo;
  chosen: PublicOffering[];
  isMember: boolean;
  /** Returns what went wrong, or null when it was saved. */
  onSend: (custom: CustomValues, acceptWaitlist: boolean) => Promise<string | null>;
  onBack: () => void;
}

export function Payable({ info, chosen, isMember, onSend, onBack }: Props) {
  // Questions about the person are answered in the school's list already.
  const questions = info.formFields.filter(f => f.entity !== 'person');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [acceptWaitlist, setAcceptWaitlist] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const full = chosen.filter(o => availabilityOf(o) === 'waitlist');
  const seats = chosen.filter(o => !full.includes(o));
  const lateFee = seats.some(o => o.window.status === 'late') ? info.registration.lateFeeCents : 0;
  const total = seats.reduce((sum, o) => sum + priceFor(o, isMember), 0) + lateFee;
  const nothingToSend = seats.length === 0 && !acceptWaitlist;

  const send = async () => {
    if (sending) return;
    const all = validateDetails({ ...blankDetails(), custom: answers }, { registration: info.registration, formFields: questions }, { staff: false, known: true, today: localISODate() });
    // Only the questions are asked here; who the person is comes from the school's list.
    const errors = Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith('custom.')));
    setProblems(errors);
    setFailure(null);
    if (Object.keys(errors).length > 0) return;
    setSending(true);
    const problem = await onSend(customValues(questions, answers), acceptWaitlist);
    setFailure(problem);
    if (problem !== null) setSending(false);
  };

  return (
    <>
      {failure && (
        <div role="alert" className="border-2 border-red-600 bg-red-50 rounded-xl px-4 py-3 text-lg text-red-950">
          <p className="font-bold">The registration was not sent.</p>
          <p>{failure}</p>
        </div>
      )}
      <table className="w-full border-collapse text-lg">
        <caption className="sr-only">What you ticked, with the fee</caption>
        <tbody>
          {chosen.map(o => (
            <tr key={o.id} className="border-y border-gray-300 align-top">
              <th scope="row" className="py-3 pr-3 text-left font-semibold [overflow-wrap:anywhere]">
                {o.number} · {o.title}
                <span className="block font-normal text-gray-700">{describeSchedule(o.schedule)}</span>
                {full.includes(o) && <span className="block text-amber-900">Full: waitlist only</span>}
              </th>
              <td className="py-3 text-right font-semibold tabular-nums whitespace-nowrap">{full.includes(o) ? '–' : priceText(priceFor(o, isMember))}</td>
            </tr>
          ))}
          {lateFee > 0 && <tr><th scope="row" className="py-2 text-left font-normal">Late registration fee (once)</th><td className="py-2 text-right tabular-nums">{formatCents(lateFee)}</td></tr>}
        </tbody>
        <tfoot><tr className="text-xl font-bold"><th scope="row" className="py-3 text-left">Amount due</th><td className="py-3 text-right tabular-nums" data-testid="amount-due">{formatCents(total)}</td></tr></tfoot>
      </table>

      {full.length > 0 && (
        <section aria-labelledby="payable-waitlist" className="bg-amber-50 border-2 border-amber-400 rounded-xl p-4 space-y-2">
          <h2 id="payable-waitlist" className="text-xl font-bold">{full.length === 1 ? 'One choice is full' : `${full.length} choices are full`}</h2>
          <p>{full.map(o => o.title).join(', ')}. We will contact you if a place opens. You pay only if you get a place.</p>
          <CheckInput id="payable-waitlist-yes" size="large" checked={acceptWaitlist} onChange={e => setAcceptWaitlist(e.target.checked)}
            label="Yes, put me on the waitlist for anything that is full" />
          {!acceptWaitlist && <p className="font-semibold">If you leave this unticked, full choices will not be added.</p>}
        </section>
      )}

      {questions.length > 0 && (
        <section aria-labelledby="payable-questions" className="space-y-5">
          <h2 id="payable-questions" className="text-2xl font-bold">A few questions</h2>
          <ErrorSummary size="large" problems={orderedProblems(problems, 'reg')} />
          {questions.map(f => (
            <CustomField key={f.key} def={f} idPrefix="reg" size="large" staff={false} value={answers[f.key] ?? ''} error={problems[`custom.${f.key}`] ?? null}
              onChange={v => setAnswers(a => ({ ...a, [f.key]: v }))} />
          ))}
        </section>
      )}

      <section aria-labelledby="payable-how" className="space-y-1 text-lg">
        <h2 id="payable-how" className="text-2xl font-bold">How to pay</h2>
        {howToPay(info.org, total).map(line => <p key={line}>{line}</p>)}
        {total > 0 && <p>You will get a confirmation code to write on the check. Please send a separate check for each person.</p>}
      </section>

      {info.policies.length > 0 && (
        <section aria-labelledby="payable-policies">
          <h2 id="payable-policies" className="text-2xl font-bold">Our policies</h2>
          <p className="text-gray-800">By registering you agree to these.</p>
          {info.policies.map(p => (
            <details key={p.id} className="mt-2 border border-gray-300 rounded-xl px-4 py-2">
              <summary className="cursor-pointer font-semibold min-h-[44px] flex items-center">{p.title}</summary>
              <PolicyText body={p.body} className="py-2" />
            </details>
          ))}
        </section>
      )}

      <Nav back={<button type="button" className="btn-xl-secondary" onClick={onBack} disabled={sending}><ChevronLeft className="w-5 h-5" aria-hidden="true" />Back to the list</button>}
        next={(
          <button type="button" onClick={send} disabled={sending || nothingToSend}
            className="btn-xl-primary !bg-green-800 hover:!bg-green-900">
            {sending ? 'Sending…' : total > 0 ? 'Enroll and pay by check' : 'Enroll'}
          </button>
        )} />
      {sending && <p role="status" className="sr-only">Sending the registration…</p>}
    </>
  );
}
