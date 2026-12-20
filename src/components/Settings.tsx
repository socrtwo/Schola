import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Building2, Type } from 'lucide-react';
import type { Settings, TextScale } from '../domain/types';
import { useDb } from '../store/hooks';
import { updateSettings } from '../store/misc';
import { Notice, PageHeader, TextAreaField, TextField, useSave } from '../ui';

const SCALES: { id: TextScale; label: string; sample: string }[] = [
  { id: 'normal', label: 'Standard', sample: 'text-base' },
  { id: 'large', label: 'Large', sample: 'text-lg' },
  { id: 'xlarge', label: 'Extra large', sample: 'text-xl' },
];

type OrgForm = Pick<Settings, 'orgName' | 'orgTagline' | 'helpPhone' | 'termLabel' | 'mailingAddress' | 'defaultState' | 'preparerName'>
  & { reminderCadenceDays: string };

function formFrom(s: Settings): OrgForm {
  return {
    orgName: s.orgName, orgTagline: s.orgTagline, helpPhone: s.helpPhone, termLabel: s.termLabel,
    mailingAddress: s.mailingAddress, defaultState: s.defaultState, preparerName: s.preparerName,
    reminderCadenceDays: String(s.reminderCadenceDays),
  };
}

export default function SettingsPage() {
  const db = useDb();
  const save = useSave();
  const [form, setForm] = useState<OrgForm>(() => formFrom(db.settings));
  const [errors, setErrors] = useState<Partial<Record<keyof OrgForm, string>>>({});
  const [dirty, setDirty] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  // Pick up changes made elsewhere (another window, a restore) while nothing is being edited here.
  useEffect(() => {
    if (!dirty) setForm(formFrom(db.settings));
  }, [db.settings, dirty]);

  const set = <K extends keyof OrgForm>(key: K, value: OrgForm[K]) => {
    setForm(f => ({ ...f, [key]: value }));
    setErrors(e => ({ ...e, [key]: undefined }));
    setDirty(true);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const problems: Partial<Record<keyof OrgForm, string>> = {};
    const cadence = Number(form.reminderCadenceDays.trim());
    if (!/^\d+$/.test(form.reminderCadenceDays.trim()) || cadence < 1 || cadence > 60) {
      problems.reminderCadenceDays = 'Enter a whole number of days from 1 to 60.';
    }
    const state = form.defaultState.trim().toUpperCase();
    if (state && !/^[A-Z]{2}$/.test(state)) problems.defaultState = 'Use the two-letter abbreviation, for example OH, or leave it blank.';
    setErrors(problems);
    const first = (Object.keys(problems) as (keyof OrgForm)[])[0];
    if (first) {
      formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }
    const out = save(d => updateSettings(d, {
      orgName: form.orgName, orgTagline: form.orgTagline, helpPhone: form.helpPhone, termLabel: form.termLabel,
      mailingAddress: form.mailingAddress, defaultState: state, preparerName: form.preparerName,
      reminderCadenceDays: cadence,
    }), 'Settings saved.');
    if (out.ok) setDirty(false);
  };

  const chooseScale = (textScale: TextScale) => {
    save(d => updateSettings(d, { textScale }), 'Text size changed.');
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader
        title="Settings"
        description="Details about your school that appear on registration pages, printed forms, posters and reports. They are stored on this device only."
      />

      <section aria-labelledby="settings-text" className="card space-y-4">
        <h2 id="settings-text" className="text-xl font-semibold text-gray-900 flex items-center gap-2">
          <Type className="w-6 h-6 text-blue-800" aria-hidden="true" /> Text size
        </h2>
        <fieldset>
          <legend className="field-label">Size of text and buttons on this device</legend>
          <p className="field-help">Takes effect straight away, on every page including public registration.</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-2">
            {SCALES.map(s => {
              const checked = db.settings.textScale === s.id;
              return (
                <label key={s.id}
                  className={`flex items-center gap-3 p-3 rounded-lg border-2 cursor-pointer ${checked ? 'border-blue-700 bg-blue-50' : 'border-gray-400 bg-white'}`}>
                  <input type="radio" name="textScale" className="w-5 h-5" checked={checked} onChange={() => chooseScale(s.id)} />
                  <span className={`${s.sample} font-semibold text-gray-900`}>{s.label}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      </section>

      <form ref={formRef} onSubmit={submit} noValidate className="card space-y-4" aria-labelledby="settings-org">
        <h2 id="settings-org" className="text-xl font-semibold text-gray-900 flex items-center gap-2">
          <Building2 className="w-6 h-6 text-blue-800" aria-hidden="true" /> Your school
        </h2>
        <p className="text-gray-800">
          Every field is optional. Anything left blank is simply left off the pages and printed documents.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <TextField label="School or program name" name="orgName" optional value={form.orgName}
            onChange={e => set('orgName', e.target.value)} autoComplete="organization" />
          <TextField label="Short description" name="orgTagline" optional value={form.orgTagline}
            help="Shown under the name, for example “Continuing education for adults”."
            onChange={e => set('orgTagline', e.target.value)} />
          <TextField label="Current term" name="termLabel" optional value={form.termLabel}
            help="For example “Fall 2026”. New offerings start with this term."
            onChange={e => set('termLabel', e.target.value)} />
          <TextField label="Help phone number" name="helpPhone" optional value={form.helpPhone} type="tel"
            help="Shown to people registering, so they can call for help."
            onChange={e => set('helpPhone', e.target.value)} />
        </div>
        <TextAreaField label="Mailing address for paper forms" name="mailingAddress" optional rows={3} value={form.mailingAddress}
          help="Printed on the blank registration form so people know where to send it."
          onChange={e => set('mailingAddress', e.target.value)} />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <TextField label="Usual state" name="defaultState" optional value={form.defaultState} maxLength={2}
            help="Pre-filled on registration addresses." error={errors.defaultState}
            onChange={e => set('defaultState', e.target.value)} />
          <TextField label="Usual deposit preparer" name="preparerName" optional value={form.preparerName}
            help="Pre-filled when a deposit batch is made."
            onChange={e => set('preparerName', e.target.value)} />
          <TextField label="Days between reminders" name="reminderCadenceDays" inputMode="numeric" value={form.reminderCadenceDays}
            help="How often the Reminders page suggests contacting classes." error={errors.reminderCadenceDays}
            onChange={e => set('reminderCadenceDays', e.target.value)} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn-primary">Save settings</button>
          {dirty && <span className="text-amber-900 font-medium" role="status">You have changes that are not saved yet.</span>}
        </div>
      </form>

      <Notice tone="info" title="About sign-in and sharing">
        <p>
          Schola has no user accounts or passwords. Anyone who can open it on this device can see and change the records,
          so protect the device itself with its own password or screen lock. Records are not shared with other
          computers; to move them, use <Link to="/data" className="underline font-semibold">Data &amp; Backup</Link>.
        </p>
      </Notice>
    </div>
  );
}
