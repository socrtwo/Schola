/**
 * Makes a report from its definition: chooses the records, lists or groups
 * them, works out the figures, puts terms or years side by side, and draws up
 * the chart. Everything ends in a ReportDoc.
 */
import { fiscalYearLabel, fiscalYearOf } from '../finance';
import type { ISODate } from '../model';
import { formatShortDate, fromDayNumber, toDayNumber, weekdayOf } from '../schedule';
import type { ReportCollection, ReportContext } from './context';
import {
  chosenTerms, dayOfValue, describePeriod, filterProblem, fiscalStart, fold, opWords, passes, periodRange, valuesNeeded,
} from './choose';
import { formatValue, isNumeric } from './format';
import type { FieldCatalog, ReportField, Subject } from './subjects';
import {
  TERM_NONE, type CellValue, type ChartSeries, type ChartSpec, type DateStep, type Group, type Measure, type MeasureOp, type ReportDefinition,
  type ReportDoc, type ReportTable, type TableColumn, type ValueType,
} from './types';

export const MAX_GROUPS = 2;
export const MAX_SERIES = 8;
/** Bars or points a chart can show and still be read. */
export const MAX_CATEGORIES = 25;
const NOT_RECORDED = 'Not recorded';

// ── What fits a field ───────────────────────────────────────────────────────

export const isDated = (t: ValueType): boolean => t === 'date' || t === 'moment';
export const groupable = (f: ReportField): boolean => f.type !== 'longtext' && !f.def.countOnly;

export function measureOps(f: ReportField): MeasureOp[] {
  if (f.def.countOnly) return ['distinct'];
  if (isNumeric(f.type)) return [...(f.def.adds ? ['sum', 'share-of-all'] as const : []), 'average', 'smallest', 'largest'];
  if (isDated(f.type)) return ['smallest', 'largest'];
  if (f.type === 'yesno') return ['share-yes'];
  return f.type === 'longtext' ? [] : ['distinct'];
}

