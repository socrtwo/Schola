import { useEffect, useMemo, useState, type RefObject } from 'react';
import { Users } from 'lucide-react';
import { formatCents, sumCents } from '../../domain/money';
import { formatDate, formatPhone, fullName, normalizeName } from '../../domain/text';
import type { Db, Student } from '../../domain/types';
import { studentBalances } from '../../reports/finance';
import { courseById, enrollmentsOf } from '../../store/enrollments';
import { effectiveCents } from '../../store/payments';
import { mergeStudents, possibleDuplicates, studentUsage } from '../../store/students';
import { ConfirmDialog, DemoBadge, EmptyState, Modal, useSave } from '../../ui';
import { copyDb, personDetail, personName, plural, useFocusFirstInvalid } from './shared';

const groupKey = (group: Student[]): string => normalizeName(fullName(group[0]));

const FIELDS: { key: 'email' | 'phone' | 'street' | 'city' | 'state' | 'zip' | 'dob' | 'gender' | 'education' | 'notes'; label: string }[] = [
  { key: 'email', label: 'Email' }, { key: 'phone', label: 'Phone' }, { key: 'street', label: 'Street address' },
  { key: 'city', label: 'City' }, { key: 'state', label: 'State' }, { key: 'zip', label: 'ZIP code' },
  { key: 'dob', label: 'Date of birth' }, { key: 'gender', label: 'Gender' }, { key: 'education', label: 'Education' },
  { key: 'notes', label: 'Notes' },
];

function shown(s: Student, key: typeof FIELDS[number]['key']): string {
  const v = s[key] ?? '';
  if (key === 'phone') return formatPhone(v);
  if (key === 'dob') return v ? formatDate(v) : '';
  return v;
}

interface Props {
  db: Db;
  onOpenPerson: (studentId: string) => void;
  /** Attached to the list's heading, so the screen can move the keyboard here when it sends staff to this list. */
  headingRef: RefObject<HTMLHeadingElement>;
}

/**
 * People who share a name, for a registrar to look at. Nothing is merged
 * unless staff compare the records and say which one to keep.
 */
