import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { DomainError, StorageError } from '../domain/errors';
import { sumCents } from '../domain/money';
import { formatPhone, fullName, localISODate, normalizeName } from '../domain/text';
import { activeCourses, enrolledCount, isEnrolled, seatsLeft } from '../store/enrollments';
import { tryMutate, useDb } from '../store/hooks';
import { submitRegistration, type RegistrationInput } from '../store/registrations';
import { findStudentMatches } from '../store/students';
import { ConfirmDialog } from '../ui';
import { ContactStep } from './registration/ContactStep';
import { CoursesStep } from './registration/CoursesStep';
import { NEW_PERSON, type IdentityValue } from './registration/IdentityPanel';
import { InactivityDialog } from './registration/InactivityDialog';
import { PublicFooter, PublicHeader, StaffModeBanner, StepIndicator } from './registration/layout';
import { blankForm, type EditableStep, type FormData, type SetField, type Step } from './registration/model';
import { PersonalStep } from './registration/PersonalStep';
import { buildReceipt, type Receipt } from './registration/receipt';
import { ReviewStep, type SubmitProblem } from './registration/ReviewStep';
import { SuccessStep } from './registration/SuccessStep';
import {
  IDLE_COUNTDOWN_MS, IDLE_WARNING_MS, SUCCESS_RETURN_MS, useInactivityCountdown,
} from './registration/useInactivity';
import {
  errorCount, firstInvalidSelector, hasErrors, readAmount, validateContact, validateCourses,
  validatePayment, validatePersonal, type FieldKey, type FormErrors,
} from './registration/validation';
import { WelcomeStep } from './registration/WelcomeStep';

/** Staff decisions that let a refused save go through on the next attempt. */
interface Overrides {
  allowOverCapacity?: boolean;
  allowDuplicatePayment?: boolean;
}

/** A question the registrar must answer before a refused paper registration is saved after all. */
interface PendingConfirm {
  kind: 'over-capacity' | 'duplicate-payment';
  /** The store's explanation of the refusal. */
  message: string;
  courseIds: string[];
  /** What was already confirmed earlier in the same attempt. */
  overrides: Overrides;
}

/** Problems to forget when a value changes. */
const ERRORS_OF: Partial<Record<keyof FormData, FieldKey[]>> = {
  firstName: ['firstName'],
  lastName: ['lastName'],
  dob: ['dob'],
  email: ['email', 'reach'],
  phone: ['phone', 'reach'],
  zip: ['zip'],
  courseIds: ['courses'],
  paymentMethod: ['paymentMethod', 'amount', 'paymentDate'],
  amountText: ['amount'],
  paymentDate: ['paymentDate'],
};

const STEP_ORDER: Step[] = ['welcome', 'personal', 'contact', 'courses', 'review', 'success'];
const HEADING = '#reg-step-heading';

const quoted = (titles: string[]): string => titles.map(t => `“${t}”`).join(' and ');

/**
 * Public registration wizard (route `/register`). With `?mode=paper` it is
 * the staff screen for typing in a paper form together with its payment.
 */
export default function Registration() {
  const [searchParams] = useSearchParams();
  const isPaper = searchParams.get('mode') === 'paper';
  // Switching between the public and the staff screen starts a clean form.
  // (A database that is not ready is handled by the application shell before this screen is shown.)
  return <Wizard key={isPaper ? 'paper' : 'self-service'} isPaper={isPaper} />;
}

