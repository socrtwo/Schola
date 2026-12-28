/** Starting, reading and tidying report definitions. */
import type { FieldCatalog } from './subjects';
import { isSubject, subjectOf } from './subjects';
import { DATE_STEPS, MAX_GROUPS } from './run';
import { PERIODS, TERM_MODES } from './choose';
import type {
  ChartKind, Filter, FilterOp, Group, Measure, MeasureOp, Period, ReportDefinition, SubjectKey, TermChoice,
} from './types';

export const EMPTY: Omit<ReportDefinition, 'subject' | 'title'> = {
  v: 1, layout: 'list', columns: [], groups: [], measures: [], compare: 'none', terms: { mode: 'all' }, period: null,
  filters: [], match: 'all', sort: null, top: null, totalLine: true, chart: 'none',
};

/** A new report on a subject, with something sensible in it already. */
export function startDefinition(key: SubjectKey, catalog: FieldCatalog): ReportDefinition {
  const s = subjectOf(key);
  return {
    ...EMPTY, title: '', subject: key,
    columns: s.start.columns.filter(c => catalog.fields.has(c)),
    filters: s.start.filters.filter(f => catalog.fields.has(f.field)),
    measures: [{ op: 'count' }],
    terms: { mode: s.terms ? 'current' : 'all' },
  };
}

const OPS: readonly FilterOp[] = ['is', 'is-not', 'contains', 'contains-not', 'starts', 'more', 'at-least', 'less', 'at-most', 'between', 'empty', 'not-empty', 'yes', 'no'];
const MEASURES: readonly MeasureOp[] = ['count', 'distinct', 'sum', 'average', 'smallest', 'largest', 'share-yes', 'share-of-all'];
const CHARTS: readonly ChartKind[] = ['none', 'bar', 'column', 'line', 'stacked', 'share'];

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strings = (v: unknown): string[] => arr(v).filter((x): x is string => typeof x === 'string');
const oneOf = <T extends string>(v: unknown, list: readonly T[], otherwise: T): T => (list.includes(v as T) ? v as T : otherwise);

/** A definition read from storage or a file: only what is known is kept. null = not a report definition. */
export function readDefinition(value: unknown): ReportDefinition | null {
  const o = obj(value);
  if (o.v !== 1 || !isSubject(o.subject)) return null;
  const terms = obj(o.terms);
  const p = obj(o.period);
  const sort = obj(o.sort);
  const top = Number(o.top);
  const headings = Object.fromEntries(Object.entries(obj(o.headings)).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].trim() !== ''));
  return {
    v: 1,
    title: str(o.title).slice(0, 200),
    subject: o.subject,
    layout: oneOf(o.layout, ['list', 'totals'], 'list'),
    columns: [...new Set(strings(o.columns))],
    groups: arr(o.groups).map(obj).filter(g => str(g.field)).slice(0, MAX_GROUPS)
      .map((g): Group => ({ field: str(g.field), ...(str(g.by) in DATE_STEPS ? { by: g.by as Group['by'] } : {}) })),
    measures: arr(o.measures).map(obj).filter(m => MEASURES.includes(m.op as MeasureOp))
      .map((m): Measure => ({ op: m.op as MeasureOp, ...(str(m.field) ? { field: str(m.field) } : {}), ...(str(m.label).trim() ? { label: str(m.label) } : {}) }))
      .filter(m => m.field || m.op === 'count' || m.op === 'share-of-all'),
    compare: oneOf(o.compare, ['none', 'terms', 'years', 'fiscal-years'], 'none'),
    ...(o.running === true ? { running: true } : {}),
    terms: {
      mode: oneOf(terms.mode, Object.keys(TERM_MODES) as TermChoice['mode'][], 'all'),
      ...(Number(terms.count) > 0 ? { count: Math.floor(Number(terms.count)) } : {}),
      ...(Array.isArray(terms.ids) ? { ids: strings(terms.ids) } : {}),
    },
    period: str(p.field) && str(p.preset) in PERIODS
      ? { field: str(p.field), preset: p.preset as Period['preset'], ...(str(p.from) ? { from: str(p.from) } : {}), ...(str(p.to) ? { to: str(p.to) } : {}) } : null,
    filters: arr(o.filters).map(obj).filter(f => str(f.field) && OPS.includes(f.op as FilterOp))
      .map((f): Filter => ({ field: str(f.field), op: f.op as FilterOp, ...(Array.isArray(f.values) ? { values: strings(f.values) } : {}) })),
    match: oneOf(o.match, ['all', 'any'], 'all'),
    sort: str(sort.by) ? { by: str(sort.by), dir: oneOf(sort.dir, ['asc', 'desc'], 'asc') } : null,
    top: Number.isFinite(top) && top > 0 ? Math.floor(top) : null,
    totalLine: o.totalLine !== false,
    chart: oneOf(o.chart, CHARTS, 'none'),
    ...(str(o.chartOf) ? { chartOf: str(o.chartOf) } : {}),
    ...(Object.keys(headings).length ? { headings } : {}),
  };
}