export function DuplicatesPanel({ db, onOpenPerson, headingRef }: Props) {
  const groups = useMemo(
    () => possibleDuplicates(db)
      .map(g => [...g].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)))
      .sort((a, b) => groupKey(a).localeCompare(groupKey(b))),
    [db],
  );
  const [openKey, setOpenKey] = useState<string | null>(null);
  const openGroup = openKey ? groups.find(g => groupKey(g) === openKey) : undefined;

  // Once a group's records have been merged into one, the group and its dialog are gone:
  // put the keyboard back at the top of the list instead of leaving it nowhere.
  useEffect(() => {
    if (openKey && !openGroup) { setOpenKey(null); headingRef.current?.focus(); }
  }, [openKey, openGroup, headingRef]);

  return (
    <section aria-labelledby="duplicates-heading" className="space-y-4">
      <div>
        <h2 id="duplicates-heading" ref={headingRef} tabIndex={-1} className="text-xl font-bold text-gray-900 outline-none">
          Possible duplicates
        </h2>
        <p className="text-base text-gray-800 mt-1 max-w-3xl">
          Each group below is two or more records with the same name. They may be one person entered twice,
          or they may genuinely be different people (a couple, a parent and child, or simply a common name).
          Compare the records and merge them only if you are sure. If they are different people, leave them
          as they are: nothing needs to be done.
        </p>
      </div>

      {groups.length === 0 ? (
        <EmptyState icon={<Users className="w-10 h-10" />} title="No possible duplicates">
          No two people in the directory share a name. When that happens, for example after a registration
          or an import, the records are listed here for you to compare.
        </EmptyState>
      ) : (
        <ul className="space-y-4">
          {groups.map(group => (
            <li key={groupKey(group)} className="card">
              <h3 className="text-lg font-semibold text-gray-900">
                {personName(group[0])} <span className="font-normal text-gray-800">({group.length} records)</span>
              </h3>
              <ul className="mt-2 divide-y divide-gray-200">
                {group.map((s, i) => {
                  const usage = studentUsage(db, s.id);
                  return (
                    <li key={s.id} className="py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                      <p className="text-base text-gray-900 min-w-0 break-words">
                        <span className="font-semibold">Record {i + 1}:</span> {personDetail(s)}
                        {s.dob ? ` · born ${formatDate(s.dob)}` : ''}
                        {` · ${plural(usage.enrollments, 'class', 'classes')}, ${plural(usage.payments, 'payment')}`}
                        {s.demo && <> <DemoBadge /></>}
                      </p>
                      <button type="button" className="btn-ghost" onClick={() => onOpenPerson(s.id)}>
                        Open record {i + 1}{' '}<span className="sr-only">for {personName(s)}, {personDetail(s)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <button type="button" className="btn-secondary mt-3" onClick={() => setOpenKey(groupKey(group))}>
                Compare and merge…{' '}<span className="sr-only">the records for {personName(group[0])}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {openGroup && (
        <MergeDialog
          key={openKey}
          db={db}
          group={openGroup}
          onClose={() => setOpenKey(null)}
        />
      )}
    </section>
  );
}

function MergeDialog({ db, group, onClose }: { db: Db; group: Student[]; onClose: () => void }) {
  const save = useSave();
  const [keepId, setKeepId] = useState('');
  const [removeId, setRemoveId] = useState('');
  const [errors, setErrors] = useState<{ keep?: string; remove?: string }>({});
  const [confirming, setConfirming] = useState(false);
  const [formRef, focusFirstInvalid] = useFocusFirstInvalid();
  const pair = group.length === 2;
  const label = (s: Student) => `Record ${group.indexOf(s) + 1}`;

  const keep = group.find(s => s.id === keepId);
  // With two records the other one is implied; with more, staff say which one to fold in.
  const remove = pair ? group.find(s => keep && s.id !== keep.id) : group.find(s => s.id === removeId && s.id !== keepId);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const problems: typeof errors = {};
    if (!keep) problems.keep = 'Choose which record to keep.';
    if (!pair && (!removeId || removeId === keepId)) problems.remove = 'Choose a different record to merge into the one you are keeping.';
    setErrors(problems);
    if (problems.keep || problems.remove) { focusFirstInvalid(); return; }
    setConfirming(true);
  };

  const doMerge = () => {
    if (!keep || !remove) return;
    const out = save(d => mergeStudents(d, keep.id, remove.id), `Merged the two records for ${personName(keep)}. One record remains.`);
    setConfirming(false);
    if (out.ok) { setKeepId(''); setRemoveId(''); }
  };

  const radio = 'h-6 w-6 shrink-0 cursor-pointer accent-blue-700';

  return (
    <>
      <Modal
        title={`Compare the records for ${personName(group[0])}`}
        onClose={onClose}
        size="xl"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={onClose}>Close without merging</button>
            <button type="submit" form="merge-form" className="btn-primary">Merge these records…</button>
          </>
        }
      >
        <div className="space-y-5">
          <p className="text-base text-gray-800">
            Look for details that agree (email, phone, address, date of birth). If these are different
            people, close this window: nothing will change and both records stay.
          </p>

          <div className="overflow-x-auto border border-gray-200 rounded-lg">
            <table className="w-full">
              <caption className="sr-only">The records side by side</caption>
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th scope="col" className="table-header">Detail</th>
                  {group.map(s => (
                    <th key={s.id} scope="col" className="table-header">
                      {label(s)} {s.demo && <DemoBadge />}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                <CompareRow label="Name" values={group.map(s => personName(s))} />
                {FIELDS.map(f => <CompareRow key={f.key} label={f.label} values={group.map(s => shown(s, f.key))} />)}
                <CompareRow
                  label="Added"
                  values={group.map(s => new Date(s.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }))}
                />
                <CompareRow
                  label="Current classes"
                  values={group.map(s => {
                    const titles = enrollmentsOf(db, s.id).map(e => courseById(db, e.courseId)?.title ?? 'a class');
                    return titles.length ? `${titles.length}: ${titles.join('; ')}` : '0';
                  })}
                />
                <CompareRow label="Payments" values={group.map(s => String(studentUsage(db, s.id).payments))} />
                <CompareRow label="Registrations" values={group.map(s => String(studentUsage(db, s.id).registrations))} />
                <CompareRow label="Attendance marks" values={group.map(s => String(studentUsage(db, s.id).attendanceMarks))} />
              </tbody>
            </table>
          </div>

          <form id="merge-form" ref={formRef} onSubmit={onSubmit} noValidate className="space-y-4">
            <fieldset aria-describedby={errors.keep ? 'merge-keep-error' : undefined}>
              <legend className="field-label">If this is the same person, which record do you want to keep?</legend>
              <p className="field-help">
                {pair
                  ? 'The other record will be merged into it and then removed.'
                  : 'Then choose which other record to merge into it. Merge one at a time.'}
              </p>
              {group.map(s => (
                <label key={s.id} className="flex min-h-[44px] items-center gap-3 text-base text-gray-900 cursor-pointer">
                  <input
                    type="radio" name="merge-keep" className={radio} checked={keepId === s.id}
                    aria-invalid={errors.keep ? true : undefined}
                    onChange={() => { setKeepId(s.id); setErrors(er => ({ ...er, keep: undefined })); }}
                  />
                  <span>Keep {label(s)} <span className="text-gray-800">({personDetail(s)})</span></span>
                </label>
              ))}
              {errors.keep && <p id="merge-keep-error" className="field-error">{errors.keep}</p>}
            </fieldset>

            {!pair && (
              <fieldset aria-describedby={errors.remove ? 'merge-remove-error' : undefined}>
                <legend className="field-label">Which record should be merged into it and removed?</legend>
                {group.map(s => (
                  <label key={s.id} className="flex min-h-[44px] items-center gap-3 text-base text-gray-900 cursor-pointer">
                    <input
                      type="radio" name="merge-remove" className={radio} checked={removeId === s.id} disabled={s.id === keepId}
                      aria-invalid={errors.remove ? true : undefined}
                      onChange={() => { setRemoveId(s.id); setErrors(er => ({ ...er, remove: undefined })); }}
                    />
                    <span>
                      Merge {label(s)} <span className="text-gray-800">({personDetail(s)})</span>
                      {s.id === keepId && ' — this is the record you are keeping'}
                    </span>
                  </label>
                ))}
                {errors.remove && <p id="merge-remove-error" className="field-error">{errors.remove}</p>}
              </fieldset>
            )}
          </form>
        </div>
      </Modal>

      {confirming && keep && remove && (
        <ConfirmDialog
          title="Merge these two records?"
          confirmLabel="Merge records"
          destructive
          onCancel={() => setConfirming(false)}
          onConfirm={doMerge}
        >
          <MergePlan db={db} keep={keep} remove={remove} keepLabel={label(keep)} removeLabel={label(remove)} />
        </ConfirmDialog>
      )}
    </>
  );
}

function CompareRow({ label, values }: { label: string; values: string[] }) {
  const filled = values.filter(Boolean);
  const differs = new Set(filled.map(v => v.trim().toLowerCase())).size > 1;
  return (
    <tr>
      <th scope="row" className="table-cell text-left font-semibold whitespace-nowrap">{label}</th>
      {values.map((v, i) => (
        <td key={i} className="table-cell break-words">
          {v ? <span className={differs ? 'font-semibold' : undefined}>{v}</span> : <span className="text-gray-700">Blank</span>}
          {v && differs && <span className="sr-only"> (differs)</span>}
        </td>
      ))}
    </tr>
  );
}

/**
 * Says exactly what a merge will do, in the order `mergeStudents` does it, and
 * what the kept record will look like afterwards (worked out by running the
 * merge on a private copy, so the description cannot drift from the real thing).
 */
function MergePlan({ db, keep, remove, keepLabel, removeLabel }: {
  db: Db; keep: Student; remove: Student; keepLabel: string; removeLabel: string;
}) {
  const usage = studentUsage(db, remove.id);
  const title = (courseId: string) => courseById(db, courseId)?.title ?? 'a class that no longer exists';
  const keptCourses = new Set(enrollmentsOf(db, keep.id).map(e => e.courseId));
  const theirs = enrollmentsOf(db, remove.id);
  const moving = theirs.filter(e => !keptCourses.has(e.courseId));
  const shared = theirs.filter(e => keptCourses.has(e.courseId));
  const payments = db.payments.filter(p => p.studentId === remove.id);
  const filled = FIELDS.filter(f => !keep[f.key] && remove[f.key]);
  const lost = FIELDS.filter(f => keep[f.key] && remove[f.key]
    && String(keep[f.key]).trim().toLowerCase() !== String(remove[f.key]).trim().toLowerCase());

  const after = useMemo(() => {
    const copy = copyDb(db);
    try { mergeStudents(copy, keep.id, remove.id); } catch { return null; }
    return {
      classes: enrollmentsOf(copy, keep.id).length,
      payments: copy.payments.filter(p => p.studentId === keep.id).length,
      balance: studentBalances(copy).find(r => r.student.id === keep.id),
    };
  }, [db, keep.id, remove.id]);

  return (
    <>
      <p>
        <strong>Keep:</strong> {keepLabel}, {personName(keep)} ({personDetail(keep)}).<br />
        <strong>Remove:</strong> {removeLabel}, {personName(remove)} ({personDetail(remove)}).
      </p>
      <p>{removeLabel} is removed from the directory, and everything recorded under it moves to {keepLabel}:</p>
      <ul className="list-disc pl-6 space-y-1">
        <li>
          {plural(moving.length, 'enrollment')}
          {moving.length > 0 ? `: ${moving.map(e => `“${title(e.courseId)}”`).join(', ')}` : ''}
        </li>
        <li>
          {plural(payments.length, 'payment')}
          {payments.length > 0 ? `, counting for ${formatCents(sumCents(payments.map(effectiveCents)))}` : ''}
        </li>
        <li>{plural(usage.registrations, 'registration')} and {plural(usage.attendanceMarks, 'attendance mark')}</li>
        {shared.length > 0 && (
          <li>
            Both are enrolled in {shared.map(e => `“${title(e.courseId)}”`).join(', ')}. Only the enrollment
            on {keepLabel} is kept there, so the seat and the fee are not counted twice.
          </li>
        )}
        {filled.length > 0 && (
          <li>
            Blank details on {keepLabel} are filled in from {removeLabel}:{' '}
            {filled.map(f => `${f.label.toLowerCase()} (${shown(remove, f.key)})`).join(', ')}.
          </li>
        )}
        {lost.length > 0 && (
          <li>
            Where the two differ, {keepLabel} wins. These details from {removeLabel} will be lost:{' '}
            {lost.map(f => `${f.label.toLowerCase()} (${shown(remove, f.key)})`).join(', ')}.
          </li>
        )}
      </ul>
      {after && (
        <p>
          Afterwards the one remaining record will have {plural(after.classes, 'class', 'classes')} and{' '}
          {plural(after.payments, 'payment')}
          {after.balance
            ? after.balance.balanceCents > 0
              ? `, and will owe ${formatCents(after.balance.balanceCents)}.`
              : after.balance.creditCents > 0
                ? `, with a credit of ${formatCents(after.balance.creditCents)}.`
                : ', with nothing owed.'
            : '.'}
        </p>
      )}
      <p><strong>This cannot be undone.</strong> If you are not sure they are the same person, cancel.</p>
    </>
  );
}
