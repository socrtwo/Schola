/** Choosing one field of a report, listed under the record it belongs to. */
import type { ReactNode } from 'react';
import type { FieldCatalog, ReportField } from '../../../core/reports/subjects';
import { SelectField } from '../../../ui';

export const byGroup = (fields: Iterable<ReportField>): [string, ReportField[]][] => {
  const out = new Map<string, ReportField[]>();
  for (const f of fields) out.set(f.group, [...out.get(f.group) ?? [], f]);
  return [...out];
};

export function FieldSelect({ label, catalog, value, onChange, accept = () => true, first, help, children }: {
  label: string; catalog: FieldCatalog; value: string; onChange: (key: string) => void;
  accept?: (f: ReportField) => boolean;
  /** What an empty value means; without it a field must be chosen. */
  first?: string;
  help?: string;
  /** Other choices, before the fields. */
  children?: ReactNode;
}) {
  const known = !value || value.startsWith('*') || catalog.fields.has(value);
  return (
    <SelectField label={label} help={help} value={value} onChange={e => onChange(e.target.value)}>
      {first !== undefined && <option value="">{first}</option>}
      {children}
      {!known && <option value={value}>{catalog.hidden.get(value)?.label ?? 'A field that no longer exists'} (not shown to you)</option>}
      {byGroup([...catalog.fields.values()].filter(accept)).map(([group, fields]) => (
        <optgroup key={group} label={group}>{fields.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}</optgroup>
      ))}
    </SelectField>
  );
}
