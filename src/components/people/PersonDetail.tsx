import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CreditCard, Pencil, Trash2 } from 'lucide-react';
import { DomainError, describeError } from '../../domain/errors';
import { formatCents, formatPrice } from '../../domain/money';
import { formatDate, formatPhone, phoneDigits } from '../../domain/text';
import type { Course, Db, Enrollment } from '../../domain/types';
import { studentBalances } from '../../reports/finance';
import { activeCourses, cancelEnrollment, courseById, enroll, enrolledCount, enrollmentsOf, seatsLeft } from '../../store/enrollments';
import { tryMutate } from '../../store/hooks';
import { sortedPayments } from '../../store/payments';
import { deleteStudent, possibleDuplicates, studentById, studentUsage } from '../../store/students';
import { ConfirmDialog, DemoBadge, Modal, Notice, SelectField, useSave, useToast } from '../../ui';
import { copyDb, personDetail, personName, plural, useFocusRequest } from './shared';

interface Props {
  db: Db;
  studentId: string;
  onClose: () => void;
  onEdit: () => void;
  onRecordPayment: () => void;
  /** Called after the record has been deleted. */
  onDeleted: () => void;
  /** Go to the "Possible duplicates" list. */
  onShowDuplicates: () => void;
}

const courseName = (c: Course | undefined): string =>
  (c ? (c.code ? `${c.code} — ${c.title}` : c.title) : 'A class that no longer exists');

const SOURCES: Record<string, string> = {
  demo: 'demonstration data', manual: 'added by staff', registration: 'from a registration',
  import: 'from an imported file', migration: 'carried over from an earlier version',
};

