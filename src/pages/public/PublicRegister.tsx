/**
 * #/register — online registration in three short steps (your choices, your
 * details, check and send) and a confirmation screen. The confirmation is
 * built only from what the registration service returned after saving.
 *
 * A school whose students all live in one community can let people find
 * themselves in its own list instead (register/FindYourself.tsx); then this
 * form is for whoever is not on the list, if the school allows that.
 *
 * For a shared tablet or kiosk: after a few quiet minutes the person is asked
 * whether they are still there, and the form is cleared if nobody answers.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AlertCircle, ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import { DomainError, ValidationError } from '../../core/errors';
import type { ID } from '../../core/model';
import { formatCents } from '../../core/money';
import type { PublicOffering, PublicSchoolInfo } from '../../core/publicRegistration';
import { usePublicApi } from '../../core/react';
import { priceFor } from '../../core/registration';
import { shortSchedule } from '../../core/schedule';
import { localISODate } from '../../core/text';
import { usePublicSite } from '../../app/publicSite';
import { Notice } from '../../ui';
import { DetailsFields } from '../shared/registration/DetailsFields';
import { blankDetails, detailsToInput, detailsTouched, orderedProblems, validateDetails, type DetailsDraft } from '../shared/registration/details';
import { CheckInput, ErrorSummary } from '../shared/registration/fields';
import type { OfferingLabel } from '../shared/registration/OutcomeSummary';
import { PolicyText } from '../shared/registration/PolicyText';
import { availabilityOf, availabilityText, priceText, publicErrorMessage } from '../shared/registration/text';
import { Loading, PublicLayout, Unavailable, useBasket, useFallbackOrg, usePublicCatalog } from './publicShared';
import { FindYourself } from './register/FindYourself';
import { OpeningPage } from './register/OpeningPage';
import { InactivityDialog } from './register/InactivityDialog';
import { Done, Nav, StepCard, StepIndicator, type Saved } from './register/pieces';
import { IDLE_COUNTDOWN_MS, IDLE_WARNING_MS, SUCCESS_RETURN_MS, useInactivityCountdown } from './register/useInactivity';

type Step = 'choose' | 'details' | 'review' | 'done';
const STEPS: { id: Exclude<Step, 'done'>; label: string }[] = [
  { id: 'choose', label: 'Your choices' },
  { id: 'details', label: 'Your details' },
  { id: 'review', label: 'Check and send' },
];

export default function PublicRegister() {
  const { state, reload } = usePublicCatalog();
  const fallbackOrg = useFallbackOrg();
  const { status: siteStatus, site } = usePublicSite();
  const basket = useBasket();
  const arrived = useLocation().state as { begin?: boolean } | null;
  // Whoever has seen the cover on the first page, or has chosen classes already, is past the opening page.
  const [begun, setBegun] = useState(arrived?.begin === true || basket.ids.length > 0);
  const [asNew, setAsNew] = useState(false);
  if (state.status === 'unavailable') {
    return <PublicLayout org={fallbackOrg}><Unavailable org={fallbackOrg} reason="none" /></PublicLayout>;
  }
  if (state.status === 'loading' || (!begun && siteStatus === 'loading')) return <PublicLayout org={fallbackOrg}><Loading what="the registration form" /></PublicLayout>;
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
  const { info, offerings } = state;
  if (!begun && site.home.picture) return <OpeningPage info={info} offerings={offerings} picture={site.home.picture} onBegin={() => setBegun(true)} />;
  if (info.directory && !(asNew && info.directory.allowNew)) {
    return <FindYourself info={info} directory={info.directory} offerings={offerings} reload={reload} onNewPerson={() => setAsNew(true)} />;
  }
  return <RegisterFlow info={info} offerings={offerings} reload={reload} onFind={info.directory ? () => setAsNew(false) : undefined} />;
}

function RegisterFlow({ info, offerings, reload, onFind }: {
  info: PublicSchoolInfo; offerings: PublicOffering[]; reload: () => void;
  /** Back to finding yourself in the list, where the school has that. */
  onFind?: () => void;
}) {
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
    for (const o of chosen) labels[o.id] = { number: o.number, title: o.title, when: shortSchedule(o.schedule) };
    try {
      const result = await api.submit(detailsToInput(details, info.formFields, chosen.map(o => o.id), acceptWaitlist));
      setSaved({ result, labels, firstName: details.firstName.trim(), on: localISODate() });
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
      {step !== 'done' && <StepIndicator index={index} steps={STEPS} />}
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
          <Nav back={onFind
            ? <button type="button" className="btn-xl-secondary" onClick={onFind}><ArrowLeft className="w-5 h-5" aria-hidden="true" />Back to the search</button>
            : <Link to="/classes" className="btn-xl-secondary"><ArrowLeft className="w-5 h-5" aria-hidden="true" />Back to the list</Link>}
            next={<button type="button" className="btn-xl-primary" onClick={goDetails}>Continue<ChevronRight className="w-5 h-5" aria-hidden="true" /></button>} />
        </StepCard>
      )}

      {step === 'details' && (
        <StepCard headingRef={heading} title="Your details" subtitle="We use these only to manage your registration and to contact you about it.">
          <form noValidate onSubmit={e => { e.preventDefault(); goReview(); }} className="space-y-8">
            <div id="reg-problems">
              <ErrorSummary size="large" problems={orderedProblems(detailErrors, 'reg')} />
            </div>
            <DetailsFields idPrefix="reg" size="large" buildings={info.directory?.buildings ?? null} value={details} onChange={setDetails} errors={detailErrors}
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
                    <span className="block text-gray-700">{shortSchedule(o.schedule)}</span>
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
        <Done saved={saved} info={info} offerings={offerings} secondsLeft={doneTimer.secondsLeft} onStay={doneTimer.stay} onReset={clearAll} headingRef={heading} />
      )}
    </PublicLayout>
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
              <span className="block text-gray-800">{shortSchedule(o.schedule)}</span>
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
