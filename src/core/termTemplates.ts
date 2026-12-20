/**
 * Suggested terms and numbering series for the setup wizard, the Settings
 * page and the Terms page. Pure functions: nothing here reads or writes a store.
 *
 * Term systems (Settings.termSystem):
 *   'semesters-2'  Fall, Spring                       (academic year starting in September)
 *   'semesters-3'  Fall, Spring, Summer               (academic year starting in September)
 *   'semesters-4'  Fall, Winter, Spring, Summer       (academic year starting in September)
 *   'quarters'     four quarters of the calendar year, named Q1–Q4 or Winter/Spring/Summer/Fall
 *   'custom'       a number of equal terms through the academic year, named "Term 1", "Term 2"…
 *   'none'         NO terms at all. The model says 'none' means "offerings are not grouped
 *                  into terms": offerings and registrations keep termId = null,
 *                  Settings.currentTermId stays null, and src/core/deadlines.ts then treats
 *                  every offering as having no term (no "opens" date; a 'term' deadline would
 *                  have nothing to read, so that deadline mode is refused for 'none' — see
 *                  src/core/settingsRules.ts). Numbering series must then restart never
 *                  (perTerm = false) and cannot use {term.seq}, {term.code}, {yyyy} or {yy}
 *                  (they print as empty text without a term).
 *
 * Dates: each term starts on the first Monday on or after an anchor day and
 * ends on the Friday of its last week. They are suggestions; people edit them
 * before anything is saved.
 *
 * Registration dates follow RegistrationRules.deadlineMode:
 *   'none'          opens = null, closes = null (open as soon as offerings are published,
 *                   no deadline);
 *   'term'          opens `opensDaysBefore` (42) days before the term starts, closes
 *                   `closesDaysBefore` (7) days before it starts;
 *   'per-offering'  opens as for 'term'; closes = null, because each offering closes a
 *                   number of days before its own first meeting.
 */
import type {
  ISODate, NewRecord, NumberingSeries, Offering, OfferingKind, RegistrationRules, Term, TermSystem,
} from './model';
import { formatNumber, usedNumbers, validatePattern } from './numbering';
import { addDays, toDayNumber, weekdayOf } from './schedule';

export type QuarterNaming = 'numbered' | 'seasonal';
export type DeadlineMode = RegistrationRules['deadlineMode'];
export type TermDraft = NewRecord<Term>;

export interface TermSystemInfo {
  id: TermSystem;
  label: string;
  description: string;
}

/** The choices, in the order the screens show them. */
export const TERM_SYSTEMS: readonly TermSystemInfo[] = [
  { id: 'semesters-2', label: 'Two terms a year', description: 'Fall and Spring.' },
  { id: 'semesters-3', label: 'Three terms a year', description: 'Fall, Spring and Summer.' },
  { id: 'semesters-4', label: 'Four terms a year', description: 'Fall, Winter, Spring and Summer.' },
  { id: 'quarters', label: 'Quarters', description: 'Four quarters of the calendar year, called Q1 to Q4 or by season.' },
  { id: 'custom', label: 'My own terms', description: 'Any number of terms with names and dates you choose.' },
  { id: 'none', label: 'No terms', description: 'Offerings are not grouped into terms. Registration runs all year.' },
];

export function termSystemLabel(system: TermSystem): string {
  return TERM_SYSTEMS.find(s => s.id === system)?.label ?? system;
}

export interface TermTemplateOptions {
  /**
   * The year the first suggested term starts: for semesters and custom terms,
   * the year of the Fall term that begins the academic year; for quarters,
   * the calendar year.
   */
  startYear: number;
  /** Sequence number of the first suggested term (default 1). */
  firstSequence?: number;
  /** 'quarters' only (default 'numbered'). */
  quarterNaming?: QuarterNaming;
  /** 'custom' only: how many terms in the year, 1–12 (default 2). */
  customCount?: number;
  /** Default 'none'. */
  deadlineMode?: DeadlineMode;
  /** Registration opens this many days before a term starts (default 42). */
  opensDaysBefore?: number;
  /** With deadline mode 'term': registration closes this many days before a term starts (default 7). */
  closesDaysBefore?: number;
}

export const DEFAULT_OPENS_DAYS_BEFORE = 42;
export const DEFAULT_CLOSES_DAYS_BEFORE = 7;

interface Shape {
  /** Season or quarter name without the year. */
  name: string;
  /** Code prefix; the two-digit year is added. */
  code: string;
  month: number;
  day: number;
  /** 0 = startYear, 1 = the year after. */
  yearOffset: 0 | 1;
  weeks: number;
}

