/**
 * #/register for a school with its own list of people (DirectoryRules):
 *   1. search by first and last name, or by building and unit;
 *   2. click the circle beside the right person and confirm;
 *   3. see who was confirmed and what they are registered for already;
 *   4. tick offerings in the registration list (CourseList.tsx);
 *   5. see what is payable, and send;
 *   and the confirmation, built only from what the service returned.
 * Each person registers separately. Contact details arrive partly hidden
 * from the service, so nobody can read somebody else's here.
 */
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CalendarClock, ChevronRight, Info, Search, UserCheck } from 'lucide-react';
import { canTick, findProblems, registrationList } from '../../../core/directory';
import { DomainError, ValidationError } from '../../../core/errors';
import type { CustomValues, ID } from '../../../core/model';
import type { FoundPerson, HeldPlace, PublicDirectory, PublicOffering, PublicSchoolInfo } from '../../../core/publicRegistration';
import { usePublicApi } from '../../../core/react';
import { shortSchedule } from '../../../core/schedule';
import { localISODate } from '../../../core/text';
import { Notice } from '../../../ui';
import { ErrorSummary, SelectInput, TextInput } from '../../shared/registration/fields';
import type { OfferingLabel } from '../../shared/registration/OutcomeSummary';
import { PolicyText } from '../../shared/registration/PolicyText';
import { publicErrorMessage } from '../../shared/registration/text';
import { registrationNote } from '../look';
import { PublicLayout, useBasket } from '../publicShared';
import { CourseList } from './CourseList';
import { InactivityDialog } from './InactivityDialog';
import { Payable } from './Payable';
import { Done, Nav, StepCard, StepIndicator, type Saved } from './pieces';
import { IDLE_COUNTDOWN_MS, IDLE_WARNING_MS, SUCCESS_RETURN_MS, useInactivityCountdown } from './useInactivity';

type Step = 'find' | 'pick' | 'confirmed' | 'list' | 'payable' | 'done';
const STEPS = [
  { id: 'find', label: 'Search' },
  { id: 'pick', label: 'Confirm' },
  { id: 'list', label: 'Choose' },
  { id: 'payable', label: 'Check and send' },
];
const STEP_INDEX: Record<Step, number> = { find: 0, pick: 1, confirmed: 1, list: 2, payable: 3, done: 3 };

const NO_QUERY = { firstName: '', lastName: '', building: '', unit: '' };

interface Props {
  info: PublicSchoolInfo;
  directory: PublicDirectory;
  offerings: PublicOffering[];
  reload: () => void;
  /** Someone who is not on the list fills in the ordinary form. */
  onNewPerson: () => void;
}

/** "Student ID: S0001", "Email: p•••@e•••.org" … for a card. */
function personLines(p: FoundPerson): string[] {
  const phones = [p.phone && `Phone: ${p.phone}`, p.cellPhone && `Cell: ${p.cellPhone}`].filter(Boolean).join(' | ');
  const home = [p.building && `Building: ${p.building}`, p.unit && `Unit: ${p.unit}`].filter(Boolean).join(', ');
  return [p.studentNumber && `Student ID: ${p.studentNumber}`, p.email && `Email: ${p.email}`, phones, home].filter((x): x is string => !!x);
}

function PersonBlock({ person }: { person: FoundPerson }) {
  return (
    <div className="bg-gray-50 border border-gray-300 rounded-xl p-4 text-lg" data-testid="confirmed-person">
      <p className="text-xl font-bold">{person.name}</p>
      {personLines(person).map(l => <p key={l} className="break-words">{l}</p>)}
    </div>
  );
}

/** Who the choices are for, in a line: it stays clear whose registration this is without taking the screen. */
function PersonLine({ person, label, onChange }: { person: FoundPerson; label: string; onChange: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-[var(--site-tint)] border border-[var(--site-line)] rounded-xl px-4 py-2 text-lg" data-testid="confirmed-person">
      <p className="flex items-start gap-2 min-w-0">
        <UserCheck className="w-6 h-6 mt-0.5 shrink-0 text-[var(--site-main)]" aria-hidden="true" />
        <span>
          <span className="text-gray-800">You are registering </span><strong>{person.name}</strong>
          <span className="block text-base text-gray-800">{[person.studentNumber && `Student ID ${person.studentNumber}`, person.building, person.unit && `Unit ${person.unit}`].filter(Boolean).join(' · ')}</span>
        </span>
      </p>
      <button type="button" className="btn-ghost !px-0" onClick={onChange}>Not this {label.toLowerCase()}?</button>
    </div>
  );
}

