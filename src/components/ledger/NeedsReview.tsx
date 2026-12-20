import { useMemo, useState, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { DomainError } from '../../domain/errors';
import { formatCents } from '../../domain/money';
import { formatDate, fullName, normalizeName } from '../../domain/text';
import type { Db, Payment } from '../../domain/types';
import { offeringsCell } from '../../io/exports';
import { paymentsNeedingReview, updatePayment } from '../../store/payments';
import { studentById } from '../../store/students';
import { EmptyState, Modal, useSave } from '../../ui';
import { PersonPicker } from '../people/PersonPicker';
import { personDetail, personName, plural } from '../people/shared';
import { inputFromPayment, lockOf, paymentLine } from './paymentText';

interface Props {
  db: Db;
  /** Attached to the list's heading so focus can return there when an item leaves the list. */
  headingRef: RefObject<HTMLHeadingElement>;
  /** Open the whole entry for correcting (amount, category, class…). */
  onEdit: (paymentId: string) => void;
}

/**
 * Payments that a person has to look at: ones an import tied to someone by
 * name alone, and course fees not tied to anyone. Staff confirm the person,
 * choose the right one, or say the payer is not in the directory.
 */
export function NeedsReview({ db, headingRef, onEdit }: Props) {
  const save = useSave();
  const items = useMemo(
    () => [...paymentsNeedingReview(db)].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt || b.id.localeCompare(a.id)),
    [db],
  );
  const [choosingFor, setChoosingFor] = useState<string | null>(null);
  const choosing = choosingFor ? items.find(p => p.id === choosingFor) : undefined;

  /** Tie the entry to a person (or to no one), keeping everything else about it exactly as it is. */
  const relink = (payment: Payment, studentId: string | undefined, message: string): boolean => {
    const out = save(d => {
      const current = d.payments.find(p => p.id === payment.id);
      if (!current) throw new DomainError('not-found', 'That payment no longer exists.');
      return updatePayment(d, current.id, {
        ...inputFromPayment(d, current), studentId, matchBasis: studentId ? 'manual' : undefined,
      });
    }, message);
    if (out.ok) headingRef.current?.focus();
    return out.ok;
  };

  return (
    <section aria-labelledby="review-heading" className="space-y-4">
      <div>
        <h2 id="review-heading" ref={headingRef} tabIndex={-1} className="text-xl font-bold text-gray-900 outline-none">
          Needs review ({items.length})
        </h2>
        <p className="text-base text-gray-800 mt-1 max-w-3xl">
          These payments are not firmly tied to a person. An import links a payment to someone only when exactly
          one person in the directory has the payer’s name, and a name alone can be wrong: two people can share it,
          or a card can belong to a spouse. A course fee that is not linked to anyone does not reduce anybody’s
          balance. Please look at each one and say who paid.
        </p>
      </div>

      {items.length === 0 ? (
        <EmptyState icon={<CheckCircle2 className="w-10 h-10" />} title="Nothing needs review">
          Every imported payment has been checked, and every course fee is linked to a person.
          Payments that need a second look after an import will be listed here.
        </EmptyState>
      ) : (
        <ul className="space-y-4">
          {items.map(p => (
            <ReviewItem
              key={p.id}
              db={db}
              payment={p}
              onLink={(studentId, message) => { relink(p, studentId, message); }}
              onChoose={() => setChoosingFor(p.id)}
              onEdit={() => onEdit(p.id)}
            />
          ))}
        </ul>
      )}

      {choosing && (
        <ChoosePerson
          db={db}
          payment={choosing}
          onClose={() => setChoosingFor(null)}
          onChosen={studentId => {
            const s = studentById(db, studentId);
            if (relink(choosing, studentId, `Linked the ${formatCents(choosing.amountCents)} payment to ${s ? personName(s) : 'that person'}.`)) {
              setChoosingFor(null);
            }
          }}
        />
      )}
    </section>
  );
}

