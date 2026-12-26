/**
 * #/register — online registration in three short steps (your choices, your
 * details, check and send) and a confirmation screen. The confirmation is
 * built only from what the registration service returned after saving.
 *
 * For a shared tablet or kiosk: after a few quiet minutes the person is asked
 * whether they are still there, and the form is cleared if nobody answers.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Check, ChevronLeft, ChevronRight, PartyPopper, Printer } from 'lucide-react';
import { DomainError, ValidationError } from '../../core/errors';
import type { ID } from '../../core/model';
import { formatCents } from '../../core/money';
import type { PublicOffering, PublicRegistrationResult, PublicSchoolInfo } from '../../core/publicRegistration';
import { usePublicApi } from '../../core/react';
import { priceFor } from '../../core/registration';
import { describeSchedule } from '../../core/schedule';
import { localISODate } from '../../core/text';
import { Notice } from '../../ui';
import { DetailsFields } from '../shared/registration/DetailsFields';
import { blankDetails, detailsToInput, detailsTouched, orderedProblems, validateDetails, type DetailsDraft } from '../shared/registration/details';
import { CheckInput, ErrorSummary } from '../shared/registration/fields';
import { OutcomeSummary, type OfferingLabel } from '../shared/registration/OutcomeSummary';
import { PolicyText } from '../shared/registration/PolicyText';
import { availabilityOf, availabilityText, contactSentence, howToPay, priceText, publicErrorMessage } from '../shared/registration/text';
import { Loading, PublicLayout, Unavailable, useBasket, useFallbackOrg, usePublicCatalog } from './publicShared';
import { formatRemaining, InactivityDialog, spokenRemaining } from './register/InactivityDialog';
import { IDLE_COUNTDOWN_MS, IDLE_WARNING_MS, SUCCESS_RETURN_MS, useInactivityCountdown } from './register/useInactivity';

type Step = 'choose' | 'details' | 'review' | 'done';
const STEPS: { id: Exclude<Step, 'done'>; label: string }[] = [
  { id: 'choose', label: 'Your choices' },
  { id: 'details', label: 'Your details' },
  { id: 'review', label: 'Check and send' },
];

interface Saved {
  result: PublicRegistrationResult;
  labels: Record<ID, OfferingLabel>;
  firstName: string;
}

export default function PublicRegister() {
  const { state, reload } = usePublicCatalog();
  const fallbackOrg = useFallbackOrg();
  if (state.status === 'unavailable') {
    return <PublicLayout org={fallbackOrg}><Unavailable org={fallbackOrg} reason="none" /></PublicLayout>;
  }
  if (state.status === 'loading') return <PublicLayout org={fallbackOrg}><Loading what="the registration form" /></PublicLayout>;
  if (state.status === 'error') {
    return <PublicLayout org={fallbackOrg}><Unavailable org={fallbackOrg} reason="failed" onRetry={reload} /></PublicLayout>;
  }
  if (!state.info.registration.publicFormEnabled) {
    return (
      <PublicLayout org={state.info.org}>
        <Unavailable org={state.info.org} reason="off" />
        <p className="mt-4"><Link to="/classes" className="text-blue-800 underline font-semibold text-lg">See the classes and events, and print a mail-in form</Link></p>
      </PublicLayout>
    );
  }
  return <RegisterFlow info={state.info} offerings={state.offerings} reload={reload} />;
}

function RegisterFlow({ info, offerings, reload }: { info: PublicSchoolInfo; offerings: PublicOffering[]; reload: () => void }) {
  const api = usePublicApi();
  const basket = useBasket();
  const [step, setStep] = useState<Step>('choose');
  const [details, setDetails] = useState<DetailsDraft>(blankDetails);
  const [detailErrors, setDetailErrors] = useState<Record<string, string>>({});
  const [chooseError, setChooseError] = useState<string | null>(null);
  const [acceptWaitlist, setAcceptWaitlist] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<{ message: string; reasons: { id: ID; reason: string }[] } | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [cleared, setCleared] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  const byId = useMemo(() => new Map(offerings.map(o => [o.id, o])), [offerings]);
  const chosen = basket.ids.map(id => byId.get(id)).filter((o): o is PublicOffering => !!o);
  const missing = basket.ids.length - chosen.length;

  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    heading.current?.focus();
    window.scrollTo?.(0, 0);
  }, [step]);

  const clearAll = useCallback(() => {
    basket.clear();
    setDetails(blankDetails());
    setDetailErrors({});
    setChooseError(null);
    setAcceptWaitlist(false);
    setSubmitError(null);
    setSaved(null);
    setStep('choose');
  }, [basket]);

  const formActive = step !== 'done' && (detailsTouched(details) || basket.ids.length > 0);
  const idle = useInactivityCountdown({
    active: formActive, quietMs: IDLE_WARNING_MS, countdownMs: IDLE_COUNTDOWN_MS,
    onExpire: () => { clearAll(); setCleared(true); },
  });
  const doneTimer = useInactivityCountdown({
    active: step === 'done', quietMs: SUCCESS_RETURN_MS - IDLE_COUNTDOWN_MS, countdownMs: IDLE_COUNTDOWN_MS,
    inputRestartsCountdown: true, onExpire: () => { clearAll(); },
  });

  const isMember = details.member === 'yes';
  const goDetails = () => {
    if (chosen.length === 0) { setChooseError('Please choose at least one class or event.'); return; }
    setChooseError(null);
    setStep('details');
  };
  const goReview = () => {
    const errors = validateDetails(details, info, { staff: false, today: localISODate() });
    setDetailErrors(errors);
    if (Object.keys(errors).length) {
      requestAnimationFrame(() => document.getElementById('reg-problems')?.querySelector('button')?.focus());
      return;
    }
    setStep('review');
  };

  const full = chosen.filter(o => availabilityOf(o) === 'waitlist');
  const seats = chosen.filter(o => availabilityOf(o) === 'open' || availabilityOf(o) === 'few');
  const lateFee = seats.some(o => o.window.status === 'late') ? info.registration.lateFeeCents : 0;
  const estimate = seats.reduce((sum, o) => sum + priceFor(o, isMember), 0) + lateFee;

  const submit = async () => {
    if (!api || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    const labels: Record<ID, OfferingLabel> = {};
    for (const o of chosen) labels[o.id] = { number: o.number, title: o.title, when: describeSchedule(o.schedule) };
    try {
      const result = await api.submit(detailsToInput(details, info.formFields, chosen.map(o => o.id), acceptWaitlist));
      setSaved({ result, labels, firstName: details.firstName.trim() });
      basket.clear();
      setStep('done');
    } catch (err) {
      if (err instanceof ValidationError && Object.keys(err.fields).some(k => k !== 'offeringIds')) {
        setDetailErrors(err.fields);
        setStep('details');
      } else {
        const decisions = err instanceof DomainError && Array.isArray(err.details) ? err.details as { offeringId: ID; result: string; reason?: string }[] : [];
        setSubmitError({
          message: publicErrorMessage(err, info.org),
          reasons: decisions.filter(d => d.result === 'refused' && d.reason).map(d => ({ id: d.offeringId, reason: d.reason as string })),
        });
      }
    } finally {
      setSubmitting(false);
      reload();
    }
  };

  const index = STEPS.findIndex(s => s.id === step);
  return (
    <PublicLayout org={info.org}>
      {idle.secondsLeft !== null && (
        <InactivityDialog secondsLeft={idle.secondsLeft} onStay={idle.stay} onStartOver={() => { clearAll(); idle.stay(); }} />
      )}
      {step !== 'done' && <StepIndicator index={index} />}
      {cleared && step === 'choose' && (
        <div className="mb-4">
          <Notice tone="info" action={<button type="button" className="btn-secondary" onClick={() => setCleared(false)}>OK</button>}>
            To keep the last person’s details private, the form was cleared because nobody used it for a few minutes.
          </Notice>
        </div>
      )}

      {step === 'choose' && (
        <StepCard headingRef={heading} title="Your choices" subtitle="Tick each class or event you would like. You can change this later.">
          {chooseError && <p role="alert" className="error-text text-lg"><AlertCircle className="w-5 h-5" aria-hidden="true" />{chooseError}</p>}
          {missing > 0 && (
            <Notice tone="warning">
              {missing === 1 ? 'One of your earlier choices is' : `${missing} of your earlier choices are`} no longer open, so {missing === 1 ? 'it was' : 'they were'} left out.
            </Notice>
          )}
          <ChooseList offerings={offerings} membershipLabel={info.membershipLabel} isChosen={basket.has} onToggle={id => { basket.toggle(id); setChooseError(null); }} />
          <Nav back={<Link to="/classes" className="btn-xl-secondary"><ArrowLeft className="w-5 h-5" aria-hidden="true" />Back to the list</Link>}
            next={<button type="button" className="btn-xl-primary" onClick={goDetails}>Continue<ChevronRight className="w-5 h-5" aria-hidden="true" /></button>} />
        </StepCard>
      )}

      {step === 'details' && (
        <StepCard headingRef={heading} title="Your details" subtitle="We use these only to manage your registration and to contact you about it.">
          <form noValidate onSubmit={e => { e.preventDefault(); goReview(); }} className="space-y-8">
            <div id="reg-problems">
              <ErrorSummary size="large" problems={orderedProblems(detailErrors, 'reg')} />
            </div>
            <DetailsFields idPrefix="reg" size="large" value={details} onChange={setDetails} errors={detailErrors}
              rules={info.registration} formFields={info.formFields} membershipLabel={info.membershipLabel} />
            <Nav back={<button type="button" className="btn-xl-secondary" onClick={() => setStep('choose')}><ChevronLeft className="w-5 h-5" aria-hidden="true" />Back</button>}
              next={<button type="submit" className="btn-xl-primary">Continue<ChevronRight className="w-5 h-5" aria-hidden="true" /></button>} />
          </form>
        </StepCard>
      )}

      {step === 'review' && (
        <StepCard headingRef={heading} title="Check and send" subtitle="Please check everything below. Nothing is sent until you press “Send my registration”.">
          {submitError && (
            <div role="alert" className="border-2 border-red-600 bg-red-50 rounded-xl px-4 py-3 text-lg text-red-950">
              <p className="font-bold">Your registration was not sent.</p>
              <p>{submitError.message}</p>
              {submitError.reasons.length > 0 && (
                <ul className="list-disc pl-6 mt-2">
                  {submitError.reasons.map(r => <li key={r.id}><strong>{byId.get(r.id)?.title ?? 'An offering'}:</strong> {r.reason}</li>)}
                </ul>
              )}
            </div>
          )}
          <section aria-labelledby="review-choices">
            <h2 id="review-choices" className="text-2xl font-bold">Your choices</h2>
            <ul className="mt-2 divide-y divide-gray-200 border-y border-gray-200">
              {chosen.map(o => (
                <li key={o.id} className="py-3 flex flex-wrap justify-between gap-x-4 gap-y-1">
                  <span>
                    <span className="font-semibold">{o.number} · {o.title}</span>
                    <span className="block text-gray-700">{describeSchedule(o.schedule)}</span>
                    {availabilityOf(o) === 'waitlist' && <span className="block font-semibold text-amber-900">Full: waitlist only</span>}
                    {availabilityOf(o) === 'closed' && <span className="block font-semibold text-red-800">{o.window.message}</span>}
                  </span>
                  <span className="font-semibold tabular-nums">{priceText(priceFor(o, isMember))}</span>
                </li>
              ))}
            </ul>
            {chosen.length === 0 && <p>You have not chosen anything yet.</p>}
            <dl className="mt-3 space-y-1">
              {lateFee > 0 && (
                <div className="flex justify-between gap-4"><dt>Late registration fee (once)</dt><dd className="tabular-nums">{formatCents(lateFee)}</dd></div>
              )}
              <div className="flex justify-between gap-4 font-bold">
                <dt>Amount due{full.length ? ' for the places available now' : ''}</dt><dd className="tabular-nums">{formatCents(estimate)}</dd>
              </div>
            </dl>
            <button type="button" className="mt-3 btn-xl-secondary" onClick={() => setStep('choose')}>Change my choices</button>
          </section>

          {full.length > 0 && (
            <section aria-labelledby="review-waitlist" className="bg-amber-50 border-2 border-amber-400 rounded-xl p-4 space-y-2">
              <h2 id="review-waitlist" className="text-xl font-bold">{full.length === 1 ? 'One choice is full' : `${full.length} choices are full`}</h2>
              <p>{full.map(o => o.title).join(', ')}. You can join the waitlist; we will contact you if a place opens. You pay only if you get a place.</p>
              <CheckInput id="reg-waitlist" size="large" checked={acceptWaitlist} onChange={e => setAcceptWaitlist(e.target.checked)}
                label="Yes, put me on the waitlist for anything that is full" />
              {!acceptWaitlist && <p className="font-semibold">If you leave this unticked, full choices will not be added.</p>}
            </section>
          )}

          <section aria-labelledby="review-details">
            <h2 id="review-details" className="text-2xl font-bold">Your details</h2>
            <DetailsReview d={details} info={info} />
            <button type="button" className="mt-3 btn-xl-secondary" onClick={() => setStep('details')}>Change my details</button>
          </section>

          {info.policies.length > 0 && (
            <section aria-labelledby="review-policies">
              <h2 id="review-policies" className="text-2xl font-bold">Our policies</h2>
              <p className="text-gray-800">By registering you agree to these.</p>
              {info.policies.map(p => (
                <details key={p.id} className="mt-2 border border-gray-300 rounded-xl px-4 py-2">
                  <summary className="cursor-pointer font-semibold min-h-[44px] flex items-center">{p.title}</summary>
                  <PolicyText body={p.body} className="py-2" />
                </details>
              ))}
            </section>
          )}

          <Nav back={<button type="button" className="btn-xl-secondary" onClick={() => setStep('details')}><ChevronLeft className="w-5 h-5" aria-hidden="true" />Back</button>}
            next={(
              <button type="button" className="btn-xl-primary" onClick={submit} disabled={submitting || chosen.length === 0} aria-describedby="reg-send-help">
                {submitting ? 'Sending…' : 'Send my registration'}
              </button>
            )} />
          <p id="reg-send-help" className="text-base text-gray-700 text-right">You will see a confirmation code once it is saved.</p>
          {submitting && <p role="status" className="sr-only">Sending your registration…</p>}
        </StepCard>
      )}

      {step === 'done' && saved && (
        <Done saved={saved} info={info} secondsLeft={doneTimer.secondsLeft} onStay={doneTimer.stay} onReset={clearAll} headingRef={heading} />
      )}
    </PublicLayout>
  );
}

function StepIndicator({ index }: { index: number }) {
  return (
    <nav aria-label="Registration steps" className="mb-6 print:hidden">
      <p id="reg-progress" className="text-lg font-semibold text-gray-900 mb-2">Step {index + 1} of {STEPS.length}: {STEPS[index].label}</p>
      <ol className="flex gap-2">
        {STEPS.map((s, i) => (
          <li key={s.id} aria-current={i === index ? 'step' : undefined}
            className={`flex-1 rounded-lg px-2 py-2 text-center text-base border-2 ${i === index ? 'border-blue-700 bg-blue-50 font-bold text-blue-950' : i < index ? 'border-blue-700 bg-blue-700 text-white' : 'border-gray-400 bg-white text-gray-800'}`}>
            {i < index && <Check className="inline w-4 h-4 mr-1" aria-hidden="true" />}
            <span className="sr-only">Step {i + 1}: </span>{s.label}
            {i < index && <>{' '}<span className="sr-only">(done)</span></>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

function StepCard({ title, subtitle, children, headingRef }: { title: string; subtitle?: ReactNode; children: ReactNode; headingRef: React.RefObject<HTMLHeadingElement> }) {
  return (
    <section className="bg-white rounded-2xl shadow-sm border border-gray-200 p-5 sm:p-8 space-y-6">
      <div>
        <h1 ref={headingRef} tabIndex={-1} aria-describedby="reg-progress" className="text-3xl sm:text-4xl font-extrabold text-gray-900 outline-none">{title}</h1>
        {subtitle && <p className="mt-2 text-lg text-gray-800">{subtitle}</p>}
      </div>
      {children}
    </section>
  );
}

function Nav({ back, next }: { back: ReactNode; next: ReactNode }) {
  return (
    <div className="pt-6 border-t border-gray-200 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 print:hidden">
      {back}{next}
    </div>
  );
}

function ChooseList({ offerings, membershipLabel, isChosen, onToggle }: {
  offerings: PublicOffering[]; membershipLabel: string | null; isChosen: (id: string) => boolean; onToggle: (id: string) => void;
}) {
  const [text, setText] = useState('');
  const open = offerings.filter(o => availabilityOf(o) !== 'closed' && availabilityOf(o) !== 'full');
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = open
    .filter(o => isChosen(o.id) || words.every(w => `${o.number} ${o.title} ${o.presenterNames.join(' ')}`.toLowerCase().includes(w)))
    .sort((a, b) => Number(isChosen(b.id)) - Number(isChosen(a.id)));
  if (open.length === 0) return <p>Nothing is open for registration at the moment.</p>;
  return (
    <fieldset className="space-y-3">
      <legend className="sr-only">Classes and events</legend>
      {open.length > 8 && (
        <div>
          <label htmlFor="reg-choose-search" className="label-lg">Find more</label>
          <input id="reg-choose-search" type="search" className="input-lg" value={text} onChange={e => setText(e.target.value)} placeholder="Title, presenter or number" />
        </div>
      )}
      {shown.map(o => {
        const id = `reg-choose-${o.id}`;
        const chosen = isChosen(o.id);
        return (
          <label key={o.id} htmlFor={id} className={`course-tile flex gap-4 items-start ${chosen ? 'course-tile-selected' : ''}`}>
            <input id={id} type="checkbox" className="checkbox h-7 w-7 mt-1" checked={chosen} onChange={() => onToggle(o.id)} />
            <span className="min-w-0 text-lg">
              <span className="block font-bold text-gray-900">{o.number} · {o.title}</span>
              <span className="block text-gray-800">{describeSchedule(o.schedule)}</span>
              <span className="block text-gray-800">{priceText(o.feeCents)}{o.memberFeeCents !== null && membershipLabel ? ` (${priceText(o.memberFeeCents)} for members)` : ''} · {availabilityText(o)}</span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

function DetailsReview({ d, info }: { d: DetailsDraft; info: PublicSchoolInfo }) {
  const rows: [string, string][] = [
    ['Name', `${d.firstName} ${d.lastName}`.trim()],
    ['Email', d.email],
    ['Phone', d.phone],
    ['Address', [d.street, d.city, [d.state, d.zip].filter(Boolean).join(' ')].filter(s => s.trim()).join(', ')],
    ['Date of birth', d.birthDate],
    ...(info.membershipLabel ? [['Member', d.member === 'yes' ? 'Yes' : d.member === 'no' ? 'No' : 'Not answered'] as [string, string]] : []),
    ['Emergency contact', [d.emergencyContactName, d.emergencyContactPhone].filter(s => s.trim()).join(', ')],
    ['Arrangements', d.accessibilityNeeds],
    ['Contact by', [d.contactEmail && 'email', d.contactSms && 'text message', d.contactMail && 'post'].filter(Boolean).join(', ') || 'No preference given'],
    ...info.formFields.map(f => [f.label, d.custom[f.key] === 'yes' ? 'Yes' : d.custom[f.key] === 'no' ? 'No' : d.custom[f.key] ?? ''] as [string, string]),
  ];
  return (
    <dl className="mt-2 divide-y divide-gray-200 border-y border-gray-200">
      {rows.filter(([, v]) => v && v.trim()).map(([k, v]) => (
        <div key={k} className="py-2 grid sm:grid-cols-3 gap-x-4">
          <dt className="text-gray-700">{k}</dt>
          <dd className="sm:col-span-2 font-semibold break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Done({ saved, info, secondsLeft, onStay, onReset, headingRef }: {
  saved: Saved; info: PublicSchoolInfo; secondsLeft: number | null; onStay: () => void; onReset: () => void; headingRef: React.RefObject<HTMLHeadingElement>;
}) {
  const { result } = saved;
  const anyEnrolled = result.outcomes.some(o => o.result === 'enrolled');
  const contact = contactSentence(info.org);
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
      </div>
      <div className="mx-auto max-w-xl bg-gray-50 border border-gray-300 rounded-xl p-5 print:bg-white print:border-black">
        <p className="text-base text-gray-700">Confirmation code</p>
        <p className="text-3xl font-mono font-bold tracking-[0.2em] text-gray-900" data-testid="confirmation-code">{result.confirmationCode}</p>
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
        <button type="button" className="btn-xl-secondary" onClick={onReset}>Register someone else</button>
        <Link to="/classes" className="btn-xl-secondary">Back to the list</Link>
      </div>
    </section>
  );
}
