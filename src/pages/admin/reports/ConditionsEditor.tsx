/** The conditions that pick a report's lines. */
import { useId } from 'react';
import { Plus, X } from 'lucide-react';
import { filterOps, opWords, valuesNeeded } from '../../../core/reports/choose';
import type { ReportContext } from '../../../core/reports/context';
import type { FieldCatalog, ReportField } from '../../../core/reports/subjects';
import type { Filter, FilterOp, ValueType } from '../../../core/reports/types';
import { CheckboxField, SelectField, TextField } from '../../../ui';
import { FieldSelect } from './FieldSelect';

export const newFilter = (f: ReportField): Filter => ({ field: f.key, op: filterOps(f.type)[0], values: [] });

const INPUTS: Partial<Record<ValueType, { type?: string; inputMode?: 'decimal' | 'numeric'; placeholder?: string }>> = {
  money: { inputMode: 'decimal', placeholder: '0.00' }, percent: { inputMode: 'decimal', placeholder: '%' }, count: { inputMode: 'numeric' }, number: { inputMode: 'decimal' },
  date: { type: 'date' }, moment: { type: 'date' }, time: { type: 'time' },
};
const SUGGESTIONS = 100;

/** Texts already in the records, to choose from while typing. */
function suggestions(field: ReportField, catalog: FieldCatalog, cx: ReportContext): string[] {
  if (field.type !== 'text') return [];
  const out = new Set<string>();
  for (const r of cx.all(catalog.subject.collection)) {
    const v = field.read(r, cx);
    if (typeof v === 'string') out.add(v);
    if (out.size > SUGGESTIONS) return [];
  }
  return [...out].sort((a, b) => a.localeCompare(b));
}

export function ConditionsEditor({ catalog, cx, filters, match, onChange }: {
  catalog: FieldCatalog; cx: ReportContext; filters: readonly Filter[]; match: 'all' | 'any'; onChange: (filters: Filter[], match: 'all' | 'any') => void;
}) {
  const set = (i: number, f: Filter) => onChange(filters.map((x, k) => (k === i ? f : x)), match);
  const first = catalog.fields.values().next().value;
  return (
    <div className="space-y-4">
      {filters.map((f, i) => (
        <Condition key={i} n={i + 1} filter={f} catalog={catalog} cx={cx} onChange={x => set(i, x)} onRemove={() => onChange(filters.filter((_, k) => k !== i), match)} />
      ))}
      {filters.length > 1 && (
        <SelectField label="Take a line when" value={match} onChange={e => onChange([...filters], e.target.value as 'all' | 'any')}>
          <option value="all">all of these are true</option>
          <option value="any">at least one of these is true</option>
        </SelectField>
      )}
      {first && <button type="button" className="btn-secondary" onClick={() => onChange([...filters, newFilter(first)], match)}><Plus className="w-5 h-5" aria-hidden="true" />Add a condition</button>}
    </div>
  );
}

function Condition({ n, filter, catalog, cx, onChange, onRemove }: {
  n: number; filter: Filter; catalog: FieldCatalog; cx: ReportContext; onChange: (f: Filter) => void; onRemove: () => void;
}) {
  const listId = useId();
  const field = catalog.fields.get(filter.field);
  const values = filter.values ?? [];
  const wanted = valuesNeeded(filter.op);
  const known = field && field.type !== 'choice' && wanted === 1 ? suggestions(field, catalog, cx) : [];
  const put = (i: number, v: string) => { const next = [values[0] ?? '', ...(wanted === 2 ? [values[1] ?? ''] : [])]; next[i] = v; onChange({ ...filter, values: next }); };
  const input = field ? INPUTS[field.type] : undefined;
  return (
    <fieldset className="rounded-xl border border-gray-300 p-3 space-y-3">
      <legend className="px-1 text-base font-semibold text-gray-900">Condition {n}</legend>
      <FieldSelect label="Field" catalog={catalog} value={filter.field} onChange={key => onChange(newFilter(catalog.fields.get(key)!))} />
      {field && (
        <SelectField label="Must be" value={filter.op} onChange={e => onChange({ ...filter, op: e.target.value as FilterOp })}>
          {filterOps(field.type).map(op => <option key={op} value={op}>{opWords(op, field.type)}</option>)}
        </SelectField>
      )}
      {field && wanted > 0 && (field.type === 'choice' ? (
        <div role="group" aria-label={`${field.label}: which`} className="space-y-2 max-h-72 overflow-y-auto">
          {(field.def.choices?.(cx) ?? []).map(c => (
            <CheckboxField key={c.value} label={c.label} checked={values.includes(c.value)}
              onChange={e => onChange({ ...filter, values: e.target.checked ? [...values, c.value] : values.filter(v => v !== c.value) })} />
          ))}
        </div>
      ) : (
        <div className={wanted === 2 ? 'grid gap-3 sm:grid-cols-2' : ''}>
          <TextField label={wanted === 2 ? 'From' : 'What'} {...input} value={values[0] ?? ''} list={known.length ? listId : undefined} autoComplete="off" onChange={e => put(0, e.target.value)} />
          {wanted === 2 && <TextField label="To" {...input} value={values[1] ?? ''} autoComplete="off" onChange={e => put(1, e.target.value)} />}
          {known.length > 0 && <datalist id={listId}>{known.map(v => <option key={v} value={v} />)}</datalist>}
        </div>
      ))}
      <button type="button" className="btn-ghost -ml-3" onClick={onRemove}><X className="w-5 h-5" aria-hidden="true" />Remove this condition</button>
    </fieldset>
  );
}
