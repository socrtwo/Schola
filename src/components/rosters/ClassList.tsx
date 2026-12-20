import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { UserMinus, UserPlus, Users } from 'lucide-react';
import { DomainError } from '../../domain/errors';
import { formatCents } from '../../domain/money';
import type { Course, Db, Student } from '../../domain/types';
import { cancelEnrollment, enroll, type RosterRow } from '../../store/enrollments';
import { tryMutate } from '../../store/hooks';
import { studentCourseDues } from '../../store/payments';
import { sortedStudents } from '../../store/students';
import { ConfirmDialog, DemoBadge, Notice, TextField, useToast } from '../../ui';
import { contactParts, dateOnly, matchesPerson, personName, secondDetail } from './people';

/** How many search results are listed before the person is asked to type more. */
const MAX_RESULTS = 8;
const SEARCH_NAME = 'roster-add-search';

interface Props {
  db: Db;
  course: Course;
  /** Everyone enrolled now, in last-name order. */
  roster: RosterRow[];
  /** Detail that tells apart people on the roster who share a name (student id → text). */
  details: Map<string, string>;
  /** Called after an enrollment has really been cancelled. */
  onRemoved: (studentId: string) => void;
  /** Counts up when the page wants the keyboard in the "add a person" box. */
  focusSearch: number;
}

/**
 * Who is in the class right now, with the two things staff can do about it:
 * add someone from the directory, and take someone out. People are picked by
 * their record, never by name alone, so every choice shows a second detail.
 */
