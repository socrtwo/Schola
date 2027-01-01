/**
 * Add or change a person. Contact details (address, phone, email, emergency
 * contact), the birth date, accessibility needs, notes and sensitive custom
 * fields appear only for staff with people.viewContact (people.viewEmail: the
 * email address only); anything they cannot see is left as it was.
 */
import { useMemo, useState, type FormEvent } from 'react';
import { recordAudit } from '../../../core/audit';
import { ConflictError } from '../../../core/errors';
import { directoryRules, nextStudentNumbers, studentNumberTaken } from '../../../core/directory';
import type { MemberStatus, NewRecord, Person, RecordPatch } from '../../../core/model';
import { personName as corePersonName, possibleDuplicate, samePerson } from '../../../core/people';
import { useAction, useAuth, useCanSeeEmail, usePermission, useSettings, useStore } from '../../../core/react';
import { isISODate, isValidEmail, localISODate, phoneDigits } from '../../../core/text';
import { CheckboxField, Modal, Notice, SelectField, TextAreaField, TextField, useToast } from '../../../ui';
import { CustomFieldInput, collectCustom, customToText } from './CustomFields';
import { livesInside, MEMBER_STATUS_LABELS, personDetail, personName, useFocusFirstInvalid, visibleCustomFields } from './shared';

interface Props {
  /** The record to change, or null to add a new person. */
  person: Person | null;
  /** Everyone (for the "already here?" check when adding). */
  people: readonly Person[];
  onClose: () => void;
  onSaved: (p: Person) => void;
  /** Open another person's record (offered when they are already here). */
  onOpenPerson?: (id: string) => void;
}

interface Draft {
  firstName: string; lastName: string; studentNumber: string; email: string; phone: string; cellPhone: string; building: string; unit: string; street: string; city: string; state: string; zip: string;
  birthDate: string; memberStatus: MemberStatus; memberSince: string; emergencyContactName: string; emergencyContactPhone: string;
  accessibilityNeeds: string; howHeard: string; notes: string; prefEmail: boolean; prefSms: boolean; prefMail: boolean; prefNews: boolean; unlisted: boolean;
}

function draftFrom(p: Person | null): Draft {
  return {
    firstName: p?.firstName ?? '', lastName: p?.lastName ?? '', studentNumber: p?.studentNumber ?? '', email: p?.email ?? '', phone: p?.phone ?? '',
    cellPhone: p?.cellPhone ?? '', building: p?.building ?? '', unit: p?.unit ?? '',
    street: p?.street ?? '', city: p?.city ?? '', state: p?.state ?? '', zip: p?.zip ?? '',
    birthDate: p?.birthDate ?? '', memberStatus: p?.memberStatus ?? 'non-member', memberSince: p?.memberSince ?? '',
    emergencyContactName: p?.emergencyContactName ?? '', emergencyContactPhone: p?.emergencyContactPhone ?? '',
    accessibilityNeeds: p?.accessibilityNeeds ?? '', howHeard: p?.howHeard ?? '', notes: p?.notes ?? '',
    prefEmail: p?.contactPrefs?.email ?? true, prefSms: p?.contactPrefs?.sms ?? false, prefMail: p?.contactPrefs?.mail ?? true, prefNews: p?.contactPrefs?.weekly !== false, unlisted: !!p?.unlisted,
  };
}

