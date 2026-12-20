import { useId, useMemo, useState } from 'react';
import { formatDate, fullName, isISODate, isValidEmail, localISODate, phoneDigits } from '../../domain/text';
import type { Db, Student } from '../../domain/types';
import { addStudent, findStudentMatches, studentUsage, updateStudent, type StudentInput } from '../../store/students';
import { ConfirmDialog, Modal, Notice, SelectField, TextAreaField, TextField, useSave } from '../../ui';
import { personDetail, personName, plural, useFocusFirstInvalid } from './shared';

type Field = 'firstName' | 'lastName' | 'email' | 'phone' | 'street' | 'city' | 'state' | 'zip'
  | 'dob' | 'gender' | 'education' | 'notes';
type Values = Record<Field, string>;

const GENDERS = ['Female', 'Male', 'Other'];

function valuesOf(s: Partial<StudentInput> | undefined): Values {
  return {
    firstName: s?.firstName ?? '', lastName: s?.lastName ?? '', email: s?.email ?? '', phone: s?.phone ?? '',
    street: s?.street ?? '', city: s?.city ?? '', state: s?.state ?? '', zip: s?.zip ?? '',
    dob: s?.dob ?? '', gender: s?.gender ?? '', education: s?.education ?? '', notes: s?.notes ?? '',
  };
}

const BASIS: Record<'email' | 'phone' | 'dob', string> = {
  email: 'same email address', phone: 'same phone number', dob: 'same date of birth',
};

interface Props {
  db: Db;
  /** The record being corrected. Omit to add a new person. */
  student?: Student;
  onClose: () => void;
  onSaved: (student: Student) => void;
  /** Open an existing record instead of adding a new one (offered when the name is already in the directory). */
  onOpenExisting?: (studentId: string) => void;
}

/**
 * Add a person to the directory, or correct their details. A shared name is
 * never treated as the same person, and never added twice without a question:
 * when the name is already in the directory the form says so as it is typed,
 * and before saving it asks whether to open the existing record or add a
 * separate person. Nothing is ever merged here.
 */
