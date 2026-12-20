import type { ReactNode } from 'react';
import { Pencil } from 'lucide-react';
import { formatCents } from '../../domain/money';
import { formatDate, formatPhone, fullName } from '../../domain/text';
import type { Cents, Course, Db } from '../../domain/types';
import type { StudentMatches } from '../../store/students';
import { Notice } from '../../ui';
import { feeLabel } from './CoursesStep';
import { IdentityPanel, type IdentityValue } from './IdentityPanel';
import { StepCard, StepNav } from './layout';
import { classCount, courseWhen, type EditableStep, type FormData, type SetField } from './model';
import { PaymentPanel } from './PaymentPanel';
import type { FormErrors } from './validation';

/** Why the registration was not saved, in words for the person at the screen. */
export interface SubmitProblem {
  title: string;
  message: ReactNode;
  /** A way forward, e.g. "Choose another class". */
  action?: { label: string; run: () => void };
}

interface Props {
  db: Db;
  data: FormData;
  set: SetField;
  errors: FormErrors;
  problems: number;
  isPaper: boolean;
  today: string;
  /** Classes ticked on the previous step. */
  selected: Course[];
  seats: ReadonlyMap<string, number>;
  /** Staff only: ticked classes the chosen existing person is already enrolled in (skipped, not charged). */
  alreadyIds: ReadonlySet<string>;
  /** Fees for the classes that will actually be added. */
  feesCents: Cents;
  classesCharged: number;
  /** Staff only: directory records that share the name on the form. Null on the public screen. */
  matches: StudentMatches | null;
  identityValue: IdentityValue;
  /** `identityValue` was preselected by the screen (one record also shares an email, phone or date of birth). */
  identitySuggested: boolean;
  onIdentityChange: (value: IdentityValue) => void;
  /** Set when the last attempt to save was refused or failed. */
  problem: SubmitProblem | null;
  notice: string | null;
  onSubmit: () => void;
  onBack: () => void;
  onEdit: (step: EditableStep) => void;
}

function ReviewSection({ title, editWhat, onEdit, children }: {
  title: string; editWhat: string; onEdit: () => void; children: ReactNode;
}) {
  return (
    <section className="bg-gray-50 border border-gray-300 rounded-xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 className="text-xl font-bold text-gray-900">{title}</h2>
        <button type="button" onClick={onEdit} className="btn-ghost text-base min-h-[44px] print:hidden">
          <Pencil className="w-5 h-5" aria-hidden="true" />
          Change{' '}<span className="sr-only">{editWhat}</span>
        </button>
      </div>
      {children}
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-4 py-1.5 text-lg">
      <dt className="text-gray-700">{label}</dt>
      <dd className={`text-right break-words min-w-0 ${value ? 'font-semibold text-gray-900' : 'text-gray-700'}`}>
        {value || 'Not given'}
      </dd>
    </div>
  );
}

