/** Terms in the order of time, and the number a further term gets. */
import { describe, expect, it } from 'vitest';
import { byTermTime, compareTerms, inOneYear, newestTermsFirst, numberForTerm, termsByTime, termTime } from '../../src/core/termOrder';

const t = (name: string, sequence: number, startDate: string | null = null, code = '') => ({ id: name, name, sequence, startDate, code });
const names = (terms: readonly { name: string }[]) => terms.map(x => x.name);

describe('the order of terms', () => {
  it('goes by the first day, not by the number, which may be the same every year', () => {
    const terms = [t('Fall 2027', 1, '2027-09-13'), t('Spring 2027', 2, '2027-02-01'), t('Fall 2026', 1, '2026-09-14'), t('Spring 2026', 2, '2026-02-02')];
    expect(names(termsByTime(terms))).toEqual(['Spring 2026', 'Fall 2026', 'Spring 2027', 'Fall 2027']);
    expect(names(newestTermsFirst(terms))).toEqual(['Fall 2027', 'Spring 2027', 'Fall 2026', 'Spring 2026']);
    expect(names(terms)[0]).toBe('Fall 2027');
  });

  it('a term without a first day goes by its name', () => {
    expect([t('Spring 2027', 2), t('Autumn 2026', 1), t('Q3 2027', 3), t('Year 2026', 1)].map(termTime)).toEqual(['2027-03-01', '2026-09-01', '2027-07-01', '2026-01-01']);
    const terms = [t('Fall 2027', 1, '2027-09-13'), t('Spring 2027', 2), t('Fall 2026', 1, '2026-09-14')];
    expect(names(termsByTime(terms))).toEqual(['Fall 2026', 'Spring 2027', 'Fall 2027']);
  });

  it('terms that say nothing about their time come last, by number', () => {
    const terms = [t('Session B', 2), t('Session A', 1), t('Fall 2026', 9, '2026-09-14')];
    expect(names(termsByTime(terms))).toEqual(['Fall 2026', 'Session A', 'Session B']);
    expect(compareTerms(terms[0], terms[0])).toBe(0);
  });

  it('records go by the time of their term, those without one last', () => {
    const by = byTermTime([t('Fall 2027', 1, '2027-09-13'), t('Spring 2027', 2, '2027-02-01')]);
    expect(['Fall 2027', null, 'gone', 'Spring 2027'].sort(by)).toEqual(['Spring 2027', 'Fall 2027', null, 'gone']);
  });

  it('tells whether two terms belong to one year', () => {
    const spring = t('Spring 2027', 2, '2027-02-01');
    expect([inOneYear(spring, t('Fall 2026', 1, '2026-09-14')), inOneYear(spring, t('Spring 2026', 2, '2026-02-02')), inOneYear(spring, t('Session', 1))]).toEqual([true, false, null]);
  });
});

describe('the number of a further term', () => {
  const year = [t('Fall 2026', 1, '2026-09-14'), t('Spring 2027', 2, '2027-02-01')];
  it('is the one its season had before', () => {
    expect(numberForTerm(t('Fall 2027', 0), year)).toBe(1);
    expect(numberForTerm(t('Autumn 2027', 0), year)).toBe(1);
    expect(numberForTerm({ name: 'Second year', code: 'SP28' }, year)).toBe(2);
    expect(numberForTerm(t('Q1 2028', 0), [t('Q1 2027', 1), t('Q2 2027', 2)])).toBe(1);
  });
  it('is its place in the year when the season is new, unless another season has that number', () => {
    expect(numberForTerm(t('Fall 2027', 0), [t('Spring 2027', 2, '2027-02-01')], 1)).toBe(1);
    expect(numberForTerm(t('Fall 2027', 0), [t('Spring 2027', 1, '2027-02-01')], 1)).toBe(2);
    expect(numberForTerm(t('Summer 2027', 0), year)).toBe(3);
  });
  it('goes on counting at a school that has counted on, and for terms without a season', () => {
    expect(numberForTerm(t('Spring 2028', 0), [...year, t('Fall 2027', 3, '2027-09-13')])).toBe(4);
    expect(numberForTerm(t('Term 3', 0), year)).toBe(3);
    expect(numberForTerm(t('Fall 2026', 0), [])).toBe(1);
  });
});