export function PersonForm({ db, student, onClose, onSaved, onOpenExisting }: Props) {
  const formId = useId();
  const save = useSave();
  const [values, setValues] = useState<Values>(() => valuesOf(student));
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formRef, focusFirstInvalid] = useFocusFirstInvalid();
  // Asked before adding someone whose name is already in the directory.
  const [askSamePerson, setAskSamePerson] = useState(false);
  // Once something has been typed, a stray click outside the window or the Escape key no longer discards it.
  const [dirty, setDirty] = useState(false);
  const adding = !student;

  const set = (field: Field) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const value = e.target.value;
    setValues(v => ({ ...v, [field]: value }));
    setErrors(er => (er[field] ? { ...er, [field]: undefined } : er));
    setDirty(true);
  };

  // Everyone else who already has this name, and whether a second detail agrees too.
  const sameName = useMemo(() => {
    const found = findStudentMatches(db, {
      firstName: values.firstName, lastName: values.lastName, email: values.email, phone: values.phone, dob: values.dob,
    });
    const strong = new Map(found.strong.map(m => [m.student.id, m.basis]));
    return found.sameName
      .filter(s => s.id !== student?.id)
      .map(s => ({ person: s, basis: strong.get(s.id), usage: studentUsage(db, s.id) }));
  }, [db, student?.id, values.firstName, values.lastName, values.email, values.phone, values.dob]);

  const validate = (): Partial<Record<Field, string>> => {
    const problems: Partial<Record<Field, string>> = {};
    if (!values.firstName.trim() && !values.lastName.trim()) {
      problems.firstName = 'Enter at least a first or last name.';
    }
    if (values.email.trim() && !isValidEmail(values.email)) {
      problems.email = 'That email address does not look right. It should look like name@example.org.';
    }
    if (values.phone.trim() && phoneDigits(values.phone).length < 7) {
      problems.phone = 'That phone number looks too short. Enter it with the area code, for example 555-555-0100.';
    }
    if (values.dob) {
      if (!isISODate(values.dob)) problems.dob = 'The date of birth is not a real date.';
      else if (values.dob > localISODate()) problems.dob = 'The date of birth cannot be in the future.';
    }
    return problems;
  };

  const commit = () => {
    const input: StudentInput = { ...values };
    const out = student
      ? save(d => updateStudent(d, student.id, input), s => `Saved the changes to ${personName(s)}.`)
      : save(d => addStudent(d, input), s => `Added ${personName(s)} to the directory.`);
    // If the device refused the save, the question closes and the form stays as it was typed.
    setAskSamePerson(false);
    if (out.ok) onSaved(out.value);
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const problems = validate();
    setErrors(problems);
    if (Object.values(problems).some(Boolean)) { focusFirstInvalid(); return; }
    if (adding && sameName.length > 0) { setAskSamePerson(true); return; }
    commit();
  };

  const genderOptions = values.gender && !GENDERS.includes(values.gender) ? [...GENDERS, values.gender] : GENDERS;
  const typedName = fullName({ firstName: values.firstName.trim(), lastName: values.lastName.trim() });

  return (
    <>
      <Modal
        title={adding ? 'Add a person' : `Edit ${personName(student)}`}
        onClose={onClose}
        size="lg"
        dismissible={!dirty}
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" form={formId} className="btn-primary">{adding ? 'Add person' : 'Save changes'}</button>
          </>
        }
      >
        <form id={formId} ref={formRef} onSubmit={onSubmit} noValidate className="space-y-4">
          <p className="text-base text-gray-800">
            Only a name is required. Fill in what you know; the rest can be added later. An email, phone
            number or date of birth helps tell apart people who share a name.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="First name" value={values.firstName} onChange={set('firstName')} error={errors.firstName}
              autoComplete="off" required={false} data-autofocus
            />
            <TextField
              label="Last name" value={values.lastName} onChange={set('lastName')} error={errors.lastName}
              autoComplete="off" required={false}
            />
          </div>

          {/* Always present so screen readers announce the warning when it appears. */}
          <div aria-live="polite">
            {sameName.length > 0 && (
              <Notice
                tone="warning"
                title={adding
                  ? `${plural(sameName.length, 'person', 'people')} in the directory already ${sameName.length === 1 ? 'has' : 'have'} this name`
                  : `${plural(sameName.length, 'other record has', 'other records have')} this name`}
              >
                <ul className="mt-1 space-y-2">
                  {sameName.map(({ person, basis, usage }) => (
                    <li key={person.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <span className="min-w-0 break-words">
                        <strong>{personName(person)}</strong> — {personDetail(person)}
                        {person.dob ? ` · born ${formatDate(person.dob)}` : ''}
                        {` · ${plural(usage.enrollments, 'class', 'classes')}, ${plural(usage.payments, 'payment')}`}
                        {basis && <strong className="block">This may be the same person: {BASIS[basis]}.</strong>}
                      </span>
                      {onOpenExisting && (
                        <button type="button" className="btn-secondary" onClick={() => onOpenExisting(person.id)}>
                          Open this record instead<span className="sr-only">: {personName(person)}, {personDetail(person)}</span>
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
                <p className="mt-2">
                  {adding ? (
                    <>
                      Is this the same person? If so, open their record instead of adding them again.
                      Two people can share a name, so nothing is merged automatically: if you
                      add this person, a <strong>new, separate record</strong> is created.
                    </>
                  ) : (
                    <>
                      Two people can share a name. The records stay separate unless you merge them
                      under “Possible duplicates”.
                    </>
                  )}
                </p>
              </Notice>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Email" type="email" inputMode="email" optional value={values.email} onChange={set('email')}
              error={errors.email} autoComplete="off" autoCapitalize="none" spellCheck={false}
            />
            <TextField
              label="Phone" type="tel" inputMode="tel" optional value={values.phone} onChange={set('phone')}
              error={errors.phone} autoComplete="off"
            />
          </div>
          <TextField label="Street address" optional value={values.street} onChange={set('street')} autoComplete="off" />
          <div className="grid gap-4 sm:grid-cols-3">
            <TextField label="City" optional value={values.city} onChange={set('city')} autoComplete="off" />
            <TextField label="State" optional value={values.state} onChange={set('state')} autoComplete="off" />
            <TextField label="ZIP code" optional value={values.zip} onChange={set('zip')} autoComplete="off" inputMode="numeric" />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <TextField
              label="Date of birth" type="date" optional value={values.dob} onChange={set('dob')} error={errors.dob}
              max={localISODate()} autoComplete="off"
            />
            <SelectField label="Gender" optional value={values.gender} onChange={set('gender')}>
              <option value="">Not recorded</option>
              {genderOptions.map(g => <option key={g} value={g}>{g}</option>)}
            </SelectField>
            <TextField label="Education" optional value={values.education} onChange={set('education')} autoComplete="off" />
          </div>
          <TextAreaField
            label="Notes" optional value={values.notes} onChange={set('notes')}
            help="For staff only, for example “prefers phone calls”."
          />
        </form>
      </Modal>

      {askSamePerson && (
        <ConfirmDialog
          title="Someone with this name is already in the directory"
          confirmLabel="Add as a separate person"
          cancelLabel="Go back"
          onCancel={() => setAskSamePerson(false)}
          onConfirm={commit}
        >
          <p>
            <strong>Is this the same person?</strong>{' '}
            {sameName.length === 1
              ? `The directory already has a record for ${typedName}:`
              : `The directory already has ${sameName.length} records for ${typedName}:`}
          </p>
          <ul className="space-y-3">
            {sameName.map(({ person, basis, usage }) => (
              <li key={person.id} className="rounded-lg border border-gray-300 px-3 py-2">
                <p className="break-words">
                  <strong>{personName(person)}</strong> — {personDetail(person)}
                  {person.dob ? ` · born ${formatDate(person.dob)}` : ''}
                  {` · ${plural(usage.enrollments, 'class', 'classes')}, ${plural(usage.payments, 'payment')}`}
                </p>
                {basis && <p className="font-semibold">This looks like the same person: {BASIS[basis]}.</p>}
                {onOpenExisting && (
                  <button type="button" className="btn-secondary mt-2" onClick={() => onOpenExisting(person.id)}>
                    Same person: open this record{' '}<span className="sr-only">for {personName(person)}, {personDetail(person)}</span>
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p>
            If this is somebody else who happens to share the name, add them as a separate person.
            Nothing is merged, and the existing {sameName.length === 1 ? 'record is' : 'records are'} not changed.
            {onOpenExisting && ' If you open an existing record instead, what you typed here is not saved.'}
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}
