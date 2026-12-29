import { describe, expect, it } from 'vitest';
import { DEFAULT_OFFERING_KINDS } from '../../src/core/defaults';
import type { NumberingSeries, Offering, Term, TermSystem } from '../../src/core/model';
import { formatNumber, nextNumber, seriesForKind, validatePattern } from '../../src/core/numbering';
import { weekdayOf } from '../../src/core/schedule';
import {
  applyDeadlineMode, currentTermIndex, defaultStartYear, departmentCodes, inferQuarterNaming, mondayOnOrAfter,
  NUMBERING_PRESETS, nextTermDraft, numbersAlreadyUsed, presetSeries, registrationDatesFor, seriesNumbers,
  seriesOverlaps, seriesPreview, suggestTerms, TERM_SYSTEMS,
} from '../../src/core/termTemplates';
import { offering as offeringFactory } from '../helpers/factories';

const rec = { createdAt: '', updatedAt: '', version: 1 };
const asTerm = (t: ReturnType<typeof suggestTerms>[number], id: string): Term => ({ ...rec, ...t, id } as Term);

describe('term templates: every system', () => {
  const cases: [TermSystem, string[]][] = [
    ['semesters-2', ['Fall 2026', 'Spring 2027']],
    ['semesters-3', ['Fall 2026', 'Spring 2027', 'Summer 2027']],
    ['semesters-4', ['Fall 2026', 'Winter 2027', 'Spring 2027', 'Summer 2027']],
    ['quarters', ['Q1 2026', 'Q2 2026', 'Q3 2026', 'Q4 2026']],
    ['custom', ['Term 1 2026', 'Term 2 2027']],
    ['none', []],
  ];
  for (const [system, names] of cases) {
    it(`${system}: names, sequence, Monday-to-Friday dates in order`, () => {
      const terms = suggestTerms(system, { startYear: 2026 });
      expect(terms.map(t => t.name)).toEqual(names);
      expect(terms.map(t => t.sequence)).toEqual(names.map((_, i) => i + 1));
      for (const t of terms) {
        expect(weekdayOf(t.startDate!)).toBe(1);
        expect(weekdayOf(t.endDate!)).toBe(5);
        expect(t.endDate! > t.startDate!).toBe(true);
        expect(t.code).toMatch(/^\S+$/);
      }
      for (let i = 1; i < terms.length; i++) expect(terms[i].startDate! > terms[i - 1].endDate!).toBe(true);
      expect(new Set(terms.map(t => t.code)).size).toBe(terms.length);
      if (terms.length) {
        expect(terms[0].status).toBe('open');
        expect(terms.slice(1).every(t => t.status === 'planning')).toBe(true);
      }
    });
  }

  it('every listed system is covered', () => {
    expect(TERM_SYSTEMS.map(s => s.id).sort()).toEqual(cases.map(c => c[0]).sort());
  });

  it('two semesters: exact suggested dates and codes', () => {
    const [fall, spring] = suggestTerms('semesters-2', { startYear: 2026 });
    expect([fall.code, fall.startDate, fall.endDate]).toEqual(['FA26', '2026-09-14', '2026-12-18']);
    expect([spring.code, spring.startDate, spring.endDate]).toEqual(['SP27', '2027-01-18', '2027-05-07']);
  });

  it('quarters can be numbered or named by season', () => {
    expect(suggestTerms('quarters', { startYear: 2027 }).map(t => t.code)).toEqual(['27Q1', '27Q2', '27Q3', '27Q4']);
    const seasonal = suggestTerms('quarters', { startYear: 2027, quarterNaming: 'seasonal' });
    expect(seasonal.map(t => t.name)).toEqual(['Winter 2027', 'Spring 2027', 'Summer 2027', 'Fall 2027']);
    expect(seasonal.map(t => t.code)).toEqual(['WI27', 'SP27', 'SU27', 'FA27']);
  });

  it('custom: how many terms, clamped to 1–12', () => {
    expect(suggestTerms('custom', { startYear: 2026, customCount: 3 })).toHaveLength(3);
    expect(suggestTerms('custom', { startYear: 2026, customCount: 0 })).toHaveLength(1);
    expect(suggestTerms('custom', { startYear: 2026, customCount: 40 })).toHaveLength(12);
  });

  it('a sensible default year', () => {
    expect(defaultStartYear('semesters-2', '2026-12-20')).toBe(2026);
    expect(defaultStartYear('semesters-2', '2027-03-01')).toBe(2026);
    expect(defaultStartYear('semesters-3', '2027-08-15')).toBe(2027);
    expect(defaultStartYear('quarters', '2027-03-01')).toBe(2027);
  });

  it('mondayOnOrAfter', () => {
    expect(mondayOnOrAfter('2026-09-14')).toBe('2026-09-14');
    expect(mondayOnOrAfter('2026-09-15')).toBe('2026-09-21');
    expect(mondayOnOrAfter('2026-09-13')).toBe('2026-09-14');
  });
});