const SHAPES: Record<'semesters-2' | 'semesters-3' | 'semesters-4', Shape[]> = {
  'semesters-2': [
    { name: 'Fall', code: 'FA', month: 9, day: 8, yearOffset: 0, weeks: 14 },
    { name: 'Spring', code: 'SP', month: 1, day: 12, yearOffset: 1, weeks: 16 },
  ],
  'semesters-3': [
    { name: 'Fall', code: 'FA', month: 9, day: 8, yearOffset: 0, weeks: 14 },
    { name: 'Spring', code: 'SP', month: 1, day: 12, yearOffset: 1, weeks: 15 },
    { name: 'Summer', code: 'SU', month: 6, day: 1, yearOffset: 1, weeks: 10 },
  ],
  'semesters-4': [
    { name: 'Fall', code: 'FA', month: 9, day: 8, yearOffset: 0, weeks: 11 },
    { name: 'Winter', code: 'WI', month: 1, day: 5, yearOffset: 1, weeks: 10 },
    { name: 'Spring', code: 'SP', month: 3, day: 29, yearOffset: 1, weeks: 10 },
    { name: 'Summer', code: 'SU', month: 6, day: 14, yearOffset: 1, weeks: 8 },
  ],
};

const QUARTERS: { numbered: string; seasonal: string; code: string; month: number; day: number; weeks: number }[] = [
  { numbered: 'Q1', seasonal: 'Winter', code: 'WI', month: 1, day: 5, weeks: 12 },
  { numbered: 'Q2', seasonal: 'Spring', code: 'SP', month: 4, day: 5, weeks: 12 },
  { numbered: 'Q3', seasonal: 'Summer', code: 'SU', month: 7, day: 5, weeks: 10 },
  { numbered: 'Q4', seasonal: 'Fall', code: 'FA', month: 10, day: 4, weeks: 11 },
];