export default function ClassList({ db, course, roster, details, onRemoved, focusSearch }: Props) {
  const toast = useToast();
  const section = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [query, setQuery] = useState('');
  const [problem, setProblem] = useState<{ title: string; text: string } | null>(null);
  const [removing, setRemoving] = useState<RosterRow | null>(null);
  const [overLimit, setOverLimit] = useState<Student | null>(null);
  const [focusHeading, setFocusHeading] = useState(0);
  const [focusBox, setFocusBox] = useState(0);

  useEffect(() => {
    if (focusHeading > 0) heading.current?.focus();
  }, [focusHeading]);
  useEffect(() => {
    if (focusBox + focusSearch > 0) section.current?.querySelector<HTMLElement>(`[name="${SEARCH_NAME}"]`)?.focus();
  }, [focusBox, focusSearch]);

  const enrolledIds = new Set(roster.map(r => r.student.id));
  const matches = query.trim() === '' ? [] : sortedStudents(db).filter(s => matchesPerson(s, query));
  const shown = matches.slice(0, MAX_RESULTS);
  const placesLeft = course.capacity - roster.length;

  const add = (student: Student, allowOverCapacity: boolean) => {
    const name = personName(student);
    const out = tryMutate(d => enroll(d, student.id, course.id, { allowOverCapacity }));
    if (!out.ok) {
      // Nothing was stored. A full class is a question for the person; anything else is explained.
      const code = out.cause instanceof DomainError ? out.cause.code : '';
      if (code === 'course-full' && !allowOverCapacity) { setProblem(null); setOverLimit(student); return; }
      setOverLimit(null);
      setProblem({ title: `${name} was not added`, text: out.error });
      return;
    }
    setOverLimit(null);
    setProblem(null);
    setQuery('');
    setFocusBox(n => n + 1);
    toast.success(out.value.feeCents > 0
      ? `${name} was added to ${course.title}. They now owe the class fee of ${formatCents(out.value.feeCents)}; no payment was recorded.`
      : `${name} was added to ${course.title}.`);
  };

  const remove = () => {
    const row = removing;
    if (!row) return;
    setRemoving(null);
    const name = personName(row.student);
    const out = tryMutate(d => cancelEnrollment(d, row.enrollment.id));
    if (!out.ok) { setProblem({ title: `${name} was not removed`, text: out.error }); return; }
    setProblem(null);
    setFocusHeading(n => n + 1);
    onRemoved(row.student.id);
    toast.success(`${name} was removed from ${course.title}. Attendance and payments already recorded were kept.`);
  };

  const paidBy = (studentId: string): number =>
    studentCourseDues(db, studentId).find(d => d.courseId === course.id)?.paidCents ?? 0;
  const removingPaid = removing ? paidBy(removing.student.id) : 0;

  return (
    <section ref={section} className="card print:hidden space-y-5" aria-labelledby="roster-list-heading">
      <div>
        <h2 id="roster-list-heading" ref={heading} tabIndex={-1} className="text-lg font-semibold text-gray-900 flex items-center gap-2 outline-none">
          <Users className="w-5 h-5 text-gray-700" aria-hidden="true" />
          Class list for {course.title}
        </h2>
        <p className="text-base text-gray-800 mt-1">
          {roster.length === 0
            ? 'Nobody is enrolled in this class yet.'
            : `${roster.length} ${roster.length === 1 ? 'person is' : 'people are'} enrolled, listed by last name.`}
          {' '}Changes made here do not alter attendance that has already been saved.
        </p>
      </div>

      {roster.length > 0 && (
        <div className="overflow-x-auto -mx-2">
          <table className="w-full min-w-[44rem]">
            <caption className="sr-only">People enrolled in {course.title}, in order of last name</caption>
            <thead className="bg-gray-50">
              <tr>
                <th scope="col" className="table-header w-14">No.</th>
                <th scope="col" className="table-header">Name</th>
                <th scope="col" className="table-header">Contact details</th>
                <th scope="col" className="table-header">Enrolled on</th>
                <th scope="col" className="table-header text-right">Class fee</th>
                <th scope="col" className="table-header">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {roster.map(({ student, enrollment }, i) => {
                const detail = details.get(student.id);
                const contact = contactParts(student);
                const name = personName(student);
                return (
                  <tr key={enrollment.id}>
                    <td className="table-cell tabular-nums">{i + 1}</td>
                    <th scope="row" className="table-cell text-left font-semibold">
                      <span className="break-words">{name}</span>
                      {detail && <>{' '}<span className="font-normal">({detail})</span></>}
                      {student.demo && <>{' '}<DemoBadge /></>}
                    </th>
                    <td className="table-cell break-words">{contact.length > 0 ? contact.join(' · ') : 'No contact details on file'}</td>
                    <td className="table-cell whitespace-nowrap">{dateOnly(enrollment.enrolledAt)}</td>
                    <td className="table-cell text-right tabular-nums">{formatCents(enrollment.feeCents)}</td>
                    <td className="table-cell">
                      <button
                        type="button"
                        className="btn-ghost text-red-700 hover:bg-red-50"
                        onClick={() => { setProblem(null); setRemoving({ student, enrollment }); }}
                        aria-label={`Remove ${name}${detail ? ` (${detail})` : ''} from this class`}
                      >
                        <UserMinus className="w-4 h-4" aria-hidden="true" />Remove from class
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="border-t border-gray-300 pt-4 space-y-3">
        <h3 className="text-base font-semibold text-gray-900 flex items-center gap-2">
          <UserPlus className="w-5 h-5 text-gray-700" aria-hidden="true" />
          Add a person to this class
        </h3>
        {course.archived ? (
          <Notice tone="info" title="This class is archived, so nobody can be added to it">
            Its class list and attendance history are kept. To take people into it again, un-archive it on
            the <Link to="/offerings" className="underline font-semibold">Offerings</Link> page first.
          </Notice>
        ) : (
          <>
            {placesLeft <= 0 && (
              <Notice tone="warning" title={placesLeft === 0 ? 'This class is full' : `This class is ${-placesLeft} over its limit`}>
                {roster.length} of {course.capacity} {course.capacity === 1 ? 'place is' : 'places are'} taken.
                You will be asked to confirm before anyone is added over the limit.
              </Notice>
            )}
            <form onSubmit={e => e.preventDefault()} noValidate role="search" aria-label="Find a person to add to this class">
              <TextField
                label="Find a person in the directory"
                name={SEARCH_NAME}
                type="search"
                required={false}
                autoComplete="off"
                help="Type part of their name, email address or phone number. Matching people appear below."
                value={query}
                onChange={e => { setQuery(e.target.value); setProblem(null); }}
              />
            </form>
            <p role="status" aria-live="polite" aria-atomic="true" className="text-base text-gray-900">
              {query.trim() !== '' && (matches.length === 0
                ? `Nobody in the directory matches “${query.trim()}”. Check the spelling, or add them to the directory first.`
                : matches.length > MAX_RESULTS
                  ? `${matches.length} people match. The first ${MAX_RESULTS} are shown; type more to narrow the list.`
                  : `${matches.length} ${matches.length === 1 ? 'person matches' : 'people match'}.`)}
            </p>
            {shown.length > 0 && (
              <ul className="border border-gray-300 rounded-xl divide-y divide-gray-200 overflow-hidden" aria-label="People who match">
                {shown.map(s => {
                  const name = personName(s);
                  const detail = secondDetail(s);
                  const already = enrolledIds.has(s.id);
                  return (
                    <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 bg-white">
                      <span className="min-w-0">
                        <span className="block text-base font-semibold text-gray-900 break-words">
                          {name}{s.demo && <>{' '}<DemoBadge /></>}
                        </span>
                        <span className="block text-sm text-gray-800 break-words">{detail}</span>
                      </span>
                      {already ? (
                        <span className="text-sm font-semibold text-gray-800">Already in this class</span>
                      ) : (
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => add(s, false)}
                          aria-label={`Add ${name}, ${detail}, to this class`}
                        >
                          <UserPlus className="w-5 h-5" aria-hidden="true" />Add to class
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="text-sm text-gray-800">
              Adding someone here enrolls them and they owe the class fee; it does not record a payment.
              Someone who is not in the directory yet can
              be <Link to="/register?mode=paper" className="text-blue-800 underline font-semibold">registered from a paper form</Link> or
              added on the <Link to="/students" className="text-blue-800 underline font-semibold">Students</Link> page.
            </p>
          </>
        )}
      </div>

      {problem && (
        <Notice tone="danger" title={problem.title}>
          {problem.text}
        </Notice>
      )}

      {removing && (
        <ConfirmDialog
          title={`Remove ${personName(removing.student)} from ${course.title}?`}
          confirmLabel="Remove from class"
          cancelLabel="Keep in class"
          destructive
          onConfirm={remove}
          onCancel={() => setRemoving(null)}
        >
          <p>
            {personName(removing.student)} ({secondDetail(removing.student)}) will no longer be enrolled, and
            their place becomes free. They can be added again later.
          </p>
          <p>Attendance already recorded for them is kept, and so is every payment on the Payments Ledger.</p>
          <p>
            {removingPaid > 0
              ? `They have paid ${formatCents(removingPaid)} toward this class. Nothing is refunded automatically: if money is being returned, record the refund on the Payments Ledger.`
              : 'No course-fee payment toward this class is recorded for them, so there is nothing to refund.'}
          </p>
        </ConfirmDialog>
      )}

      {overLimit && (
        <ConfirmDialog
          title={`${course.title} is full`}
          confirmLabel="Add over the limit"
          cancelLabel="Do not add"
          onConfirm={() => add(overLimit, true)}
          onCancel={() => setOverLimit(null)}
        >
          <p>
            {roster.length} of {course.capacity} {course.capacity === 1 ? 'place is' : 'places are'} taken,
            so {personName(overLimit)} was not added.
          </p>
          <p>If the instructor has agreed to an extra place, you can add them over the limit.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
