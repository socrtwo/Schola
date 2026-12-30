/**
 * "Registration list" in the settings: people find themselves in the school's
 * own list (name, or building and unit) instead of typing their details, and
 * the lines at the top of the list that tick a whole group of events.
 */
import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { newId } from '../../../core/ids';
import type { DirectoryRules, OfferingKind, RegistrationPass } from '../../../core/model';
import type { FieldErrors } from '../../../core/settingsRules';
import { CheckboxField, TextAreaField, TextField } from '../../../ui';

export function DirectoryFields({ value, onChange, kinds, errors = {} }: {
  value: DirectoryRules;
  onChange: (next: DirectoryRules) => void;
  kinds: readonly OfferingKind[];
  errors?: FieldErrors;
}) {
  const set = <K extends keyof DirectoryRules>(k: K, v: DirectoryRules[K]) => onChange({ ...value, [k]: v });
  // Kept as typed, so that a new line can be started.
  const [buildings, setBuildings] = useState(value.buildings.join('\n'));
  const setPass = (i: number, patch: Partial<RegistrationPass>) => set('passes', value.passes.map((p, j) => (j === i ? { ...p, ...patch } : p)));

  return (
    <div className="space-y-6">
      <CheckboxField label="People register by finding themselves in the school’s list"
        help="They search by first and last name, or by building and unit, choose themselves, and tick what they want in one table. Turn this on only when the people of the school are already in Schola (People, Import from CSV)."
        checked={value.enabled} onChange={e => set('enabled', e.target.checked)} />
      <TextField label="What you call a person on the list" help="For example Resident or Student." value={value.personLabel} onChange={e => set('personLabel', e.target.value)} error={errors.personLabel} className="sm:max-w-xs" />
      <CheckboxField label="Somebody who is not on the list may register as a new person"
        help="They fill in the ordinary form. Without this, only people on the list can register online."
        checked={value.allowNew} onChange={e => set('allowNew', e.target.checked)} />
      <CheckboxField label="Ask for the last four digits of the phone number"
        help="Safer: without it, anyone who knows a name can see what that person is registered for, and register them. People without a phone number on file must then contact the office. Email addresses and phone numbers are always partly hidden."
        checked={value.phoneCheck} onChange={e => set('phoneCheck', e.target.checked)} />
      <TextAreaField label="Buildings" optional rows={5} help="One on each line. Without a list, people type the name of their building." value={buildings} error={errors.buildings}
        onChange={e => { setBuildings(e.target.value); set('buildings', e.target.value.split('\n').map(b => b.trim()).filter(Boolean)); }} />
      <TextField label="How new student IDs look" optional className="sm:max-w-xs" help="{n:0000} stands for the number: S{n:0000} gives S0001, S0002… Leave blank to type them by hand." autoComplete="off"
        value={value.studentNumberPattern} onChange={e => set('studentNumberPattern', e.target.value)} error={errors.studentNumberPattern} />
      <TextAreaField label="Instructions" optional rows={6} help="Shown when somebody presses “Instructions”. A line starting with - becomes a bullet point."
        value={value.instructions ?? ''} onChange={e => set('instructions', e.target.value || undefined)} />

      <section aria-labelledby="passes-heading" className="space-y-3">
        <h3 id="passes-heading" className="text-xl font-semibold text-gray-900">Lines that tick several events at once</h3>
        <p className="text-base text-gray-700">
          For example “001 All evening lectures”. They stand at the top of the list and on the printed form, and cost what the events cost together. When you type in a paper form, 001 works too. If the title ends with a number in brackets, for example “(7)”, Schola puts in how many events there are in the term.
        </p>
        <ul className="space-y-3">
          {value.passes.map((p, i) => (
            <li key={p.id} className="border border-gray-300 rounded-xl p-4 space-y-3 bg-white">
              <div className="grid gap-3 sm:grid-cols-[8rem_1fr_auto] sm:items-end">
                <TextField label={`Line ${i + 1}: number`} value={p.number} onChange={e => setPass(i, { number: e.target.value })} error={errors[`passes.${i}.number`]} autoComplete="off" />
                <TextField label="Title" value={p.title} onChange={e => setPass(i, { title: e.target.value })} error={errors[`passes.${i}.title`]} autoComplete="off" />
                <button type="button" className="btn-secondary" onClick={() => set('passes', value.passes.filter((_, j) => j !== i))} aria-label={`Remove the line ${p.number || i + 1}`}>
                  <Trash2 className="w-5 h-5" aria-hidden="true" /> Remove
                </button>
              </div>
              <fieldset>
                <legend className="field-label">Ticks all of these</legend>
                <div className="flex flex-wrap gap-x-6 gap-y-2">
                  {kinds.map(k => (
                    <CheckboxField key={k.key} label={k.label} checked={p.kinds.includes(k.key)}
                      onChange={e => setPass(i, { kinds: e.target.checked ? [...p.kinds, k.key] : p.kinds.filter(x => x !== k.key) })} />
                  ))}
                </div>
                {errors[`passes.${i}.kinds`] && <p role="alert" className="field-error">{errors[`passes.${i}.kinds`]}</p>}
              </fieldset>
            </li>
          ))}
        </ul>
        <button type="button" className="btn-secondary" onClick={() => set('passes', [...value.passes, { id: newId(), number: String(value.passes.length + 1).padStart(3, '0'), title: '', kinds: [] }])}>
          <Plus className="w-5 h-5" aria-hidden="true" /> Add a line
        </button>
      </section>

      <TextField label="Heading above what meets more than once" optional help="For example Day classes." value={value.classesHeading ?? ''} onChange={e => set('classesHeading', e.target.value || undefined)} />
      <TextAreaField label="Note under that heading" optional rows={3} help="For example what happens when a class is full." value={value.classesNote ?? ''} onChange={e => set('classesNote', e.target.value || undefined)} />
    </div>
  );
}