export function PersonForm({ person, people, onClose, onSaved, onOpenPerson }: Props) {
  const store = useStore();
  const { user } = useAuth();
  const toast = useToast();
  const run = useAction();
  const showContact = usePermission('people.viewContact');
  // Email addresses only, for people.viewEmail without people.viewContact.
  const showEmail = useCanSeeEmail();
  const { data: settings } = useSettings();
  const fields = useMemo(() => visibleCustomFields(settings, 'person', showContact), [settings, showContact]);

  const [base, setBase] = useState<Person | null>(person);
  const [d, setD] = useState<Draft>(() => draftFrom(person));
  const [custom, setCustom] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map(f => [f.key, customToText(f, person?.custom?.[f.key])])));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  /** Same-name records shown as a warning; adding again confirms it is someone else. */
  const [lookAlikes, setLookAlikes] = useState<Person[] | null>(null);
  const [formRef, focusFirstInvalid] = useFocusFirstInvalid();
  const editing = !!base;
  const directory = directoryRules(settings);
  const inside = livesInside(settings, base);
  const buildings = [...new Set([...directory.buildings, base?.building ?? ''])].filter(Boolean);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setD(x => ({ ...x, [k]: v }));
    if (errors[k]) setErrors(e => ({ ...e, [k]: '' }));
    if (k === 'firstName' || k === 'lastName' || k === 'email' || k === 'phone' || k === 'cellPhone') setLookAlikes(null);
  };

  const live = people.filter(p => !p.mergedIntoId && p.id !== base?.id);
  const identity = { firstName: d.firstName.trim(), lastName: d.lastName.trim(), email: d.email, phone: d.phone, cellPhone: d.cellPhone };
  // Adding someone who is already here by the identity rule (same name and email or phone).
  const already = !editing ? live.find(p => samePerson(p, identity)) : undefined;

  const nextNumber = useMemo(() => nextStudentNumbers(directory.studentNumberPattern, people, 1)[0] ?? null, [directory.studentNumberPattern, people]);

  const validate = (): { errors: Record<string, string>; custom: ReturnType<typeof collectCustom> } => {
    const e: Record<string, string> = {};
    if (!d.firstName.trim()) e.firstName = 'Enter the first name.';
    if (!d.lastName.trim()) e.lastName = 'Enter the last name.';
    const taken = studentNumberTaken(d.studentNumber, people, base?.id);
    if (taken) e.studentNumber = `${personName(taken)} has this student ID already.`;
    if (showEmail && d.email.trim() && !isValidEmail(d.email)) e.email = 'This is not an email address. It should look like name@example.org.';
    if (showContact) {
      if (d.phone.trim() && phoneDigits(d.phone).length < 7) e.phone = 'Enter the whole phone number, with the area code.';
      if (d.cellPhone.trim() && phoneDigits(d.cellPhone).length < 7) e.cellPhone = 'Enter the whole phone number, with the area code.';
      if (d.emergencyContactPhone.trim() && phoneDigits(d.emergencyContactPhone).length < 7) {
        e.emergencyContactPhone = 'Enter the whole phone number, with the area code.';
      }
    }
    if (d.birthDate && !isISODate(d.birthDate)) e.birthDate = 'Enter a real date, or leave it blank.';
    else if (d.birthDate && d.birthDate > localISODate()) e.birthDate = 'The date of birth cannot be in the future.';
    if (d.memberSince && !isISODate(d.memberSince)) e.memberSince = 'Enter a real date, or leave it blank.';
    const c = collectCustom(fields, custom, base?.custom ?? {});
    for (const [k, msg] of Object.entries(c.errors)) e[`custom.${k}`] = msg;
    return { errors: e, custom: c };
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (saving) return;
    const v = validate();
    setErrors(v.errors);
    if (Object.keys(v.errors).length > 0) { focusFirstInvalid(); return; }
    if (already) return;
    if (!editing && lookAlikes === null) {
      const similar = live.filter(p => possibleDuplicate(p, identity));
      if (similar.length > 0) { setLookAlikes(similar); return; }
    }

    // A new record leaves blank text out; a change stores '' so a cleared detail really is cleared.
    const opt = (s: string): string | undefined => (s.trim() ? s.trim() : editing ? '' : undefined);
    const common = {
      firstName: d.firstName.trim(), lastName: d.lastName.trim(), studentNumber: opt(d.studentNumber),
      memberStatus: d.memberStatus, memberSince: d.memberSince || null, howHeard: opt(d.howHeard),
      contactPrefs: { email: d.prefEmail, sms: d.prefSms, mail: d.prefMail, ...(d.prefNews ? {} : { weekly: false }) },
      custom: v.custom.values,
      ...(d.unlisted !== !!base?.unlisted ? { unlisted: d.unlisted } : {}),
    };
    const contact = showContact ? {
      email: opt(d.email), phone: opt(d.phone), cellPhone: opt(d.cellPhone), building: opt(d.building), unit: opt(d.unit), street: opt(d.street), city: opt(d.city), state: opt(d.state), zip: opt(d.zip),
      emergencyContactName: opt(d.emergencyContactName), emergencyContactPhone: opt(d.emergencyContactPhone),
      birthDate: d.birthDate || null, accessibilityNeeds: opt(d.accessibilityNeeds), notes: opt(d.notes),
    } : showEmail ? { email: opt(d.email) } : {};

    setSaving(true);
    setFailure(null);
    const out = await run(async () => {
      if (base) {
        const patch: RecordPatch<Person> = { ...common, ...contact };
        let saved: Person;
        try {
          saved = await store.collection('people').update(base.id, patch, { expectedVersion: base.version });
        } catch (err) {
          if (err instanceof ConflictError) setConflict(true);
          throw err;
        }
        await recordAudit(store, user, { action: 'update', collection: 'people', recordId: saved.id, summary: `Changed the details of ${corePersonName(saved)}.` });
        return saved;
      }
      const rec: NewRecord<Person> = { birthDate: null, ...common, ...contact, mergedIntoId: null };
      for (const k of Object.keys(rec) as (keyof typeof rec)[]) if (rec[k] === undefined) delete rec[k];
      const saved = await store.collection('people').insert(rec);
      await recordAudit(store, user, { action: 'create', collection: 'people', recordId: saved.id, summary: `Added ${corePersonName(saved)}.` });
      return saved;
    });
    setSaving(false);
    if (out.ok && out.value) {
      toast.success(editing ? `Saved the changes to ${personName(out.value)}.` : `Added ${personName(out.value)}.`);
      onSaved(out.value);
    } else {
      setFailure(out.error ?? 'Nothing was saved.');
    }
  };

  const reload = async () => {
    if (!base) return;
    const out = await run(() => store.collection('people').get(base.id));
    if (out.ok && out.value) {
      setBase(out.value);
      setD(draftFrom(out.value));
      setCustom(Object.fromEntries(fields.map(f => [f.key, customToText(f, out.value!.custom?.[f.key])])));
      setConflict(false);
      setFailure(null);
      setErrors({});
    } else {
      setFailure(out.error ?? 'That record could not be loaded.');
    }
  };

  const title = editing ? `Change details: ${personName(base)}` : 'Add a person';
  return (
    <Modal
      title={title}
      onClose={onClose}
      size="lg"
      dismissible={!saving}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" form="person-form" className="btn-primary" disabled={saving || !!already}>
            {saving ? 'Saving…' : lookAlikes ? 'Add as a different person' : editing ? 'Save changes' : 'Add person'}
          </button>
        </>
      }
    >
      <form id="person-form" ref={formRef} onSubmit={submit} noValidate className="space-y-6">
        {failure && (
          <Notice
            tone="danger"
            title="Not saved"
            action={conflict ? <button type="button" className="btn-secondary" onClick={reload}>Load the latest version</button> : undefined}
          >
            {failure} {conflict
              ? 'Your changes are still in the form. Loading the latest version replaces them with what is saved now.'
              : 'What you entered is still here.'}
          </Notice>
        )}
        {already && (
          <Notice
            tone="warning"
            title="This person is already in the directory"
            action={onOpenPerson ? <button type="button" className="btn-secondary" onClick={() => onOpenPerson(already.id)}>Open {personName(already)}</button> : undefined}
          >
            {personName(already)} ({personDetail(already, showContact, showEmail)}) has the same name and the same email or phone.
            Open that record instead of adding them again.
          </Notice>
        )}
        {lookAlikes && lookAlikes.length > 0 && (
          <Notice tone="warning" title="Someone similar is already in the directory">
            <ul className="list-disc pl-6">
              {lookAlikes.map(p => <li key={p.id}>{personName(p)} ({personDetail(p, showContact, showEmail)})</li>)}
            </ul>
            <p className="mt-1">
              If this is a different person, press “Add as a different person”. If it is the same person, cancel and
              open their record instead.
            </p>
          </Notice>
        )}

        <fieldset className="space-y-4">
          <legend className="text-lg font-semibold text-gray-900">Name</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="First name" autoComplete="off" value={d.firstName} onChange={e => set('firstName', e.target.value)} error={errors.firstName} />
            <TextField label="Last name" autoComplete="off" value={d.lastName} onChange={e => set('lastName', e.target.value)} error={errors.lastName} />
          </div>
          <TextField label="Student ID" optional autoComplete="off" className="sm:max-w-xs" value={d.studentNumber} onChange={e => set('studentNumber', e.target.value)} error={errors.studentNumber}
            help={nextNumber && nextNumber !== d.studentNumber.trim() ? `The next free one is ${nextNumber}.` : undefined} />
          {nextNumber && !d.studentNumber.trim() && (
            <button type="button" className="btn-secondary" onClick={() => set('studentNumber', nextNumber)}>Give them {nextNumber}</button>
          )}
        </fieldset>

        {!showContact && showEmail && (
          <fieldset className="space-y-4">
            <legend className="text-lg font-semibold text-gray-900">Email address</legend>
            <TextField label="Email" type="email" optional autoComplete="off" value={d.email} onChange={e => set('email', e.target.value)} error={errors.email} />
          </fieldset>
        )}
        {showContact && (
          <fieldset className="space-y-4">
            <legend className="text-lg font-semibold text-gray-900">Contact details</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Email" type="email" optional autoComplete="off" value={d.email} onChange={e => set('email', e.target.value)} error={errors.email} />
              <TextField label="Phone" type="tel" optional autoComplete="off" value={d.phone} onChange={e => set('phone', e.target.value)} error={errors.phone} />
              <TextField label="Cell phone" type="tel" optional autoComplete="off" value={d.cellPhone} onChange={e => set('cellPhone', e.target.value)} error={errors.cellPhone} />
            </div>
            {inside && (
              <div className="grid gap-4 sm:grid-cols-2">
                {buildings.length > 0 ? (
                  <SelectField label="Building" value={d.building} onChange={e => set('building', e.target.value)}>
                    <option value="">Not recorded</option>
                    {buildings.map(b => <option key={b} value={b}>{b}</option>)}
                  </SelectField>
                ) : <TextField label="Building" optional autoComplete="off" value={d.building} onChange={e => set('building', e.target.value)} />}
                <TextField label="Unit" optional autoComplete="off" value={d.unit} onChange={e => set('unit', e.target.value)} />
              </div>
            )}
            <TextField label="Street address" optional autoComplete="off" value={d.street} onChange={e => set('street', e.target.value)} />
            <div className="grid gap-4 sm:grid-cols-3">
              <TextField label="City" optional autoComplete="off" value={d.city} onChange={e => set('city', e.target.value)} />
              <TextField label="State" optional autoComplete="off" value={d.state} onChange={e => set('state', e.target.value)} />
              <TextField label="ZIP code" optional autoComplete="off" inputMode="numeric" value={d.zip} onChange={e => set('zip', e.target.value)} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Emergency contact" optional autoComplete="off" value={d.emergencyContactName} onChange={e => set('emergencyContactName', e.target.value)} />
              <TextField label="Emergency contact phone" type="tel" optional autoComplete="off" value={d.emergencyContactPhone} onChange={e => set('emergencyContactPhone', e.target.value)} error={errors.emergencyContactPhone} />
            </div>
          </fieldset>
        )}

        <fieldset className="space-y-3">
          <legend className="text-lg font-semibold text-gray-900">How they like to be contacted</legend>
          <CheckboxField label="By email" checked={d.prefEmail} onChange={e => set('prefEmail', e.target.checked)} />
          <CheckboxField label="The weekly email and other news" help="Without the tick they still get the emails about their own registrations." disabled={!d.prefEmail}
            checked={d.prefEmail && d.prefNews} onChange={e => set('prefNews', e.target.checked)} />
          <CheckboxField label="By text message" checked={d.prefSms} onChange={e => set('prefSms', e.target.checked)} />
          <CheckboxField label="By mail" checked={d.prefMail} onChange={e => set('prefMail', e.target.checked)} />
        </fieldset>

        {(directory.enabled || d.unlisted) && (
          <CheckboxField label="Leave out of the online registration list" help="For anyone who does not want to be found on the website. They register with the paper form or at the office."
            checked={d.unlisted} onChange={e => set('unlisted', e.target.checked)} />
        )}

        <fieldset className="space-y-4">
          <legend className="text-lg font-semibold text-gray-900">Membership and other details</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField label="Membership" value={d.memberStatus} onChange={e => set('memberStatus', e.target.value as MemberStatus)}>
              {(Object.keys(MEMBER_STATUS_LABELS) as MemberStatus[]).map(s => <option key={s} value={s}>{MEMBER_STATUS_LABELS[s]}</option>)}
            </SelectField>
            <TextField label="Member since" type="date" optional value={d.memberSince} onChange={e => set('memberSince', e.target.value)} error={errors.memberSince} />
            {showContact && <TextField label="Date of birth" type="date" optional value={d.birthDate} onChange={e => set('birthDate', e.target.value)} error={errors.birthDate} />}
            <TextField label="How they heard about us" optional value={d.howHeard} onChange={e => set('howHeard', e.target.value)} />
          </div>
          {showContact && <TextAreaField label="Accessibility needs" optional help="For example: needs a ground-floor room, or large-print handouts." value={d.accessibilityNeeds} onChange={e => set('accessibilityNeeds', e.target.value)} />}
          {showContact && <TextAreaField label="Notes" optional value={d.notes} onChange={e => set('notes', e.target.value)} />}
        </fieldset>

        {fields.length > 0 && (
          <fieldset className="space-y-4">
            <legend className="text-lg font-semibold text-gray-900">More details</legend>
            {fields.map(f => (
              <CustomFieldInput
                key={f.key}
                def={f}
                value={custom[f.key] ?? ''}
                onChange={t => { setCustom(c => ({ ...c, [f.key]: t })); setErrors(e => ({ ...e, [`custom.${f.key}`]: '' })); }}
                error={errors[`custom.${f.key}`]}
              />
            ))}
          </fieldset>
        )}
      </form>
    </Modal>
  );
}
