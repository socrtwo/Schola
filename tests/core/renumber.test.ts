/** Changing some characters of offering numbers, wherever they stand. */
import { describe, expect, it } from 'vitest';
import { changeNumber, charactersAt, proposeText, runsOf, sampleNumber, suggestPlaces, type NumberChange } from '../../src/core/renumber';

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
  it('changes only numbers that have there what the sample has', () => {
    const like = (sample: string, c: NumberChange) => ({ ...c, sample });
    expect(all(['101', '150', '205', 'X01'], like('101', change('start', [[0, 1, '2']])))).toEqual(['201', '250', null, null]);
    expect(all(['SP-1', 'sp-2', 'SP7', 'SPA-1', 'XSP-1'], like('SP-1', change('start', [[0, 2, 'SU']])))).toEqual(['SU-1', 'SU-2', 'SU7', null, null]);
    expect(all(['1-26', '12-26', '1-126'], like('1-26', change('end', [[0, 2, '27']])))).toEqual(['1-27', '12-27', null]);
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
    expect(suggestPlaces(['101', '150', ''], fall, spring)).toEqual({ side: 'start', places: [0], sample: '101' });
    expect(suggestPlaces(['F26-1', 'F26-12'], fall, spring)).toEqual({ side: 'start', places: [0, 1, 2], sample: 'F26-1' });
    expect(suggestPlaces(['261-01', '261-02'], fall, spring)).toEqual({ side: 'start', places: [0, 1, 2], sample: '261-01' });
    expect(suggestPlaces(['ART1-26', 'ART12-26'], fall, spring)).toEqual({ side: 'end', places: [0, 1], sample: 'ART1-26' });
    expect(proposeText('261-01', { at: 0, length: 3 }, 'start', fall, spring)).toBe('272');
  });
  it('is the term’s own number only when nothing else stands for the term', () => {
    const next = (n: string, to: typeof fall) => proposeText(n, { at: 0, length: n.length }, 'start', fall, to);
    expect([next('101-26', spring), next('101-26', { ...spring, startDate: '2026-11-01' })]).toEqual(['101-27', '201-26']);
  });
  it('proposes nothing for a figure that only looks like the term', () => {
    expect([proposeText('101', { at: 0, length: 1 }, 'start', fall, spring), proposeText('101', { at: 2, length: 1 }, 'start', fall, spring)]).toEqual(['2', '1']);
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

describe('seasons', () => {
  const term = (name: string, sequence = 1, startDate = '2027-01-12', code = `T${sequence}`) => ({ name, code, sequence, startDate });
  const [spring, summer, fall] = [term('Spring 2027', 2), term('Summer 2027', 3, '2027-06-01'), term('Fall 2027', 1, '2027-09-01')];
  /** Each number as the window proposes it. */
  const copy = (numbers: string[], from: ReturnType<typeof term>, to: ReturnType<typeof term>) => {
    const { side, places, sample } = suggestPlaces(numbers, from, to);
    return all(numbers, { sample, side, before: '', after: '', runs: runsOf(places, side).map(r => ({ ...r, to: proposeText(sample, r, side, from, to) })) });
  };

  it('are found in any usual spelling and written the same way', () => {
    for (const [was, su, fa] of [
      ['Spring', 'Summer', 'Fall'], ['SPRING', 'SUMMER', 'FALL'], ['spring', 'summer', 'fall'], ['Sprg', 'Sumr', 'Fall'], ['sprg', 'sumr', 'fall'],
      ['Spr', 'Sum', 'Fal'], ['SPR', 'SUM', 'FAL'], ['Sp', 'Su', 'Fa'], ['sp', 'su', 'fa'], ['SP', 'SU', 'FA'], ['S', 'SU', 'F'],
    ]) {
      expect(copy([`${was}-1`, `${was}-12`], spring, summer)).toEqual([`${su}-1`, `${su}-12`]);
      expect(copy([`${was}101`, `${was}150`], spring, fall)).toEqual([`${fa}101`, `${fa}150`]);
    }
  });
  it('are found at the end and in the middle, with the year when it changes', () => {
    expect(copy(['101-Spring', '7-Spring'], spring, summer)).toEqual(['101-Summer', '7-Summer']);
    expect(copy(['ART-SP-101', 'BIO-SP-101'], spring, summer)).toEqual(['ART-SU-101', 'BIO-SU-101']);
    const winter = term('Winter 2028', 2, '2028-01-05');
    expect(copy(['Fall27-101', 'Fall27-102'], fall, winter)).toEqual(['Winter28-101', 'Winter28-102']);
    expect(copy(['FA2027/1', 'FA2027/12'], fall, winter)).toEqual(['WI2028/1', 'WI2028/12']);
    expect(copy(['101 fall 27', '102 fall 27'], fall, winter)).toEqual(['101 winter 28', '102 winter 28']);
  });
  it('come from the term’s code when its name has none, and fall and autumn are one', () => {
    expect(copy(['sprg-1'], term('Term two', 2, '2027-01-12', 'SP27'), term('Term three', 3, '2027-06-01', 'SU27'))).toEqual(['sumr-1']);
    expect(copy(['AUT-1', 'AUT-2'], fall, spring)).toEqual(['SPR-1', 'SPR-2']);
    expect(copy(['Sp-1'], spring, term('Autumn 2027'))).toEqual(['Au-1']);
  });
  it('are the code itself when the numbers use the code', () => {
    expect(copy(['SP27-1', 'SP27-2'], term('Spring 2027', 2, '2027-01-12', 'SP27'), term('Summer 2027', 3, '2027-06-01', 'SMR27'))).toEqual(['SMR27-1', 'SMR27-2']);
    // A code without the year, and the year beside it.
    expect(copy(['SP-27-101', 'SP-27-102'], term('Spring 2027', 2, '2027-01-12', 'SP'), term('Fall 2028', 1, '2028-09-01', 'FA'))).toEqual(['FA-28-101', 'FA-28-102']);
    expect(copy(['sp27101', 'sp27150'], term('Spring 2027', 2, '2027-01-12', 'sp'), term('Winter 2028', 2, '2028-01-05', 'wntr'))).toEqual(['wntr28101', 'wntr28150']);
    expect(copy(['ART-SP27-1'], term('Spring 2027', 2, '2027-01-12', 'SP27'), term('Summer 2027', 3, '2027-06-01', 'SU27'))).toEqual(['ART-SU27-1']);
  });
  it('are changed only where they stand, when a few numbers are different', () => {
    expect(copy(['Sp-1', 'SP-2', 'Sp-3', 'SPECIAL-1', '7'], spring, summer)).toEqual(['Su-1', 'Su-2', 'Su-3', null, null]);
    expect(suggestPlaces(['Sp-1', '7'], spring, summer).places).toEqual([]);
    expect(copy(['101-Spring', '102-Spring', '103'], spring, fall)).toEqual(['101-Fall', '102-Fall', null]);
  });
  it('are left alone inside other words, when they differ from number to number, and when a term has none', () => {
    expect(copy(['SPORT-1', 'SPAN-2'], spring, summer)).toEqual(['SPORT-1', 'SPAN-2']);
    expect(copy(['Spring-1', 'Sp-2'], spring, summer)).toEqual(['Spring-1', 'Sp-2']);
    expect(copy(['Sp-1'], spring, term('Session C', 3))).toEqual(['Sp-1']);
    expect(copy(['Fall-1', 'Fall-2'], spring, summer)).toEqual(['Fall-1', 'Fall-2']);
  });
});
