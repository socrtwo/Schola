/** The frame of the registration steps and the confirmation, shared by both ways of registering. */
import type { ReactNode, RefObject } from 'react';
import { Link } from 'react-router-dom';
import { Check, PartyPopper, Printer } from 'lucide-react';
import { useCalledOff } from '../../../app/publicSite';
import { forCalendar } from '../../../core/calendar';
import type { ID, ISODate } from '../../../core/model';
import type { PublicOffering, PublicRegistrationResult, PublicSchoolInfo } from '../../../core/publicRegistration';
import { formatShortDate } from '../../../core/schedule';
import { Notice } from '../../../ui';
import { CalendarButton, CalendarHelp } from '../../../ui/CalendarButton';
import { OutcomeSummary, type OfferingLabel } from '../../shared/registration/OutcomeSummary';
import { contactSentence, howToPay } from '../../shared/registration/text';
import { formatRemaining, spokenRemaining } from './InactivityDialog';

export interface Saved {
  result: PublicRegistrationResult;
  labels: Record<ID, OfferingLabel>;
  firstName: string;
  /** Who was registered, when found in the school's list. */
  who?: string;
  on: ISODate;
}

/** Where the person is: "Step 2 of 3: Your details". */
export function StepIndicator({ index, steps }: { index: number; steps: readonly { id: string; label: string }[] }) {
  // More than three do not fit beside each other on a phone: there the line above says which one this is.
  const label = steps.length > 3 ? 'max-sm:sr-only' : '';
  return (
    <nav aria-label="Registration steps" className="mb-6 print:hidden">
      <p id="reg-progress" className="text-lg font-semibold text-gray-900 mb-2">Step {index + 1} of {steps.length}: {steps[index].label}</p>
      <ol className="flex gap-2">
        {steps.map((s, i) => (
          <li key={s.id} aria-current={i === index ? 'step' : undefined}
            className={`flex-1 min-w-0 rounded-lg px-2 py-2 text-center text-base border-2 ${i === index ? 'border-blue-700 bg-blue-50 font-bold text-blue-950' : i < index ? 'border-blue-700 bg-blue-700 text-white' : 'border-gray-400 bg-white text-gray-800'}`}>
            {i < index && <Check className="inline w-4 h-4 mr-1" aria-hidden="true" />}
            {label && i >= index && <span className="sm:hidden" aria-hidden="true">{i + 1}</span>}
            <span className="sr-only">Step {i + 1}: </span><span className={label}>{s.label}</span>
            {i < index && <>{' '}<span className="sr-only">(done)</span></>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function StepCard({ title, subtitle, children, headingRef }: { title: string; subtitle?: ReactNode; children: ReactNode; headingRef: RefObject<HTMLHeadingElement> }) {
  return (
    <section className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4 sm:p-8 space-y-6">
      <div>
        <h1 ref={headingRef} tabIndex={-1} aria-describedby="reg-progress" className="text-3xl sm:text-4xl font-extrabold text-gray-900 outline-none">{title}</h1>
        {subtitle && <p className="mt-2 text-lg text-gray-800">{subtitle}</p>}
      </div>
      {children}
    </section>
  );
}

export function Nav({ back, next }: { back: ReactNode; next: ReactNode }) {
  return (
    <div className="pt-6 border-t border-gray-200 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 print:hidden">
      {back}{next}
    </div>
  );
}

/** The confirmation, built only from what the registration service returned after saving. */
export function Done({ saved, info, offerings, secondsLeft, onStay, onReset, headingRef }: {
  saved: Saved; info: PublicSchoolInfo; offerings: readonly PublicOffering[]; secondsLeft: number | null; onStay: () => void; onReset: () => void; headingRef: RefObject<HTMLHeadingElement>;
}) {
  const { result } = saved;
  const calledOff = useCalledOff();
  const anyEnrolled = result.outcomes.some(o => o.result === 'enrolled');
  const contact = contactSentence(info.org);
  const enrolled = new Set(result.outcomes.filter(o => o.result === 'enrolled').map(o => o.offeringId));
  return (
    <section className="bg-white rounded-2xl shadow-sm border border-gray-200 p-5 sm:p-8 space-y-6 print:border-0 print:shadow-none print:p-0">
      <div className="hidden print:block border-b-2 border-black pb-2">
        {info.org.name && <p className="text-2xl font-bold">{info.org.name}</p>}
        <p>Registration confirmation</p>
      </div>
      {secondsLeft !== null && (
        <div className="print:hidden">
          <Notice tone="info" action={<button type="button" className="btn-secondary" onClick={onStay}>Stay on this page</button>}>
            For privacy, this page will go back to the start in <strong className="tabular-nums">{formatRemaining(secondsLeft)}</strong>.
          </Notice>
          <p className="sr-only" role="status">{secondsLeft <= 30 ? `This page will go back to the start within ${spokenRemaining(secondsLeft)}.` : ''}</p>
        </div>
      )}
      <div className="text-center">
        <div className="w-16 h-16 mx-auto bg-green-100 rounded-full flex items-center justify-center print:hidden" aria-hidden="true">
          <PartyPopper className="w-8 h-8 text-green-800" />
        </div>
        <h1 ref={headingRef} tabIndex={-1} className="mt-4 text-3xl sm:text-4xl font-extrabold text-gray-900 outline-none">
          {anyEnrolled ? 'You’re registered' : 'You’re on the waitlist'}
        </h1>
        <p className="mt-3 text-lg text-gray-800">
          Thank you{saved.firstName ? `, ${saved.firstName}` : ''}. Your registration has been saved. Please keep your confirmation code.
        </p>
        {info.emailsConfirmations && <p className="mt-2 text-lg text-gray-800 print:hidden">If the school has your email address, this confirmation also comes by email within a few minutes. If you do not see it, look among the spam.</p>}
      </div>
      <div className="mx-auto max-w-xl bg-gray-50 border border-gray-300 rounded-xl p-5 print:bg-white print:border-black">
        <p className="text-base text-gray-700">Confirmation code</p>
        <p className="text-3xl font-mono font-bold tracking-[0.2em] text-gray-900" data-testid="confirmation-code">{result.confirmationCode}</p>
        {saved.who && <p className="mt-2 text-lg text-gray-900">{saved.who}</p>}
        <p className="mt-1 text-base text-gray-700">Registered on {formatShortDate(saved.on)}</p>
      </div>
      <OutcomeSummary size="large" audience="public" outcomes={result.outcomes} totalCents={result.totalCents} lateFeeCents={result.lateFeeCents}
        label={id => saved.labels[id] ?? null} />
      <section aria-labelledby="done-pay" className="space-y-1 text-lg">
        <h2 id="done-pay" className="text-xl font-bold">How to pay</h2>
        {howToPay(info.org, result.totalCents, result.confirmationCode).map(line => <p key={line}>{line}</p>)}
        {contact && <p>Questions? {contact}.</p>}
      </section>
      <div className="flex flex-col sm:flex-row flex-wrap gap-3 print:hidden">
        <button type="button" className="btn-xl-primary" onClick={() => window.print()}>
          <Printer className="w-5 h-5" aria-hidden="true" />Print this page
        </button>
        <CalendarButton className="btn-xl-secondary" offerings={offerings.filter(o => enrolled.has(o.id)).map(forCalendar)} name={info.org.name || 'My classes'} fileName="my-classes" timeZone={info.timezone} calledOff={calledOff} from={saved.on} />
        <button type="button" className="btn-xl-secondary" onClick={onReset}>Register someone else</button>
        <Link to="/classes" className="btn-xl-secondary">Back to the list</Link>
      </div>
      {enrolled.size > 0 && <CalendarHelp className="print:hidden text-lg" />}
    </section>
  );
}