describe('registration dates follow the deadline mode', () => {
  it("'none' gives no dates", () => {
    for (const t of suggestTerms('semesters-2', { startYear: 2026, deadlineMode: 'none' })) {
      expect([t.registrationOpens, t.registrationCloses]).toEqual([null, null]);
    }
  });
  it("'term' opens six weeks and closes one week before the start", () => {
    const [fall] = suggestTerms('semesters-2', { startYear: 2026, deadlineMode: 'term' });
    expect([fall.registrationOpens, fall.registrationCloses]).toEqual(['2026-08-03', '2026-09-07']);
    expect(registrationDatesFor('2026-09-14', 'term', { opensDaysBefore: 14, closesDaysBefore: 1 }))
      .toEqual({ registrationOpens: '2026-08-31', registrationCloses: '2026-09-13' });
  });
  it("'per-offering' opens before the term but leaves closing to each offering", () => {
    const [fall] = suggestTerms('semesters-2', { startYear: 2026, deadlineMode: 'per-offering' });
    expect([fall.registrationOpens, fall.registrationCloses]).toEqual(['2026-08-03', null]);
  });
  it('no start date gives no registration dates', () => {
    expect(registrationDatesFor(null, 'term')).toEqual({ registrationOpens: null, registrationCloses: null });
  });
  it('applyDeadlineMode fills empty dates, keeps typed ones, and clears for none', () => {
    const typed = { startDate: '2026-09-14', registrationOpens: '2026-07-01', registrationCloses: null };
    expect(applyDeadlineMode([typed], 'term')[0]).toMatchObject({ registrationOpens: '2026-07-01', registrationCloses: '2026-09-07' });
    expect(applyDeadlineMode([typed], 'per-offering')[0]).toMatchObject({ registrationOpens: '2026-07-01', registrationCloses: null });
    expect(applyDeadlineMode([{ ...typed, registrationCloses: '2026-09-01' }], 'none')[0])
      .toMatchObject({ registrationOpens: null, registrationCloses: null });
  });
});

describe('next term and current term', () => {
  const today = '2026-12-20';
  it('semesters: the season after the latest term, with the number that season has', () => {
    const existing = suggestTerms('semesters-2', { startYear: 2026 });
    const next = nextTermDraft('semesters-2', existing, { today, deadlineMode: 'term' })!;
    expect([next.name, next.code, next.sequence, next.status]).toEqual(['Fall 2027', 'FA27', 1, 'planning']);
    expect(next.registrationCloses).toBe('2027-09-06');
    expect(nextTermDraft('semesters-2', [...existing, next], { today })).toMatchObject({ name: 'Spring 2028', sequence: 2 });
  });
  it('semesters: a school that has counted on goes on counting', () => {
    const [fall, spring] = suggestTerms('semesters-2', { startYear: 2026 });
    const third = { ...suggestTerms('semesters-2', { startYear: 2027 })[0], sequence: 3 };
    expect(nextTermDraft('semesters-2', [fall, spring, third], { today })).toMatchObject({ name: 'Spring 2028', sequence: 4 });
  });
  it('four terms: Winter follows Fall', () => {
    const fall = suggestTerms('semesters-4', { startYear: 2026 }).slice(0, 1);
    expect(nextTermDraft('semesters-4', fall, { today })!.name).toBe('Winter 2027');
  });
  it('quarters keep the naming already in use', () => {
    const q = suggestTerms('quarters', { startYear: 2027, quarterNaming: 'seasonal' });
    expect(nextTermDraft('quarters', q, { today })!.name).toBe('Winter 2028');
    expect(nextTermDraft('quarters', suggestTerms('quarters', { startYear: 2027 }), { today })!.name).toBe('Q1 2028');
    expect(inferQuarterNaming([{ name: 'Q3 2027' }])).toBe('numbered');
    expect(inferQuarterNaming([{ name: 'Summer 2027' }])).toBe('seasonal');
  });
  it('custom: same length as the latest term, after a week off', () => {
    const terms = suggestTerms('custom', { startYear: 2026, customCount: 4 });
    const next = nextTermDraft('custom', terms, { today })!;
    const last = terms[terms.length - 1];
    expect(next.sequence).toBe(5);
    expect(next.startDate! > last.endDate!).toBe(true);
    expect(weekdayOf(next.startDate!)).toBe(1);
    expect(next.name).toMatch(/^Term 5 \d{4}$/);
  });
  it('with no terms yet: the next one to start after today', () => {
    expect(nextTermDraft('semesters-2', [], { today })!.name).toBe('Spring 2027');
  });
  it("'none' has no next term", () => {
    expect(nextTermDraft('none', [], { today })).toBeNull();
  });
  it('current term: running today, else the next to start, else the last', () => {
    const terms = suggestTerms('semesters-2', { startYear: 2026 });
    expect(currentTermIndex(terms, '2026-10-01')).toBe(0);
    expect(currentTermIndex(terms, '2026-12-20')).toBe(1);
    expect(currentTermIndex(terms, '2028-01-01')).toBe(1);
    expect(currentTermIndex([], '2026-12-20')).toBe(-1);
  });
});