const lower = (s: string) => (/^[A-Z][a-z’]/.test(s) || /^[A-Z] /.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const upper = (s: string) => s[0].toUpperCase() + s.slice(1);

export function measureLabel(m: Measure, catalog: FieldCatalog): string {
  if (m.label?.trim()) return m.label.trim();
  const f = m.field ? catalog.fields.get(m.field) : undefined;
  const { many } = catalog.subject;
  if (m.op === 'count') return upper(many);
  if (m.op === 'share-of-all') return f ? `Share of ${lower(f.label)}` : `Share of ${many}`;
  if (!f) return upper(many);
  switch (m.op) {
    case 'sum': return `Total ${lower(f.label)}`;
    case 'average': return `Average ${lower(f.label)}`;
    case 'smallest': return isDated(f.type) ? `Earliest: ${lower(f.label)}` : `Lowest ${lower(f.label)}`;
    case 'largest': return isDated(f.type) ? `Latest: ${lower(f.label)}` : `Highest ${lower(f.label)}`;
    case 'share-yes': return `${f.label}: share of Yes`;
    case 'distinct': return `Different ${f.def.countOnly ?? `values of “${f.label}”`}`;
  }
}

function measureType(m: Measure, f: ReportField | undefined): ValueType {
  if (m.op === 'count' || m.op === 'distinct') return 'count';
  if (m.op === 'share-yes' || m.op === 'share-of-all') return 'percent';
  if (!f) return 'count';
  return m.op === 'average' && f.type === 'count' ? 'number' : f.type;
}
const measureAdds = (m: Measure) => m.op === 'count' || m.op === 'sum';

/** Every field a definition mentions. */
export function fieldsUsed(def: ReportDefinition): string[] {
  const keys = def.layout === 'list'
    ? [...def.columns, ...(def.sort && !/^[gm]\d$/.test(def.sort.by) ? [def.sort.by] : [])]
    : [...def.groups.map(g => g.field), ...def.measures.map(m => m.field).filter((k): k is string => !!k)];
  return [...new Set([...keys, ...def.filters.map(f => f.field), ...(def.period ? [def.period.field] : []), ...(datedBy(def) ? [datedBy(def)!] : [])])];
}

/** The date that years are compared by. */
function datedBy(def: ReportDefinition, subject?: Subject): string | null {
  if (def.layout !== 'totals' || (def.compare !== 'years' && def.compare !== 'fiscal-years')) return null;
  return def.period?.field ?? subject?.mainDate ?? null;
}

/** The records needed to make the report. */
export function recordsNeeded(def: ReportDefinition, catalog: FieldCatalog, reads: (c: ReportCollection) => boolean): ReportCollection[] {
  const { subject } = catalog;
  const need = new Set<ReportCollection>([subject.collection, 'terms']);
  const add = (list: readonly ReportCollection[] | undefined) => list?.forEach(c => need.add(c));
  const year = datedBy(def, subject);
  for (const key of [...fieldsUsed(def), ...(year ? [year] : [])]) add(catalog.fields.get(key)?.needs);
  if (subject.terms && (def.terms.mode !== 'all' || def.compare === 'terms')) add(subject.termNeeds);
  add(subject.usually?.needs);
  // Merged people count once; that takes the people's records.
  if ((['enrollments', 'registrations', 'payments', 'attendance'] as const).some(c => need.has(c))) need.add('people');
  return [...need].filter(reads);
}

// ── Whether it can be made ──────────────────────────────────────────────────

/** Why the report cannot be made as asked. Empty = it can. */
export function definitionProblems(def: ReportDefinition, catalog: FieldCatalog): string[] {
  const out: string[] = [];
  const { fields, hidden, subject } = catalog;
  const missing = (key: string, use: string) => {
    if (fields.has(key)) return false;
    const h = hidden.get(key);
    out.push(h ? `This report ${use} “${h.label}”, and ${h.why}.` : `This report ${use} a field that no longer exists.`);
    return true;
  };
  if (def.layout === 'list') {
    if (def.columns.length === 0) out.push('Choose at least one column.');
    else if (!def.columns.some(c => fields.has(c))) out.push('Your account does not show any of the columns of this report.');
  } else {
    if (def.measures.length === 0) out.push('Choose at least one figure.');
    else if (!def.measures.some(m => !m.field || fields.has(m.field))) out.push('Your account does not show any of the figures of this report.');
    for (const g of def.groups) missing(g.field, 'is grouped by');
    if (def.compare === 'terms' && !subject.terms) out.push(`${subject.label} do not belong to terms, so terms cannot be compared.`);
    if (def.compare === 'years' || def.compare === 'fiscal-years') {
      const year = datedBy(def, subject);
      if (!year) out.push('Choose a date under “Period” to compare years by.');
      else missing(year, 'compares years by');
    }
  }
  for (const f of def.filters) {
    if (missing(f.field, 'picks its lines by')) continue;
    const p = filterProblem(f, fields.get(f.field)!);
    if (p) out.push(p);
  }
  if (def.period && !missing(def.period.field, 'uses the date') && def.period.preset === 'between') {
    const { from, to } = def.period;
    if (!from && !to) out.push('Fill in the dates of the period.');
    if (from && to && from > to) out.push('The period ends before it begins.');
  }
  if (def.terms.mode === 'chosen' && subject.terms && !(def.terms.ids?.length)) out.push('Choose at least one term.');
  return [...new Set(out)];
}

// ── Grouping ────────────────────────────────────────────────────────────────

type Order = string | number | null;
interface Bucket { key: string; label: CellValue; order: Order; first: unknown; step?: number }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Day 3 (January 4, 1970) was a Sunday: weeks are counted from there. */
const WEEK_ZERO = 3;

/** A number that goes up by one with each step, so that gaps can be found, and the words for it. */
function dateStep(day: ISODate, by: DateStep, cx: ReportContext): { step: number; label: string } {
  const [y, m] = day.split('-').map(Number);
  switch (by) {
    case 'day': { const n = toDayNumber(day); return { step: n, label: formatShortDate(day) }; }
    case 'week': {
      const start = cx.settings?.weekStartsOn ?? 0;
      const first = toDayNumber(day) - ((weekdayOf(day) - start + 7) % 7);
      return { step: (first - WEEK_ZERO - start) / 7, label: `Week of ${formatShortDate(fromDayNumber(first))}` };
    }
    case 'month': return { step: y * 12 + m - 1, label: `${MONTHS[m - 1].slice(0, 3)} ${y}` };
    case 'quarter': return { step: y * 4 + Math.floor((m - 1) / 3), label: `Q${Math.floor((m - 1) / 3) + 1} ${y}` };
    case 'year': return { step: y, label: String(y) };
    case 'fiscal-year': { const f = fiscalYearOf(day, fiscalStart(cx)); return { step: f, label: fiscalYearLabel(f, fiscalStart(cx)) }; }
    case 'month-of-year': return { step: m, label: MONTHS[m - 1] };
    case 'weekday': { const d = weekdayOf(day); return { step: (d - (cx.settings?.weekStartsOn ?? 0) + 7) % 7, label: DAYS[d] }; }
  }
}

function labelOfStep(step: number, by: DateStep, cx: ReportContext): string {
  switch (by) {
    case 'day': return formatShortDate(fromDayNumber(step));
    case 'week': return `Week of ${formatShortDate(fromDayNumber(step * 7 + WEEK_ZERO + (cx.settings?.weekStartsOn ?? 0)))}`;
    case 'month': return `${MONTHS[step % 12].slice(0, 3)} ${Math.floor(step / 12)}`;
    case 'quarter': return `Q${(step % 4) + 1} ${Math.floor(step / 4)}`;
    case 'year': return String(step);
    case 'fiscal-year': return fiscalYearLabel(step, fiscalStart(cx));
    case 'month-of-year': return MONTHS[step - 1];
    case 'weekday': return DAYS[(step + (cx.settings?.weekStartsOn ?? 0)) % 7];
  }
}

export const DATE_STEPS: Record<DateStep, string> = {
  day: 'Day', week: 'Week', month: 'Month', quarter: 'Quarter', year: 'Calendar year', 'fiscal-year': 'Fiscal year',
  'month-of-year': 'Month of the year (all years together)', weekday: 'Day of the week',
};
const STEP_NAMES: Record<DateStep, string> = {
  day: '', week: 'week', month: 'month', quarter: 'quarter', year: 'year', 'fiscal-year': 'fiscal year', 'month-of-year': 'month', weekday: 'day of the week',
};

export function groupLabel(g: Group, f: ReportField): string {
  return isDated(f.type) && STEP_NAMES[g.by ?? 'month'] ? `${f.label}, by ${STEP_NAMES[g.by ?? 'month']}` : f.label;
}

/** "month", "category": the group's name inside a title. */
const inTitle = (g: Group, f: ReportField) => (isDated(f.type) ? STEP_NAMES[g.by ?? 'month'] || lower(f.label) : lower(f.label));

function bucketOf(g: Group, f: ReportField, r: unknown, cx: ReportContext): Bucket {
  const rec = f.of(r, cx);
  const v = rec === null ? null : f.def.get(rec, cx);
  if (v === null) return { key: '', label: f.def.blank && rec !== null ? f.def.blank : NOT_RECORDED, order: null, first: rec };
  if (isDated(f.type)) {
    const day = dayOfValue(v, f.type);
    if (!day) return { key: '', label: NOT_RECORDED, order: null, first: rec };
    const { step, label } = dateStep(day, g.by ?? 'month', cx);
    return { key: `d${step}`, label, order: step, first: rec, step };
  }
  if (f.type === 'choice') {
    const choices = f.def.choices?.(cx) ?? [];
    const i = choices.findIndex(c => c.value === v);
    return { key: `c${v}`, label: choices[i]?.label ?? String(v), order: i < 0 ? choices.length : i, first: rec };
  }
  if (typeof v === 'boolean') return { key: v ? 'yes' : 'no', label: v, order: v ? 0 : 1, first: rec };
  const own = f.def.order?.(rec, cx);
  if (typeof v === 'number') return { key: `n${v}`, label: v, order: v, first: rec, step: f.def.fill ? v : undefined };
  return { key: f.def.same ? `s${f.def.same(rec, cx)}` : `t${fold(v)}`, label: v, order: own === undefined ? fold(v) : own, first: rec };
}

export function compareOrder(a: Order, b: Order): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' });
}
/** Empty values stay at the end whichever way it is sorted. */
const directed = (a: Order, b: Order, dir: 'asc' | 'desc') => (a === null || b === null || dir === 'asc' ? compareOrder(a, b) : compareOrder(b, a));