function ReviewItem({ db, payment: p, onLink, onChoose, onEdit }: {
  db: Db;
  payment: Payment;
  onLink: (studentId: string | undefined, message: string) => void;
  onChoose: () => void;
  onEdit: () => void;
}) {
  const linked = studentById(db, p.studentId);
  const lock = lockOf(db, p);
  const sameName = linked ? [] : db.students.filter(s => p.payerName && normalizeName(fullName(s)) === normalizeName(p.payerName));
  const classes = offeringsCell(db, p);
  const amount = formatCents(p.amountCents);
  // Enough to tell this entry from the others when a screen reader lists the buttons.
  const about = `the payment from ${p.payerName || 'an unnamed payer'} of ${amount} on ${formatDate(p.date)}`;

  return (
    <li className="card space-y-3">
      <div>
        <h3 className="text-lg font-semibold text-gray-900 break-words">
          {p.payerName || 'No name given'} · {amount} · {formatDate(p.date)}
        </h3>
        <p className="text-base text-gray-800 break-words">
          {[p.category, p.method === 'Check' && p.checkNumber ? `Check #${p.checkNumber}` : p.method, p.description, classes ? `Class: ${classes}` : '']
            .filter(Boolean).join(' · ')}
        </p>
      </div>

      {linked ? (
        <p className="text-base text-gray-900">
          <strong>Linked by name only</strong> to {personName(linked)} ({personDetail(linked)}).
          Is that who paid?
        </p>
      ) : (
        <p className="text-base text-gray-900">
          <strong>Not linked to anyone.</strong>{' '}
          {sameName.length > 1
            ? `${sameName.length} people in the directory are called “${p.payerName}”, so Schola did not guess which one.`
            : sameName.length === 1
              ? `One person in the directory is called “${p.payerName}”.`
              : p.payerName ? `No one in the directory is called “${p.payerName}”.` : 'No payer name was recorded.'}
          {' '}Until it is linked, this course fee does not count toward anyone’s balance.
        </p>
      )}

      {lock?.kind === 'reconciled' ? (
        <p className="text-base text-gray-900">
          <strong>Locked.</strong> This entry is in the deposit “{lock.batch.label}”, which the treasurer has
          reconciled, so who paid cannot be changed here. Reopen that deposit
          on <Link to="/batches" className="text-blue-800 underline font-semibold">Deposits</Link> first, then come back.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {linked && (
              <button
                type="button" className="btn-primary"
                onClick={() => onLink(linked.id, `Confirmed: the ${amount} payment is from ${personName(linked)}.`)}
              >
                Confirm this is {personName(linked)}
                <span className="sr-only">, {personDetail(linked)}, for {about}</span>
              </button>
            )}
            {sameName.map(s => (
              <button
                key={s.id} type="button" className="btn-secondary"
                onClick={() => onLink(s.id, `Linked the ${amount} payment to ${personName(s)}.`)}
              >
                This is {personName(s)} ({personDetail(s)})
                <span className="sr-only">: link {about}</span>
              </button>
            ))}
            <button type="button" className="btn-secondary" onClick={onChoose}>
              {linked ? 'Someone else in the directory…' : 'Choose the person…'}
              {' '}<span className="sr-only">for {about}</span>
            </button>
            {linked && (
              <button
                type="button" className="btn-secondary"
                onClick={() => onLink(undefined, `Unlinked: the ${amount} payment is no longer tied to ${personName(linked)}.`)}
              >
                The payer is not in the directory
                <span className="sr-only">: remove the link to {personName(linked)} for {about}</span>
              </button>
            )}
            <button type="button" className="btn-ghost" onClick={onEdit}>
              Edit this entry<span className="sr-only">: {about}</span>
            </button>
          </div>
          {!linked && (
            <p className="text-sm text-gray-800">
              If the payer is not in the directory yet, add them on
              the <Link to="/students" className="text-blue-800 underline font-semibold">Students</Link> page, then
              choose them here. Until then the entry stays on this list as a reminder. If it is not a course fee
              after all, use “Edit this entry” to correct the category.
            </p>
          )}
        </>
      )}
    </li>
  );
}

function ChoosePerson({ db, payment, onClose, onChosen }: {
  db: Db; payment: Payment; onClose: () => void; onChosen: (studentId: string) => void;
}) {
  const [studentId, setStudentId] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal
      title="Who made this payment?"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button
            type="button" className="btn-primary"
            onClick={() => {
              if (!studentId) { setError('Find and choose the person first.'); return; }
              onChosen(studentId);
            }}
          >
            Link the payment to this person
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-base text-gray-900 font-semibold break-words">{paymentLine(db, payment)}</p>
        <p className="text-base text-gray-800">
          Written on the payment: “{payment.payerName || 'no name'}”. That name is kept on the ledger entry
          whichever person you choose.
        </p>
        <PersonPicker
          db={db} label="Person who paid" value={studentId} error={error} autoFocus
          onChange={id => { setStudentId(id); setError(null); }}
        />
        <p className="text-sm text-gray-800">
          Not listed? Close this, add them on the Students page, then come back. {plural(db.students.length, 'person is', 'people are')} in the directory.
        </p>
      </div>
    </Modal>
  );
}