/** Step 4: check everything, then save. Staff also say who the person is and record the money. */
export function ReviewStep({
  db, data, set, errors, problems, isPaper, today, selected, seats, alreadyIds, feesCents, classesCharged,
  matches, identityValue, identitySuggested, onIdentityChange, problem, notice, onSubmit, onBack, onEdit,
}: Props) {
  const name = fullName(data);
  const hasAddress = !!(data.street.trim() || data.city.trim() || data.zip.trim());
  const cityLine = [data.city.trim(), [data.state, data.zip.trim()].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const address = hasAddress ? [data.street.trim(), cityLine].filter(Boolean).join(', ') : '';

  return (
    <StepCard
      title={isPaper ? 'Review and record payment' : 'Please review'}
      subtitle={isPaper
        ? 'Check the details against the paper form, record the payment, then save.'
        : 'Check everything below. Nothing is saved until you press “Submit registration”.'}
      problems={problems}
    >
      {problem && (
        <div id="reg-problem" tabIndex={-1}>
          <Notice
            tone="danger"
            title={problem.title}
            action={problem.action && (
              <button type="button" className="btn-secondary" onClick={problem.action.run}>{problem.action.label}</button>
            )}
          >
            {problem.message}
          </Notice>
        </div>
      )}

      {notice && <div role="status"><Notice tone="warning">{notice}</Notice></div>}

      <ReviewSection title={isPaper ? 'Person' : 'About you'} editWhat="name and date of birth" onEdit={() => onEdit('personal')}>
        <dl>
          <Row label="Name" value={name} />
          <Row label="Date of birth" value={data.dob ? formatDate(data.dob) : ''} />
        </dl>
      </ReviewSection>

      <ReviewSection title="Contact" editWhat="contact details" onEdit={() => onEdit('contact')}>
        <dl>
          <Row label="Email" value={data.email.trim()} />
          <Row label="Phone" value={data.phone.trim() ? formatPhone(data.phone) : ''} />
          <Row label="Mailing address" value={address} />
        </dl>
      </ReviewSection>

      {isPaper && matches && matches.sameName.length > 0 && (
        <IdentityPanel
          db={db}
          name={name}
          matches={matches}
          value={identityValue}
          suggested={identitySuggested}
          onChange={onIdentityChange}
          error={errors.identity}
        />
      )}

      <ReviewSection title={`Classes (${selected.length})`} editWhat="classes" onEdit={() => onEdit('courses')}>
        {selected.length === 0 ? (
          <p className="text-lg text-gray-800">No classes chosen yet.</p>
        ) : (
          <ul className="divide-y divide-gray-300">
            {selected.map(c => {
              const already = alreadyIds.has(c.id);
              const full = !already && (seats.get(c.id) ?? 0) <= 0;
              const when = courseWhen(c);
              return (
                <li key={c.id} className="py-2.5 flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <div className="min-w-0">
                    <p className="text-lg font-semibold text-gray-900 break-words">{c.title}</p>
                    {when && <p className="text-base text-gray-700">{when}</p>}
                    {already && (
                      <p className="text-base font-semibold text-blue-900">
                        Already enrolled — this class will not be added or charged again.
                      </p>
                    )}
                    {full && (
                      <p className="text-base text-red-900">
                        <strong className="inline-block rounded-md bg-red-100 border border-red-400 px-2 py-0.5">Full</strong>
                        {' '}
                        {isPaper
                          ? 'No seats left. You will be asked to confirm before seating over capacity.'
                          : 'No seats left. Please go back and choose another class.'}
                      </p>
                    )}
                  </div>
                  <p className={`text-lg font-semibold tabular-nums ${already ? 'text-gray-700' : 'text-gray-900'}`}>
                    {already ? 'No charge' : feeLabel(c.feeCents)}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-3 pt-3 border-t-2 border-gray-400 flex flex-wrap items-center justify-between gap-x-4 text-xl">
          <span className="font-semibold text-gray-900">
            {isPaper ? `Fees for ${classCount(classesCharged)}` : 'Total fees'}
          </span>
          <span className="font-bold text-gray-900 tabular-nums">{formatCents(feesCents)}</span>
        </p>
      </ReviewSection>

      {isPaper ? (
        <PaymentPanel
          data={data}
          set={set}
          errors={errors}
          feesCents={feesCents}
          classesCharged={classesCharged}
          today={today}
        />
      ) : (
        <Notice tone="info" title="You do not pay now">
          {feesCents === 0
            ? 'There is no fee for the classes you chose.'
            : <>The fees for your classes come to <strong>{formatCents(feesCents)}</strong>. After you submit, a member of our staff will contact you to arrange payment by check, cash or card.</>}
        </Notice>
      )}

      <StepNav
        onBack={onBack}
        onNext={onSubmit}
        nextLabel={isPaper ? 'Save registration' : 'Submit registration'}
      />
    </StepCard>
  );
}