/** Two different people of one name are two lines, and each says which one it is. */
function tellApart(buckets: Bucket[], f: ReportField, cx: ReportContext): void {
  const seen = new Map<string, Bucket[]>();
  for (const b of buckets) if (b.key) { const k = String(b.label); seen.set(k, [...seen.get(k) ?? [], b]); }
  for (const twins of seen.values()) {
    if (twins.length < 2) continue;
    const told = twins.map(b => (b.first ? f.def.tell?.(b.first, cx) ?? '' : ''));
    twins.forEach((b, i) => {
      const unique = told[i] && told.filter(t => t === told[i]).length === 1;
      b.label = `${b.label} (${unique ? told[i] : `${told[i] ? `${told[i]}, ` : ''}${i + 1} of ${twins.length}`})`;
    });
  }
}

// ── Figures ─────────────────────────────────────────────────────────────────

function compute(m: Measure, f: ReportField | undefined, rows: readonly unknown[], whole: readonly unknown[], cx: ReportContext): CellValue {
  if (m.op === 'count') return rows.length;
  if (m.op === 'share-of-all') {
    const part = f ? addUp(f, rows, cx) : rows.length;
    const all = f ? addUp(f, whole, cx) : whole.length;
    return all ? (part ?? 0) / all : null;
  }
  if (!f) return null;
  if (m.op === 'distinct') {
    const seen = new Set<string>();
    for (const r of rows) {
      const rec = f.of(r, cx);
      const v = rec === null ? null : f.def.get(rec, cx);
      if (v !== null) seen.add(f.def.same ? String(f.def.same(rec, cx)) : fold(String(v)));
    }
    return seen.size;
  }
  if (m.op === 'sum') return addUp(f, rows, cx);
  const values = rows.map(r => f.read(r, cx)).filter(v => v !== null);
  if (values.length === 0) return null;
  if (m.op === 'share-yes') return values.filter(v => v === true).length / values.length;
  if (m.op === 'average') {
    const numbers = values.filter((v): v is number => typeof v === 'number');
    if (!numbers.length) return null;
    const mean = numbers.reduce((n, v) => n + v, 0) / numbers.length;
    return f.type === 'money' ? Math.round(mean) : f.type === 'percent' ? mean : Math.round(mean * 100) / 100;
  }
  return values.reduce((best, v) => ((m.op === 'smallest' ? v! < best! : v! > best!) ? v : best));
}