function Wizard({ isPaper }: { isPaper: boolean }) {
  const db = useDb();
  const settings = db.settings;
  const today = localISODate();

  const [step, setStep] = useState<Step>('welcome');
  const [data, setData] = useState<FormData>(() => blankForm(settings.defaultState, today));
  const [errors, setErrors] = useState<FormErrors>({});
  /** How many problems the last check found (for the short summary at the top of a step). */
  const [problems, setProblems] = useState(0);
  /** Staff's answer to "who is this?", remembered together with the name it was given for. */
  const [identity, setIdentity] = useState<{ nameKey: string; value: IdentityValue } | null>(null);
  const [problem, setProblem] = useState<SubmitProblem | null>(null);
  const [confirm, setConfirm] = useState<PendingConfirm | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  /** The person came back from the review step to change something; send them straight back afterwards. */
  const [resumeReview, setResumeReview] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [clearedForPrivacy, setClearedForPrivacy] = useState(false);
  /** Where the keyboard should go after the next render (a step heading or the first field with a problem). */
  const [focus, setFocus] = useState<{ selector: string } | null>(null);

  useEffect(() => {
    if (!focus) return;
    const el = document.querySelector<HTMLElement>(focus.selector);
    if (!el) return;
    if (focus.selector === HEADING) {
      // A new step: start at its top.
      el.focus({ preventScroll: true });
      document.getElementById('reg-page')?.scrollIntoView?.();
    } else {
      el.focus();
    }
  }, [focus]);

  /* ---------- What is on offer right now (re-read whenever the database changes) ---------- */

  const courses = useMemo(() => activeCourses(db), [db]);
  const seats = useMemo(() => new Map(courses.map(c => [c.id, seatsLeft(db, c)])), [db, courses]);
  const fullIds = useMemo(
    () => new Set(courses.filter(c => (seats.get(c.id) ?? 0) <= 0).map(c => c.id)),
    [courses, seats],
  );
  const selected = useMemo(() => courses.filter(c => data.courseIds.includes(c.id)), [courses, data.courseIds]);

  // A class that was archived or deleted while the form was open cannot be registered for.
  useEffect(() => {
    const open = new Set(courses.map(c => c.id));
    if (data.courseIds.every(id => open.has(id))) return;
    setData(d => ({ ...d, courseIds: d.courseIds.filter(id => open.has(id)) }));
    setNotice('A class that was chosen is no longer open for registration, so it has been taken off the list.');
  }, [courses, data.courseIds]);

  /* ---------- Staff only: is this person already in the directory? ---------- */

  const typedName = fullName(data);
  const nameKey = normalizeName(typedName);
  // Never looked up on the public screen: other people's details must not be reachable from it.
  const matches = useMemo(
    () => (isPaper
      ? findStudentMatches(db, {
        firstName: data.firstName, lastName: data.lastName,
        email: data.email, phone: data.phone, dob: data.dob || undefined,
      })
      : null),
    [isPaper, db, data.firstName, data.lastName, data.email, data.phone, data.dob],
  );
  const identityNeeded = !!matches && matches.sameName.length > 0;
  let identityValue: IdentityValue = '';
  /** The answer shown is the screen's suggestion, not (yet) the registrar's own choice. */
  let identitySuggested = false;
  if (matches && identityNeeded) {
    const stillValid = identity && identity.nameKey === nameKey
      && (identity.value === NEW_PERSON || matches.sameName.some(s => s.id === identity.value));
    if (stillValid && identity) {
      identityValue = identity.value;
    } else if (matches.strong.length === 1) {
      // Preselect only when exactly one record also shares an email, phone or date of birth.
      identityValue = matches.strong[0].student.id;
      identitySuggested = true;
    }
  }
  const chosenStudentId = identityValue && identityValue !== NEW_PERSON ? identityValue : null;

  // Classes the chosen person already has are skipped by the store and not charged again.
  const alreadyIds = useMemo(
    () => new Set(chosenStudentId ? selected.filter(c => isEnrolled(db, chosenStudentId, c.id)).map(c => c.id) : []),
    [db, chosenStudentId, selected],
  );
  const charged = selected.filter(c => !alreadyIds.has(c.id));
  const feesCents = sumCents(charged.map(c => c.feeCents));

  /* ---------- Moving around ---------- */

  const goTo = (next: Step, focusSelector: string = HEADING) => {
    setStep(next);
    if (next === 'review') setResumeReview(false);
    setFocus({ selector: focusSelector });
  };

  const showErrors = (found: FormErrors) => {
    setErrors(found);
    setProblems(errorCount(found));
    const selector = firstInvalidSelector(found);
    if (selector) setFocus({ selector });
  };

  const clearErrors = () => {
    setErrors({});
    setProblems(0);
  };

  const set: SetField = useCallback((key, value) => {
    setData(d => ({ ...d, [key]: value }));
    const keys = ERRORS_OF[key];
    if (keys) setErrors(e => { const next = { ...e }; for (const k of keys) delete next[k]; return next; });
    setProblem(null);
  }, []);

  const toggleCourse = (courseId: string) => {
    setData(d => ({
      ...d,
      courseIds: d.courseIds.includes(courseId) ? d.courseIds.filter(id => id !== courseId) : [...d.courseIds, courseId],
    }));
    setErrors(e => ({ ...e, courses: undefined }));
    setProblem(null);
  };

  const chooseIdentity = (value: IdentityValue) => {
    setIdentity({ nameKey, value });
    setErrors(e => ({ ...e, identity: undefined }));
    setProblem(null);
  };

  /** A half-typed date reads as empty; it must not pass as "no date of birth given". */
  const dobIncomplete = (): boolean =>
    step === 'personal' && !!document.querySelector<HTMLInputElement>('#reg-dob')?.validity?.badInput;

  const check = (which: EditableStep): FormErrors => {
    if (which === 'personal') return validatePersonal(data, isPaper, today, dobIncomplete());
    if (which === 'contact') return validateContact(data, isPaper);
    return validateCourses(selected, fullIds, isPaper);
  };

  const start = () => {
    setClearedForPrivacy(false);
    clearErrors();
    goTo('personal');
  };

  const next = (from: EditableStep) => {
    const found = check(from);
    if (hasErrors(found)) { showErrors(found); return; }
    clearErrors();
    if (from === 'courses') setNotice(null);
    goTo(resumeReview ? 'review' : STEP_ORDER[STEP_ORDER.indexOf(from) + 1]);
  };

  const back = () => {
    const i = STEP_ORDER.indexOf(step);
    clearErrors();
    setResumeReview(false);
    if (i > 0) goTo(STEP_ORDER[i - 1]);
  };

  const edit = (target: EditableStep) => {
    clearErrors();
    setResumeReview(true);
    goTo(target);
  };

  /** Throw away everything on the form and begin again at `startAt`. */
  const resetAll = (cleared: boolean, startAt: Step = 'welcome') => {
    setData(blankForm(settings.defaultState, localISODate()));
    clearErrors();
    setIdentity(null);
    setProblem(null);
    setConfirm(null);
    setReceipt(null);
    setResumeReview(false);
    setNotice(null);
    setClearedForPrivacy(cleared);
    goTo(startAt);
  };

  /* ---------- Saving ---------- */

  const fail = (found: SubmitProblem, opensDialog = false) => {
    setProblem(found);
    // A dialog takes the keyboard itself; otherwise go to the message.
    if (!opensDialog) setFocus({ selector: '#reg-problem' });
  };

  /** The full classes were refused: take them off the list and let the person pick again. */
  const chooseAnother = (refusedIds: string[]) => {
    const titles = courses.filter(c => refusedIds.includes(c.id)).map(c => c.title);
    setData(d => ({ ...d, courseIds: d.courseIds.filter(id => !refusedIds.includes(id)) }));
    setNotice(titles.length > 0
      ? `${quoted(titles)} ${titles.length === 1 ? 'is full and has' : 'are full and have'} been taken off your list. Please choose another class, or continue with the classes still ticked.`
      : null);
    setProblem(null);
    clearErrors();
    goTo('courses');
  };

  const submit = (overrides: Overrides = {}) => {
    // Check every step again: the form may have been open for a while.
    for (const which of ['personal', 'contact', 'courses'] as const) {
      const found = check(which);
      if (hasErrors(found)) {
        setErrors(found);
        setProblems(errorCount(found));
        setResumeReview(true);
        goTo(which, firstInvalidSelector(found) ?? HEADING);
        return;
      }
    }
    const found: FormErrors = {};
    if (isPaper) {
      if (identityNeeded && !identityValue) {
        found.identity = 'Choose one of the people listed, or “A different person”, before saving.';
      }
      Object.assign(found, validatePayment(data, today));
    }
    if (hasErrors(found)) { showErrors(found); return; }
    clearErrors();

    const amountCents = isPaper ? readAmount(data).amountCents : 0;
    if (amountCents === null) return; // unreachable: validatePayment reports it above
    const method = isPaper && data.paymentMethod !== '' ? data.paymentMethod : 'none';
    const hasAddress = !!(data.street.trim() || data.city.trim() || data.zip.trim());

    const input: RegistrationInput = {
      mode: isPaper ? 'paper' : 'online',
      person: {
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email.trim() || undefined,
        // Stored the same way whether or not the box was left before pressing Enter.
        phone: data.phone.trim() ? formatPhone(data.phone) : undefined,
        dob: data.dob || undefined,
        street: data.street.trim() || undefined,
        city: data.city.trim() || undefined,
        // The state box starts at the organisation's default; it only means something with an address.
        state: hasAddress ? data.state || undefined : undefined,
        zip: data.zip.trim() || undefined,
      },
      courseIds: selected.map(c => c.id),
      // The public screen never says who someone is: the store applies its own safe rule.
      studentChoice: isPaper && identityNeeded
        ? (identityValue === NEW_PERSON ? { kind: 'new' } : { kind: 'existing', studentId: identityValue })
        : undefined,
      paymentMethod: method,
      amountEnclosedCents: amountCents,
      checkNumber: method === 'check' ? data.checkNumber.trim() || undefined : undefined,
      overpayment: isPaper && amountCents > feesCents ? data.overpayment : undefined,
      paymentDate: isPaper && amountCents > 0 ? data.paymentDate : undefined,
      allowOverCapacity: isPaper && overrides.allowOverCapacity ? true : undefined,
      allowDuplicatePayment: isPaper && overrides.allowDuplicatePayment ? true : undefined,
    };

    const out = tryMutate(draft => submitRegistration(draft, input));
    if (out.ok) {
      // Only now, with the registration stored, may the success screen appear.
      setReceipt(buildReceipt(out.value, courses, data.firstName));
      setData(blankForm(settings.defaultState, localISODate()));
      setIdentity(null);
      setProblem(null);
      setConfirm(null);
      setNotice(null);
      goTo('success');
      return;
    }

    const cause = out.cause;
    const code = cause instanceof DomainError ? cause.code : null;
    const phone = settings.helpPhone.trim();
    const saveButton = isPaper ? '“Save registration”' : '“Submit registration”';

    if (code === 'course-full') {
      const details = (cause as DomainError).details as { courseIds?: unknown } | undefined;
      const refusedIds = Array.isArray(details?.courseIds) ? details.courseIds.filter((x): x is string => typeof x === 'string') : [];
      if (isPaper) {
        setConfirm({ kind: 'over-capacity', message: out.error, courseIds: refusedIds, overrides });
        fail({
          title: 'Not saved: a class is full',
          message: `${out.error} Nothing was saved. Press ${saveButton} again to seat this person over capacity, or change the classes.`,
        }, true);
      } else {
        fail({
          title: 'Sorry, a class you chose is now full',
          message: `${out.error} Your registration has not been saved. Please choose another class.`,
          action: { label: 'Choose another class', run: () => chooseAnother(refusedIds) },
        });
      }
      return;
    }

    if (code === 'duplicate-registration') {
      fail(isPaper
        ? {
          title: 'Not saved: already registered',
          message: `${out.error} Nothing was saved. If this form is from a different person who has the same name, choose “A different person — create a new record” above. Otherwise change the classes.`,
        }
        : {
          title: 'You are already registered',
          message: `${out.error} Nothing new was saved, and you do not need to register again. If you would like to add a different class, go back and choose it.${phone ? ` Questions? Call ${phone}.` : ''}`,
          action: { label: 'Choose different classes', run: () => { setProblem(null); clearErrors(); goTo('courses'); } },
        });
      return;
    }

    if (code === 'duplicate-payment' && isPaper) {
      setConfirm({ kind: 'duplicate-payment', message: out.error, courseIds: [], overrides });
      fail({ title: 'Not saved: this check may already be recorded', message: out.error }, true);
      return;
    }

    if (cause instanceof StorageError) {
      fail({
        title: 'This registration was NOT saved',
        message: isPaper
          ? `${out.error} Keep the paper form and its payment together until this registration has been saved. What you typed is still on this page: once the device can store data again, press ${saveButton}.`
          : `This device could not store your registration, so nothing was recorded. Your answers are still on this page. Please ask a member of staff for help${phone ? ` or call ${phone}` : ''}, then press ${saveButton} to try again.`,
      });
      return;
    }

    fail({ title: 'This registration was not saved', message: `${out.error} Nothing was saved.` });
  };

  /* ---------- Kiosk privacy (public screen only) ---------- */

  const onFormStep = step === 'personal' || step === 'contact' || step === 'courses' || step === 'review';
  const hasTyped = !!(data.firstName || data.lastName || data.dob || data.email || data.phone
    || data.street || data.city || data.zip || data.courseIds.length);
  const idle = useInactivityCountdown({
    // Also on the welcome step when someone stepped back to it with answers still in the form.
    active: !isPaper && (onFormStep || (step === 'welcome' && hasTyped)),
    quietMs: IDLE_WARNING_MS,
    countdownMs: IDLE_COUNTDOWN_MS,
    onExpire: () => resetAll(true),
  });
  const leaveSuccess = useInactivityCountdown({
    active: !isPaper && step === 'success',
    quietMs: 0,
    countdownMs: SUCCESS_RETURN_MS,
    inputRestartsCountdown: true,
    onExpire: () => resetAll(false),
  });

  /* ---------- Screen ---------- */

  const nextLabel = resumeReview ? 'Return to review' : 'Continue';
  const refused = confirm ? courses.filter(c => confirm.courseIds.includes(c.id)) : [];

  return (
    <div id="reg-page" className="min-h-full bg-schola-cream flex flex-col print:bg-white print:block">
      <PublicHeader settings={settings} />
      {isPaper && <StaffModeBanner />}

      <main className="flex-1 w-full px-4 sm:px-6 py-8 sm:py-10 print:p-0">
        <div className="max-w-3xl mx-auto print:max-w-none">
          {step !== 'welcome' && <StepIndicator current={step} />}

          {step === 'welcome' && (
            <WelcomeStep
              isPaper={isPaper}
              settings={settings}
              classesOpen={courses.length}
              clearedForPrivacy={clearedForPrivacy}
              onStart={start}
            />
          )}
          {step === 'personal' && (
            <PersonalStep
              data={data} set={set} errors={errors} problems={problems} isPaper={isPaper} today={today}
              nextLabel={nextLabel} onNext={() => next('personal')} onBack={back}
            />
          )}
          {step === 'contact' && (
            <ContactStep
              data={data} set={set} errors={errors} problems={problems} isPaper={isPaper}
              nextLabel={nextLabel} onNext={() => next('contact')} onBack={back}
            />
          )}
          {step === 'courses' && (
            <CoursesStep
              courses={courses} seats={seats} selectedIds={data.courseIds} onToggle={toggleCourse}
              totalCents={sumCents(selected.map(c => c.feeCents))}
              errors={errors} problems={problems} isPaper={isPaper} notice={notice}
              nextLabel={nextLabel} onNext={() => next('courses')} onBack={back}
            />
          )}
          {step === 'review' && (
            <ReviewStep
              db={db} data={data} set={set} errors={errors} problems={problems} isPaper={isPaper} today={today}
              selected={selected} seats={seats} alreadyIds={alreadyIds}
              feesCents={feesCents} classesCharged={charged.length}
              matches={matches} identityValue={identityValue} identitySuggested={identitySuggested}
              onIdentityChange={chooseIdentity}
              problem={problem} notice={notice}
              onSubmit={() => submit()} onBack={back} onEdit={edit}
            />
          )}
          {step === 'success' && receipt && (
            <SuccessStep
              receipt={receipt}
              settings={settings}
              secondsLeft={leaveSuccess.secondsLeft}
              onStay={leaveSuccess.stay}
              // A registrar with a stack of forms goes straight to the next name.
              onReset={() => resetAll(false, isPaper ? 'personal' : 'welcome')}
            />
          )}
        </div>
      </main>

      <PublicFooter settings={settings} />

      {idle.secondsLeft !== null && (
        <InactivityDialog secondsLeft={idle.secondsLeft} onStay={idle.stay} onStartOver={() => resetAll(false)} />
      )}

      {confirm?.kind === 'over-capacity' && (
        <ConfirmDialog
          title={refused.length > 1 ? 'These classes are full' : 'This class is full'}
          confirmLabel="Seat anyway (over capacity)"
          cancelLabel="Don’t save yet"
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            const confirmed = { ...confirm.overrides, allowOverCapacity: true };
            setConfirm(null);
            submit(confirmed);
          }}
        >
          <p>{confirm.message}</p>
          {refused.length > 0 && (
            <ul className="list-disc pl-6">
              {refused.map(c => (
                <li key={c.id}>
                  <strong>{c.title}</strong>: {enrolledCount(db, c.id)} enrolled, capacity {c.capacity}
                </li>
              ))}
            </ul>
          )}
          <p>
            Nothing has been saved yet. Seat <strong>{typedName}</strong> anyway? The class will then hold more people
            than its capacity.
          </p>
        </ConfirmDialog>
      )}

      {confirm?.kind === 'duplicate-payment' && (
        <ConfirmDialog
          title="This check looks like one already recorded"
          confirmLabel="Record it anyway"
          cancelLabel="Don’t save yet"
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            const confirmed = { ...confirm.overrides, allowDuplicatePayment: true };
            setConfirm(null);
            submit(confirmed);
          }}
        >
          <p>{confirm.message}</p>
          <p>
            Record it anyway? Do this only if it really is a second payment, and not the same check entered twice.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
