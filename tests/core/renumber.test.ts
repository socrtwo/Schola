/** Changing some characters of offering numbers, wherever they stand. */
import { describe, expect, it } from 'vitest';
import { changeNumber, charactersAt, runsOf, sampleNumber, suggestPlaces, termTexts, type NumberChange } from '../../src/core/renumber';

const change = (side: NumberChange['side'], runs: [at: number, length: number, to: string][], before = '', after = ''): NumberChange =>
  ({ side, runs: runs.map(([at, length, to]) => ({ at, length, to })), before, after });
const all = (numbers: string[], c: NumberChange) => numbers.map(n => changeNumber(n, c));

describe('changing characters', () => {
  it('changes a prefix and repeats the rest', () => {
    expect(all(['101', '102', '103', '150'], change('start', [[0, 1, '2']]))).toEqual(['201', '202', '203', '250']);
    expect(all(['F26-1', 'F26-12'], change('start', [[0, 3, 'S27']]))).toEqual(['S27-1', 'S27-12']);
  });
  it('changes a suffix, also when the numbers are not equally long', () => {
    expect(all(['7A', '12A', '101A'], change('end', [[0, 1, 'B']]))).toEqual(['7B', '12B', '101B']);
    expect(all(['ART1-26', 'ART12-26'], change('end', [[0, 2, '27']]))).toEqual(['ART1-27', 'ART12-27']);
  });
  it('changes places in the middle, several at once, and to more or fewer characters', () => {
    expect(changeNumber('A1-07', change('start', [[1, 1, '2']]))).toBe('A2-07');
    expect(changeNumber('A1-07', change('start', [[0, 1, 'B'], [3, 2, '100']]))).toBe('B1-100');
    expect(changeNumber('A1-07', change('end', [[4, 1, 'B'], [0, 2, '9']]))).toBe('B1-9');
    expect(changeNumber('901', change('start', [[0, 1, '10']]))).toBe('1001');
    expect(changeNumber('A101', change('start', [[0, 1, '']]))).toBe('101');
  });
  it('adds in front and behind', () => {
    expect(all(['101', '7'], change('start', [], 'S', '-27'))).toEqual(['S101-27', 'S7-27']);
  });
  it('leaves no number without one, and says when a number has no such place', () => {
    expect(all(['', ' 101 ', '7'], change('start', [[1, 1, '9']]))).toEqual(['', '191', null]);
    expect(changeNumber('7', change('end', [[1, 1, '9']]))).toBeNull();
  });
  it('groups neighbours and reads them from either side', () => {
    expect(runsOf([3, 0, 1], 'start')).toEqual([{ at: 0, length: 2 }, { at: 3, length: 1 }]);
    expect(runsOf([3, 0, 1], 'end')).toEqual([{ at: 3, length: 1 }, { at: 0, length: 2 }]);
    expect([charactersAt('ABCD', { at: 0, length: 2 }, 'start'), charactersAt('ABCD', { at: 0, length: 2 }, 'end'), charactersAt('A', { at: 0, length: 2 }, 'end')]).toEqual(['AB', 'CD', '']);
  });
});

describe('what is marked to begin with', () => {
  const fall = { sequence: 1, code: 'F26', startDate: '2026-09-01' };
  const spring = { sequence: 2, code: 'S27', startDate: '2027-01-12' };
  it('is what stands for the old term in every number', () => {
    expect(suggestPlaces(['101', '150', ''], fall, spring)).toEqual({ side: 'start', places: [0] });
    expect(suggestPlaces(['F26-1', 'F26-12'], fall, spring)).toEqual({ side: 'start', places: [0, 1, 2] });
    expect(suggestPlaces(['261-01', '261-02'], fall, spring)).toEqual({ side: 'start', places: [0, 1, 2] });
    expect(suggestPlaces(['ART1-26', 'ART12-26'], fall, spring)).toEqual({ side: 'end', places: [0, 1] });
    expect(termTexts(fall, spring)).toContainEqual({ was: '261', is: '272' });
  });
  it('is nothing when the numbers do not show the term', () => {
    expect(suggestPlaces(['501', '601'], fall, spring).places).toEqual([]);
    expect(suggestPlaces(['1', '21', '31'], fall, spring).places).toEqual([]);
    expect(suggestPlaces([], fall, spring).places).toEqual([]);
  });
  it('is shown on a number of the usual length', () => {
    expect([sampleNumber(['7', '101', '102', 'LONG-1']), sampleNumber(['7', '101']), sampleNumber(['', ' '])]).toEqual(['101', '101', '']);
  });
});