/** null when there are records but none has the figure. */
function addUp(f: ReportField, rows: readonly unknown[], cx: ReportContext): number | null {
  let total = 0;
  let any = rows.length === 0;
  for (const r of rows) {
    const v = f.read(r, cx);
    if (typeof v === 'number') { total += v; any = true; }
  }
  return any ? total : null;
}

// ── The report ──────────────────────────────────────────────────────────────

export interface ReportRun {
  doc: ReportDoc;
  /** Records the report was made from. */
  records: number;
}

interface Side { key: string; label: string; has: (r: unknown) => boolean }

export function runReport(def: ReportDefinition, catalog: FieldCatalog, cx: ReportContext, madeAt = new Date().toISOString()): ReportRun {
  const problems = definitionProblems(def, catalog);
  if (problems.length) throw new Error(problems.join(' '));
  const { subject, fields } = catalog;
  const notes: string[] = [];
  const covers: string[] = [];
  const used = fieldsUsed(def);

  // Which records.
  let rows: unknown[] = cx.all(subject.collection).filter(r => !subject.hide?.(r, cx));
  const u = subject.usually;
  if (u && !used.includes(u.unless)) {
    const kept = rows.filter(r => !u.without(r, cx));
    if (kept.length < rows.length) notes.push(u.note);
    rows = kept;
  }
  const terms = subject.terms ? chosenTerms(def.terms, cx) : null;
  if (subject.terms && terms) {
    const ids = new Set(terms.map(t => t?.id ?? null));
    rows = rows.filter(r => { const mine = subject.terms!(r, cx); return mine.length ? mine.some(t => ids.has(t)) : ids.has(null); });
    covers.push(`${terms.length === 1 ? 'Term' : 'Terms'}: ${terms.map(t => t?.name ?? 'no term').join(', ')}`);
  } else if (subject.terms && cx.all('terms').length) covers.push('All terms');
  if (def.period) {
    const f = fields.get(def.period.field)!;
    const { from, to } = periodRange(def.period, cx.today, fiscalStart(cx));
    rows = rows.filter(r => { const d = dayOfValue(f.read(r, cx), f.type); return d !== null && (!from || d >= from) && (!to || d <= to); });
    covers.push(describePeriod(def.period, f.label, cx));
  }
  if (def.filters.length) {
    const tests = def.filters.map(f => ({ f, field: fields.get(f.field)! }));
    rows = rows.filter(r => (def.match === 'any' ? tests.some(t => passes(t.f, t.field, r, cx)) : tests.every(t => passes(t.f, t.field, r, cx))));
    covers.push(tests.map(t => describeFilter(t.f, t.field, cx)).join(def.match === 'any' ? ' or ' : '; '));
  }

  const left = [...(def.layout === 'list' ? def.columns : def.measures.map(m => m.field ?? ''))].filter(k => k && !fields.has(k));
  for (const key of new Set(left)) {
    const h = catalog.hidden.get(key);
    notes.push(h ? `“${h.label}” is left out: ${h.why}.` : 'A field that no longer exists is left out.');
  }
  for (const key of used) { const help = fields.get(key)?.def.help; if (help) notes.push(`${fields.get(key)!.label}: ${help}`); }

  const made = def.layout === 'list' ? makeList(def, catalog, cx, rows, notes) : makeTotals(def, catalog, cx, rows, notes, terms);
  return {
    records: rows.length,
    doc: {
      title: def.title.trim() || suggestTitle(def, catalog),
      school: cx.settings?.org.name ?? '',
      covers: covers.filter(Boolean),
      sections: [{
        title: '', charts: made.chart && made.table.rows.length ? [made.chart] : undefined, table: made.table,
        empty: `No ${subject.many} match this report.`,
      }],
      notes: [...new Set(notes)],
      madeAt,
    },
  };
}