export function FindYourself({ info, directory, offerings, reload, onNewPerson }: Props) {
  const api = usePublicApi();
  const basket = useBasket();
  const uid = useId();
  const label = directory.personLabel;
  const [step, setStep] = useState<Step>('find');
  const [query, setQuery] = useState(NO_QUERY);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [found, setFound] = useState<FoundPerson[] | null>(null);
  const [pickedId, setPickedId] = useState<ID | null>(null);
  const [digits, setDigits] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const [places, setPlaces] = useState<HeldPlace[]>([]);
  const [isMember, setIsMember] = useState(false);
  const [passes, setPasses] = useState<ID[]>([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [cleared, setCleared] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const person = found?.find(p => p.personId === pickedId) ?? null;

  const terms = [...new Map(offerings.map(o => [o.termId ?? '', o.termName])).entries()];
  const [termChoice, setTermChoice] = useState<string | null>(null);
  const term = termChoice ?? (terms.some(([id]) => id === (info.currentTermId ?? '')) ? info.currentTermId ?? '' : terms[0]?.[0] ?? '');
  const termName = terms.find(([id]) => id === term)?.[1] ?? null;
  const list = registrationList(offerings.filter(o => (o.termId ?? '') === term), info.offeringKinds, places);

  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    heading.current?.focus();
    window.scrollTo?.(0, 0);
  }, [step]);

  const clearPerson = useCallback(() => {
    setQuery(NO_QUERY); setProblems({}); setFound(null); setPickedId(null); setDigits(''); setFailure(null);
    setPlaces([]); setIsMember(false); setPasses([]); setSaved(null); setTermChoice(null);
    setStep('find');
  }, []);
  const clearAll = useCallback(() => { basket.clear(); clearPerson(); }, [basket, clearPerson]);

  const idle = useInactivityCountdown({
    active: step !== 'done' && (step !== 'find' || Object.values(query).some(Boolean)), quietMs: IDLE_WARNING_MS, countdownMs: IDLE_COUNTDOWN_MS,
    onExpire: () => { clearAll(); setCleared(true); },
  });
  const doneTimer = useInactivityCountdown({
    active: step === 'done', quietMs: SUCCESS_RETURN_MS - IDLE_COUNTDOWN_MS, countdownMs: IDLE_COUNTDOWN_MS,
    inputRestartsCountdown: true, onExpire: clearAll,
  });

  /** Rules are shown as the service words them; anything else in plain words. */
  const explain = (err: unknown) => (err instanceof DomainError || err instanceof ValidationError
    ? err.message : 'That did not work because of a problem on our side. Please try again in a few minutes, or contact the office.');

  const search = async (e: FormEvent) => {
    e.preventDefault();
    if (!api || busy) return;
    const p = findProblems(query);
    setProblems(p);
    setFailure(null);
    if (Object.keys(p).length > 0) {
      requestAnimationFrame(() => document.getElementById(`${uid}-problems`)?.querySelector('button')?.focus());
      return;
    }
    setBusy(true);
    try {
      const people = await api.findPeople(query);
      setFound(people);
      setPickedId(null);
      setDigits('');
      setCleared(false);
      setStep('pick');
    } catch (err) {
      if (err instanceof ValidationError) setProblems(err.fields);
      setFailure(explain(err));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!api || busy) return;
    if (!pickedId) { setFailure(`Click on the circle beside the right name first, then press “Confirm ${label.toLowerCase()}”.`); return; }
    if (directory.phoneCheck && digits.replace(/\D/g, '').length !== 4) { setFailure('Enter the last four digits of the phone number.'); return; }
    setBusy(true);
    setFailure(null);
    try {
      const r = await api.personPlaces(pickedId, directory.phoneCheck ? digits : undefined);
      setPlaces(r.places);
      setIsMember(r.isMember);
      // Choices made on the list of classes stay ticked, except what this person has already.
      basket.set(basket.ids.filter(id => !r.places.some(p => p.offeringId === id)));
      setPasses([]);
      setStep('confirmed');
    } catch (err) {
      setFailure(explain(err));
    } finally {
      setBusy(false);
    }
  };

  const everything = registrationList(offerings, info.offeringKinds, places);
  const free = new Set([...everything.events, ...everything.classes].filter(canTick).map(r => r.offering.id));
  const chosen = basket.ids.filter(id => free.has(id)).map(id => offerings.find(o => o.id === id)!);

  const send = async (custom: CustomValues, acceptWaitlist: boolean): Promise<string | null> => {
    if (!api || !person) return null;
    const labels: Record<ID, OfferingLabel> = {};
    for (const o of chosen) labels[o.id] = { number: o.number, title: o.title, when: shortSchedule(o.schedule) };
    try {
      const result = await api.submit({
        firstName: '', lastName: '', personId: person.personId, ...(directory.phoneCheck ? { phoneCheck: digits } : {}),
        offeringIds: chosen.map(o => o.id), acceptWaitlist, custom,
      });
      setSaved({
        result, labels, firstName: '', on: localISODate(),
        who: [person.name, person.studentNumber && `Student ID ${person.studentNumber}`].filter(Boolean).join(', '),
      });
      basket.clear();
      setStep('done');
      return null;
    } catch (err) {
      return publicErrorMessage(err, info.org);
    } finally {
      reload();
    }
  };

  const heldHere = places.filter(p => (p.termId ?? '') === term);
  const note = registrationNote(info, offerings);
  const inTerm = termName ? `in ${termName}` : 'at the moment';

  return (
    <PublicLayout org={info.org} wide={step === 'list'}>
      {idle.secondsLeft !== null && (
        <InactivityDialog secondsLeft={idle.secondsLeft} onStay={idle.stay} onStartOver={() => { clearAll(); idle.stay(); }} />
      )}
      {step !== 'done' && <StepIndicator index={STEP_INDEX[step]} steps={STEPS} />}
      {cleared && step === 'find' && (
        <div className="mb-4">
          <Notice tone="info" action={<button type="button" className="btn-secondary" onClick={() => setCleared(false)}>OK</button>}>
            To keep the last person’s details private, the form was cleared because nobody used it for a few minutes.
          </Notice>
        </div>
      )}

      {step === 'find' && (
        <StepCard headingRef={heading} title={`Search ${label.toLowerCase()} for registration`}
          subtitle="Enter first and last name, or building and unit. Each person registers separately.">
          {note && note.state !== 'open' && (
            <Notice tone="warning" title={note.text}>{note.state === 'soon' ? 'You cannot register before that day, but you can look at everything that is offered.' : 'You can still look at everything that is offered.'}{' '}
              <Link to="/classes" className="text-blue-900 underline font-semibold">See the classes and events</Link>
            </Notice>
          )}
          {note?.state === 'open' && <p className="flex items-start gap-2 font-semibold text-green-900"><CalendarClock className="w-6 h-6 shrink-0" aria-hidden="true" />{note.text}</p>}
          {directory.instructions && (
            <details className="border border-gray-300 rounded-xl px-4 py-2">
              <summary className="cursor-pointer font-semibold min-h-[44px] flex items-center gap-2 text-lg"><Info className="w-6 h-6 text-blue-800" aria-hidden="true" />Instructions</summary>
              <PolicyText body={directory.instructions} page />
            </details>
          )}
          <form noValidate onSubmit={search} className="space-y-6" role="search" aria-label={`Search ${label.toLowerCase()}`}>
            <div id={`${uid}-problems`}>
              <ErrorSummary size="large" problems={Object.entries(problems).map(([k, message]) => ({ key: k, id: `find-${k === 'query' ? 'firstName' : k}`, message }))} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextInput id="find-firstName" label="First name" size="large" autoComplete="off" value={query.firstName}
                onChange={e => setQuery(q => ({ ...q, firstName: e.target.value }))} error={problems.firstName} />
              <TextInput id="find-lastName" label="Last name" size="large" autoComplete="off" value={query.lastName}
                onChange={e => setQuery(q => ({ ...q, lastName: e.target.value }))} error={problems.lastName} />
            </div>
            <p className="flex items-center gap-4 text-lg font-bold text-gray-700"><span className="h-px bg-gray-400 flex-1" aria-hidden="true" />or<span className="h-px bg-gray-400 flex-1" aria-hidden="true" /></p>
            <div className="grid gap-4 sm:grid-cols-2">
              {directory.buildings.length > 0 ? (
                <SelectInput id="find-building" label="Building" size="large" value={query.building}
                  onChange={e => setQuery(q => ({ ...q, building: e.target.value }))} error={problems.building}>
                  <option value="">Choose…</option>
                  {directory.buildings.map(b => <option key={b} value={b}>{b}</option>)}
                </SelectInput>
              ) : (
                <TextInput id="find-building" label="Building" size="large" autoComplete="off" value={query.building}
                  onChange={e => setQuery(q => ({ ...q, building: e.target.value }))} error={problems.building} />
              )}
              <TextInput id="find-unit" label="Unit" size="large" autoComplete="off" value={query.unit}
                onChange={e => setQuery(q => ({ ...q, unit: e.target.value }))} error={problems.unit} />
            </div>
            {failure && Object.keys(problems).length === 0 && <Notice tone="danger" title="The search did not work">{failure}</Notice>}
            <button type="submit" className="btn-xl-primary w-full sm:w-auto" disabled={busy}><Search className="w-5 h-5" aria-hidden="true" />{busy ? 'Searching…' : 'Search'}</button>
          </form>
          {directory.allowNew && (
            <p className="pt-4 border-t border-gray-200 text-lg">
              Not on our list yet? <button type="button" className="text-blue-800 underline font-semibold min-h-[44px]" onClick={onNewPerson}>Register as a new person</button>
            </p>
          )}
        </StepCard>
      )}

      {step === 'pick' && found && (found.length === 0 ? (
        <StepCard headingRef={heading} title="Nobody found">
          <p className="text-lg">The name must be exactly as it is in our list: try the full first name, without a nickname or initial. Or search by building and unit instead.</p>
          <Nav back={<button type="button" className="btn-xl-secondary" onClick={() => setStep('find')}><ArrowLeft className="w-5 h-5" aria-hidden="true" />Back to the search</button>}
            next={directory.allowNew ? <button type="button" className="btn-xl-primary" onClick={onNewPerson}>Register as a new person</button> : null} />
        </StepCard>
      ) : (
        <StepCard headingRef={heading} title={`Confirm ${label.toLowerCase()}`} subtitle={`Click on the circle, then press “Confirm ${label.toLowerCase()}”. Part of the contact details is hidden on purpose.`}>
          <fieldset className="space-y-3">
            <legend className="sr-only">Who is registering?</legend>
            {found.map(p => (
              <label key={p.personId} className={`course-tile flex gap-4 items-start ${pickedId === p.personId ? 'course-tile-selected' : ''}`}>
                <input type="radio" name={`${uid}-person`} className="h-7 w-7 mt-1 shrink-0 accent-blue-700" checked={pickedId === p.personId}
                  onChange={() => { setPickedId(p.personId); setFailure(null); }} />
                <span className="min-w-0 text-lg">
                  <span className="block text-xl font-bold text-gray-900">{p.name}</span>
                  {personLines(p).map(l => <span key={l} className="block text-gray-800 break-words">{l}</span>)}
                </span>
              </label>
            ))}
          </fieldset>
          {directory.phoneCheck && (
            <TextInput id="find-digits" label="Last four digits of the phone number" size="large" className="max-w-sm" inputMode="numeric" autoComplete="off" maxLength={4}
              help="To make sure that it is you: the phone or cell phone the school has for you." value={digits} onChange={e => { setDigits(e.target.value); setFailure(null); }} />
          )}
          {failure && <Notice tone="danger">{failure}</Notice>}
          <Nav back={<button type="button" className="btn-xl-secondary" onClick={() => { setFailure(null); setStep('find'); }}><ArrowLeft className="w-5 h-5" aria-hidden="true" />Back to the search</button>}
            next={<button type="button" className="btn-xl-primary" onClick={confirm} disabled={busy}>{busy ? 'One moment…' : `Confirm ${label.toLowerCase()}`}</button>} />
        </StepCard>
      ))}

      {step === 'confirmed' && person && (
        <StepCard headingRef={heading} title={`${label} confirmed`}>
          <PersonBlock person={person} />
          {heldHere.length > 0 ? (
            <section aria-labelledby={`${uid}-held`}>
              <h2 id={`${uid}-held`} className="text-2xl font-bold">Registered already {inTerm}</h2>
              <ul className="mt-2 divide-y divide-gray-200 border-y border-gray-200 text-lg">
                {heldHere.map(p => (
                  <li key={p.offeringId} className="py-3 flex flex-wrap justify-between gap-x-4">
                    <span><span className="font-semibold">{p.number} · {p.title}</span><span className="block text-gray-700">{shortSchedule(p.schedule)}</span></span>
                    <span className="font-semibold">{p.status === 'enrolled' ? 'Registered' : `Waitlist, number ${p.position ?? '?'}`}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : <p className="text-lg">Not registered for anything {inTerm}.</p>}
          <Nav back={<button type="button" className="btn-xl-secondary" onClick={() => setStep('pick')}><ArrowLeft className="w-5 h-5" aria-hidden="true" />Choose someone else</button>}
            next={<button type="button" className="btn-xl-primary" onClick={() => setStep('list')}>Go on to new registration<ChevronRight className="w-5 h-5" aria-hidden="true" /></button>} />
        </StepCard>
      )}

      {step === 'list' && person && (
        <StepCard headingRef={heading} title="Choose classes and events">
          <PersonLine person={person} label={label} onChange={() => setStep('pick')} />
          {terms.length > 1 && (
            <SelectInput id="find-term" label="Term" size="large" className="max-w-sm" value={term} onChange={e => { setTermChoice(e.target.value); setPasses([]); }}>
              {terms.map(([id, name]) => <option key={id} value={id}>{name ?? 'Without a term'}</option>)}
            </SelectInput>
          )}
          <CourseList list={list} kinds={info.offeringKinds} directory={directory} isMember={isMember} ticked={basket.ids} onTicked={ids => { setFailure(null); basket.set(ids); }} passes={passes} onPasses={setPasses}
            elsewhere={chosen.filter(o => (o.termId ?? '') !== term).length}
            next={(
              <span className="flex flex-col items-end gap-1 max-sm:shrink-0 max-sm:basis-[60%]">
                {failure && <span role="alert" className="text-base font-semibold text-red-800 text-right">{failure}</span>}
                <button type="button" className="btn-xl-primary leading-tight max-sm:w-full max-sm:!px-3" onClick={() => {
                  if (chosen.length === 0) { setFailure('Tick at least one class or event first.'); return; }
                  setFailure(null);
                  setStep('payable');
                }}>Show payable course details<ChevronRight className="max-sm:hidden w-5 h-5 shrink-0" aria-hidden="true" /></button>
              </span>
            )} />
          <p className="print:hidden"><button type="button" className="btn-ghost" onClick={() => { setFailure(null); setStep('confirmed'); }}><ArrowLeft className="w-5 h-5" aria-hidden="true" />Back</button></p>
        </StepCard>
      )}

      {step === 'payable' && person && (
        <StepCard headingRef={heading} title="Payable course details" subtitle="Please check everything below. Nothing is sent until you press the last button.">
          <PersonLine person={person} label={label} onChange={() => setStep('pick')} />
          <Payable info={info} chosen={chosen} isMember={isMember} onSend={send} onBack={() => setStep('list')} />
        </StepCard>
      )}

      {step === 'done' && saved && (
        <Done saved={saved} info={info} offerings={offerings} secondsLeft={doneTimer.secondsLeft} onStay={doneTimer.stay} onReset={clearAll} headingRef={heading} />
      )}
    </PublicLayout>
  );
}
