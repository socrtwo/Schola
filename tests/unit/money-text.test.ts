import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  allocateSequential, centsToDecimal, dollarsToCents, formatCents, formatPrice, parseMoney, sumCents,
} from '../../src/domain/money';
import { sha256Hex } from '../../src/domain/sha256';
import {
  formatPhone, genId, isISODate, isRealDate, localISODate, normalizeName, phoneDigits, sortKey, splitName,
} from '../../src/domain/text';

describe('money', () => {
  it('converts legacy dollar floats to exact cents', () => {
    expect(dollarsToCents(85)).toBe(8500);
    expect(dollarsToCents(0.1 + 0.2)).toBe(30);
    expect(dollarsToCents(19.99)).toBe(1999);
    expect(dollarsToCents(1.005)).toBe(100); // binary float below the half-cent
    expect(dollarsToCents(Number.NaN)).toBe(0);
  });

  it('parses what people type', () => {
    expect(parseMoney('85')).toBe(8500);
    expect(parseMoney(' $1,250.50 ')).toBe(125050);
    expect(parseMoney('12.5')).toBe(1250);
    expect(parseMoney('.75')).toBe(75);
    expect(parseMoney('0')).toBe(0);
  });

  it('rejects text that is not an amount instead of guessing', () => {
    for (const bad of ['', '  ', 'abc', '12.345', '1,25', '12..5', '$', '.', '1e3', '85 dollars', '--5']) {
      expect(parseMoney(bad), bad).toBeNull();
    }
    expect(parseMoney('-5')).toBeNull();
    expect(parseMoney('-5', { allowNegative: true })).toBe(-500);
    expect(parseMoney('($12.00)', { allowNegative: true })).toBe(-1200);
    expect(parseMoney('-$60.00', { allowNegative: true })).toBe(-6000);
  });

  it('formats cents', () => {
    expect(formatCents(228000)).toBe('$2,280.00');
    expect(formatCents(-500)).toBe('-$5.00');
    expect(formatCents(5)).toBe('$0.05');
    expect(formatPrice(8500)).toBe('$85');
    expect(formatPrice(8550)).toBe('$85.50');
    expect(centsToDecimal(123456)).toBe('1234.56');
    expect(centsToDecimal(-7)).toBe('-0.07');
  });

  it('adds many small amounts without drift', () => {
    expect(sumCents(Array.from({ length: 1000 }, () => 10))).toBe(10000);
  });

  it('allocates a payment across charges without losing a cent', () => {
    const charges = [{ key: 'a', dueCents: 8500 }, { key: 'b', dueCents: 9000 }];
    expect(allocateSequential(10000, charges)).toEqual({
      applied: [{ key: 'a', amountCents: 8500 }, { key: 'b', amountCents: 1500 }], remainderCents: 0,
    });
    expect(allocateSequential(20000, charges).remainderCents).toBe(2500);
    expect(allocateSequential(0, charges)).toEqual({ applied: [], remainderCents: 0 });
    for (const amount of [1, 8499, 8500, 8501, 17499, 17500, 17501, 99999]) {
      const r = allocateSequential(amount, charges);
      expect(sumCents(r.applied.map(a => a.amountCents)) + r.remainderCents).toBe(amount);
    }
  });
});

describe('text helpers', () => {
  it('normalises names for comparison only', () => {
    expect(normalizeName('  Pat   SMITH ')).toBe('pat smith');
    expect(splitName('Mary Ann Smith')).toEqual({ firstName: 'Mary Ann', lastName: 'Smith' });
    expect(splitName('Cher')).toEqual({ firstName: 'Cher', lastName: '' });
    expect(sortKey({ firstName: 'Pat', lastName: 'Smith' }) < sortKey({ firstName: 'Al', lastName: 'Young' })).toBe(true);
  });

  it('compares phone numbers by digits', () => {
    expect(phoneDigits('+1 (555) 555-0101')).toBe('5555550101');
    expect(formatPhone('5555550101')).toBe('(555) 555-0101');
    expect(formatPhone('555-0101')).toBe('555-0101');
  });

  it('validates calendar dates', () => {
    expect(isISODate('2025-02-28')).toBe(true);
    expect(isISODate('2025-02-30')).toBe(false);
    expect(isISODate('2025-2-3')).toBe(false);
    expect(isRealDate(2024, 2, 29)).toBe(true);
    expect(isRealDate(2025, 2, 29)).toBe(false);
  });

  it('uses the local calendar day, not UTC', () => {
    const lateEvening = new Date(2025, 8, 2, 23, 30);
    expect(localISODate(lateEvening)).toBe('2025-09-02');
  });

  it('generates distinct ids', () => {
    const ids = new Set(Array.from({ length: 5000 }, () => genId('x-')));
    expect(ids.size).toBe(5000);
  });
});

describe('sha256', () => {
  it('matches the published test vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'))
      .toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  });

  it('agrees with the platform implementation for arbitrary text', () => {
    const samples = ['é', '日本語のテキスト', '😀'.repeat(40), 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64),
      'x'.repeat(119), 'x'.repeat(120), JSON.stringify({ a: [1, 2, 3], b: 'ß' }).repeat(500)];
    for (const s of samples) {
      expect(sha256Hex(s)).toBe(createHash('sha256').update(s, 'utf8').digest('hex'));
    }
  });
});
