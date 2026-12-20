import { AlertCircle, Clock, MapPin, Tag, User, Users } from 'lucide-react';
import { formatPrice } from '../../domain/money';
import type { Cents, Course } from '../../domain/types';
import { Notice } from '../../ui';
import { FieldError, StepCard, StepNav } from './layout';
import { classCount, courseWhen } from './model';
import type { FormErrors } from './validation';

interface Props {
  courses: Course[];
  /** Seats left in each class right now, by class id. */
  seats: ReadonlyMap<string, number>;
  selectedIds: string[];
  onToggle: (courseId: string) => void;
  totalCents: Cents;
  errors: FormErrors;
  problems: number;
  isPaper: boolean;
  /** Something the person should know about their choices (a class was removed, a class filled up). */
  notice: string | null;
  nextLabel: string;
  onNext: () => void;
  onBack: () => void;
}

export const feeLabel = (feeCents: Cents): string => (feeCents === 0 ? 'Free' : formatPrice(feeCents));

/** Step 3: tick the classes. Seat counts are live, so a class that fills up is marked "Full" straight away. */
export function CoursesStep({
  courses, seats, selectedIds, onToggle, totalCents, errors, problems, isPaper, notice, nextLabel, onNext, onBack,
}: Props) {
  const chosen = selectedIds.length;

  return (
    <StepCard
      title={isPaper ? 'Classes marked on the form' : 'Choose your classes'}
      subtitle={isPaper
        ? 'Tick every class the person marked.'
        : 'Tick as many as you like. You can change your mind before you submit.'}
      problems={problems}
    >
      {/* Running total. It stays in view while the list scrolls. */}
      <div
        className="sticky top-0 z-[1] -mx-5 sm:-mx-10 px-5 sm:px-10 py-3 bg-blue-50 border-y border-blue-200
                   flex flex-wrap items-center justify-between gap-x-4 gap-y-1"
        role="status"
        aria-live="polite"
      >
        <p className="text-lg font-semibold text-blue-950">
          {chosen === 0 ? 'No classes chosen yet' : `${classCount(chosen)} chosen`}
        </p>
        <p className="text-xl font-bold text-blue-950">Total {formatPrice(totalCents)}</p>
      </div>

      {notice && <div role="status"><Notice tone="warning">{notice}</Notice></div>}

      <FieldError id="reg-courses-error" message={errors.courses} />

      {courses.length === 0 ? (
        <Notice tone="warning" title="No classes are open for registration right now">
          {isPaper ? 'Add offerings on the Offerings page, then come back to this form.' : 'Please ask a member of staff.'}
        </Notice>
      ) : (
        <fieldset id="reg-courses" aria-describedby={errors.courses ? 'reg-courses-error' : undefined}>
          <legend className="sr-only">Classes open for registration</legend>
          <ul className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {courses.map((c, i) => {
              const selected = selectedIds.includes(c.id);
              const left = seats.get(c.id) ?? 0;
              const full = left <= 0;
              // The public cannot pick a full class; a class picked earlier can still be unticked.
              const locked = full && !isPaper && !selected;
              const when = courseWhen(c);
              const base = `reg-course-${i}`;
              return (
                <li key={c.id}>
                  <label
                    className={[
                      'course-tile h-full focus-within:ring-4 focus-within:ring-blue-200',
                      selected ? 'course-tile-selected' : '',
                      locked ? 'bg-gray-100 border-gray-300 cursor-not-allowed hover:border-gray-300 hover:shadow-none' : '',
                    ].join(' ')}
                  >
                    <span className="flex items-start gap-4">
                      <input
                        type="checkbox"
                        className="checkbox w-7 h-7 mt-0.5"
                        checked={selected}
                        disabled={locked}
                        onChange={() => onToggle(c.id)}
                        aria-labelledby={`${base}-title`}
                        aria-describedby={`${base}-details`}
                      />
                      <span className="min-w-0 flex-1">
                        <span id={`${base}-title`} className="block text-xl font-bold text-gray-900 leading-snug break-words">
                          {c.title}
                        </span>
                        <span id={`${base}-details`} className="mt-2 block space-y-1.5 text-base text-gray-800">
                          {c.instructor && (
                            <span className="flex items-start gap-2">
                              <User className="w-5 h-5 mt-0.5 shrink-0 text-gray-600" aria-hidden="true" />
                              <span>With {c.instructor}<span className="sr-only">.</span></span>
                            </span>
                          )}
                          {when && (
                            <span className="flex items-start gap-2">
                              <Clock className="w-5 h-5 mt-0.5 shrink-0 text-gray-600" aria-hidden="true" />
                              <span>{when}<span className="sr-only">.</span></span>
                            </span>
                          )}
                          {c.location && (
                            <span className="flex items-start gap-2">
                              <MapPin className="w-5 h-5 mt-0.5 shrink-0 text-gray-600" aria-hidden="true" />
                              <span className="break-words min-w-0">{c.location}<span className="sr-only">.</span></span>
                            </span>
                          )}
                          <span className="flex items-start gap-2">
                            <Tag className="w-5 h-5 mt-0.5 shrink-0 text-gray-600" aria-hidden="true" />
                            <span><span className="sr-only">Fee: </span><strong className="text-gray-900">{feeLabel(c.feeCents)}</strong><span className="sr-only">.</span></span>
                          </span>
                          <span className="flex items-start gap-2">
                            <Users className="w-5 h-5 mt-0.5 shrink-0 text-gray-600" aria-hidden="true" />
                            {full ? (
                              <span>
                                <strong className="inline-block rounded-md bg-red-100 border border-red-400 text-red-900 px-2 py-0.5">Full</strong>
                                {' '}
                                {isPaper ? 'No seats left. You will be asked to confirm before seating over capacity.' : 'No seats left.'}
                              </span>
                            ) : left <= 3 ? (
                              <strong className="text-amber-900">Only {left} {left === 1 ? 'seat' : 'seats'} left</strong>
                            ) : (
                              <span>{left} seats left</span>
                            )}
                          </span>
                          {full && selected && !isPaper && (
                            <span className="flex items-start gap-2 font-semibold text-red-800">
                              <AlertCircle className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />
                              <span>This class has just filled up. Please untick it.</span>
                            </span>
                          )}
                        </span>
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>
      )}

      <StepNav onBack={onBack} onNext={onNext} nextLabel={nextLabel} />
    </StepCard>
  );
}