export function describeFilter(f: ReportDefinition['filters'][number], field: ReportField, cx: ReportContext): string {
  const n = valuesNeeded(f.op);
  const words = (f.values ?? []).filter(v => v.trim() !== '').map(v => {
    if (field.type === 'choice') return field.def.choices?.(cx).find(c => c.value === v)?.label ?? v;
    if (field.type === 'date' || field.type === 'moment') return formatShortDate(v);
    if (field.type === 'money') return v.trim().startsWith('$') ? v.trim() : `$${v.trim()}`;
    return field.type === 'time' ? formatValue(v, 'time') : v;
  });
  if (f.op === 'between') return `${field.label} ${f.values?.[0]?.trim() && f.values?.[1]?.trim() ? `is between ${words[0]} and ${words[1]}` : `${f.values?.[0]?.trim() ? opWords('at-least', field.type) : opWords('at-most', field.type)} ${words[0]}`}`;
  return `${field.label} ${opWords(f.op, field.type)}${n === 0 ? '' : ` ${words.join(' or ')}`}`;
}

export function suggestTitle(def: ReportDefinition, catalog: FieldCatalog): string {
  const { subject, fields } = catalog;
  if (def.layout === 'list') return subject.label;
  const by = def.groups.filter(g => fields.has(g.field)).map(g => inTitle(g, fields.get(g.field)!));
  const what = def.measures[0] ? measureLabel(def.measures[0], catalog) : subject.label;
  return `${what}${by.length ? ` by ${by.join(' and ')}` : ''}`;
}

/** Columns whose names are the same say which record they are from. */
function columnLabels(list: ReportField[]): string[] {
  return list.map(f => (list.filter(x => x.label === f.label).length > 1 ? `${f.label} (${f.group.toLowerCase()})` : f.label));
}

const orderOf = (f: ReportField, r: unknown, cx: ReportContext): Order => bucketOf({ field: f.key, by: 'day' }, f, r, cx).order;

function cellOf(f: ReportField, r: unknown, cx: ReportContext): CellValue {
  const rec = f.of(r, cx);
  if (rec === null) return null;
  const v = f.def.get(rec, cx);
  if (v === null) return f.def.blank ?? null;
  return f.type === 'choice' ? f.def.choices?.(cx).find(c => c.value === v)?.label ?? v : v;
}

function makeList(def: ReportDefinition, catalog: FieldCatalog, cx: ReportContext, rows: unknown[], notes: string[]): { table: ReportTable; chart?: ChartSpec } {
  const list = def.columns.map(k => catalog.fields.get(k)).filter((f): f is ReportField => !!f);
  const labels = columnLabels(list).map((l, i) => def.headings?.[list[i].key]?.trim() || l);
  const columns: TableColumn[] = list.map((f, i) => ({ key: f.key, label: labels[i], type: f.type, adds: f.def.adds }));

  const keys = [...(def.sort && catalog.fields.has(def.sort.by) ? [{ f: catalog.fields.get(def.sort.by)!, dir: def.sort.dir }] : []), ...list.map(f => ({ f, dir: 'asc' as const }))];
  const sorted = rows.map(r => ({ r, by: keys.map(k => (k.f.type === 'moment' ? (k.f.read(r, cx) as string | null) : orderOf(k.f, r, cx))) }))
    .sort((a, b) => { for (let i = 0; i < keys.length; i++) { const c = directed(a.by[i], b.by[i], keys[i].dir); if (c) return c; } return 0; })
    .map(x => x.r);
  const shown = def.top ? sorted.slice(0, def.top) : sorted;
  const table: ReportTable = { columns, rows: shown.map(r => list.map(f => cellOf(f, r, cx))) };
  if (def.totalLine && rows.length > 0 && list.some(f => f.def.adds)) {
    table.total = list.map(f => (f.def.adds ? addUp(f, rows, cx) : null));
    const free = list.findIndex(f => !f.def.adds);
    if (free === 0) table.total[0] = cut(shown.length, rows.length) ? `Total of all ${rows.length}` : 'Total';
    else notes.push(cut(shown.length, rows.length) ? `The last line adds up all ${rows.length} lines.` : 'The last line adds up the lines above it.');
  }
  if (cut(shown.length, rows.length)) notes.push(`Shows the first ${shown.length} of ${rows.length} lines.`);

  const by = list.findIndex(f => !isNumeric(f.type));
  const value = def.chartOf && list.some(f => f.key === def.chartOf) ? list.findIndex(f => f.key === def.chartOf) : list.findIndex(f => isNumeric(f.type));
  if (def.chart === 'none' || by < 0 || value < 0 || !isNumeric(list[value].type)) return { table };
  return {
    table,
    chart: chart(def.chart, `${labels[value]} by ${lower(labels[by])}`, table.rows.map(r => formatValue(r[by], list[by].type) || NOT_RECORDED),
      [{ name: labels[value], values: table.rows.map(r => (typeof r[value] === 'number' ? r[value] : null)) }], list[value].type, isDated(list[by].type)),
  };
}

const cut = (shown: number, all: number) => shown < all;

