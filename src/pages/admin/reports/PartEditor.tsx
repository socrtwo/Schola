/** Everything that can be chosen about one part of a report. */
import { useId, type ReactNode } from 'react';
import { Plus, X } from 'lucide-react';
import type { ReportContext } from '../../../core/reports/context';
import { startDefinition } from '../../../core/reports/definition';
import { isNumeric } from '../../../core/reports/format';
import { DATE_STEPS, groupable, groupLabel, isDated, MAX_GROUPS, measureLabel, measureOps } from '../../../core/reports/run';
import { subjectsFor, type FieldCatalog } from '../../../core/reports/subjects';
import type { ChartKind, DateStep, Group, Measure, MeasureOp, ReportDefinition, SubjectKey } from '../../../core/reports/types';
import { CheckboxField, SelectField, TextField } from '../../../ui';
import { ColumnsEditor } from './ColumnsEditor';
import { ConditionsEditor } from './ConditionsEditor';
import { FieldSelect } from './FieldSelect';
import type { Reporting } from './useRecords';
import { PeriodField, TermsField } from './WhichRecords';

const OP_WORDS: Record<MeasureOp, string> = {
  count: 'How many', distinct: 'How many different ones', sum: 'Added up', average: 'Average', smallest: 'Lowest or earliest', largest: 'Highest or latest',
  'share-yes': 'Share of Yes', 'share-of-all': 'Share of the whole, in %',
};
const CHARTS: Record<ChartKind, string> = {
  none: 'No chart', bar: 'Bars, from left to right', column: 'Columns, side by side', line: 'A line, for something over time',
  stacked: 'Columns made of parts', share: 'One bar divided into its shares',
};
const MAX_MEASURES = 6;

export function Step({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="card space-y-4" aria-labelledby={id}>
      <h2 id={id} className="text-lg font-semibold text-gray-900">{title}</h2>
      {children}
    </section>
  );
}

