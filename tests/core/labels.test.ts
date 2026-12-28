/** Address labels and name tags: what is on them and where on the sheet. */
import { describe, expect, it } from 'vitest';
import { ADDRESS_SHEET, addressLabels, addressLines, NAME_TAG_SHEET, sheetsNeeded } from '../../src/core/labels';
import type { Person } from '../../src/core/model';
import { addressLabelsPdf, nameTagsPdf } from '../../src/files/labels';

const person = (firstName: string, lastName: string, over: Partial<Person> = {}) => ({ id: firstName + lastName, firstName, lastName, street: '1 Oak St', city: 'Sampletown', state: 'MD', zip: '20000', ...over }) as Person;
const pages = (pdf: Uint8Array) => (new TextDecoder('latin1').decode(pdf).match(/\/Type \/Page\b(?!s)/g) ?? []).length;

describe('addresses', () => {
  it('uses the building and unit, the street and the town, and nothing that would not arrive', () => {
    expect(addressLines(person('A', 'B', { building: 'Birch Hall', unit: '101' }))).toEqual(['Birch Hall 101', '1 Oak St', 'Sampletown, MD 20000']);
    expect(addressLines(person('A', 'B', { building: 'Birch Hall', unit: '101', street: '', city: '', state: '', zip: '' }))).toEqual(['Birch Hall 101']);
    expect(addressLines(person('A', 'B', { street: ' ' }))).toEqual([]);
    expect(addressLines({ unit: '7' })).toEqual([]);
  });
  it('keeps people apart when only their building is known, not the unit', () => {
    const live = (over: Partial<Person>) => ['A', 'B'].map(n => person(n, 'X', { building: 'Birch Hall', ...over }));
    expect(addressLabels(live({}), true).labels).toHaveLength(2);
    expect(addressLabels(live({ unit: '7' }), true).labels).toEqual([['A X and B X', 'Birch Hall 7', '1 Oak St', 'Sampletown, MD 20000']]);
  });
  it('puts people at one address on one label, by last name', () => {
    const { labels, without } = addressLabels([person('Zoë', 'Young'), person('Ana', 'Abel', { street: '1 OAK ST' }), person('Bo', 'Cole', { street: '2 Elm St' }), person('No', 'Where', { street: undefined })], true);
    expect(labels).toEqual([['Ana Abel and Zoë Young', '1 OAK ST', 'Sampletown, MD 20000'], ['Bo Cole', '2 Elm St', 'Sampletown, MD 20000']]);
    expect(without.map(p => p.firstName)).toEqual(['No']);
    expect(addressLabels([person('Zoë', 'Young'), person('Ana', 'Abel')], false).labels).toHaveLength(2);
    expect(addressLabels(['A', 'B', 'C', 'D'].map(n => person(n, 'Young')), true).labels[0].slice(0, 2)).toEqual(['A Young, B Young', 'and 2 others']);
  });
});

describe('the sheets', () => {
  it('fit on a US Letter page', () => {
    for (const s of [ADDRESS_SHEET, NAME_TAG_SHEET]) {
      expect(s.left + (s.across - 1) * s.stepX + s.width + s.left).toBeCloseTo(8.5, 2);
      expect(s.top + (s.down - 1) * s.stepY + s.height + s.top).toBeCloseTo(11, 2);
      expect(s.width).toBeLessThanOrEqual(s.stepX);
      expect(s.height).toBeLessThanOrEqual(s.stepY);
    }
  });
  it('take a new page when one is full, also when it was begun before', () => {
    const label = [['Ana Abel', '1 Oak St', 'Sampletown, MD 20000']];
    const many = (n: number) => Array.from({ length: n }, () => label[0]);
    expect([pages(addressLabelsPdf(many(30))), pages(addressLabelsPdf(many(31))), pages(addressLabelsPdf(many(30), 5)), pages(addressLabelsPdf(many(1), 29))]).toEqual([1, 2, 2, 1]);
    expect([sheetsNeeded(30, ADDRESS_SHEET), sheetsNeeded(31, ADDRESS_SHEET), sheetsNeeded(30, ADDRESS_SHEET, 5), sheetsNeeded(0, ADDRESS_SHEET)]).toEqual([1, 2, 2, 0]);
    expect(pages(nameTagsPdf(Array.from({ length: 9 }, (_, i) => ({ first: `N${i}`, last: 'X', line: 'Class' })), 'School'))).toBe(2);
  });
});