function sidesOf(def: ReportDefinition, catalog: FieldCatalog, cx: ReportContext, rows: unknown[], terms: ReturnType<typeof chosenTerms>, notes: string[]): Side[] {
  const { subject, fields } = catalog;
  if (def.compare === 'terms') {
    const of = (r: unknown) => { const t = subject.terms!(r, cx); return t.length ? t : [null]; };
    let list = terms ?? [...cx.termsInOrder().filter(t => rows.some(r => of(r).includes(t.id))), ...(rows.some(r => of(r).includes(null)) ? [null] : [])];
    if (list.length > MAX_SERIES) { list = list.slice(-MAX_SERIES); notes.push(`Only the latest ${MAX_SERIES} terms are side by side.`); }
    return list.map(t => ({ key: t?.id ?? TERM_NONE, label: t?.name ?? 'No term', has: r => of(r).includes(t?.id ?? null) }));
  }
  if (def.compare === 'years' || def.compare === 'fiscal-years') {
    const f = fields.get(datedBy(def, subject)!)!;
    const by: DateStep = def.compare === 'years' ? 'year' : 'fiscal-year';
    const year = (r: unknown) => { const d = dayOfValue(f.read(r, cx), f.type); return d ? dateStep(d, by, cx).step : null; };
    const known = [...new Set(rows.map(year).filter((y): y is number => y !== null))].sort((a, b) => a - b);
    let list = known.length ? Array.from({ length: Math.min(200, known[known.length - 1] - known[0] + 1) }, (_, i) => known[0] + i) : [];
    if (list.length > MAX_SERIES) { list = list.slice(-MAX_SERIES); notes.push(`Only the latest ${MAX_SERIES} years are side by side.`); }
    if (rows.some(r => year(r) === null)) notes.push(`Lines without “${f.label}” belong to no year and are not in the columns.`);
    return list.map(y => ({ key: String(y), label: labelOfStep(y, by, cx), has: r => year(r) === y }));
  }
  return [];
}