/** Everything about one person: contact details, classes, balance and payments, with the actions staff need. */
export function PersonDetail({ db, studentId, onClose, onEdit, onRecordPayment, onDeleted, onShowDuplicates }: Props) {
  const save = useSave();
  const toast = useToast();
  const student = studentById(db, studentId);
  const [courseChoice, setCourseChoice] = useState('');
  const [enrollError, setEnrollError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<{ kind: 'full' | 'already'; courseId: string } | null>(null);
  const [cancelling, setCancelling] = useState<Enrollment | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteRefused, setDeleteRefused] = useState<string | null>(null);
  const [classesHeading, focusClasses] = useFocusRequest<HTMLHeadingElement>();

  const balance = useMemo(() => studentBalances(db).find(r => r.student.id === studentId), [db, studentId]);
  const payments = useMemo(() => sortedPayments(db).filter(p => p.studentId === studentId), [db, studentId]);
  const inDuplicateGroup = useMemo(
    () => possibleDuplicates(db).some(g => g.some(s => s.id === studentId)), [db, studentId]);

  if (!student) {
    return (
      <Modal title="Person not found" onClose={onClose} footer={<button type="button" className="btn-primary" onClick={onClose}>Close</button>}>
        <p className="text-base text-gray-800">
          This person is no longer in the directory. The record may have been merged into another one or deleted.
        </p>
      </Modal>
    );
  }

  const name = personName(student);
  const enrollments = enrollmentsOf(db, student.id);
  const enrolledIds = new Set(enrollments.map(e => e.courseId));
  const usage = studentUsage(db, student.id);
  const address = [student.street, [student.city, student.state].filter(Boolean).join(', '), student.zip].filter(Boolean).join(' · ');

  const tryEnroll = (courseId: string, allowOverCapacity: boolean) => {
    const out = tryMutate(d => enroll(d, student.id, courseId, { allowOverCapacity }));
    if (out.ok) {
      const c = courseById(db, courseId);
      toast.success(`Enrolled ${name} in “${c?.title ?? 'the class'}”. Fee: ${formatCents(out.value.feeCents)}.`);
      setCourseChoice('');
      setRefusal(null);
      focusClasses();
      return;
    }
    const code = out.cause instanceof DomainError ? out.cause.code : '';
    if (code === 'course-full') setRefusal({ kind: 'full', courseId });
    else if (code === 'already-enrolled') setRefusal({ kind: 'already', courseId });
    else { setRefusal(null); toast.error(out.error); }
  };

  const onEnroll = (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseChoice) { setEnrollError('Choose a class first.'); return; }
    setEnrollError(null);
    tryEnroll(courseChoice, false);
  };

  const onDeleteClick = () => {
    // Find out first whether the directory will refuse, so nobody is asked to confirm something that cannot happen.
    try {
      deleteStudent(copyDb(db), student.id);
    } catch (err) {
      setDeleteRefused(describeError(err));
      return;
    }
    setDeleteRefused(null);
    setConfirmDelete(true);
  };

  const doDelete = () => {
    const out = tryMutate(d => deleteStudent(d, student.id));
    setConfirmDelete(false);
    if (out.ok) { toast.success(`Deleted ${name} from the directory.`); onDeleted(); return; }
    if (out.cause instanceof DomainError && out.cause.code === 'student-in-use') setDeleteRefused(out.error);
    else toast.error(out.error);
  };

  const doCancel = () => {
    if (!cancelling) return;
    const title = courseById(db, cancelling.courseId)?.title ?? 'the class';
    const out = save(d => cancelEnrollment(d, cancelling.id), `Cancelled ${name}’s enrollment in “${title}”.`);
    if (out.ok) { setCancelling(null); focusClasses(); }
  };

  const refusedCourse = refusal ? courseById(db, refusal.courseId) : undefined;
  const cancellingCourse = cancelling ? courseById(db, cancelling.courseId) : undefined;

  return (
    <>
      <Modal
        title={name}
        onClose={onClose}
        size="xl"
        footer={<button type="button" className="btn-primary" onClick={onClose}>Close</button>}
      >
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2 text-sm text-gray-800">
            {student.demo && <DemoBadge />}
            <span>
              Added {new Date(student.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
              {SOURCES[student.source] ? ` (${SOURCES[student.source]})` : ''}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary" onClick={onEdit}>
              <Pencil className="w-4 h-4" aria-hidden="true" />Edit details
            </button>
            <button type="button" className="btn-secondary" onClick={onRecordPayment}>
              <CreditCard className="w-4 h-4" aria-hidden="true" />Record a payment
            </button>
            <button type="button" className="btn-secondary" onClick={onDeleteClick}>
              <Trash2 className="w-4 h-4" aria-hidden="true" />Delete this person
            </button>
          </div>

          {deleteRefused && (
            <div role="alert">
              <Notice
                tone="warning"
                title={`${name} cannot be deleted`}
                action={
                  <>
                    {inDuplicateGroup && (
                      <button type="button" className="btn-secondary" onClick={onShowDuplicates}>Review possible duplicates</button>
                    )}
                    <button type="button" className="btn-ghost" onClick={() => setDeleteRefused(null)}>Dismiss</button>
                  </>
                }
              >
                <p>{deleteRefused}</p>
                <p className="mt-1">
                  On record: {plural(usage.enrollments, 'current enrollment')}, {plural(usage.payments, 'payment')},{' '}
                  {plural(usage.registrations, 'registration')} and {plural(usage.attendanceMarks, 'attendance mark')}.
                  {' '}You can cancel an enrollment under “Classes” below. If this record is a duplicate of
                  another one, merge them under “Possible duplicates” so the history is kept.
                </p>
              </Notice>
            </div>
          )}

          <section aria-labelledby="person-contact">
            <h3 id="person-contact" className="text-lg font-semibold text-gray-900 mb-2">Contact details</h3>
            <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2 text-base">
              <Detail label="Email">
                {student.email
                  ? <a className="text-blue-800 underline break-all" href={`mailto:${student.email}`}>{student.email}</a>
                  : null}
              </Detail>
              <Detail label="Phone">
                {student.phone
                  ? <a className="text-blue-800 underline" href={`tel:${phoneDigits(student.phone)}`}>{formatPhone(student.phone)}</a>
                  : null}
              </Detail>
              <Detail label="Address">{address || null}</Detail>
              <Detail label="Date of birth">{student.dob ? formatDate(student.dob) : null}</Detail>
              <Detail label="Gender">{student.gender || null}</Detail>
              <Detail label="Education">{student.education || null}</Detail>
              <Detail label="Notes" wide>{student.notes || null}</Detail>
            </dl>
          </section>

          <section aria-labelledby="person-balance">
            <h3 id="person-balance" className="text-lg font-semibold text-gray-900 mb-2">Balance</h3>
            <dl className="grid gap-3 sm:grid-cols-3">
              <Figure label="Fees for current classes" value={formatCents(balance?.feesCents ?? 0)} />
              <Figure label="Course fees paid" value={formatCents(balance?.paidCents ?? 0)} />
              {balance && balance.creditCents > 0
                ? <Figure label="Credit on account" value={formatCents(balance.creditCents)} note="Paid more than the fees." />
                : <Figure
                    label="Balance due" value={formatCents(balance?.balanceCents ?? 0)}
                    note={(balance?.balanceCents ?? 0) > 0 ? 'Still owed.' : 'Nothing owed.'}
                  />}
            </dl>
            <p className="text-sm text-gray-800 mt-2">
              Only payments recorded as “Course Fee” count toward the balance. Donations, memberships and
              materials do not pay for a class.
            </p>
          </section>

          <section aria-labelledby="person-classes">
            <h3 id="person-classes" ref={classesHeading} tabIndex={-1} className="text-lg font-semibold text-gray-900 mb-2 outline-none">
              Classes ({enrollments.length})
            </h3>
            {enrollments.length === 0 ? (
              <p className="text-base text-gray-800">{name} is not enrolled in any class.</p>
            ) : (
              <div className="overflow-x-auto border border-gray-200 rounded-lg">
                <table className="w-full">
                  <caption className="sr-only">Classes {name} is enrolled in</caption>
                  <thead className="bg-gray-50 border-b border-gray-200">
                    <tr>
                      <th scope="col" className="table-header">Class</th>
                      <th scope="col" className="table-header">Meets</th>
                      <th scope="col" className="table-header text-right">Fee</th>
                      <th scope="col" className="table-header"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {enrollments.map(e => {
                      const c = courseById(db, e.courseId);
                      return (
                        <tr key={e.id}>
                          <td className="table-cell font-medium">{courseName(c)}</td>
                          <td className="table-cell">{c ? [c.day, c.time].filter(Boolean).join(', ') : ''}</td>
                          <td className="table-cell text-right tabular-nums">{formatCents(e.feeCents)}</td>
                          <td className="table-cell text-right">
                            <button type="button" className="btn-ghost" onClick={() => setCancelling(e)}>
                              Cancel enrollment{' '}<span className="sr-only">in {c?.title ?? 'this class'}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <form onSubmit={onEnroll} noValidate className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
              <SelectField
                className="flex-1 min-w-0"
                label="Enroll in a class"
                value={courseChoice}
                error={enrollError}
                onChange={e => { setCourseChoice(e.target.value); setEnrollError(null); setRefusal(null); }}
              >
                <option value="">Choose a class…</option>
                {activeCourses(db).map(c => {
                  const left = seatsLeft(db, c);
                  const already = enrolledIds.has(c.id);
                  return (
                    <option key={c.id} value={c.id} disabled={already}>
                      {courseName(c)} · {formatPrice(c.feeCents)} · {already ? 'already enrolled' : left > 0 ? plural(left, 'seat') + ' left' : 'full'}
                    </option>
                  );
                })}
              </SelectField>
              <button type="submit" className="btn-primary sm:mb-0">Enroll</button>
            </form>
            {activeCourses(db).length === 0 && (
              <p className="text-sm text-gray-800 mt-2">There are no classes open for registration. Add one on the Offerings page.</p>
            )}

            {refusal?.kind === 'already' && (
              <div role="alert" className="mt-3">
                <Notice
                  tone="info"
                  title="Already enrolled"
                  action={<button type="button" className="btn-secondary" onClick={() => setRefusal(null)}>OK</button>}
                >
                  {name} is already enrolled in “{refusedCourse?.title ?? 'this class'}”, so nothing was changed.
                  A person can hold only one seat in a class.
                </Notice>
              </div>
            )}
          </section>

          <section aria-labelledby="person-payments">
            <h3 id="person-payments" className="text-lg font-semibold text-gray-900 mb-2">Payments ({payments.length})</h3>
            {payments.length === 0 ? (
              <p className="text-base text-gray-800">
                No payments are recorded for {name}. Use “Record a payment” above when money comes in.
              </p>
            ) : (
              <>
                <div className="overflow-x-auto border border-gray-200 rounded-lg">
                  <table className="w-full">
                    <caption className="sr-only">Payments recorded for {name}</caption>
                    <thead className="bg-gray-50 border-b border-gray-200">
                      <tr>
                        <th scope="col" className="table-header">Date</th>
                        <th scope="col" className="table-header">Description</th>
                        <th scope="col" className="table-header">Category</th>
                        <th scope="col" className="table-header text-right">Amount</th>
                        <th scope="col" className="table-header">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {payments.map(p => (
                        <tr key={p.id}>
                          <td className={`table-cell whitespace-nowrap ${p.voided ? 'line-through' : ''}`}>{formatDate(p.date)}</td>
                          <td className={`table-cell ${p.voided ? 'line-through' : ''}`}>
                            {p.description || (p.method === 'Check' && p.checkNumber ? `Check #${p.checkNumber}` : p.method)}
                          </td>
                          <td className={`table-cell ${p.voided ? 'line-through' : ''}`}>{p.category}</td>
                          <td className={`table-cell text-right tabular-nums whitespace-nowrap ${p.voided ? 'line-through' : ''}`}>
                            {formatCents(p.amountCents)}
                          </td>
                          <td className="table-cell">
                            {p.voided
                              ? `Voided${p.voidReason ? `: ${p.voidReason}` : ''} (counts as $0.00)`
                              : p.amountCents < 0 ? 'Refund' : 'Recorded'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-base">
                  <Link className="text-blue-800 underline font-semibold" to={`/transactions?person=${encodeURIComponent(student.id)}`}>
                    Open these in the Payments Ledger
                  </Link>{' '}
                  <span className="text-gray-800">to correct, void or refund a payment.</span>
                </p>
              </>
            )}
          </section>
        </div>
      </Modal>

      {refusal?.kind === 'full' && (
        <ConfirmDialog
          title={`“${refusedCourse?.title ?? 'This class'}” is full`}
          confirmLabel="Enroll anyway, over the limit"
          cancelLabel="Do not enroll"
          onCancel={() => setRefusal(null)}
          onConfirm={() => tryEnroll(refusal.courseId, true)}
        >
          <p>
            {refusedCourse
              ? `${enrolledCount(db, refusedCourse.id)} of ${refusedCourse.capacity} seats are taken, so ${name} has not been enrolled.`
              : `${name} has not been enrolled.`}
          </p>
          <p>
            If the instructor has agreed to an extra seat, you can enroll {name} over the limit.
            The class will then show more people than seats. Otherwise choose “Do not enroll”.
          </p>
        </ConfirmDialog>
      )}

      {cancelling && (
        <ConfirmDialog
          title="Cancel this enrollment?"
          confirmLabel="Cancel enrollment"
          cancelLabel="Keep enrollment"
          destructive
          onCancel={() => setCancelling(null)}
          onConfirm={doCancel}
        >
          <p>
            {name} ({personDetail(student)}) will be taken off the roster for “{cancellingCourse?.title ?? 'this class'}”
            and the {formatCents(cancelling.feeCents)} fee will no longer be owed.
          </p>
          <p>
            Money already received stays on the ledger. If some of it should be returned, record a refund
            on the Payments Ledger afterwards.
          </p>
        </ConfirmDialog>
      )}

      {confirmDelete && (
        <ConfirmDialog
          title={`Delete ${name}?`}
          confirmLabel="Delete this person"
          cancelLabel="Keep"
          destructive
          onCancel={() => setConfirmDelete(false)}
          onConfirm={doDelete}
        >
          <p>
            The record for {name} ({personDetail(student)}) will be removed from the directory.
            This cannot be undone.
          </p>
          <p>They have no enrollments, payments, registrations or attendance on record.</p>
        </ConfirmDialog>
      )}
    </>
  );
}

function Detail({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <dt className="text-sm font-semibold text-gray-700">{label}</dt>
      <dd className="text-gray-900 break-words whitespace-pre-line">{children ?? <span className="text-gray-700">Not recorded</span>}</dd>
    </div>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg border border-gray-300 px-4 py-3">
      <dt className="text-sm font-semibold text-gray-700">{label}</dt>
      <dd className="text-xl font-bold text-gray-900 tabular-nums">{value}</dd>
      {note && <dd className="text-sm text-gray-800">{note}</dd>}
    </div>
  );
}
