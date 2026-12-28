/**
 * Reports on any field: what a report asks for (ReportDefinition, which is
 * also what is saved) and what comes out (ReportDoc, which the screen, the PDF,
 * the Excel file and the CSV file all show in the same way).
 */
import type { ID, ISODate } from '../model';

/**
 * How a value is meant. Values themselves are plain: money in cents, percent
 * as a share (0.5), dates 'YYYY-MM-DD', moments ISO timestamps; null = empty.
 */
export type ValueType =
  | 'text' | 'longtext' | 'count' | 'number' | 'money' | 'percent' | 'date' | 'moment' | 'time' | 'yesno' | 'choice';
/** Text in a column of numbers is allowed ("No limit"). */
export type CellValue = string | number | boolean | null;

// ── What a report asks for ──────────────────────────────────────────────────

export type SubjectKey =
  | 'places' | 'registrations' | 'people' | 'offerings' | 'terms' | 'attendance' | 'meetings' | 'payments' | 'expenses' | 'batches'
  | 'presenters' | 'hosts' | 'venues' | 'bookings' | 'awards' | 'documents' | 'messages' | 'videos' | 'accounts' | 'audit';

export type DateStep = 'day' | 'week' | 'month' | 'quarter' | 'year' | 'fiscal-year' | 'month-of-year' | 'weekday';
export interface Group {
  /** Field key, e.g. 'offering.category'. */
  field: string;
  /** For dates: put together by month, year… */
  by?: DateStep;
}

export type MeasureOp = 'count' | 'distinct' | 'sum' | 'average' | 'smallest' | 'largest' | 'share-yes' | 'share-of-all';
export interface Measure {
  op: MeasureOp;
  /** Not used by 'count'; without one, 'share-of-all' is the share of all the lines counted. */
  field?: string;
  /** Heading of the column, instead of the one Schola makes up. */
  label?: string;
}

export type FilterOp =
  | 'is' | 'is-not' | 'contains' | 'contains-not' | 'starts' | 'more' | 'at-least' | 'less' | 'at-most' | 'between'
  | 'empty' | 'not-empty' | 'yes' | 'no';
export interface Filter {
  field: string;
  op: FilterOp;
  /** As typed: money in dollars, dates 'YYYY-MM-DD'. 'is' and 'is-not' may name several. */
  values?: string[];
}

/** Which terms. 'begun' = the latest one that has begun; 'same-season' = this term and the one a year earlier. */
export interface TermChoice {
  mode: 'all' | 'current' | 'begun' | 'current-previous' | 'same-season' | 'latest' | 'chosen';
  /** For 'latest': how many. */
  count?: number;
  /** For 'chosen'; TERM_NONE stands for "no term". */
  ids?: ID[];
}
/** Stands for "no term" wherever a term is chosen. */
export const TERM_NONE = '__none__';

export type PeriodPreset =
  | 'this-month' | 'last-month' | 'this-year' | 'last-year' | 'this-fiscal-year' | 'last-fiscal-year' | 'last-12-months'
  | 'last-30-days' | 'next-30-days' | 'between';
export interface Period {
  /** A date field of the report. */
  field: string;
  preset: PeriodPreset;
  from?: ISODate;
  to?: ISODate;
}

export type ChartKind = 'none' | 'bar' | 'column' | 'line' | 'stacked' | 'share';

export interface ReportDefinition {
  v: 1;
  title: string;
  subject: SubjectKey;
  /** 'list' = one line per record; 'totals' = grouped, counted and added up. */
  layout: 'list' | 'totals';
  /** Field keys, for a list. */
  columns: string[];
  /** At most two, for totals. None = one line for everything. */
  groups: Group[];
  measures: Measure[];
  /** Side by side, for totals: a column for each term, or for each year of the period's date. */
  compare: 'none' | 'terms' | 'years' | 'fiscal-years';
  /** Add up as it goes down the lines (e.g. registrations by week). */
  running?: boolean;
  terms: TermChoice;
  period: Period | null;
  filters: Filter[];
  match: 'all' | 'any';
  /** 'g0' 'g1' = a group, 'm0' 'm1'… = a figure, or a field key for a list. null = the natural order. */
  sort: { by: string; dir: 'asc' | 'desc' } | null;
  /** Only the first so many lines. */
  top: number | null;
  totalLine: boolean;
  chart: ChartKind;
  /** What the chart shows: 'm0', 'm1'… or, in a list, a field key. null = the first figure. */
  chartOf?: string | null;
  /** Other headings for the columns of a list, by field key. */
  headings?: Record<string, string>;
}

/** What a report has when nothing was chosen. */
export const EMPTY: Omit<ReportDefinition, 'subject' | 'title'> = {
  v: 1, layout: 'list', columns: [], groups: [], measures: [], compare: 'none', terms: { mode: 'all' }, period: null,
  filters: [], match: 'all', sort: null, top: null, totalLine: true, chart: 'none',
};

// ── What comes out ──────────────────────────────────────────────────────────

export interface TableColumn {
  key: string;
  label: string;
  type: ValueType;
  /** This column may be added up in a total line. */
  adds?: boolean;
}

export interface ReportTable {
  columns: TableColumn[];
  rows: CellValue[][];
  total?: CellValue[];
}

export interface ChartSeries { name: string; values: (number | null)[] }
export interface ChartSpec {
  kind: Exclude<ChartKind, 'none'>;
  title: string;
  /** For people who cannot see the picture. */
  summary: string;
  categories: string[];
  series: ChartSeries[];
  type: ValueType;
  /** Something the reader must know, e.g. that the smallest groups are not drawn. */
  note?: string;
}

export interface Figure { label: string; value: CellValue; type: ValueType; hint?: string }

export interface ReportSection {
  title: string;
  note?: string;
  charts?: ChartSpec[];
  table: ReportTable;
  /** Said instead of an empty table. */
  empty?: string;
}

export interface ReportDoc {
  title: string;
  school: string;
  /** What it covers: terms, dates, conditions. */
  covers: string[];
  figures?: Figure[];
  sections: ReportSection[];
  /** How figures were worked out, or what was left out. */
  notes: string[];
  madeAt: string;
}

/** What the person looking at the report may see. */
export interface Viewer {
  can: (permission: import('../roles').Permission) => boolean;
  /** The records of this collection reach them in full (a server may leave them out). */
  reads: (collection: import('./context').ReportCollection) => boolean;
}
