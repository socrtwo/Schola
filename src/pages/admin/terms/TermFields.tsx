import type { RegistrationRules, Term } from '../../../core/model';
import type { FieldErrors } from '../../../core/settingsRules';
import { SelectField, TextAreaField, TextField } from '../../../ui';
import { OptionalDateField, WholeNumberField } from '../settings/fields';

export type TermValues = Pick<Term, 'name' | 'code' | 'sequence' | 'startDate' | 'endDate' | 'registrationOpens' | 'registrationCloses' | 'status' | 'notes'>;

export const TERM_STATUS_LABELS: Record<Term['status'], string> = {
  planning: 'Being planned',
  open: 'Open',
  closed: 'Finished',
  archived: 'Archived (hidden from lists)',
};

/** The boxes for one term: name, code, number, dates and registration dates. */
export function TermFields({ value, onChange, errors = {}, deadlineMode, labelPrefix, showStatus = true, showNotes = true }: {
  value: TermValues;
  onChange: (next: TermValues) => void;
  errors?: FieldErrors;
  deadlineMode: RegistrationRules['deadlineMode'];
  /** Added before each label when several terms are on one page, e.g. "Fall 2026". */
  labelPrefix?: string;
  showStatus?: boolean;
  showNotes?: boolean;
}) {
  const set = (patch: Partial<TermValues>) => onChange({ ...value, ...patch });
  const l = (text: string) => (labelPrefix ? `${labelPrefix}: ${text}` : text);
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField className="sm:col-span-2" label={l('Name')} help="For example Fall 2026." value={value.name}
          onChange={e => set({ name: e.target.value })} error={errors.name} />
        <TextField label={l('Short code')} help="For example F26. Can appear in offering numbers." value={value.code}
          onChange={e => set({ code: e.target.value })} error={errors.code} />
      </div>
      <WholeNumberField
        label={l('Term number')}
        help="Offering numbers can start with it: 2 for 201, 202 … It may be the same every year, for example 1 for each fall and 2 for each spring."
        value={value.sequence}
        onValue={n => set({ sequence: n })}
        emptyValue={Number.NaN}
        error={errors.sequence}
        min={1}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <OptionalDateField label={l('First day')} value={value.startDate} onValue={d => set({ startDate: d })} error={errors.startDate} />
        <OptionalDateField label={l('Last day')} value={value.endDate} onValue={d => set({ endDate: d })} error={errors.endDate} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <OptionalDateField
          label={l('Registration opens')}
          help="Leave empty to open as soon as offerings are published."
          value={value.registrationOpens}
          onValue={d => set({ registrationOpens: d })}
          error={errors.registrationOpens}
        />
        <OptionalDateField
          label={l('Registration closes')}
          help={deadlineMode === 'term'
            ? 'Leave empty for no deadline in this term.'
            : 'Only used if you choose deadlines by term in Settings. Leave empty for no deadline.'}
          value={value.registrationCloses}
          onValue={d => set({ registrationCloses: d })}
          error={errors.registrationCloses}
        />
      </div>
      {showStatus && (
        <SelectField label={l('Status')} value={value.status} onChange={e => set({ status: e.target.value as Term['status'] })}>
          {Object.entries(TERM_STATUS_LABELS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </SelectField>
      )}
      {showNotes && (
        <TextAreaField label={l('Notes')} optional value={value.notes ?? ''} onChange={e => set({ notes: e.target.value || undefined })} />
      )}
    </div>
  );
}
