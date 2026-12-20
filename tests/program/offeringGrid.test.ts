import { describe, expect, it } from 'vitest';
import type {
  Attendance, Enrollment, Expense, Host, Offering, Presenter, SessionLog,
} from '../../src/core/model';
import {
  compareOfferingNumbers, CSV_BOM, csvCell, offeringGridCsv, offeringGridFileName, offeringGridRows,
  offeringGridTable, OFFERING_GRID_COLUMNS, toCsv, type OfferingGridInput,
} from '../../src/core/offeringGrid';
import { offering as offeringFactory, presenter as presenterFactory } from '../helpers/factories';

const base = { createdAt: '', updatedAt: '', version: 1 };
const mkOffering = (over: Partial<Offering> & { id: string }): Offering => ({ ...base, ...offeringFactory(), ...over } as Offering);
const mkPresenter = (over: Partial<Presenter> & { id: string }): Presenter => ({ ...base, ...presenterFactory(), ...over } as Presenter);
const enr = (id: string, offeringId: string, priceCents: number, status: Enrollment['status'] = 'enrolled'): Enrollment => ({
  ...base, id, registrationId: null, personId: `p-${id}`, offeringId, priceCents, status, waitlistPosition: null, custom: {},
});
const log = (offeringId: string, date: string, walkInCount: number, held = true): SessionLog => ({
  ...base, id: `s-${offeringId}-${date}`, offeringId, date, held, walkInCount, recordedByUserId: null,
});
const att = (offeringId: string, date: string, personId: string, present = true): Attendance => ({
  ...base, id: `a-${offeringId}-${date}-${personId}`, offeringId, date, personId, present,
});
const exp = (id: string, offeringId: string | null, amountCents: number, kind: Expense['kind'] = 'materials'): Expense => ({
  ...base, id, offeringId, termId: null, presenterId: null, kind, payee: 'Example Supply Co.', amountCents, paidOn: null,
});
const host: Host = { ...base, id: 'h1', name: 'Example Public Library', kind: 'organization', active: true };

function input(over: Partial<OfferingGridInput>): OfferingGridInput {
  return { offerings: [], presenters: [], hosts: [host], enrollments: [], sessions: [], attendance: [], expenses: [], ...over };
}

describe('offeringGridRows', () => {
  it('computes registered, door payers, attendance and profit in cents', () => {
    const o = mkOffering({
      id: 'o1', number: '105', title: 'Birds of the Valley', presenterIds: ['pr1'], hostId: 'h1',
      imageUrl: 'https://example.org/birds.jpg', feeCents: 8500, capacity: 20,
      doorPriceCents: 1500, presenterFeeCents: 30000, otherCostCents: 2500,
    });
    const rows = offeringGridRows(input({
      offerings: [o],
      presenters: [mkPresenter({ id: 'pr1', name: 'Dr. Robin Example', bio: 'Retired professor.' })],
      enrollments: [
        enr('e1', 'o1', 8500), enr('e2', 'o1', 7000), enr('e3', 'o1', 8500),
        enr('e4', 'o1', 8500, 'waitlisted'), enr('e5', 'o1', 8500, 'cancelled'), enr('e6', 'other', 8500),
      ],
      sessions: [log('o1', '2026-09-08', 2), log('o1', '2026-09-15', 3), log('o1', '2026-09-22', 9, false)],
      attendance: [
        att('o1', '2026-09-08', 'a'), att('o1', '2026-09-08', 'b'), att('o1', '2026-09-08', 'c', false),
        att('o1', '2026-09-15', 'a'),
        att('o1', '2026-09-22', 'a'), // the meeting was cancelled: not counted
      ],
      expenses: [exp('x1', 'o1', 1234), exp('x2', 'o1', 766), exp('x3', null, 99999)],
    }));
    expect(rows).toHaveLength(1);
    const r = rows[0];
    expect(r.registered).toBe(3);
    expect(r.capacity).toBe(20);
    expect(r.walkIns).toBe(5);
    expect(r.doorPayers).toBe(5);
    expect(r.totalAttending).toBe(3 + 5);
    expect(r.registrationIncomeCents).toBe(24000);
    expect(r.doorIncomeCents).toBe(7500);
    expect(r.expensesCents).toBe(2000);
    // 24000 + 7500 − 30000 − 2500 − 2000
    expect(r.profitCents).toBe(-3000);
    expect(r.presenterNames).toBe('Dr. Robin Example');
    expect(r.presenterBios).toBe('Retired professor.');
    expect(r.host).toBe('Example Public Library');
    expect(r.imageUrl).toBe('https://example.org/birds.jpg');
  });

  it('walk-ins pay nothing when there is no door price, but still attend', () => {
    const free = mkOffering({ id: 'f', doorPriceCents: null, feeCents: 0, presenterFeeCents: 0, otherCostCents: 0 });
    const zero = mkOffering({ id: 'z', number: '102', doorPriceCents: 0, feeCents: 0, presenterFeeCents: 0, otherCostCents: 0 });
    const rows = offeringGridRows(input({
      offerings: [free, zero], sessions: [log('f', '2026-09-08', 4), log('z', '2026-09-08', 6)],
    }));
    expect(rows.map(r => [r.offeringId, r.doorPayers, r.totalAttending, r.profitCents])).toEqual([
      ['f', 0, 4, 0], ['z', 0, 6, 0],
    ]);
  });

  it('lists several presenters and their biographies, skipping unknown ids', () => {
    const o = mkOffering({ id: 'o', presenterIds: ['a', 'missing', 'b'] });
    const [r] = offeringGridRows(input({
      offerings: [o],
      presenters: [mkPresenter({ id: 'a', name: 'Ana Example', bio: 'Painter.' }), mkPresenter({ id: 'b', name: 'Lee Sample', bio: 'Potter.' })],
    }));
    expect(r.presenterNames).toBe('Ana Example; Lee Sample');
    expect(r.presenterBios).toBe('Ana Example: Painter.\n\nLee Sample: Potter.');
  });

  it('sorts by offering number in natural order', () => {
    const rows = offeringGridRows(input({
      offerings: ['105', '9', 'ART-10', '10', 'ART-2'].map(n => mkOffering({ id: n, number: n })),
    }));
    expect(rows.map(r => r.number)).toEqual(['9', '10', '105', 'ART-2', 'ART-10']);
    expect(compareOfferingNumbers('150', '135')).toBeGreaterThan(0);
  });
});

