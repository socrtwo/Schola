import { useId, useMemo, useRef, useState } from 'react';
import { DomainError } from '../../domain/errors';
import { centsToDecimal, formatCents, parseMoney, sumCents } from '../../domain/money';
import { formatDate, isISODate, localISODate, normalizeName } from '../../domain/text';
import {
  PAYMENT_CATEGORIES, PAYMENT_METHODS,
  type Cents, type Course, type Db, type Payment, type PaymentAllocation, type PaymentCategory, type PaymentMethod,
} from '../../domain/types';
import { courseById } from '../../store/enrollments';
import { tryMutate } from '../../store/hooks';
import {
  addPayment, findDuplicatePayments, studentCourseDues, updatePayment, type PaymentInput,
} from '../../store/payments';
import { studentById } from '../../store/students';
import {
  CheckboxField, ConfirmDialog, Modal, MoneyField, Notice, SelectField, TextField, useSave, useToast,
} from '../../ui';
import { PersonPicker } from '../people/PersonPicker';
import { personName, useFocusFirstInvalid } from '../people/shared';
import { autoSplit, isAutoSplit, paymentLine } from './paymentText';

/** Starting values for a new entry: a person chosen in advance, or the details of a refund. */
export interface PaymentPreset {
  studentId?: string;
  payerName?: string;
  category?: PaymentCategory;
  method?: PaymentMethod;
  /** Signed: a negative amount starts the form as a refund. */
  amountCents?: Cents;
  courseId?: string;
  allocations?: PaymentAllocation[];
  description?: string;
  /** The entry being refunded, shown at the top of the form. */
  refundOf?: Payment;
}

interface Props {
  db: Db;
  /** Existing entry to correct. Omit to record a new one. */
  payment?: Payment;
  preset?: PaymentPreset;
  onClose: () => void;
  onSaved: (payment: Payment) => void;
}

/** "Class" choice that means: divide the payment between several classes by hand. */
const SPLIT = '__split__';

interface SplitRow { key: number; courseId: string; amount: string }

const courseOption = (c: Course): string => `${c.code ? `${c.code} — ${c.title}` : c.title}${c.archived ? ' (archived)' : ''}`;

/**
 * Record a payment (or a refund), or correct one. Used from the Payments
 * Ledger and from a person's record.
 *
 * The form follows the ledger's own model exactly: one entry is one tender
 * with one category. It can belong to one class, be divided between several
 * classes (each part an amount), or — for a course fee from someone in the
 * directory — be divided automatically across what that person owes.
 * Amounts are parsed to whole cents, and money that looks as if it is already
 * recorded is saved only after staff say it is a separate payment.
 */