describe('numbering presets', () => {
  const kinds = DEFAULT_OFFERING_KINDS;
  const terms = suggestTerms('semesters-2', { startYear: 2026 }).map((t, i) => asTerm(t, `t${i + 1}`));
  const toSeries = (d: ReturnType<typeof presetSeries>[number], id: string): NumberingSeries => ({ ...rec, ...d, id });

  it('every preset gives valid patterns', () => {
    for (const p of NUMBERING_PRESETS) {
      const list = presetSeries(p.id, { kinds, categories: ['Arts', 'History'], hasTerms: true, year: 2026 });
      expect(list.length).toBeGreaterThan(0);
      for (const s of list) expect(validatePattern(s.pattern)).toBeNull();
    }
  });

  it('Keese demonstration: 100–135 / 150–160 in term 1, 200–235 / 250–260 in term 2 (as in tests/core/rules.test.ts)', () => {
    const [events, courses] = presetSeries('keese', { kinds, hasTerms: true, year: 2026 }).map((s, i) => toSeries(s, `s${i}`));
    expect(events.kinds).toEqual(['lecture', 'workshop', 'performance', 'trip']);
    expect(courses.kinds).toEqual(['course']);
    expect(seriesPreview(events, terms[0])).toEqual({ first: '100', last: '135' });
    expect(seriesPreview(courses, terms[0])).toEqual({ first: '150', last: '160' });
    expect(seriesPreview(events, terms[1])).toEqual({ first: '200', last: '235' });
    expect(seriesPreview(courses, terms[1])).toEqual({ first: '250', last: '260' });
    expect(seriesForKind('course', [events, courses])?.name).toBe('Courses');
    expect(seriesForKind('lecture', [events, courses])?.name).toBe('One-time events');
    expect(nextNumber(courses, terms[0], ['150', '151'])).toBe('152');
    expect(seriesOverlaps(events, [courses], terms[0])).toEqual([]);
  });

  it('simple running number keeps counting across terms', () => {
    const [s] = presetSeries('running', { kinds, hasTerms: true, year: 2026 });
    expect([s.pattern, s.start, s.end, s.perTerm]).toEqual(['{n}', 1, null, false]);
    expect(seriesPreview(s, terms[0])).toEqual({ first: '1', last: null });
  });

  it('year first: 2026-001, from the term; written into the pattern without terms', () => {
    const [s] = presetSeries('year', { kinds, hasTerms: true, year: 2026 });
    expect(seriesPreview(s, terms[0])).toEqual({ first: '2026-001', last: '2026-999' });
    expect(formatNumber(s, terms[1], 1)).toBe('2027-001');
    const [noTerms] = presetSeries('year', { kinds, hasTerms: false, year: 2027 });
    expect(seriesPreview(noTerms, null)).toEqual({ first: '2027-001', last: '2027-999' });
  });

  it('department codes: one series per subject, e.g. ART-101', () => {
    const list = presetSeries('department', { kinds, categories: ['Arts', 'History', 'Art History', ' '], hasTerms: true, year: 2026 });
    expect(list.map(s => s.name)).toEqual(['Arts', 'History', 'Art History']);
    expect(list.map(s => formatNumber(s, null, s.start))).toEqual(['ART-101', 'HIS-101', 'ART2-101']);
    expect(departmentCodes(['Wellness & Fitness'])).toEqual([{ category: 'Wellness & Fitness', code: 'WEL' }]);
  });

  it('only the Keese preset needs terms', () => {
    expect(NUMBERING_PRESETS.filter(p => p.needsTerms).map(p => p.id)).toEqual(['keese']);
  });

  it('preview explains a bad series instead of throwing', () => {
    expect(seriesPreview({ pattern: '{term.seq}', start: 0, end: 5 }, null)).toHaveProperty('error');
    expect(seriesPreview({ pattern: '{n}', start: 5, end: 2 }, null)).toHaveProperty('error');
    expect(seriesNumbers({ pattern: '{bogus}', start: 0, end: 3 }, null)).toEqual([]);
  });

  it('warns about numbers already used by offerings and about overlapping series', () => {
    const series = { pattern: '{term.seq}{n:00}', start: 50, end: 60, perTerm: true };
    const offerings = [
      { ...rec, ...offeringFactory({ number: '152', termId: 't1' }), id: 'a' },
      { ...rec, ...offeringFactory({ number: '199', termId: 't1' }), id: 'b' },
      { ...rec, ...offeringFactory({ number: '151', termId: 't2' }), id: 'c' },
      { ...rec, ...offeringFactory({ number: '150', termId: 't1', status: 'archived' }), id: 'd' },
    ] as Offering[];
    expect(numbersAlreadyUsed(series, terms[0], offerings)).toEqual(['152']);
    const other = { name: 'Lectures', pattern: '{term.seq}{n:00}', start: 0, end: 55, kinds: ['lecture'], active: true };
    expect(seriesOverlaps({ ...series, kinds: [] }, [other], terms[0])).toEqual([{ name: 'Lectures', example: '150' }]);
    expect(seriesOverlaps({ ...series, kinds: ['course'] }, [other], terms[0])).toEqual([]);
    expect(seriesOverlaps({ ...series, kinds: [] }, [{ ...other, active: false }], terms[0])).toEqual([]);
  });
});