function makeTotals(
  def: ReportDefinition, catalog: FieldCatalog, cx: ReportContext, rows: unknown[], notes: string[], terms: ReturnType<typeof chosenTerms>,
): { table: ReportTable; chart?: ChartSpec } {
  const { fields } = catalog;
  const groups = def.groups.slice(0, MAX_GROUPS).map(g => ({ g, f: fields.get(g.field)! }));
  const measures = def.measures.map((m, i) => ({ m, id: `m${i}`, f: m.field ? fields.get(m.field) : undefined })).filter(x => !x.m.field || x.f)
    .map(x => ({ ...x, label: measureLabel(x.m, catalog), type: measureType(x.m, x.f) }));
  const sides = sidesOf(def, catalog, cx, rows, terms, notes);
  if (def.compare !== 'none' && sides.length === 1) notes.push(`Only one ${def.compare === 'terms' ? 'term' : 'year'} has anything to show, so there is nothing to compare it with.`);
  const compared = def.compare !== 'none';

  // The lines.
  const lines = new Map<string, { at: Bucket[]; rows: unknown[] }>();
  const levels = groups.map(() => new Map<string, Bucket>());
  for (const r of rows) {
    const at = groups.map(({ g, f }, i) => { const b = bucketOf(g, f, r, cx); const known = levels[i].get(b.key); if (known) return known; levels[i].set(b.key, b); return b; });
    const key = at.map(b => b.key).join('\u0000');
    const line = lines.get(key);
    if (line) line.rows.push(r); else lines.set(key, { at, rows: [r] });
  }
  levels.forEach((level, i) => tellApart([...level.values()], groups[i].f, cx));

  // Weeks or months in which nothing happened are lines too, or a chart would hide them.
  const stepBy = groups.length === 1 ? (isDated(groups[0].f.type) ? groups[0].g.by ?? 'month' : groups[0].f.def.fill ? 'number' : null) : null;
  if (stepBy) {
    const steps = [...levels[0].values()].map(b => b.step).filter((s): s is number => s !== undefined);
    if (steps.length) {
      const lo = Math.min(...steps); const hi = Math.max(...steps);
      if (hi - lo < 400) {
        for (let s = lo; s <= hi; s++) {
          const key = stepBy === 'number' ? `n${s}` : `d${s}`;
          if (!lines.has(key)) lines.set(key, { at: [{ key, label: stepBy === 'number' ? s : labelOfStep(s, stepBy, cx), order: s, first: null, step: s }], rows: [] });
        }
      }
    }
  }

  // The figures of a line: one per measure, or one per measure and side, with the change between two sides.
  const change = compared && sides.length === 2;
  const figures = (mine: readonly unknown[]): CellValue[] => measures.flatMap(({ m, f, type }) => {
    if (!compared) return [compute(m, f, mine, rows, cx)];
    const each = sides.map(s => compute(m, f, mine.filter(s.has), rows.filter(s.has), cx));
    return [...each, ...(change ? differences(each, type) : [])];
  });
  const columns: TableColumn[] = [
    ...groups.map(({ g, f }, i) => ({ key: `g${i}`, label: groupLabel(g, f), type: (isDated(f.type) || f.type === 'choice' ? 'text' : f.type) as ValueType })),
    ...measures.flatMap(({ m, id, label, type }): TableColumn[] => {
      const adds = measureAdds(m);
      if (!compared) return [{ key: id, label, type, adds }];
      const name = (s: string) => (measures.length > 1 ? `${label}, ${s}` : s);
      return [
        ...sides.map(s => ({ key: `${id}:${s.key}`, label: name(s.label), type, adds })),
        ...(change && isNumeric(type) ? [
          { key: `${id}:change`, label: name(type === 'percent' ? 'Change (points)' : 'Change'), type, adds },
          ...(type === 'percent' ? [] : [{ key: `${id}:rate`, label: name('Change in %'), type: 'percent' as const }]),
        ] : []),
      ];
    }),
  ];

  const all = [...lines.values()].map(l => ({ at: l.at, cells: figures(l.rows) }));
  const natural = (a: typeof all[number], b: typeof all[number]) => { for (let i = 0; i < groups.length; i++) { const c = compareOrder(a.at[i].order, b.at[i].order); if (c) return c; } return 0; };
  all.sort(natural);
  if (def.sort) {
    const { by, dir } = def.sort;
    const g = /^g(\d)$/.exec(by);
    const col = g ? -1 : columns.findIndex(c => c.key === (compared && sides.length ? `${by}:${sides[sides.length - 1].key}` : by)) - groups.length;
    if (g && groups[Number(g[1])]) all.sort((a, b) => directed(a.at[Number(g[1])].order, b.at[Number(g[1])].order, dir));
    else if (col >= 0) all.sort((a, b) => directed(asOrder(a.cells[col]), asOrder(b.cells[col]), dir));
  }

  // Adding up as it goes down the lines.
  if (def.running && stepBy) runningTotals(all.map(l => l.cells), measures.map(x => x.m), sides.length || 1, change, measures.map(x => x.type));

  const shown = def.top ? all.slice(0, def.top) : all;
  const table: ReportTable = { columns, rows: shown.map(l => [...l.at.map(b => b.label), ...l.cells]) };
  if (cut(shown.length, all.length)) notes.push(`Shows the first ${shown.length} of ${all.length} lines.`);
  if (def.totalLine && groups.length > 0 && rows.length > 0 && !(def.running && stepBy)) {
    table.total = [cut(shown.length, all.length) ? `Total of all ${all.length} lines` : 'Total', ...groups.slice(1).map(() => null), ...figures(rows)];
  }

  if (def.chart === 'none' || !measures.length) return { table };
  const which = Math.max(0, measures.findIndex(x => x.id === def.chartOf));
  const { label, type, m } = measures[which];
  if (!isNumeric(type)) return { table };
  const start = columns.findIndex(c => c.key === (compared ? `${measures[which].id}:${sides[0]?.key}` : measures[which].id));
  if (start < 0) return { table };
  const num = (v: CellValue) => (typeof v === 'number' ? v : null);
  const names = (r: CellValue[], n: number) => r.slice(0, n).map((v, i) => formatValue(v, columns[i].type) || NOT_RECORDED).join(', ');
  const timeline = !!stepBy;

  if (groups.length === 0) {
    if (!compared || sides.length < 2) return { table };
    return { table, chart: chart(def.chart === 'share' || def.chart === 'stacked' ? 'column' : def.chart, label, sides.map(s => s.label), [{ name: label, values: sides.map((_, i) => num(table.rows[0]?.[start + i] ?? null)) }], type, true) };
  }
  const title = `${label} by ${groups.map(({ g, f }) => inTitle(g, f)).join(' and ')}`;
  if (compared) {
    return { table, chart: chart(def.chart, title, table.rows.map(r => names(r, groups.length)), sides.map((s, i) => ({ name: s.label, values: table.rows.map(r => num(r[start + i])) })), type, timeline) };
  }
  if (groups.length === 1) {
    return { table, chart: chart(def.chart, title, table.rows.map(r => names(r, 1)), [{ name: label, values: table.rows.map(r => num(r[start])) }], type, timeline) };
  }
  // Two groups: the first along the axis, the second as the colors.
  const cats = [...new Set(shown.map(l => l.at[0]))];
  let series = [...new Set(shown.map(l => l.at[1]))].sort((a, b) => compareOrder(a.order, b.order))
    .map(b => ({ name: formatValue(b.label, columns[1].type), values: cats.map(c => { const l = shown.find(x => x.at[0] === c && x.at[1] === b); return l ? num(l.cells[start - groups.length]) : measureAdds(m) ? 0 : null; }) }));
  let note: string | undefined;
  if (series.length > MAX_SERIES) {
    const size = (s: ChartSeries) => s.values.reduce((n: number, v) => n + Math.abs(v ?? 0), 0);
    const big = new Set([...series].sort((a, b) => size(b) - size(a)).slice(0, MAX_SERIES - 1));
    const rest = series.filter(s => !big.has(s));
    series = series.filter(s => big.has(s));
    if (measureAdds(m)) series.push({ name: 'All others', values: cats.map((_, i) => rest.reduce((n, s) => n + (s.values[i] ?? 0), 0)) });
    note = measureAdds(m) ? `“All others” puts ${rest.length} together; the table has each of them.` : `The chart shows ${MAX_SERIES - 1} of ${rest.length + MAX_SERIES - 1}; the table has them all.`;
  }
  const out = chart(def.chart === 'share' ? 'stacked' : def.chart, title, cats.map(c => formatValue(c.label, columns[0].type)), series, type, false);
  return { table, chart: note ? { ...out, note: [note, out.note].filter(Boolean).join(' ') } : out };
}

