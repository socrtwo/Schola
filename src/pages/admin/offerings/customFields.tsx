/**
 * The school's own extra fields (Settings.customFields) for offerings and
 * presenters: boxes to fill in, and conversion between what was typed and the
 * stored CustomValues.
 */
import type { CustomFieldDef, CustomFieldEntity, CustomValues, Settings } from '../../../core/model';
import { isISODate } from '../../../core/text';
import { CheckboxField, SelectField, TextAreaField, TextField } from '../../../ui';

export type CustomDraft = Record<string, string | boolean>;

/** The fields for one kind of record, in order. Sensitive ones only when the person may see them. */
export function customFieldsFor(settings: Settings | null, entity: CustomFieldEntity, canSeeSensitive: boolean): CustomFieldDef[] {
  return (settings?.customFields ?? [])
    .filter(f => f.entity === entity && (!f.sensitive || canSeeSensitive))
    .sort((a, b) => a.order - b.order);
}

export function customDraft(defs: readonly CustomFieldDef[], values: CustomValues | undefined): CustomDraft {
  const out: CustomDraft = {};
  for (const f of defs) {
    const v = values?.[f.key];
    out[f.key] = f.type === 'yesno' ? v === true : v === null || v === undefined ? '' : String(v);
  }
  return out;
}

/**
 * What to store. Values of fields not shown (e.g. sensitive ones) are kept
 * from `existing`, never dropped.
 */
export function customFromDraft(
  defs: readonly CustomFieldDef[], draft: CustomDraft, existing: CustomValues | undefined,
): { values: CustomValues; errors: Record<string, string> } {
  const values: CustomValues = { ...(existing ?? {}) };
  const errors: Record<string, string> = {};
  for (const f of defs) {
    const raw = draft[f.key];
    if (f.type === 'yesno') { values[f.key] = raw === true; continue; }
    const text = typeof raw === 'string' ? raw.trim() : '';
    if (!text) {
      if (f.required) errors[f.key] = `Enter ${f.label.toLowerCase()}.`;
      values[f.key] = null;
      continue;
    }
    if (f.type === 'number') {
      const n = Number(text.replace(/,/g, ''));
      if (!Number.isFinite(n)) errors[f.key] = `${f.label} must be a number, like 12 or 3.5.`;
      else values[f.key] = n;
    } else if (f.type === 'date') {
      if (!isISODate(text)) errors[f.key] = `${f.label} is not a real date.`;
      else values[f.key] = text;
    } else if (f.type === 'choice') {
      if (f.options && !f.options.includes(text)) errors[f.key] = `Choose one of the listed answers for ${f.label.toLowerCase()}.`;
      else values[f.key] = text;
    } else {
      values[f.key] = text;
    }
  }
  return { values, errors };
}

export function CustomFieldInputs({ defs, draft, onChange, errors, idPrefix }: {
  defs: readonly CustomFieldDef[];
  draft: CustomDraft;
  onChange: (key: string, value: string | boolean) => void;
  errors: Record<string, string>;
  idPrefix: string;
}) {
  if (defs.length === 0) return null;
  return (
    <fieldset className="border border-gray-300 rounded-xl p-4">
      <legend className="px-1 text-base font-semibold text-gray-900">Your school&rsquo;s extra fields</legend>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {defs.map(f => {
          const value = draft[f.key];
          const text = typeof value === 'string' ? value : '';
          const common = { label: f.label, optional: !f.required, error: errors[f.key] ?? null };
          switch (f.type) {
            case 'yesno':
              return (
                <div key={f.key} className="sm:col-span-2">
                  <CheckboxField label={f.label} checked={value === true} onChange={e => onChange(f.key, e.target.checked)} />
                </div>
              );
            case 'longtext':
              return <TextAreaField key={f.key} className="sm:col-span-2" {...common} value={text} onChange={e => onChange(f.key, e.target.value)} />;
            case 'choice':
              return (
                <SelectField key={f.key} {...common} value={text} onChange={e => onChange(f.key, e.target.value)}>
                  <option value="">(Not chosen)</option>
                  {(f.options ?? []).map(o => <option key={o} value={o}>{o}</option>)}
                  {text && !(f.options ?? []).includes(text) && <option value={text}>{text}</option>}
                </SelectField>
              );
            case 'date':
              return <TextField key={f.key} {...common} type="date" value={text} onChange={e => onChange(f.key, e.target.value)} />;
            case 'number':
              return <TextField key={f.key} {...common} inputMode="decimal" autoComplete="off" value={text} onChange={e => onChange(f.key, e.target.value)} />;
            default:
              return <TextField key={f.key} {...common} autoComplete="off" name={`${idPrefix}-${f.key}`} value={text} onChange={e => onChange(f.key, e.target.value)} />;
          }
        })}
      </div>
    </fieldset>
  );
}
