import { useRef, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { CustomFieldDef, CustomFieldEntity, CustomFieldType } from '../../../core/model';
import { hasErrors, keyFromLabel, validateCustomField, type FieldErrors } from '../../../core/settingsRules';
import { CheckboxField, ConfirmDialog, EmptyState, Modal, SelectField, TextAreaField, TextField } from '../../../ui';
import { ErrorSummary, WholeNumberField } from './fields';

export const ENTITY_LABELS: Record<CustomFieldEntity, string> = {
  person: 'People',
  offering: 'Offerings',
  registration: 'Registrations',
  enrollment: 'A person in one offering',
  presenter: 'Presenters',
};

export const TYPE_LABELS: Record<CustomFieldType, string> = {
  text: 'Short text',
  longtext: 'Longer text',
  number: 'Number',
  yesno: 'Yes or no',
  date: 'Date',
  choice: 'Choice from a list',
};

/** Saves the whole list; resolves true when the store confirmed it. */
export type SaveList<T> = (next: T[], summary: string) => Promise<boolean>;

/**
 * Extra questions the school wants to keep (e.g. shirt size, medical notes).
 * Each change is saved at once. Deleting a field hides the answers already
 * stored; they are not erased.
 */
export function CustomFieldsEditor({ fields, onSave }: { fields: CustomFieldDef[]; onSave: SaveList<CustomFieldDef> }) {
  const [editing, setEditing] = useState<{ index: number | null; def: CustomFieldDef } | null>(null);
  const [removing, setRemoving] = useState<CustomFieldDef | null>(null);
  const removeBusy = useRef(false);
  const sorted = [...fields].sort((a, b) => a.entity.localeCompare(b.entity) || a.order - b.order || a.label.localeCompare(b.label));

  const startNew = () => setEditing({
    index: null,
    def: { key: '', label: '', entity: 'person', type: 'text', order: (fields.reduce((m, f) => Math.max(m, f.order), 0) || 0) + 1 },
  });

  return (
    <div className="space-y-4">
      <p className="text-base text-gray-700">
        Extra questions to keep for people, offerings or registrations, for example a T-shirt size or an emergency note.
      </p>
      {sorted.length === 0 ? (
        <EmptyState title="No extra fields yet">Add one if the standard forms do not ask for something you need.</EmptyState>
      ) : (
        <ul className="space-y-3">
          {sorted.map(f => (
            <li key={`${f.entity}.${f.key}`} className="border border-gray-300 rounded-xl p-4 bg-white flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
              <div>
                <p className="text-lg font-semibold text-gray-900">{f.label}</p>
                <p className="text-base text-gray-700">
                  {ENTITY_LABELS[f.entity]} · {TYPE_LABELS[f.type]}
                  {f.required ? ' · required' : ''}
                  {f.onRegistrationForm ? ' · on the registration form' : ''}
                  {f.onAttendanceSheet ? ' · on attendance sheets' : ''}
                  {f.sensitive ? ' · private' : ''}
                </p>
              </div>
              <div className="flex gap-2">
                <button type="button" className="btn-secondary" onClick={() => setEditing({ index: fields.indexOf(f), def: { ...f } })}>
                  <Pencil className="w-5 h-5" aria-hidden="true" /> Edit{' '}<span className="sr-only">{f.label}</span>
                </button>
                <button type="button" className="btn-secondary" onClick={() => setRemoving(f)}>
                  <Trash2 className="w-5 h-5" aria-hidden="true" /> Remove{' '}<span className="sr-only">{f.label}</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="btn-primary" onClick={startNew}>
        <Plus className="w-5 h-5" aria-hidden="true" /> Add a field
      </button>

      {editing && (
        <CustomFieldForm
          initial={editing.def}
          isNew={editing.index === null}
          others={fields.filter((_, i) => i !== editing.index)}
          onCancel={() => setEditing(null)}
          onSubmit={async def => {
            const next = editing.index === null ? [...fields, def] : fields.map((f, i) => (i === editing.index ? def : f));
            const ok = await onSave(next, `${editing.index === null ? 'Added' : 'Changed'} the extra field "${def.label}"`);
            if (ok) setEditing(null);
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          title={`Remove the field "${removing.label}"?`}
          confirmLabel="Remove the field"
          destructive
          onCancel={() => setRemoving(null)}
          onConfirm={async () => {
            if (removeBusy.current) return;
            removeBusy.current = true;
            const target = removing;
            try {
              const ok = await onSave(fields.filter(f => f !== target), `Removed the extra field "${target.label}"`);
              if (ok) setRemoving(null);
            } finally {
              removeBusy.current = false;
            }
          }}
        >
          <p>The field will no longer appear on screens, forms or sheets.</p>
          <p>
            Answers already typed into it stay stored with each record, but they are hidden. If you add a field with
            the same key ({removing.key}) for {ENTITY_LABELS[removing.entity].toLowerCase()} later, they appear again.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}

function CustomFieldForm({ initial, isNew, others, onCancel, onSubmit }: {
  initial: CustomFieldDef;
  isNew: boolean;
  others: CustomFieldDef[];
  onCancel: () => void;
  onSubmit: (def: CustomFieldDef) => Promise<void>;
}) {
  const [def, setDef] = useState<CustomFieldDef>(initial);
  const [optionsText, setOptionsText] = useState((initial.options ?? []).join('\n'));
  const [keyTouched, setKeyTouched] = useState(!isNew);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<CustomFieldDef>) => setDef(d => ({ ...d, ...patch }));

  const submit = async () => {
    const options = optionsText.split('\n').map(o => o.trim()).filter(Boolean);
    const final: CustomFieldDef = {
      ...def,
      label: def.label.trim(),
      options: def.type === 'choice' ? options : undefined,
      onRegistrationForm: def.onRegistrationForm || undefined,
      onAttendanceSheet: def.onAttendanceSheet || undefined,
      sensitive: def.sensitive || undefined,
      required: def.required || undefined,
    };
    const e = validateCustomField(final, others);
    setErrors(e);
    if (hasErrors(e)) return;
    setBusy(true);
    try { await onSubmit(final); } finally { setBusy(false); }
  };

  const askable = def.entity === 'person' || def.entity === 'registration' || def.entity === 'enrollment';
  const printable = def.entity === 'person' || def.entity === 'enrollment';
  return (
    <Modal
      title={isNew ? 'Add a field' : `Change the field "${initial.label}"`}
      onClose={onCancel}
      dismissible={!busy}
      size="lg"
      footer={(
        <>
          <button type="button" className="btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="button" className="btn-primary" onClick={submit} disabled={busy}>{busy ? 'Saving…' : 'Save field'}</button>
        </>
      )}
    >
      <form noValidate className="space-y-4" onSubmit={e => { e.preventDefault(); void submit(); }}>
        <ErrorSummary errors={Object.values(errors)} />
        <TextField
          label="Question or name"
          data-autofocus
          value={def.label}
          onChange={e => {
            const label = e.target.value;
            set(keyTouched ? { label } : { label, key: keyFromLabel(label, others.filter(o => o.entity === def.entity).map(o => o.key)) });
          }}
          error={errors.label}
        />
        <TextField
          label="Key"
          help={isNew ? 'A short name Schola stores the answers under. It cannot be changed later.' : 'Answers are stored under this key, so it cannot be changed.'}
          value={def.key}
          readOnly={!isNew}
          onChange={e => { setKeyTouched(true); set({ key: e.target.value }); }}
          error={errors.key}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Kept for" value={def.entity} disabled={!isNew} onChange={e => set({ entity: e.target.value as CustomFieldEntity })}
            help={isNew ? undefined : 'Cannot be changed after the field is made.'}>
            {Object.entries(ENTITY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </SelectField>
          <SelectField label="Kind of answer" value={def.type} onChange={e => set({ type: e.target.value as CustomFieldType })}>
            {Object.entries(TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </SelectField>
        </div>
        {def.type === 'choice' && (
          <TextAreaField
            label="Choices, one per line"
            rows={4}
            value={optionsText}
            onChange={e => setOptionsText(e.target.value)}
            error={errors.options}
          />
        )}
        <WholeNumberField
          label="Position in the list"
          help="Fields with smaller numbers come first."
          value={def.order}
          onValue={n => set({ order: n })}
          emptyValue={0}
          error={errors.order}
        />
        <fieldset className="space-y-3">
          <legend className="field-label">Where it is used</legend>
          <CheckboxField label="An answer is required" checked={!!def.required} onChange={e => set({ required: e.target.checked })} />
          {askable && (
            <CheckboxField
              label="Ask it on the registration form"
              checked={!!def.onRegistrationForm}
              onChange={e => set({ onRegistrationForm: e.target.checked })}
            />
          )}
          {printable && (
            <CheckboxField
              label="Print it on attendance sheets"
              checked={!!def.onAttendanceSheet}
              onChange={e => set({ onAttendanceSheet: e.target.checked })}
            />
          )}
          <CheckboxField
            label="Private (only staff allowed to see contact details can see it)"
            help="Use for medical or other personal notes."
            checked={!!def.sensitive}
            onChange={e => set({ sensitive: e.target.checked })}
          />
        </fieldset>
      </form>
    </Modal>
  );
}