export function PartEditor({ def, onChange, reporting, cx }: {
  def: ReportDefinition; onChange: (d: ReportDefinition) => void; reporting: Reporting; cx: ReportContext;
}) {
  const { catalogOf, viewer } = reporting;
  const catalog = catalogOf(def.subject);
  const { subject, fields } = catalog;
  const set = (patch: Partial<ReportDefinition>) => onChange({ ...def, ...patch });
  const subjects = subjectsFor(viewer);
  const dates = (f: { type: Parameters<typeof isDated>[0] }) => isDated(f.type);
  const hasDates = [...fields.values()].some(dates);
  const totals = def.layout === 'totals';

  const setCompare = (compare: ReportDefinition['compare']) => set({
    compare,
    // One term cannot be compared with anything.
    ...(compare === 'terms' && (def.terms.mode === 'current' || def.terms.mode === 'begun') ? { terms: { mode: 'current-previous' as const } } : {}),
  });

  return (
    <>
      <Step title="What it is about">
        <SelectField label="Subject" help={subject.oneLine} value={def.subject} onChange={e => onChange({ ...startDefinition(e.target.value as SubjectKey, catalogOf(e.target.value as SubjectKey)), title: def.title, layout: def.layout })}>
          {subjects.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
        </SelectField>
        <SelectField label="What should it show?" value={def.layout} onChange={e => set({ layout: e.target.value as ReportDefinition['layout'], sort: null, chartOf: null })}>
          <option value="list">A list: one line for each {subject.one}</option>
          <option value="totals">Figures: counts, totals and averages</option>
        </SelectField>
      </Step>

      {!totals && (
        <Step title="Columns">
          <ColumnsEditor catalog={catalog} columns={def.columns} headings={def.headings ?? {}} onChange={(columns, headings) => set({ columns, headings })} />
        </Step>
      )}
      {totals && <Groups def={def} catalog={catalog} set={set} />}
      {totals && <Figures def={def} catalog={catalog} set={set} />}
      {totals && (subject.terms || hasDates) && (
        <Step title="Comparison">
          <SelectField label="Put next to each other" value={def.compare} onChange={e => setCompare(e.target.value as ReportDefinition['compare'])}
            help={def.compare === 'years' || def.compare === 'fiscal-years' ? `The year goes by “${fields.get(def.period?.field ?? subject.mainDate ?? '')?.label ?? 'the date of the period'}”.` : undefined}>
            <option value="none">Nothing: one column for each figure</option>
            {subject.terms && <option value="terms">Terms (semesters)</option>}
            {hasDates && <option value="years">Calendar years</option>}
            {hasDates && <option value="fiscal-years">Fiscal years</option>}
          </SelectField>
        </Step>
      )}

      <Step title="Which records">
        {subject.terms && <TermsField terms={cx.termsInOrder()} value={def.terms} onChange={c => set({ terms: c ?? { mode: 'all' } })} />}
        {hasDates && (
          <>
            <PeriodField usual="Any time" value={def.period} onChange={p => set({ period: p && { ...p, field: def.period?.field ?? (subject.mainDate && fields.has(subject.mainDate) ? subject.mainDate : [...fields.values()].find(dates)!.key) } })} />
            {def.period && <FieldSelect label="Which date counts" catalog={catalog} accept={dates} value={def.period.field} onChange={field => set({ period: { ...def.period!, field } })} />}
          </>
        )}
        <ConditionsEditor catalog={catalog} cx={cx} filters={def.filters} match={def.match} onChange={(filters, match) => set({ filters, match })} />
      </Step>

      <Order def={def} catalog={catalog} set={set} />
    </>
  );
}

interface EditorProps { def: ReportDefinition; catalog: FieldCatalog; set: (p: Partial<ReportDefinition>) => void }

function Groups({ def, catalog, set }: EditorProps) {
  const put = (i: number, g: Group | null) => set({ groups: g ? [...def.groups.slice(0, i), g, ...def.groups.slice(i + 1)] : def.groups.filter((_, k) => k !== i), sort: null });
  const pick = (i: number, key: string) => {
    const f = catalog.fields.get(key);
    put(i, f ? { field: key, ...(isDated(f.type) ? { by: 'month' as const } : {}) } : null);
  };
  const slots = Math.min(MAX_GROUPS, def.groups.length + 1);
  const canRun = def.groups.length === 1 && (() => { const f = catalog.fields.get(def.groups[0].field); return !!f && (isDated(f.type) || !!f.def.fill); })();
  return (
    <Step title="One line for each…">
      {Array.from({ length: slots }, (_, i) => {
        const g = def.groups[i];
        const f = g && catalog.fields.get(g.field);
        return (
          <div key={i} className="space-y-3">
            <FieldSelect label={i === 0 ? 'Group by' : 'And within that by'} catalog={catalog} accept={groupable} value={g?.field ?? ''} first={i === 0 ? 'Nothing: one line for everything' : 'Nothing more'} onChange={k => pick(i, k)} />
            {f && isDated(f.type) && (
              <SelectField label="One line for each" value={g.by ?? 'month'} onChange={e => put(i, { ...g, by: e.target.value as DateStep })}>
                {(Object.keys(DATE_STEPS) as DateStep[]).map(s => <option key={s} value={s}>{DATE_STEPS[s]}</option>)}
              </SelectField>
            )}
          </div>
        );
      })}
      {canRun && <CheckboxField label="Add up as it goes down the lines (a running total)" checked={!!def.running} onChange={e => set({ running: e.target.checked || undefined })} />}
    </Step>
  );
}

function Figures({ def, catalog, set }: EditorProps) {
  const { subject, fields } = catalog;
  const put = (i: number, m: Measure) => set({ measures: def.measures.map((x, k) => (k === i ? m : x)) });
  const pick = (i: number, v: string) => {
    if (v === '*count' || v === '*share') { put(i, { op: v === '*count' ? 'count' : 'share-of-all' }); return; }
    const f = fields.get(v);
    if (f) put(i, { op: measureOps(f)[0], field: v });
  };
  return (
    <Step title="Figures">
      {def.measures.map((m, i) => {
        const f = m.field ? fields.get(m.field) : undefined;
        return (
          <fieldset key={i} className="rounded-xl border border-gray-300 p-3 space-y-3">
            <legend className="px-1 text-base font-semibold text-gray-900">Figure {i + 1}</legend>
            <FieldSelect label="Of what" catalog={catalog} accept={x => measureOps(x).length > 0} value={m.field ?? (m.op === 'count' ? '*count' : '*share')} onChange={v => pick(i, v)}>
              <option value="*count">How many {subject.many}</option>
              <option value="*share">Share of all {subject.many}, in %</option>
            </FieldSelect>
            {f && measureOps(f).length > 1 && (
              <SelectField label="Worked out as" value={m.op} onChange={e => put(i, { ...m, op: e.target.value as MeasureOp })}>
                {measureOps(f).map(op => <option key={op} value={op}>{OP_WORDS[op]}</option>)}
              </SelectField>
            )}
            <TextField label="Heading" optional value={m.label ?? ''} placeholder={measureLabel({ ...m, label: undefined }, catalog)} onChange={e => put(i, { ...m, label: e.target.value || undefined })} />
            {def.measures.length > 1 && <button type="button" className="btn-ghost -ml-3" onClick={() => set({ measures: def.measures.filter((_, k) => k !== i), sort: null, chartOf: null })}><X className="w-5 h-5" aria-hidden="true" />Remove this figure</button>}
          </fieldset>
        );
      })}
      {def.measures.length < MAX_MEASURES && <button type="button" className="btn-secondary" onClick={() => set({ measures: [...def.measures, { op: 'count' }] })}><Plus className="w-5 h-5" aria-hidden="true" />Add a figure</button>}
    </Step>
  );
}

function Order({ def, catalog, set }: EditorProps) {
  const { fields } = catalog;
  const totals = def.layout === 'totals';
  const columns = def.columns.map(k => fields.get(k)).filter(f => !!f);
  const numbers = columns.filter(f => isNumeric(f.type));
  const charts = (Object.keys(CHARTS) as ChartKind[]).filter(k => totals || k !== 'stacked');
  const sortable = totals
    ? [...def.groups.flatMap((g, i) => { const f = fields.get(g.field); return f ? [{ key: `g${i}`, label: groupLabel(g, f) }] : []; }), ...def.measures.map((m, i) => ({ key: `m${i}`, label: measureLabel(m, catalog) }))]
    : null;
  const sortBy = (by: string) => set({ sort: by ? { by, dir: def.sort?.dir ?? (/^m/.test(by) ? 'desc' : 'asc') } : null });
  const chartable = totals ? def.measures.map((m, i) => ({ key: `m${i}`, label: measureLabel(m, catalog) })) : numbers.map(f => ({ key: f.key, label: f.label }));
  return (
    <Step title="Order and chart">
      {sortable ? (
        <SelectField label="Sort by" value={def.sort?.by ?? ''} onChange={e => sortBy(e.target.value)}>
          <option value="">The natural order</option>
          {sortable.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
        </SelectField>
      ) : <FieldSelect label="Sort by" catalog={catalog} accept={f => !f.def.countOnly} value={def.sort?.by ?? ''} first="The columns, from left to right" onChange={sortBy} />}
      {def.sort && (
        <SelectField label="Starting with" value={def.sort.dir} onChange={e => set({ sort: { ...def.sort!, dir: e.target.value as 'asc' | 'desc' } })}>
          <option value="asc">A, the lowest or the earliest</option>
          <option value="desc">Z, the highest or the latest</option>
        </SelectField>
      )}
      <TextField label="Show only the first so many lines" optional type="number" min={1} inputMode="numeric" value={def.top ?? ''} onChange={e => { const n = Math.floor(Number(e.target.value)); set({ top: n > 0 ? n : null }); }} />
      <CheckboxField label="A last line that adds everything up" checked={def.totalLine} onChange={e => set({ totalLine: e.target.checked })} />
      {chartable.length > 0 ? (
        <SelectField label="Chart" value={def.chart} onChange={e => set({ chart: e.target.value as ChartKind })}
          help={totals && !def.groups.length && def.compare === 'none' ? 'There is a chart once the lines are grouped or terms are compared.' : undefined}>
          {charts.map(k => <option key={k} value={k}>{CHARTS[k]}</option>)}
        </SelectField>
      ) : <p className="text-base text-gray-800">A list has a chart when one of its columns is a number.</p>}
      {def.chart !== 'none' && chartable.length > 1 && (
        <SelectField label="The chart shows" value={def.chartOf && chartable.some(c => c.key === def.chartOf) ? def.chartOf : chartable[0].key} onChange={e => set({ chartOf: e.target.value })}>
          {chartable.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
        </SelectField>
      )}
    </Step>
  );
}
