/** Choosing the terms and the period a report covers. */
import { useState } from 'react';
import type { Term } from '../../../core/model';
import { PERIODS, TERM_MODES } from '../../../core/reports/choose';
import { TERM_NONE, type Period, type PeriodPreset, type TermChoice } from '../../../core/reports/types';
import { CheckboxField, SelectField, TextField } from '../../../ui';

export type PeriodChoice = Omit<Period, 'field'>;

const MODES = (Object.keys(TERM_MODES) as TermChoice['mode'][]).filter(m => m !== 'chosen');
export const termWords = (c: TermChoice, terms: readonly Term[]): string => {
  if (c.mode === 'latest') return `The latest ${c.count ?? 4} terms`;
  if (c.mode !== 'chosen') return TERM_MODES[c.mode];
  const names = (c.ids ?? []).map(id => (id === TERM_NONE ? 'no term' : terms.find(t => t.id === id)?.name)).filter(Boolean);
  return names.join(', ') || 'No terms chosen';
};

/** `usual`: what applies when nothing is chosen (value null). Without it something is always chosen. */
export function TermsField({ label = 'Terms', terms, value, usual, onChange }: {
  label?: string; terms: readonly Term[]; value: TermChoice | null; usual?: string; onChange: (c: TermChoice | null) => void;
}) {
  const ids = value?.mode === 'chosen' ? value.ids ?? [] : [];
  const [several, setSeveral] = useState(value?.mode === 'chosen' && ids.length !== 1);
  const newest = [...terms].reverse();
  const code = !value ? '' : value.mode !== 'chosen' ? `mode:${value.mode}` : several ? 'several' : `term:${ids[0]}`;
  const choose = (v: string) => {
    setSeveral(v === 'several');
    if (v === '') onChange(null);
    else if (v === 'several') onChange({ mode: 'chosen', ids: ids.length ? ids : newest.slice(0, 2).map(t => t.id) });
    else if (v.startsWith('term:')) onChange({ mode: 'chosen', ids: [v.slice(5)] });
    else { const mode = v.slice(5) as TermChoice['mode']; onChange(mode === 'latest' ? { mode, count: 4 } : { mode }); }
  };
  const tick = (id: string, on: boolean) => onChange({ mode: 'chosen', ids: on ? [...ids, id] : ids.filter(x => x !== id) });
  return (
    <div className="space-y-3">
      <SelectField label={label} value={code} onChange={e => choose(e.target.value)}>
        {usual !== undefined && <option value="">{usual}</option>}
        {MODES.map(m => <option key={m} value={`mode:${m}`}>{m === 'latest' ? 'The latest few terms' : TERM_MODES[m]}</option>)}
        {newest.length > 0 && <optgroup label="One term">{newest.map(t => <option key={t.id} value={`term:${t.id}`}>{t.name}</option>)}</optgroup>}
        {newest.length > 1 && <option value="several">Several terms I tick</option>}
      </SelectField>
      {value?.mode === 'latest' && (
        <SelectField label="How many terms" value={value.count ?? 4} onChange={e => onChange({ mode: 'latest', count: Number(e.target.value) })}>
          {[2, 3, 4, 5, 6, 8, 10, 12].map(n => <option key={n} value={n}>{n}</option>)}
        </SelectField>
      )}
      {code === 'several' && (
        <fieldset className="space-y-2">
          <legend className="field-label">Tick the terms</legend>
          {newest.map(t => <CheckboxField key={t.id} label={t.name} checked={ids.includes(t.id)} onChange={e => tick(t.id, e.target.checked)} />)}
          <CheckboxField label="What belongs to no term" checked={ids.includes(TERM_NONE)} onChange={e => tick(TERM_NONE, e.target.checked)} />
        </fieldset>
      )}
    </div>
  );
}

export function PeriodField({ label = 'Period', value, usual, onChange }: {
  label?: string; value: PeriodChoice | null; usual: string; onChange: (p: PeriodChoice | null) => void;
}) {
  return (
    <div className="space-y-3">
      <SelectField label={label} value={value?.preset ?? ''} onChange={e => onChange(e.target.value ? { ...value, preset: e.target.value as PeriodPreset } : null)}>
        <option value="">{usual}</option>
        {(Object.keys(PERIODS) as PeriodPreset[]).map(p => <option key={p} value={p}>{PERIODS[p]}</option>)}
      </SelectField>
      {value?.preset === 'between' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="From" type="date" optional value={value.from ?? ''} onChange={e => onChange({ ...value, from: e.target.value })} />
          <TextField label="Until" type="date" optional value={value.to ?? ''} onChange={e => onChange({ ...value, to: e.target.value })} />
        </div>
      )}
    </div>
  );
}
