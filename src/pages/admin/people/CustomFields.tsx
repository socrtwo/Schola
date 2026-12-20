/**
 * Inputs and read-only display for the custom fields defined in Settings.
 * Values are edited as text and converted when the form is saved.
 */
import type { CustomFieldDef, CustomValue, CustomValues } from '../../../core/model';
import { formatDate, isISODate } from '../../../core/text';
import { SelectField, TextAreaField, TextField } from '../../../ui';

/** The text a field's input shows for a stored value. */
export function customToText(def: CustomFieldDef, v: CustomValue | undefined): string {
  if (v === null || v === undefined) return '';
  if (def.type === 'yesno') return v === true ? 'yes' : v === false ? 'no' : '';
  return String(v);
}

/** Stored value for the text typed, or an error message. */
export function textToCustom(def: CustomFieldDef, text: string): { value: CustomValue } | { error: string } {
  const s = text.trim();
  if (!s) return def.required ? { error: `Enter ${def.label.toLowerCase()}.` } : { value: null };
  switch (def.type) {
    case 'number': {
      const n = Number(s.replace(/,/g, ''));
      return Number.isFinite(n) ? { value: n } : { error: `${def.label} must be a number, like 12.` };
    }
    case 'yesno': return { value: s === 'yes' };
    case 'date': return isISODate(s) ? { value: s } : { error: `${def.label} must be a date.` };
    case 'choice': return def.options && !def.options.includes(s) ? { error: `Choose one of the listed answers for ${def.label}.` } : { value: s };
    default: return { value: s };
  }
}

/** Readable value for display: "Yes", "Sep 2, 2026", or "" when blank. */
export function customDisplay(def: CustomFieldDef, v: CustomValue | undefined): string {
  if (v === null || v === undefined || v === '') return '';
  if (def.type === 'yesno') return v ? 'Yes' : 'No';
  if (def.type === 'date' && typeof v === 'string') return formatDate(v);
  return String(v);
}

export function CustomFieldInput({ def, value, onChange, error }: {
  def: CustomFieldDef; value: string; onChange: (text: string) => void; error?: string;
}) {
  const common = {
    label: def.label,
    optional: !def.required,
    error,
    help: def.sensitive ? 'Private: only staff who may see contact details can see this.' : undefined,
  };
  switch (def.type) {
    case 'longtext':
      return <TextAreaField {...common} value={value} onChange={e => onChange(e.target.value)} />;
    case 'yesno':
      return (
        <SelectField {...common} value={value} onChange={e => onChange(e.target.value)}>
          <option value="">Not answered</option>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </SelectField>
      );
    case 'choice':
      return (
        <SelectField {...common} value={value} onChange={e => onChange(e.target.value)}>
          <option value="">Not answered</option>
          {(def.options ?? []).map(o => <option key={o} value={o}>{o}</option>)}
        </SelectField>
      );
    case 'date':
      return <TextField {...common} type="date" value={value} onChange={e => onChange(e.target.value)} />;
    case 'number':
      return <TextField {...common} inputMode="decimal" value={value} onChange={e => onChange(e.target.value)} />;
    default:
      return <TextField {...common} value={value} onChange={e => onChange(e.target.value)} />;
  }
}

/** Convert every visible field; hidden (sensitive) values already on the record are kept. */
export function collectCustom(defs: CustomFieldDef[], texts: Record<string, string>, existing: CustomValues = {}):
  { values: CustomValues; errors: Record<string, string> } {
  const values: CustomValues = { ...existing };
  const errors: Record<string, string> = {};
  for (const def of defs) {
    const out = textToCustom(def, texts[def.key] ?? '');
    if ('error' in out) errors[def.key] = out.error;
    else if (out.value === null) delete values[def.key];
    else values[def.key] = out.value;
  }
  return { values, errors };
}