function iso(year: number, month: number, day: number): ISODate {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The first Monday on or after the given day. */
export function mondayOnOrAfter(d: ISODate): ISODate {
  return addDays(d, (8 - weekdayOf(d)) % 7);
}

/** Start on a Monday, end on the Friday of the last week. */
function span(anchor: ISODate, weeks: number): { startDate: ISODate; endDate: ISODate } {
  const startDate = mondayOnOrAfter(anchor);
  return { startDate, endDate: addDays(startDate, Math.max(1, weeks) * 7 - 3) };
}

const yy = (year: number) => String(year).slice(-2);

/** Registration opening and closing dates for a term starting on `startDate`. */
export function registrationDatesFor(
  startDate: ISODate | null,
  mode: DeadlineMode,
  opts: Pick<TermTemplateOptions, 'opensDaysBefore' | 'closesDaysBefore'> = {},
): Pick<Term, 'registrationOpens' | 'registrationCloses'> {
  if (mode === 'none' || !startDate) return { registrationOpens: null, registrationCloses: null };
  const opens = addDays(startDate, -Math.max(0, opts.opensDaysBefore ?? DEFAULT_OPENS_DAYS_BEFORE));
  if (mode === 'per-offering') return { registrationOpens: opens, registrationCloses: null };
  return { registrationOpens: opens, registrationCloses: addDays(startDate, -Math.max(0, opts.closesDaysBefore ?? DEFAULT_CLOSES_DAYS_BEFORE)) };
}

/**
 * Brings the registration dates of terms in line with a (new) deadline mode:
 *  - 'none' clears both dates;
 *  - 'term' fills dates that are empty and keeps any already set;
 *  - 'per-offering' clears the closing date (each offering closes on its own)
 *    and fills an empty opening date.
 */
export function applyDeadlineMode<T extends Pick<Term, 'startDate' | 'registrationOpens' | 'registrationCloses'>>(
  terms: readonly T[], mode: DeadlineMode, opts: Pick<TermTemplateOptions, 'opensDaysBefore' | 'closesDaysBefore'> = {},
): T[] {
  return terms.map(t => {
    const suggested = registrationDatesFor(t.startDate, mode, opts);
    if (mode === 'none') return { ...t, registrationOpens: null, registrationCloses: null };
    if (mode === 'per-offering') return { ...t, registrationOpens: t.registrationOpens ?? suggested.registrationOpens, registrationCloses: null };
    return {
      ...t,
      registrationOpens: t.registrationOpens ?? suggested.registrationOpens,
      registrationCloses: t.registrationCloses ?? suggested.registrationCloses,
    };
  });
}

function draft(
  name: string, code: string, sequence: number, dates: { startDate: ISODate; endDate: ISODate },
  opts: Pick<TermTemplateOptions, 'deadlineMode' | 'opensDaysBefore' | 'closesDaysBefore'>,
): TermDraft {
  return {
    name, code, sequence, ...dates,
    ...registrationDatesFor(dates.startDate, opts.deadlineMode ?? 'none', opts),
    status: 'planning',
  };
}

/**
 * Suggested terms for one year of the given system, in date order, numbered
 * from `firstSequence`. The first one is marked 'open', the rest 'planning'.
 * 'none' gives no terms (see the note at the top of this file).
 */
export function suggestTerms(system: TermSystem, opts: TermTemplateOptions): TermDraft[] {
  const seq0 = Math.max(1, Math.floor(opts.firstSequence ?? 1));
  const Y = opts.startYear;
  let out: TermDraft[] = [];
  switch (system) {
    case 'none':
      return [];
    case 'semesters-2':
    case 'semesters-3':
    case 'semesters-4':
      out = SHAPES[system].map((s, i) => {
        const year = Y + s.yearOffset;
        return draft(`${s.name} ${year}`, `${s.code}${yy(year)}`, seq0 + i, span(iso(year, s.month, s.day), s.weeks), opts);
      });
      break;
    case 'quarters': {
      const naming = opts.quarterNaming ?? 'numbered';
      out = QUARTERS.map((q, i) => draft(
        naming === 'numbered' ? `${q.numbered} ${Y}` : `${q.seasonal} ${Y}`,
        naming === 'numbered' ? `${yy(Y)}${q.numbered}` : `${q.code}${yy(Y)}`,
        seq0 + i, span(iso(Y, q.month, q.day), q.weeks), opts,
      ));
      break;
    }
    case 'custom': {
      const count = Math.min(12, Math.max(1, Math.floor(opts.customCount ?? 2)));
      // Spread the terms over 48 weeks from mid-September, with a week off between terms.
      const slot = Math.floor(48 / count);
      const first = mondayOnOrAfter(iso(Y, 9, 8));
      out = Array.from({ length: count }, (_, i) => {
        const startDate = addDays(first, i * slot * 7);
        const dates = { startDate, endDate: addDays(startDate, Math.max(1, slot - 1) * 7 - 3) };
        const year = Number(startDate.slice(0, 4));
        return draft(`Term ${i + 1} ${year}`, `${yy(year)}T${i + 1}`, seq0 + i, dates, opts);
      });
      break;
    }
  }
  return out.map((t, i) => ({ ...t, status: i === 0 ? 'open' : 'planning' }));
}

/**
 * A sensible year to start suggestions from on `today`: for systems that
 * follow the academic year, the year of the Fall term that began it (from
 * August a new academic year is planned); for quarters, the calendar year.
 */
export function defaultStartYear(system: TermSystem, today: ISODate): number {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  if (system === 'quarters') return year;
  return month >= 8 ? year : year - 1;
}

/** 'numbered' when existing terms are called Q1…Q4, otherwise 'seasonal'. */
export function inferQuarterNaming(terms: readonly Pick<Term, 'name'>[]): QuarterNaming {
  if (terms.some(t => /^Q[1-4]\b/i.test(t.name.trim()))) return 'numbered';
  if (terms.some(t => /^(winter|spring|summer|fall)\b/i.test(t.name.trim()))) return 'seasonal';
  return 'numbered';
}

/**
 * Index of the term to treat as current on `today`: the one running today,
 * else the next to start, else the last one. -1 for an empty list.
 */
export function currentTermIndex(terms: readonly Pick<Term, 'startDate' | 'endDate'>[], today: ISODate): number {
  if (!terms.length) return -1;
  const running = terms.findIndex(t => t.startDate && t.startDate <= today && (!t.endDate || today <= t.endDate));
  if (running >= 0) return running;
  let best = -1;
  terms.forEach((t, i) => {
    if (t.startDate && t.startDate > today && (best < 0 || t.startDate < terms[best].startDate!)) best = i;
  });
  return best >= 0 ? best : terms.length - 1;
}

/**
 * The term that would follow the existing ones ("Add next term"), with the
 * next free sequence number. null for the 'none' system.
 */
export function nextTermDraft(
  system: TermSystem,
  existing: readonly Pick<Term, 'name' | 'sequence' | 'startDate' | 'endDate'>[],
  opts: { deadlineMode?: DeadlineMode; quarterNaming?: QuarterNaming; today: ISODate } & Pick<TermTemplateOptions, 'opensDaysBefore' | 'closesDaysBefore'>,
): TermDraft | null {
  if (system === 'none') return null;
  const sequence = existing.reduce((m, t) => Math.max(m, t.sequence || 0), 0) + 1;
  const dated = existing.filter(t => t.startDate).sort((a, b) => (a.startDate! < b.startDate! ? -1 : 1));
  const latest = dated[dated.length - 1];
  const tmpl = { ...opts, deadlineMode: opts.deadlineMode ?? 'none' };

  if (system === 'custom') {
    // Same length as the latest term (a Monday-to-Friday term of w weeks spans 7w − 3 days).
    const weeks = latest?.endDate && latest.endDate >= latest.startDate!
      ? Math.max(1, Math.round((toDayNumber(latest.endDate) - toDayNumber(latest.startDate!) + 3) / 7))
      : 12;
    const anchor = latest ? addDays(latest.endDate ?? latest.startDate!, 7) : opts.today;
    const dates = span(anchor, weeks);
    const y = Number(dates.startDate.slice(0, 4));
    return { ...draft(`Term ${sequence} ${y}`, `${yy(y)}T${sequence}`, sequence, dates, tmpl), status: 'planning' };
  }

  const reference = latest?.startDate ?? null;
  const year = Number((reference ?? opts.today).slice(0, 4));
  const naming = opts.quarterNaming ?? inferQuarterNaming(existing);
  const candidates = [year - 1, year, year + 1, year + 2]
    .flatMap(y => suggestTerms(system, { ...tmpl, startYear: y, quarterNaming: naming }))
    .sort((a, b) => (a.startDate! < b.startDate! ? -1 : 1));
  const names = new Set(existing.map(t => t.name.trim().toLowerCase()));
  const pick = candidates.find(c => (reference ? c.startDate! > reference : c.startDate! >= opts.today)
    && !names.has(c.name.toLowerCase()));
  if (!pick) return null;
  return { ...pick, sequence, status: 'planning' };
}

// ─────────────────────────────────────────────────────────────────────────────
// Numbering presets (patterns as in src/core/numbering.ts)
// ─────────────────────────────────────────────────────────────────────────────

export type NumberingPresetId = 'keese' | 'running' | 'year' | 'department';
export type SeriesDraft = NewRecord<NumberingSeries>;

export interface NumberingPreset {
  id: NumberingPresetId;
  label: string;
  description: string;
  example: string;
  /** Uses the term's number, so it cannot be used by a school without terms. */
  needsTerms: boolean;
}

export const NUMBERING_PRESETS: readonly NumberingPreset[] = [
  {
    id: 'keese',
    label: 'Keese demonstration',
    description: 'The first digit is the term (1 for the first term, 2 for the next…). One-time events get 00–35 and courses get 50–60 after it.',
    example: 'First term: events 100–135, courses 150–160. Second term: 200–235 and 250–260.',
    needsTerms: true,
  },
  {
    id: 'running',
    label: 'Simple running number',
    description: 'Offerings are numbered 1, 2, 3 … and the numbers keep counting up.',
    example: '1, 2, 3, 4 …',
    needsTerms: false,
  },
  {
    id: 'year',
    label: 'Year first',
    description: 'The year, a dash and a three-digit number. The count starts again at 001 each year.',
    example: '2026-001, 2026-002 …',
    needsTerms: false,
  },
  {
    id: 'department',
    label: 'Department codes',
    description: 'A short code for each subject, then a number from 101. You choose the series when you add an offering.',
    example: 'ART-101, HIS-101, SCI-102 …',
    needsTerms: false,
  },
];

/** A short upper-case code for a subject, e.g. "Arts" → "ART", "Wellness & Fitness" → "WEL". */
export function departmentCode(category: string): string {
  const letters = category.replace(/[^A-Za-z]/g, '').toUpperCase();
  return letters.slice(0, 3) || 'GEN';
}

/** Department codes for a list of categories, made unique by adding a digit when two clash. */
export function departmentCodes(categories: readonly string[]): { category: string; code: string }[] {
  const seen = new Set<string>();
  return categories.filter(c => c.trim()).map(category => {
    const base = departmentCode(category);
    let code = base;
    for (let i = 2; seen.has(code); i++) code = `${base}${i}`;
    seen.add(code);
    return { category, code };
  });
}

/**
 * The series a preset creates.
 *  - kinds: the school's offering kinds (Keese: recurring kinds are "courses",
 *    the others "one-time events");
 *  - categories: for department codes;
 *  - hasTerms: false when the term system is 'none';
 *  - year: used by "Year first" when there are no terms (the year is then written into
 *    the pattern, and has to be changed by hand each January).
 */
export function presetSeries(
  id: NumberingPresetId,
  opts: { kinds: readonly OfferingKind[]; categories?: readonly string[]; hasTerms: boolean; year: number },
): SeriesDraft[] {
  const base = { active: true, kinds: [] as string[] };
  switch (id) {
    case 'keese': {
      const recurring = opts.kinds.filter(k => k.recurring).map(k => k.key);
      const oneTime = opts.kinds.filter(k => !k.recurring).map(k => k.key);
      return [
        { ...base, name: 'One-time events', pattern: '{term.seq}{n:00}', start: 0, end: 35, kinds: oneTime, perTerm: true },
        { ...base, name: 'Courses', pattern: '{term.seq}{n:00}', start: 50, end: 60, kinds: recurring, perTerm: true },
      ];
    }
    case 'running':
      return [{ ...base, name: 'All offerings', pattern: '{n}', start: 1, end: null, perTerm: false }];
    case 'year':
      return [{
        ...base, name: 'All offerings', pattern: opts.hasTerms ? '{yyyy}-{n:000}' : `${opts.year}-{n:000}`,
        start: 1, end: 999, perTerm: false,
      }];
    case 'department':
      return departmentCodes(opts.categories ?? []).map(({ category, code }) => ({
        ...base, name: category, pattern: `${code}-{n}`, start: 101, end: 999, perTerm: false,
      }));
  }
}

/** Patterns that need a term to print properly. */
export function patternNeedsTerm(pattern: string): boolean {
  return /\{\s*(term\.seq|term\.code|yyyy|yy)\s*\}/.test(pattern);
}

type TermForNumbers = Pick<Term, 'sequence' | 'code' | 'startDate'> | null;

/** First and last numbers a series gives in a term (last = null when it has no upper limit). */
export function seriesPreview(
  series: Pick<NumberingSeries, 'pattern' | 'start' | 'end'>, term: TermForNumbers,
): { first: string; last: string | null } | { error: string } {
  const problem = validatePattern(series.pattern);
  if (problem) return { error: problem };
  if (!Number.isInteger(series.start) || series.start < 0) return { error: 'The first number must be a whole number, 0 or more.' };
  if (series.end !== null && (!Number.isInteger(series.end) || series.end < series.start)) {
    return { error: 'The last number must be a whole number no smaller than the first.' };
  }
  return {
    first: formatNumber(series, term, series.start),
    last: series.end === null ? null : formatNumber(series, term, series.end),
  };
}

/** Every number a series can give in a term (at most `cap`, for open-ended series). */
export function seriesNumbers(
  series: Pick<NumberingSeries, 'pattern' | 'start' | 'end'>, term: TermForNumbers, cap = 2000,
): string[] {
  if (validatePattern(series.pattern)) return [];
  const last = Math.min(series.end ?? series.start + cap - 1, series.start + cap - 1);
  const out: string[] = [];
  for (let n = series.start; n <= last; n++) out.push(formatNumber(series, term, n));
  return out;
}

/**
 * Numbers in this series' range that existing offerings already use in the
 * term (in any term when the series does not restart per term). New numbers
 * skip them; they are listed so people are not surprised.
 */
export function numbersAlreadyUsed(
  series: Pick<NumberingSeries, 'pattern' | 'start' | 'end' | 'perTerm'> & { id?: string },
  term: (Pick<Term, 'sequence' | 'code' | 'startDate'> & { id: string }) | null,
  offerings: readonly Offering[],
): string[] {
  const range = new Set(seriesNumbers(series, term));
  const used = usedNumbers(offerings, term?.id ?? null, series.perTerm);
  return [...new Set(used.map(n => n.trim()).filter(n => range.has(n)))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/**
 * Other active series that can give the same number as this one to the same
 * kind of offering in the term. Each entry names the other series and one
 * number both can give.
 */
export function seriesOverlaps(
  series: Pick<NumberingSeries, 'pattern' | 'start' | 'end' | 'kinds'> & { id?: string },
  others: readonly (Pick<NumberingSeries, 'name' | 'pattern' | 'start' | 'end' | 'kinds' | 'active'> & { id?: string })[],
  term: TermForNumbers,
): { name: string; example: string }[] {
  const mine = new Set(seriesNumbers(series, term));
  const out: { name: string; example: string }[] = [];
  for (const o of others) {
    if (!o.active || (series.id && o.id === series.id)) continue;
    const kindsMeet = series.kinds.length === 0 || o.kinds.length === 0 || series.kinds.some(k => o.kinds.includes(k));
    if (!kindsMeet) continue;
    const example = seriesNumbers(o, term).find(n => mine.has(n));
    if (example !== undefined) out.push({ name: o.name, example });
  }
  return out;
}