export function PaymentForm({ db, payment, preset, onClose, onSaved }: Props) {
  const formId = useId();
  const save = useSave();
  const toast = useToast();
  const [formRef, focusFirstInvalid] = useFocusFirstInvalid();
  const nextKey = useRef(0);
  const newRow = (courseId = '', amount = ''): SplitRow => ({ key: nextKey.current++, courseId, amount });

  const startStudentId = payment ? payment.studentId : preset?.studentId;
  const startAmount = payment?.amountCents ?? preset?.amountCents;

  const [date, setDate] = useState(payment?.date ?? localISODate());
  const [payerKind, setPayerKind] = useState<'directory' | 'other'>(() => {
    if (payment) return studentById(db, payment.studentId) ? 'directory' : 'other';
    return preset?.payerName && !preset.studentId ? 'other' : 'directory';
  });
  const [studentId, setStudentId] = useState<string | undefined>(() => studentById(db, startStudentId)?.id);
  const [personTouched, setPersonTouched] = useState(false);
  const [payerName, setPayerName] = useState(payment?.payerName ?? preset?.payerName ?? '');
  const [category, setCategory] = useState<PaymentCategory>(payment?.category ?? preset?.category ?? 'Course Fee');
  const [method, setMethod] = useState<PaymentMethod | ''>(payment?.method ?? preset?.method ?? '');
  const [checkNumber, setCheckNumber] = useState(payment?.checkNumber ?? '');
  const [amountText, setAmountText] = useState(startAmount ? centsToDecimal(Math.abs(startAmount)) : '');
  const [isRefund, setIsRefund] = useState((startAmount ?? 0) < 0);
  // A split entered or imported on purpose (not one Schola worked out itself) opens as a split that can be
  // corrected. A split Schola worked out is worked out again when the entry is saved. Decided once, from the
  // entry as it was when the form opened.
  const [startSplit] = useState<PaymentAllocation[] | undefined>(() => {
    if (payment) return payment.allocations?.length && !payment.courseId && !isAutoSplit(db, payment) ? payment.allocations : undefined;
    return preset?.allocations?.length && !preset.courseId ? preset.allocations : undefined;
  });
  const [classChoice, setClassChoice] = useState<string>(
    (payment ? payment.courseId : preset?.courseId) ?? (startSplit ? SPLIT : ''));
  const [splitRows, setSplitRows] = useState<SplitRow[]>(() => (startSplit
    ? startSplit.map(a => newRow(a.courseId, centsToDecimal(Math.abs(a.amountCents))))
    : [newRow(), newRow()]));
  const [description, setDescription] = useState(payment?.description ?? preset?.description ?? '');
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [lookAlike, setLookAlike] = useState<{ input: PaymentInput; exactIds: string[]; possibleIds: string[] } | null>(null);
  // Once something has been typed, a stray click outside the window or the Escape key no longer discards it.
  const [dirty, setDirty] = useState(false);

  const clear = (...fields: string[]) => setErrors(e => (fields.some(f => e[f]) ? { ...e, ...Object.fromEntries(fields.map(f => [f, undefined])) } : e));
  const clearSplitErrors = () => setErrors(e => Object.fromEntries(Object.entries(e).filter(([k]) => !k.startsWith('split-'))));
  const person = payerKind === 'directory' ? studentById(db, studentId) : undefined;
  const typedCents = parseMoney(amountText);
  const refundOf = preset?.refundOf;

  const courses = useMemo(
    () => [...db.courses].sort((a, b) => Number(!!a.archived) - Number(!!b.archived)),
    [db.courses],
  );
  const dividesAutomatically = category === 'Course Fee' && !!person && classChoice === '' && !isRefund;
  const dues = useMemo(
    () => (person ? studentCourseDues(db, person.id, payment?.id) : []),
    [db, person, payment?.id],
  );

  const chooseClass = (value: string) => {
    setClassChoice(value);
    clear('classChoice');
    clearSplitErrors();
    // Start a hand-made split from the classes the payer is enrolled in, when nothing has been filled in yet.
    if (value === SPLIT && dues.length > 0 && splitRows.every(r => !r.courseId && !r.amount.trim())) {
      const rows = dues.map(d => newRow(d.courseId));
      setSplitRows(rows.length >= 2 ? rows : [...rows, newRow()]);
    }
  };
  const changeRow = (key: number, change: Partial<SplitRow>) => {
    setSplitRows(rows => rows.map(r => (r.key === key ? { ...r, ...change } : r)));
    clearSplitErrors();
  };

  const splitParts = splitRows.map(r => parseMoney(r.amount) ?? 0);
  const splitAssigned = sumCents(splitParts);

  const build = (): { input?: PaymentInput; problems: Record<string, string | undefined> } => {
    const problems: Record<string, string | undefined> = {};
    if (!isISODate(date)) problems.date = 'Enter the date the payment was received.';
    else if (date > localISODate()) problems.date = 'That date is in the future. Enter the day the money was received.';
    if (payerKind === 'directory' && !person) {
      problems.person = 'Choose the person who paid, or select “Someone who is not in the directory”.';
    }
    let cents: Cents | null = null;
    if (!amountText.trim()) problems.amount = 'Enter the amount, for example 85 or 85.00.';
    else {
      cents = parseMoney(amountText);
      if (cents === null) {
        problems.amount = parseMoney(amountText, { allowNegative: true }) !== null
          ? 'Enter the amount without a minus sign. For money paid back, tick “This is a refund”.'
          : 'That is not an amount of money. Enter it like 85 or 85.00.';
      } else if (cents === 0) problems.amount = 'Enter an amount greater than zero.';
    }
    if (!method) problems.method = 'Choose how the money was paid.';

    let allocations: PaymentAllocation[] | undefined;
    if (classChoice === SPLIT) {
      const parts: { row: SplitRow; cents: Cents }[] = [];
      const seen = new Set<string>();
      let used = 0;
      for (const row of splitRows) {
        const text = row.amount.trim();
        if (!row.courseId && !text) continue; // a line left empty is simply ignored
        used++;
        if (!row.courseId) problems[`split-class-${row.key}`] = 'Choose the class this part is for, or clear the amount.';
        else if (seen.has(row.courseId)) problems[`split-class-${row.key}`] = 'This class is already on a line above. Put the whole amount for it on one line.';
        const part = parseMoney(text);
        if (!text) problems[`split-amount-${row.key}`] = 'Enter how much of the payment is for this class.';
        else if (part === null || part === 0) problems[`split-amount-${row.key}`] = 'Enter an amount greater than zero, like 40 or 40.00.';
        else if (row.courseId && !seen.has(row.courseId)) parts.push({ row, cents: part });
        if (row.courseId) seen.add(row.courseId);
      }
      const splitProblem = Object.keys(problems).some(k => k.startsWith('split-'));
      if (used === 0) {
        problems[`split-class-${splitRows[0].key}`] = 'Choose at least one class and say how much is for it, or pick a different choice under “Class”.';
      } else if (!splitProblem && cents) {
        const total = sumCents(parts.map(p => p.cents));
        if (total > cents) {
          problems[`split-amount-${parts[0].row.key}`] = `The parts add up to ${formatCents(total)}, which is more than the ${formatCents(cents)} of this ${isRefund ? 'refund' : 'payment'}. Lower a part, or correct the amount.`;
        }
      }
      // The parts of a split always point the same way as the payment itself.
      allocations = parts.map(p => ({ courseId: p.row.courseId, amountCents: isRefund ? -p.cents : p.cents }));
    }

    if (Object.values(problems).some(Boolean) || !method || cents === null) return { problems };
    const samePerson = !!payment && !personTouched && payment.studentId === person?.id;
    return {
      problems,
      input: {
        date, amountCents: isRefund ? -cents : cents, category, method, description,
        studentId: person?.id,
        // The name as written on the check is kept unless the payer is changed.
        payerName: person ? (samePerson ? payment?.payerName : undefined) : payerName,
        courseId: classChoice && classChoice !== SPLIT ? classChoice : undefined,
        allocations,
        checkNumber: method === 'Check' ? checkNumber : undefined,
        // A link made by name during an import stays marked for review until someone confirms the person.
        matchBasis: samePerson ? payment?.matchBasis : undefined,
      },
    };
  };

  const commit = (input: PaymentInput, confirmedSeparatePayment: boolean) => {
    const who = person ? personName(person) : input.payerName?.trim() || 'an unnamed payer';
    if (payment) {
      const out = save(d => updatePayment(d, payment.id, input), `Saved the changes to the entry for ${who}.`);
      setLookAlike(null);
      if (out.ok) onSaved(out.value);
      return;
    }
    const out = tryMutate(d => addPayment(d, input, { allowDuplicate: confirmedSeparatePayment }));
    if (out.ok) {
      const p = out.value;
      toast.success(p.amountCents < 0
        ? `Recorded a refund of ${formatCents(-p.amountCents)} to ${who}.`
        : `Recorded ${formatCents(p.amountCents)} from ${who}.`);
      onSaved(p);
      return;
    }
    // The ledger itself refused: the same money is already on it. Show the entry and ask, rather than just failing.
    if (!confirmedSeparatePayment && out.cause instanceof DomainError && out.cause.code === 'duplicate-payment') {
      const details = out.cause.details as { duplicates?: unknown } | undefined;
      const ids = Array.isArray(details?.duplicates) ? details.duplicates.filter((x): x is string => typeof x === 'string') : [];
      setLookAlike({ input, exactIds: ids, possibleIds: [] });
      return;
    }
    // Anything else (for example the device refusing the save): say so and leave the form as it was typed.
    setLookAlike(null);
    toast.error(out.error);
  };

  /** True when an edit changed nothing that identifies the money, so there is nothing new to compare. */
  const sameMoneyAsBefore = (input: PaymentInput): boolean => !!payment
    && input.date === payment.date && input.amountCents === payment.amountCents
    && input.category === payment.category && input.method === payment.method
    && (input.checkNumber ?? '').trim() === (payment.checkNumber ?? '')
    && (input.studentId ?? '') === (payment.studentId ?? '')
    && (input.studentId ? true : normalizeName(input.payerName ?? '') === normalizeName(payment.payerName))
    && (input.courseId ?? '') === (payment.courseId ?? '');

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const { input, problems } = build();
    setErrors(problems);
    if (!input) { focusFirstInvalid(); return; }
    if (!sameMoneyAsBefore(input)) {
      const found = findDuplicatePayments(db, input, payment?.id);
      if (found.exact.length > 0 || found.possible.length > 0) {
        setLookAlike({ input, exactIds: found.exact.map(p => p.id), possibleIds: found.possible.map(p => p.id) });
        return;
      }
    }
    commit(input, false);
  };

  const title = payment ? 'Edit ledger entry' : refundOf ? 'Record a refund' : 'Record a payment';
  const saveLabel = payment ? 'Save changes' : isRefund ? 'Record refund' : 'Record payment';
  const radioClass = 'h-6 w-6 shrink-0 cursor-pointer accent-blue-700';
  const entriesById = new Map(db.payments.map(p => [p.id, p]));
  const exactMatches = (lookAlike?.exactIds ?? []).map(id => entriesById.get(id)).filter((p): p is Payment => !!p);
  const possibleMatches = (lookAlike?.possibleIds ?? []).map(id => entriesById.get(id)).filter((p): p is Payment => !!p);
  const matchCount = exactMatches.length + possibleMatches.length;

  return (
    <>
      <Modal
        title={title}
        onClose={onClose}
        size="lg"
        dismissible={!dirty}
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" form={formId} className="btn-primary">{saveLabel}</button>
          </>
        }
      >
        <form id={formId} ref={formRef} onSubmit={onSubmit} onChange={() => setDirty(true)} noValidate className="space-y-5">
          {refundOf && (
            <Notice tone="info" title="Refund of an earlier payment">
              {paymentLine(db, refundOf)}. The original entry stays on the ledger; this adds a separate
              entry for the money paid back.
            </Notice>
          )}
          {payment?.matchBasis === 'name-unique' && (
            <Notice tone="warning">
              This payment was linked to {person ? personName(person) : 'a person'} by name during an import.
              Confirm or change the person under “Needs review” on the Payments Ledger.
            </Notice>
          )}

          <TextField
            label="Date received" type="date" value={date} max={localISODate()} error={errors.date}
            onChange={e => { setDate(e.target.value); clear('date'); }} data-autofocus
          />

          <fieldset className="space-y-3">
            <legend className="field-label">Who paid?</legend>
            <div className="flex flex-col gap-1 sm:flex-row sm:flex-wrap sm:gap-x-6">
              <label className="flex min-h-[44px] items-center gap-3 text-base text-gray-900 cursor-pointer">
                <input
                  type="radio" name={`${formId}-payer`} className={radioClass} checked={payerKind === 'directory'}
                  onChange={() => { setPayerKind('directory'); setPersonTouched(true); }}
                />
                Someone in the directory
              </label>
              <label className="flex min-h-[44px] items-center gap-3 text-base text-gray-900 cursor-pointer">
                <input
                  type="radio" name={`${formId}-payer`} className={radioClass} checked={payerKind === 'other'}
                  onChange={() => { setPayerKind('other'); setPersonTouched(true); clear('person'); }}
                />
                Someone who is not in the directory
              </label>
            </div>
            {payerKind === 'directory' ? (
              <PersonPicker
                db={db} label="Person who paid" value={person?.id} error={errors.person}
                onChange={id => { setStudentId(id); setPersonTouched(true); setDirty(true); clear('person'); }}
              />
            ) : (
              <TextField
                label="Payer name" optional value={payerName} onChange={e => setPayerName(e.target.value)}
                autoComplete="off" help="As written on the check or receipt. Leave blank for an anonymous gift."
              />
            )}
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-3">
              <MoneyField
                label="Amount (dollars)" value={amountText} error={errors.amount}
                onChange={e => { setAmountText(e.target.value); clear('amount'); clearSplitErrors(); }}
              />
              <CheckboxField
                label="This is a refund" checked={isRefund} onChange={e => setIsRefund(e.target.checked)}
                help="Money paid back. It is recorded as a negative amount."
              />
            </div>
            <div className="space-y-3">
              <SelectField
                label="How it was paid" value={method} error={errors.method} aria-required="true"
                onChange={e => { setMethod(e.target.value as PaymentMethod | ''); clear('method'); }}
              >
                <option value="">Choose…</option>
                {PAYMENT_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
              </SelectField>
              {method === 'Check' && (
                <TextField
                  label="Check number" optional value={checkNumber} onChange={e => setCheckNumber(e.target.value)}
                  inputMode="numeric" autoComplete="off" help="Lets Schola warn you if the same check is entered twice."
                />
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              label="Category" value={category} onChange={e => setCategory(e.target.value as PaymentCategory)}
              help="What the money is for. One entry has one category."
            >
              {PAYMENT_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
            </SelectField>
            <SelectField
              label="Class" optional value={classChoice} error={errors.classChoice}
              onChange={e => chooseClass(e.target.value)}
              help="The class the money belongs to, if any."
            >
              <option value="">
                {category === 'Course Fee' && person && !isRefund ? 'Divide automatically across what they owe' : 'No particular class'}
              </option>
              <option value={SPLIT}>Split between several classes…</option>
              {courses.map(c => <option key={c.id} value={c.id}>{courseOption(c)}</option>)}
            </SelectField>
          </div>
          <p className="text-sm text-gray-800">
            If one check or cash payment covers two different things, for example a course fee and a donation,
            record it as two entries, one for each category. Use the same check number on both: Schola will ask you
            to confirm the second one.
          </p>

          {classChoice === SPLIT && (
            <fieldset className="rounded-xl border border-gray-300 p-4 space-y-3">
              <legend className="field-label px-1">Split between classes</legend>
              <p className="field-help">
                Say how much of this {isRefund ? 'refund' : 'payment'} is for each class. The parts cannot add up to
                more than the amount. Anything left over is not tied to a class.
              </p>
              {splitRows.map((row, i) => (
                <div key={row.key} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem_auto] sm:items-start">
                  <SelectField
                    label={`Class ${i + 1}`} optional value={row.courseId} error={errors[`split-class-${row.key}`]}
                    onChange={e => changeRow(row.key, { courseId: e.target.value })}
                  >
                    <option value="">Choose a class…</option>
                    {courses.map(c => <option key={c.id} value={c.id}>{courseOption(c)}</option>)}
                  </SelectField>
                  <MoneyField
                    label={`Amount for class ${i + 1}`} optional value={row.amount} error={errors[`split-amount-${row.key}`]}
                    onChange={e => changeRow(row.key, { amount: e.target.value })}
                  />
                  {splitRows.length > 1 && (
                    <button
                      type="button" className="btn-ghost sm:mt-7"
                      onClick={() => { setSplitRows(rows => rows.filter(r => r.key !== row.key)); clearSplitErrors(); setDirty(true); }}
                    >
                      Remove{' '}<span className="sr-only">class {i + 1} from the split</span>
                    </button>
                  )}
                </div>
              ))}
              <button type="button" className="btn-secondary" onClick={() => setSplitRows(rows => [...rows, newRow()])}>
                Add another class
              </button>
              <p className="text-base text-gray-900" aria-live="polite">
                {typedCents !== null && typedCents > 0
                  ? splitAssigned > typedCents
                    ? `The parts add up to ${formatCents(splitAssigned)}, which is ${formatCents(splitAssigned - typedCents)} more than the amount of ${formatCents(typedCents)}.`
                    : `${formatCents(splitAssigned)} of ${formatCents(typedCents)} is assigned to classes. ${splitAssigned < typedCents ? `${formatCents(typedCents - splitAssigned)} is not tied to a class.` : 'Nothing is left over.'}`
                  : `${formatCents(splitAssigned)} is assigned to classes. Enter the amount above to see what is left over.`}
              </p>
            </fieldset>
          )}

          {/* Explains, as the form changes, what will happen to a course fee. */}
          <div aria-live="polite">
            {dividesAutomatically && person && (
              <Notice tone="info" title="This course fee will be divided automatically">
                {dues.length === 0 ? (
                  <p>
                    {personName(person)} is not enrolled in any class, so the whole amount will be kept as a
                    credit on their account. Choose a class above if it is for one in particular.
                  </p>
                ) : (
                  <>
                    <p>
                      No class is chosen, so the money goes toward what {personName(person)} still owes,
                      oldest enrollment first. Anything left over is kept as a credit on their account.
                    </p>
                    <ul className="mt-2 space-y-1">
                      {dues.map(d => {
                        const course = courseById(db, d.courseId);
                        return (
                          <li key={d.courseId}>
                            <strong>{course ? (course.code ? `${course.code} — ${course.title}` : course.title) : 'A class that no longer exists'}</strong>
                            : fee {formatCents(d.feeCents)}, paid {formatCents(d.paidCents)},{' '}
                            {d.dueCents > 0 ? `still owes ${formatCents(d.dueCents)}` : 'nothing owed'}
                          </li>
                        );
                      })}
                    </ul>
                    {typedCents !== null && typedCents > 0 && <DivisionPreview db={db} studentId={person.id} cents={typedCents} ignoreId={payment?.id} />}
                  </>
                )}
              </Notice>
            )}
            {category === 'Course Fee' && !!person && classChoice === '' && isRefund && (
              <Notice tone="info">
                A refund is not divided automatically. Choose the class it is for, or leave “No particular
                class” to take it off what {personName(person)} has paid in general.
              </Notice>
            )}
            {category === 'Course Fee' && payerKind === 'other' && (
              <Notice tone="warning">
                A course fee from someone who is not in the directory cannot count toward anyone’s balance.
                It will be listed under “Needs review” on the Payments Ledger until it is linked to a person.
              </Notice>
            )}
          </div>

          <TextField
            label="Description" optional value={description} onChange={e => setDescription(e.target.value)}
            autoComplete="off" help="For example “Fall registration” or “Materials for watercolor class”."
          />
        </form>
      </Modal>

      {lookAlike && (
        <ConfirmDialog
          title="This looks like a payment already recorded"
          confirmLabel={payment ? 'Save anyway' : 'Record it anyway'}
          cancelLabel="Go back"
          onCancel={() => setLookAlike(null)}
          onConfirm={() => commit(lookAlike.input, true)}
        >
          <p>
            {matchCount === 1 ? 'The ledger already has an entry that looks like this one:'
              : matchCount > 1 ? 'The ledger already has entries that look like this one:'
                : 'The ledger already has this payment.'}
          </p>
          <ul className="space-y-2">
            {exactMatches.map(p => (
              <li key={p.id}><strong>Same check, payer and amount:</strong> {paymentLine(db, p)}</li>
            ))}
            {possibleMatches.map(p => (
              <li key={p.id}>
                <strong>{p.method === 'Check' && p.checkNumber && p.checkNumber === lookAlike.input.checkNumber?.trim()
                  ? 'Same check number and payer:' : 'Same day, payer and amount:'}</strong> {paymentLine(db, p)}
              </li>
            ))}
          </ul>
          <p>
            <strong>Nothing has been saved.</strong> Go back if this is the same money entered a second time.
            Continue only if it really is a separate payment{payment ? '' : ` received on ${formatDate(lookAlike.input.date)}`}.
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}

/** "→ $75.00 to GD-01, $10.00 to WM-02; $5.00 kept as credit". */
function DivisionPreview({ db, studentId, cents, ignoreId }: { db: Db; studentId: string; cents: Cents; ignoreId?: string }) {
  const { allocations, remainderCents } = autoSplit(db, studentId, cents, ignoreId);
  const parts = allocations.map(a => {
    const c = courseById(db, a.courseId);
    return `${formatCents(a.amountCents)} to ${c ? (c.code || c.title) : 'a class'}`;
  });
  if (remainderCents > 0) parts.push(`${formatCents(remainderCents)} kept as credit`);
  return <p className="mt-2 font-semibold">{formatCents(cents)} will go: {parts.join(', ')}.</p>;
}