describe('grid CSV', () => {
  it('has the fifteen columns the school asked for, in order', () => {
    expect(OFFERING_GRID_COLUMNS.map(c => c.label)).toEqual([
      'Offering number', 'Title', 'Description', 'Presenter name', 'Presenter biography', 'Host', 'Image link',
      'Cost', "Presenter's remuneration", 'Number registered', 'Enrollment maximum', 'Number paying at the door',
      'Door price', 'Total attending', 'Profit or loss',
    ]);
  });

  it('writes money as plain decimals and blanks for "no limit" and "no door price"', () => {
    const o = mkOffering({ id: 'o', number: '150', capacity: null, doorPriceCents: null, feeCents: 8550, presenterFeeCents: 10000, otherCostCents: 0 });
    const table = offeringGridTable(offeringGridRows(input({ offerings: [o] })));
    const row = table[1];
    expect(row[7]).toBe('85.50');
    expect(row[8]).toBe('100.00');
    expect(row[10]).toBe('');
    expect(row[12]).toBe('');
    expect(row[14]).toBe('-100.00');
  });

  it('starts with a byte-order mark and uses Windows line endings', () => {
    const csv = offeringGridCsv(offeringGridRows(input({ offerings: [mkOffering({ id: 'o', title: 'Café – Français' })] })));
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    expect(csv.slice(1).startsWith('Offering number,Title,')).toBe(true);
    expect(csv).toContain('\r\n');
    expect(csv).toContain('Café – Français');
  });

  it('quotes commas, quotes and line breaks, and defuses formulas', () => {
    expect(csvCell('Art, history')).toBe('"Art, history"');
    expect(csvCell('The "best" class')).toBe('"The ""best"" class"');
    expect(csvCell('line one\nline two')).toBe('"line one\nline two"');
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell('+1 555 0100')).toBe("'+1 555 0100");
    expect(csvCell('-12.50')).toBe('-12.50');
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(null)).toBe('');
    expect(toCsv([['a', 1], ['b', 2]])).toBe('a,1\r\nb,2\r\n');
  });

  it('names the file after the term', () => {
    expect(offeringGridFileName('Fall 2026')).toBe('offerings-fall-2026.csv');
    expect(offeringGridFileName(null)).toBe('offerings.csv');
  });
});
