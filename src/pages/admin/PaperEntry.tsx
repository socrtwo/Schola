/**
 * #/admin/paper-entry — fast staff entry of mailed-in forms, phone calls and
 * door registrations. Staff find the person (or enter someone new, with
 * possible duplicates shown for them to decide), type the offering numbers,
 * record any money received, and save. The result is shown only after the
 * store confirms it; on failure everything typed stays.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Search, UserCheck, UserPlus } from 'lucide-react';
import { ValidationError } from '../../core/errors';
import type { ID, PaymentMethod, Person, RegistrationSource } from '../../core/model';
import { centsToDecimal, formatCents, parseMoney } from '../../core/money';
import { personName } from '../../core/people';
import { useAuth, usePermission, useQuery, useSettings, useStore } from '../../core/react';
import {
  isMemberStatus, planRegistration, registrationFormFields, submitRegistration, toPublicOffering, type RegistrationInput,
  type RegistrationPlan, type SubmitResult,
} from '../../core/registration';
import { describeSchedule } from '../../core/schedule';
import { formatPhone, isISODate, localISODate } from '../../core/text';
import { EmptyState, Notice, PageHeader } from '../../ui';
import { homeInside, livesInside } from './people/shared';
import { DetailsFields } from '../shared/registration/DetailsFields';
import { blankStaffDetails, detailsToInput, orderedProblems, validateDetails, type DetailsDraft } from '../shared/registration/details';
import { CheckInput, ErrorSummary, RadioGroup, SelectInput, TextArea, TextInput } from '../shared/registration/fields';
import { OutcomeSummary } from '../shared/registration/OutcomeSummary';
import { priceText, staffErrorMessage } from '../shared/registration/text';
import { directoryRules, heldPlaces, passRows, passTitle, registrationList } from '../../core/directory';
import { newestTermsFirst } from '../../core/termOrder';
import { registrationWindow } from '../../core/deadlines';
import { emailProblem, problemWords } from '../../core/mail/needs';
import { useSending } from './mail/useSending';
import { parseOfferingNumbers, personCandidates, pickableOfferings, searchPeople, type Candidate } from './paper/entryModel';

type EntrySource = Extract<RegistrationSource, 'paper' | 'phone' | 'door' | 'staff'>;
const SOURCES: { value: EntrySource; label: string }[] = [
  { value: 'paper', label: 'Paper form' },
  { value: 'phone', label: 'Phone call' },
  { value: 'door', label: 'At the door' },
  { value: 'staff', label: 'Other' },
];
const METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'check', label: 'Check' },
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card' },
  { value: 'bank', label: 'Bank transfer' },
  { value: 'other', label: 'Other' },
];

const P = 'entry';

export default function PaperEntry() {
  const store = useStore();
  const { user } = useAuth();
  const canRecordPayment = usePermission('payments.record');
  const mayTerms = usePermission('terms.edit');
  const settingsQ = useSettings();
  const sending = useSending();
  const terms = useQuery('terms');
  const offeringsQ = useQuery('offerings');
  const peopleQ = useQuery('people');
  const enrollmentsQ = useQuery('enrollments');
  const settings = settingsQ.data;
  const today = localISODate();

  const [source, setSource] = useState<EntrySource>('paper');
  /** null = the current term; 'all' = every term. */
  const [termChoice, setTermChoice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [chosenId, setChosenId] = useState<ID | null>(null);
  const [details, setDetails] = useState<DetailsDraft>(blankStaffDetails);
  const [memberPrice, setMemberPrice] = useState(false);
  const [newConfirmed, setNewConfirmed] = useState(false);
  const [numbers, setNumbers] = useState('');
  const [acceptWaitlist, setAcceptWaitlist] = useState(true);
  const [method, setMethod] = useState<PaymentMethod | ''>('');
  const [amount, setAmount] = useState('');
  const [checkNumber, setCheckNumber] = useState('');
  const [receivedOn, setReceivedOn] = useState(today);
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLButtonElement>(null);
  /** Where the keyboard goes after the next render (the result, or back to the search box). */
  const focusNext = useRef<'search' | 'result' | 'problems' | 'not-saved' | null>(null);
  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    if (target === 'search') searchRef.current?.focus();
    else if (target === 'result') resultRef.current?.focus();
    else if (target === 'not-saved') document.getElementById(`${P}-not-saved`)?.focus();
    else document.getElementById(`${P}-problems`)?.querySelector('button')?.focus();
  });

  const effectiveTerm = termChoice === 'all' ? null : termChoice ?? settings?.currentTermId ?? null;
  const people = peopleQ.data;
  const chosen = chosenId ? people.find(p => p.id === chosenId) ?? null : null;
  const formFields = useMemo(() => (settings ? registrationFormFields(settings) : []), [settings]);
  const found = useMemo(() => (chosen ? [] : searchPeople(people, search)), [people, search, chosen]);
  const candidates = useMemo<Candidate[]>(() => (chosen ? [] : personCandidates(people, {
    firstName: details.firstName, lastName: details.lastName, email: details.email, phone: details.phone,
  })), [people, chosen, details.firstName, details.lastName, details.email, details.phone]);
  const candidateKey = candidates.map(c => c.person.id).join(',');
  useEffect(() => { setNewConfirmed(false); }, [candidateKey]);

  const directory = directoryRules(settings);
  /** What "001" on the form stands for: everything of its kinds with a place left that this person does not have yet. */
  const passes = useMemo(() => {
    if (!settings || directory.passes.length === 0) return [];
    const inTerm = offeringsQ.data.filter(o => o.status === 'published' && (effectiveTerm === null || o.termId === effectiveTerm));
    const ctx = { settings, terms: terms.data, presenters: [], hosts: [], venues: [], enrollments: enrollmentsQ.data, today };
    const held = chosenId ? heldPlaces(chosenId, enrollmentsQ.data, offeringsQ.data, terms.data) : [];
    const list = registrationList(inTerm.map(o => toPublicOffering(o, ctx)), settings.offeringKinds, held);
    return directory.passes.map(p => {
      const ids = new Set(passRows(p, [...list.events, ...list.classes]).map(r => r.offering.id));
      return { number: p.number, title: passTitle(p, inTerm.filter(o => p.kinds.includes(o.kind)).length), offerings: inTerm.filter(o => ids.has(o.id)) };
    });
  }, [settings, directory.passes, offeringsQ.data, terms.data, enrollmentsQ.data, effectiveTerm, chosenId, today]);
  const parsed = useMemo(() => parseOfferingNumbers(numbers, offeringsQ.data, effectiveTerm, passes), [numbers, offeringsQ.data, effectiveTerm, passes]);
  const pickable = useMemo(() => pickableOfferings(offeringsQ.data, effectiveTerm), [offeringsQ.data, effectiveTerm]);

  const input: RegistrationInput = useMemo(() => {
    const offeringIds = parsed.offerings.map(o => o.id);
    if (chosen) {
      return {
        // Only the record's names: what is on file is not checked again here, and is never changed by a registration.
        firstName: chosen.firstName, lastName: chosen.lastName,
        isMember: memberPrice, offeringIds, acceptWaitlist, person: { kind: 'existing', personId: chosen.id }, notes,
      };
    }
    return { ...detailsToInput(details, formFields, offeringIds, acceptWaitlist), person: { kind: 'new' }, notes };
  }, [parsed.offerings, chosen, memberPrice, acceptWaitlist, notes, details, formFields]);

  /** Why nothing of the chosen term can be registered for today, when that is so for everything in it. */
  const notNow = useMemo(() => {
    const term = effectiveTerm ? terms.data.find(t => t.id === effectiveTerm) : null;
    if (!settings || !term) return null;
    const windows = pickableOfferings(offeringsQ.data, term.id).map(o => registrationWindow(o, term, settings, today));
    if (!windows.length || windows.some(w => w.canRegister)) return null;
    return (windows.find(w => w.status === 'not-yet-open') ?? windows.find(w => w.status === 'closed'))?.message ?? 'Everything in it has already taken place.';
  }, [settings, terms.data, offeringsQ.data, effectiveTerm, today]);

  const plan: RegistrationPlan | null = useMemo(() => {
    if (!settings || parsed.offerings.length === 0) return null;
    try {
      return planRegistration(input, { settings, terms: terms.data, offerings: offeringsQ.data, people, enrollments: enrollmentsQ.data, today });
    } catch {
      return null;
    }
  }, [settings, input, terms.data, offeringsQ.data, people, enrollmentsQ.data, today, parsed.offerings.length]);

  if (settingsQ.loading) return <p role="status" className="text-base">Loading…</p>;
  if (!settings) {
    return (
      <div className="space-y-4">
        <PageHeader title="Enter a registration" />
        <EmptyState title="The school is not set up yet">Finish the setup before entering registrations.</EmptyState>
      </div>
    );
  }

  const choose = (p: Person) => {
    setChosenId(p.id);
    setMemberPrice(isMemberStatus(p.memberStatus));
    setErrors(e => Object.fromEntries(Object.entries(e).filter(([k]) => k !== 'person' && k !== 'firstName' && k !== 'lastName')));
  };

  const amountCents = method ? parseMoney(amount) : 0;

  const check = (): Record<string, string> => {
    const e: Record<string, string> = {};
    if (!chosen) {
      Object.assign(e, validateDetails(details, { registration: settings.registration, formFields }, { staff: true, today }));
      if (candidates.length > 0 && !newConfirmed) {
        e.person = 'This may be someone already on file. Choose them below, or tick “This is a new person”.';
      }
    }
    if (parsed.problems.length) e.offerings = parsed.problems.join(' ');
    else if (parsed.offerings.length === 0) e.offerings = 'Type at least one offering number.';
    if (method) {
      if (amount.trim() === '') e.amount = 'Enter the amount received, or choose “No payment received”.';
      else if (amountCents === null || amountCents < 0) e.amount = `“${amount}” is not an amount of money. Type a number such as 85 or 85.50.`;
      else if (amountCents === 0) e.amount = 'The amount cannot be zero. If no money came with it, choose “No payment received”.';
      if (!isISODate(receivedOn)) e.receivedOn = 'Enter the date the money was received.';
      else if (receivedOn > today) e.receivedOn = 'The date received cannot be in the future.';
    }
    return e;
  };

  const save = async () => {
    if (saving) return;
    setSaveError(null);
    const e = check();
    setErrors(e);
    if (Object.keys(e).length) {
      focusNext.current = 'problems';
      return;
    }
    setSaving(true);
    try {
      const r = await submitRegistration(store, input, {
        source, enteredBy: user, today,
        payment: method && amountCents ? { method, amountCents, checkNumber, receivedOn } : null,
      });
      focusNext.current = 'result';
      setResult(r);
    } catch (err) {
      if (err instanceof ValidationError) setErrors(err.fields);
      // The button is at the end of a long form; the message must not appear out of sight.
      focusNext.current = 'not-saved';
      setSaveError(staffErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const next = () => {
    setResult(null);
    setSearch('');
    setChosenId(null);
    setDetails(blankStaffDetails());
    setMemberPrice(false);
    setNewConfirmed(false);
    setNumbers('');
    setMethod('');
    setAmount('');
    setCheckNumber('');
    setNotes('');
    setErrors({});
    setSaveError(null);
    focusNext.current = 'search';
  };

  const problems = orderedProblems(errors, P, ['person', 'offerings', 'amount', 'receivedOn']).map(p => ({
    ...p,
    id: p.key === 'person' ? `${P}-new-person` : p.key === 'offerings' ? `${P}-numbers` : p.key === 'amount' ? `${P}-amount` : p.key === 'receivedOn' ? `${P}-received` : p.id,
  }));
  const label = (id: ID) => {
    const o = offeringsQ.data.find(x => x.id === id);
    return o ? { number: o.number, title: o.title, when: describeSchedule(o.schedule) } : null;
  };

  if (result) {
    return (
      <div className="space-y-4 max-w-3xl">
        <PageHeader title="Enter a registration" />
        <section className="card space-y-4" aria-labelledby={`${P}-result`}>
          <h2 id={`${P}-result`} className="text-xl font-bold text-gray-900 flex items-center gap-2">
            <CheckCircle2 className="w-6 h-6 text-green-700" aria-hidden="true" />
            Saved: registration {result.confirmationCode}
          </h2>
          <p role="status" className="text-base">
            {personName(result.person)} — {result.personCreated ? 'added as a new person' : 'added to their existing record'}.
            {result.payment && <> Payment of {formatCents(result.payment.amountCents)} ({result.payment.method}{result.payment.checkNumber ? ` #${result.payment.checkNumber}` : ''}) recorded.</>}
          </p>
          <OutcomeSummary audience="staff" headingLevel={3} outcomes={result.outcomes} totalCents={result.totalCents} lateFeeCents={result.lateFeeCents} label={label} />
          <PaymentBalance due={result.totalCents} paid={result.payment?.amountCents ?? 0} />
          {emailProblem(result.person)
            ? <Notice tone="warning" title={`No confirmation by email: ${problemWords(emailProblem(result.person)!)}`}>
                The letter for the mail waits on the Confirmations screen. If they should get the email as well, open their record under{' '}
                <Link to={`/admin/people?person=${result.person.id}`} className="underline font-semibold">People</Link>, enter the address, and tick “By email”.
              </Notice>
            : <p className="text-base">{sending.on && settings?.communications.confirmations !== false
                ? 'The confirmation goes out by email in a few minutes. The letter for the mail waits on the Confirmations screen.'
                : 'The confirmation waits on the Confirmations screen: an email, and a letter for the mail.'}</p>}
          <div className="flex flex-wrap gap-3">
            <button type="button" ref={resultRef} className="btn-primary" onClick={next} aria-describedby={`${P}-result`}>Enter the next form</button>
            <Link to="/admin/confirmations" className="btn-secondary">Letters to mail</Link>
            <Link to={`/admin/registrations?registration=${result.registrationId}`} className="btn-secondary">Open this registration</Link>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-4 max-w-4xl">
      <PageHeader
        title="Enter a registration"
        description="For forms that came by mail, phone calls and registrations at the door. Find the person, type the offering numbers, record any money received, then save."
      />
      <form noValidate onSubmit={e => { e.preventDefault(); void save(); }} className="space-y-4">
        <div id={`${P}-problems`}><ErrorSummary problems={problems} /></div>
        {saveError && (
          <div role="alert" id={`${P}-not-saved`} tabIndex={-1} className="border-2 border-red-600 bg-red-50 rounded-xl px-4 py-3 text-base text-red-950 scroll-mt-20">
            <p className="font-bold">Not saved.</p><p>{saveError}</p>
          </div>
        )}

        <section className="card space-y-4" aria-labelledby={`${P}-how-h`}>
          <h2 id={`${P}-how-h`} className="text-lg font-bold">1. How it came in</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <RadioGroup id={`${P}-source`} legend="Source" value={source} onChange={setSource} options={SOURCES} />
            <SelectInput id={`${P}-term`} label="Term" help="Offering numbers are looked up in this term." value={effectiveTerm ?? ''}
              onChange={e => setTermChoice(e.target.value === '' ? 'all' : e.target.value)}>
              <option value="">All terms</option>
              {newestTermsFirst(terms.data).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </SelectInput>
          </div>
          {notNow && (
            <Notice tone="warning" title="No forms can be saved for this term today">
              {notNow} {mayTerms
                ? <>The dates are under <Link to="/admin/terms" className="underline font-semibold">Terms &amp; numbering</Link>.</>
                : 'Whoever looks after the terms can change the dates.'}
            </Notice>
          )}
        </section>

        <section className="card space-y-4" aria-labelledby={`${P}-who-h`}>
          <h2 id={`${P}-who-h`} className="text-lg font-bold">2. Who</h2>
          {chosen ? (
            <ChosenPerson person={chosen} memberPrice={memberPrice} setMemberPrice={setMemberPrice} onChange={() => { focusNext.current = 'search'; setChosenId(null); }} />
          ) : (
            <>
              <div>
                <label htmlFor={`${P}-search`} className="field-label">Find someone on file</label>
                <p id={`${P}-search-help`} className="field-help">Type part of a name, a student ID, an email address, {livesInside(settings) ? 'a building and unit, ' : ''}or a phone number.</p>
                <div className="relative">
                  <Search className="w-5 h-5 text-gray-600 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  <input id={`${P}-search`} ref={searchRef} type="search" className="input pl-10" autoComplete="off" aria-describedby={`${P}-search-help`}
                    value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }} />
                </div>
                {search.trim() && (
                  <div className="mt-2" aria-live="polite">
                    {found.length === 0
                      ? <p className="text-base text-gray-700">Nobody on file matches “{search.trim()}”. Enter them as a new person below.</p>
                      : <PeopleList people={found} onChoose={choose} />}
                  </div>
                )}
              </div>
              <div className="border-t border-gray-200 pt-4">
                <h3 className="text-base font-bold flex items-center gap-2"><UserPlus className="w-5 h-5" aria-hidden="true" />Or enter a new person</h3>
                <div className="mt-3">
                  <DetailsFields idPrefix={P} staff buildings={livesInside(settings) ? directory.buildings : null} value={details} onChange={setDetails} errors={errors}
                    rules={settings.registration} formFields={formFields} membershipLabel={settings.membership.enabled ? settings.membership.label || 'Membership' : null} />
                </div>
                {candidates.length > 0 && (
                  <div className="mt-4">
                    <Notice tone="warning" title="Is this someone already on file?">
                      <p>Check before saving. Two people are never joined just because their names match.</p>
                      <ul className="mt-2 space-y-2">
                        {candidates.map(c => (
                          <li key={c.person.id} className="flex flex-wrap items-center justify-between gap-2 bg-white/70 rounded-lg px-3 py-2">
                            <span>
                              <strong>{personName(c.person)}</strong>
                              {' '}<span className="text-gray-800">{fileLine(c.person)}</span>
                              <span className="block text-sm">{c.kind === 'same' ? 'Very likely the same person' : 'Possibly the same person'}: {c.why}.</span>
                            </span>
                            <button type="button" className="btn-secondary" onClick={() => choose(c.person)}>
                              <UserCheck className="w-5 h-5" aria-hidden="true" />Use {personName(c.person)}
                            </button>
                          </li>
                        ))}
                      </ul>
                      <div className="mt-3">
                        <CheckInput id={`${P}-new-person`} checked={newConfirmed} onChange={e => setNewConfirmed(e.target.checked)}
                          label="None of these: this is a new person" />
                      </div>
                    </Notice>
                  </div>
                )}
              </div>
            </>
          )}
        </section>

        <section className="card space-y-4" aria-labelledby={`${P}-what-h`}>
          <h2 id={`${P}-what-h`} className="text-lg font-bold">3. Offerings</h2>
          <TextInput id={`${P}-numbers`} label="Offering numbers" autoComplete="off"
            help={`Type the numbers from the form, separated by spaces or commas, for example 101 105 230.${passes.length ? ` ${passes.map(p => `${p.number} adds ${p.title.charAt(0).toLowerCase()}${p.title.slice(1)}`).join('; ')}.` : ''}`}
            value={numbers} onChange={e => setNumbers(e.target.value)} error={errors.offerings}
            onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }} />
          {pickable.length > 0 && (
            <SelectInput id={`${P}-pick`} label="Or add one from the list" optional value=""
              onChange={e => { const o = pickable.find(x => x.id === e.target.value); if (o) setNumbers(n => `${n.trim()} ${o.number}`.trim()); }}>
              <option value="">Choose an offering…</option>
              {pickable.map(o => <option key={o.id} value={o.id}>{o.number} · {o.title}</option>)}
            </SelectInput>
          )}
          {parsed.problems.length > 0 && !errors.offerings && (
            <ul className="text-base text-red-800 font-semibold list-disc pl-6">{parsed.problems.map(p => <li key={p}>{p}</li>)}</ul>
          )}
          <CheckInput id={`${P}-waitlist`} checked={acceptWaitlist} onChange={e => setAcceptWaitlist(e.target.checked)}
            label="If an offering is full, put them on its waitlist" />
          {plan && <PlanPreview plan={plan} label={label} />}
        </section>

        {canRecordPayment && (
          <section className="card space-y-4" aria-labelledby={`${P}-pay-h`}>
            <h2 id={`${P}-pay-h`} className="text-lg font-bold">4. Money received with it</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectInput id={`${P}-method`} label="Payment" value={method} onChange={e => setMethod(e.target.value as PaymentMethod | '')}>
                <option value="">No payment received</option>
                {METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
              </SelectInput>
              {method && (
                <div>
                  <TextInput id={`${P}-amount`} label="Amount received ($)" inputMode="decimal" autoComplete="off" placeholder="0.00"
                    value={amount} onChange={e => setAmount(e.target.value)} error={errors.amount} />
                  {plan && plan.totalCents > 0 && (
                    <button type="button" className="btn-ghost mt-1" onClick={() => setAmount(centsToDecimal(plan.totalCents))}>
                      Use the amount due ({formatCents(plan.totalCents)})
                    </button>
                  )}
                </div>
              )}
              {method === 'check' && (
                <TextInput id={`${P}-check`} label="Check number" optional autoComplete="off" value={checkNumber} onChange={e => setCheckNumber(e.target.value)} />
              )}
              {method && (
                <TextInput id={`${P}-received`} label="Date received" type="date" value={receivedOn} max={today}
                  onChange={e => setReceivedOn(e.target.value)} error={errors.receivedOn} />
              )}
            </div>
            {method && plan && amountCents !== null && amountCents > 0 && <PaymentBalance due={plan.totalCents} paid={amountCents} preview />}
          </section>
        )}

        <section className="card space-y-4" aria-labelledby={`${P}-notes-h`}>
          <h2 id={`${P}-notes-h`} className="text-lg font-bold">{canRecordPayment ? '5.' : '4.'} Notes</h2>
          <TextArea id={`${P}-notes`} label="Notes on this registration" optional value={notes} onChange={e => setNotes(e.target.value)} />
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save registration'}</button>
          {saving && <p role="status" className="text-base">Saving…</p>}
        </div>
      </form>
    </div>
  );
}

/** Student ID, home and contact details in one line, to tell people apart. */
function fileLine(p: Person, place = p.city ?? ''): string {
  return [p.studentNumber, homeInside(p), p.email, ...[p.phone, p.cellPhone].filter(Boolean).map(x => formatPhone(x!)), place].filter(Boolean).join(' · ');
}

function PeopleList({ people, onChoose }: { people: Person[]; onChoose: (p: Person) => void }) {
  return (
    <ul className="divide-y divide-gray-200 border border-gray-300 rounded-lg" aria-label="People on file">
      {people.map(p => (
        <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <span className="text-base">
            <strong>{personName(p)}</strong>{' '}
            <span className="text-gray-700">{fileLine(p)}</span>
          </span>
          <button type="button" className="btn-secondary" onClick={() => onChoose(p)}>
            <UserCheck className="w-5 h-5" aria-hidden="true" />Use {personName(p)}
          </button>
        </li>
      ))}
    </ul>
  );
}

function ChosenPerson({ person, memberPrice, setMemberPrice, onChange }: {
  person: Person; memberPrice: boolean; setMemberPrice: (v: boolean) => void; onChange: () => void;
}) {
  const member = isMemberStatus(person.memberStatus);
  return (
    <div className="border-2 border-blue-700 bg-blue-50 rounded-xl p-4 space-y-2">
      <p className="text-base"><span className="font-bold text-lg">{personName(person)}</span> (on file)</p>
      <p className="text-base text-gray-800">
        {fileLine(person, [person.street, person.city, person.state].filter(Boolean).join(', ')) || 'No contact details on file'}
      </p>
      <p className="text-base">{member ? 'Member: member prices apply.' : 'Not recorded as a member.'}</p>
      {!member && (
        <CheckInput id={`${P}-member-price`} checked={memberPrice} onChange={e => setMemberPrice(e.target.checked)}
          label="Charge member prices this time" help="For example, they renewed their membership with this form." />
      )}
      <button type="button" className="btn-secondary" onClick={onChange}>Choose someone else</button>
    </div>
  );
}

function PlanPreview({ plan, label }: { plan: RegistrationPlan; label: (id: ID) => { number: string; title: string } | null }) {
  return (
    <div className="border border-gray-300 rounded-lg p-3" aria-live="polite">
      <h3 className="text-base font-bold">What will happen</h3>
      <ul className="mt-1 space-y-1 text-base">
        {plan.decisions.map(d => {
          const l = label(d.offeringId);
          const name = l ? `${l.number} · ${l.title}` : 'An offering';
          return (
            <li key={d.offeringId} className="flex flex-wrap justify-between gap-x-4">
              <span>{name}</span>
              <span className={d.result === 'refused' ? 'text-red-800 font-semibold' : d.result === 'waitlisted' ? 'text-amber-900 font-semibold' : 'font-semibold'}>
                {d.result === 'enrolled' ? `Place, ${priceText(d.priceCents)}` : d.result === 'waitlisted' ? `Waitlist number ${d.position}` : d.reason}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-base font-bold">
        Amount due {formatCents(plan.totalCents)}{plan.lateFeeCents > 0 ? ` (includes a late fee of ${formatCents(plan.lateFeeCents)})` : ''}
      </p>
      <p className="text-sm text-gray-700">This is checked again when you save, in case places changed in the meantime.</p>
    </div>
  );
}

function PaymentBalance({ due, paid, preview = false }: { due: number; paid: number; preview?: boolean }) {
  if (paid === 0) return due > 0 ? <p className="text-base font-semibold">No payment received. Balance due {formatCents(due)}.</p> : null;
  const diff = paid - due;
  return (
    <p className="text-base font-semibold">
      {diff === 0 ? 'Paid in full.' : diff < 0 ? `Still owed: ${formatCents(-diff)}.` : `Overpaid by ${formatCents(diff)}. ${preview ? 'Record a refund or donation on the Payments screen after saving.' : 'Record a refund or donation on the Payments screen.'}`}
    </p>
  );
}