const asOrder = (v: CellValue): Order => (typeof v === 'boolean' ? (v ? 0 : 1) : v);

function differences(each: CellValue[], type: ValueType): CellValue[] {
  if (!isNumeric(type)) return [];
  const [a, b] = each;
  const both = typeof a === 'number' && typeof b === 'number';
  const diff = both ? b - a : null;
  return type === 'percent' ? [diff] : [diff, both && a !== 0 ? (b - a) / Math.abs(a) : null];
}

/** Each line becomes the sum so far; a side stops after its last line with anything in it. */
function runningTotals(lines: CellValue[][], measures: Measure[], sides: number, change: boolean, types: ValueType[]): void {
  let col = 0;
  measures.forEach((m, k) => {
    const extra = change && isNumeric(types[k]) ? (types[k] === 'percent' ? 1 : 2) : 0;
    if (measureAdds(m)) {
      for (let s = 0; s < sides; s++) {
        const last = lines.reduce((at, l, i) => (l[col + s] ? i : at), -1);
        let sum = 0;
        lines.forEach((l, i) => { sum += typeof l[col + s] === 'number' ? (l[col + s] as number) : 0; l[col + s] = i <= last ? sum : null; });
      }
      if (extra) for (const l of lines) differences(l.slice(col, col + 2), types[k]).forEach((v, i) => { l[col + sides + i] = v; });
    }
    col += sides + extra;
  });
}

/** The chart, with what must be said about it. */
export function chart(kind: ChartSpec['kind'], title: string, categories: string[], series: ChartSeries[], type: ValueType, timeline: boolean): ChartSpec {
  let note: string | undefined;
  let k = kind;
  if (k === 'share' && (series.length !== 1 || series[0].values.some(v => (v ?? 0) < 0))) k = 'bar';
  if (k === 'stacked' && (type === 'percent' || series.some(s => s.values.some(v => (v ?? 0) < 0)))) k = 'column';
  if (k === 'stacked' && series.length === 1) k = 'column';
  if (k !== 'share' && categories.length > MAX_CATEGORIES && !(k === 'line' || timeline)) {
    note = `The chart shows the first ${MAX_CATEGORIES} of ${categories.length}; the table has them all.`;
    categories = categories.slice(0, MAX_CATEGORIES);
    series = series.map(s => ({ ...s, values: s.values.slice(0, MAX_CATEGORIES) }));
  }
  if (k === 'share') {
    const parts = categories.map((name, i) => ({ name, value: series[0].values[i] ?? 0 })).filter(p => p.value > 0).sort((a, b) => b.value - a.value);
    if (parts.length > 6) {
      const rest = parts.splice(5);
      parts.push({ name: 'All others', value: rest.reduce((n, p) => n + p.value, 0) });
      note = `“All others” puts ${rest.length} together; the table has each of them.`;
    }
    categories = parts.map(p => p.name);
    series = [{ name: series[0].name, values: parts.map(p => p.value) }];
  }
  return { kind: k, title, summary: summarize(title, categories, series, type), categories, series, type, note };
}

function summarize(title: string, categories: string[], series: ChartSeries[], type: ValueType): string {
  const parts = series.slice(0, 4).map(s => {
    const known = s.values.map((v, i) => ({ v, c: categories[i] })).filter((x): x is { v: number; c: string } => x.v !== null);
    if (!known.length) return `${s.name}: nothing.`;
    const hi = known.reduce((a, b) => (b.v > a.v ? b : a));
    const lo = known.reduce((a, b) => (b.v < a.v ? b : a));
    const head = series.length > 1 ? `${s.name}: highest` : 'Highest';
    return `${head} ${formatValue(hi.v, type)} (${hi.c})${known.length > 1 && lo !== hi ? `; lowest ${formatValue(lo.v, type)} (${lo.c})` : ''}.`;
  });
  return `Chart: ${title}. ${parts.join(' ')} The table has every figure.`;
}
