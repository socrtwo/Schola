import { describe, expect, it } from 'vitest';
import {
  batchTotals, likelyDuplicatePayments, offeringFinances, personAccount, presenterYearTotals,
  registrationAccount, registrationAccounts, REPORTING_THRESHOLD_CENTS, reportingThresholdCents,
  reversedPaymentIds, termTotalsByMethod, totalsByMethod, unbatchedChecks, undepositedPayments,
} from '../../src/core/ledger';
import type { Enrollment, Expense, Payment, Registration } from '../../src/core/model';
import { enrollment, expense, payment, rec, registration } from './fixtures';

const reg = (id: string, over: Partial<Registration> = {}) => rec(id, { ...registration('p1'), ...over }) as Registration;
const pay = (id: string, over: Partial<Payment> = {}) => rec(id, { ...payment(), ...over }) as Payment;

describe('registration and person balances (cents)', () => {
  it('due minus payments plus refunds', () => {
    const r = reg('r1', { totalCents: 17000 });
    const pays = [
      pay('a', { registrationId: 'r1', amountCents: 8500 }),
      pay('b', { registrationId: 'r1', amountCents: 10000, kind: 'late-fee' }),
      pay('c', { registrationId: 'r1', amountCents: -1500, kind: 'refund' }),
      pay('d', { registrationId: 'r1', amountCents: 2500, kind: 'donation' }),
      pay('e', { registrationId: 'other', amountCents: 9999 }),
    ];
    expect(registrationAccount(r, pays)).toEqual({
      dueCents: 17000, paidCents: 18500, refundedCents: 1500, netPaidCents: 17000, balanceCents: 0,
    });
  });

  it('a cancelled registration owes nothing, so what was paid is a credit', () => {
    const r = reg('r1', { totalCents: 8500, status: 'cancelled' });
    const a = registrationAccount(r, [pay('a', { registrationId: 'r1', amountCents: 8500 })]);
    expect(a.dueCents).toBe(0);
    expect(a.balanceCents).toBe(-8500);
  });

  it('a correcting entry cancels the original exactly', () => {
    const r = reg('r1', { totalCents: 5800 });
    const pays = [
      pay('a', { registrationId: 'r1', amountCents: 8500 }),
      pay('b', { registrationId: 'r1', amountCents: -8500, reversesPaymentId: 'a' }),
      pay('c', { registrationId: 'r1', amountCents: 5800 }),
    ];
    expect(registrationAccount(r, pays).balanceCents).toBe(0);
    expect([...reversedPaymentIds(pays)]).toEqual(['a']);
  });

  it('accounts for many registrations at once agree with one at a time', () => {
    const regs = [reg('r1', { totalCents: 100 }), reg('r2', { totalCents: 250 })];
    const pays = [pay('a', { registrationId: 'r1', amountCents: 100 }), pay('b', { registrationId: 'r2', amountCents: 50 })];
    const map = registrationAccounts(regs, pays);
    expect(map.get('r1')!.balanceCents).toBe(0);
    expect(map.get('r2')!.balanceCents).toBe(200);
    expect(map.get('r2')).toEqual(registrationAccount(regs[1], pays));
  });

  it('a person owes the sum over their registrations; donations are kept apart', () => {
    const regs = [reg('r1', { totalCents: 8500 }), reg('r2', { totalCents: 4000 }), reg('r3', { personId: 'p2', totalCents: 9000 })];
    const pays = [
      pay('a', { personId: 'p1', registrationId: 'r1', amountCents: 8500 }),
      pay('b', { personId: 'p1', registrationId: null, amountCents: 2000, kind: 'donation' }),
      pay('c', { personId: 'p1', registrationId: null, amountCents: 1000, kind: 'registration' }),
      // p1 paid toward p2's registration: counts there, not here.
      pay('d', { personId: 'p1', registrationId: 'r3', amountCents: 9000 }),
    ];
    const acc = personAccount('p1', regs, pays);
    expect(acc.dueCents).toBe(12500);
    expect(acc.netPaidCents).toBe(9500);
    expect(acc.balanceCents).toBe(3000);
    expect(acc.otherPaymentsCents).toBe(2000);
    expect(personAccount('p2', regs, pays).balanceCents).toBe(0);
  });
});

describe('totals by method and deposits', () => {
  const pays = [
    pay('a', { method: 'check', amountCents: 8500, termId: 't1' }),
    pay('b', { method: 'cash', amountCents: 2000, termId: 't1' }),
    pay('c', { method: 'card', amountCents: 4000, registrationId: 'r1' }),
    pay('d', { method: 'check', amountCents: 3000, termId: 't2' }),
  ];

  it('counts and sums each method', () => {
    const t = totalsByMethod(pays);
    expect(t.byMethod.check).toEqual({ count: 2, cents: 11500 });
    expect(t.byMethod.cash).toEqual({ count: 1, cents: 2000 });
    expect(t.byMethod.paypal).toEqual({ count: 0, cents: 0 });
    expect(t.totalCents).toBe(17500);
  });

  it('term totals use the payment\'s term, else its registration\'s', () => {
    const t = termTotalsByMethod('t1', pays, [reg('r1', { termId: 't1' })]);
    expect(t.totalCents).toBe(14500);
    expect(t.byMethod.card.cents).toBe(4000);
    expect(termTotalsByMethod('t2', pays).totalCents).toBe(3000);
  });

  it('undeposited money is checks and cash received, not in a batch, not refunds or corrections', () => {
    const list = [
      pay('a', { method: 'check', amountCents: 8500, receivedOn: '2026-08-05' }),
      pay('b', { method: 'cash', amountCents: 2000, receivedOn: '2026-08-01' }),
      pay('c', { method: 'check', amountCents: 3000, batchId: 'b1' }),
      pay('d', { method: 'card', amountCents: 4000 }),
      pay('e', { method: 'check', amountCents: -1000, kind: 'refund' }),
      pay('f', { method: 'check', amountCents: 500 }),
      pay('g', { method: 'check', amountCents: -500, reversesPaymentId: 'f' }),
    ];
    expect(undepositedPayments(list).map(p => p.id)).toEqual(['b', 'a']);
    expect(unbatchedChecks(list).map(p => p.id)).toEqual(['a']);
  });

  it('batch totals split checks and cash', () => {
    const t = batchTotals([pay('a', { amountCents: 8500 }), pay('b', { amountCents: 1999, method: 'cash' }), pay('c', { amountCents: 1 })]);
    expect(t).toMatchObject({ checkCount: 2, checkCents: 8501, cashCount: 1, cashCents: 1999, expectedCents: 10500, count: 3 });
  });
});

describe('likely duplicate payments', () => {
  const existing = [
    pay('a', { personId: 'p1', checkNumber: '1042', amountCents: 8500, receivedOn: '2026-08-01' }),
    pay('b', { personId: 'p2', method: 'cash', checkNumber: undefined, amountCents: 2000, receivedOn: '2026-08-02' }),
    pay('c', { personId: 'p3', checkNumber: '77', amountCents: 500 }),
    pay('d', { personId: 'p3', checkNumber: '77', amountCents: -500, reversesPaymentId: 'c' }),
  ];

  it('same check number and amount', () => {
    const hits = likelyDuplicatePayments(existing, { personId: 'p1', method: 'check', amountCents: 8500, receivedOn: '2026-09-01', checkNumber: ' #01042 ' });
    expect(hits.map(h => [h.payment.id, h.reason])).toEqual([['a', 'same-check']]);
  });

  it('same person, amount and day', () => {
    const hits = likelyDuplicatePayments(existing, { personId: 'p2', method: 'cash', amountCents: 2000, receivedOn: '2026-08-02' });
    expect(hits.map(h => h.reason)).toEqual(['same-person-day']);
  });

  it('a different amount, or a payment already corrected, is not a duplicate', () => {
    expect(likelyDuplicatePayments(existing, { personId: 'p1', method: 'check', amountCents: 8501, receivedOn: '2026-08-01', checkNumber: '1042' })).toEqual([]);
    expect(likelyDuplicatePayments(existing, { personId: 'p3', method: 'check', amountCents: 500, receivedOn: '2026-08-02', checkNumber: '77' })).toEqual([]);
  });
});

describe('presenter yearly totals and the reporting threshold', () => {
  const presenters = [
    { id: 'pr1', name: 'Dr. Robin Example', taxFormOnFile: true },
    { id: 'pr2', name: 'Lee Sample', taxFormOnFile: false },
  ];
  const ex = (id: string, over: Partial<Expense>) => rec(id, { ...expense(), ...over }) as Expense;

  it('the default threshold is $2,000 for 2026 on and $600 before', () => {
    expect(REPORTING_THRESHOLD_CENTS).toBe(200000);
    expect(reportingThresholdCents(2026)).toBe(200000);
    expect(reportingThresholdCents(2027)).toBe(200000);
    expect(reportingThresholdCents(2025)).toBe(60000);
  });

  it('sums paid expenses per presenter per calendar year and flags the threshold', () => {
    const list = [
      ex('a', { presenterId: 'pr1', amountCents: 150000, paidOn: '2026-03-01' }),
      ex('b', { presenterId: 'pr1', amountCents: 50000, paidOn: '2026-11-30' }),
      ex('c', { presenterId: 'pr1', amountCents: 70000, paidOn: '2025-12-31' }),
      ex('d', { presenterId: 'pr2', amountCents: 199999, paidOn: '2026-05-01' }),
      ex('e', { presenterId: 'pr2', amountCents: 99999, paidOn: null }),
      ex('f', { presenterId: null, amountCents: 5000 }),
    ];
    const rows = presenterYearTotals(list, presenters);
    expect(rows.map(r => [r.presenterName, r.year, r.totalCents, r.atOrOverThreshold, r.taxFormOnFile])).toEqual([
      ['Dr. Robin Example', 2026, 200000, true, true],
      ['Lee Sample', 2026, 199999, false, false],
      ['Dr. Robin Example', 2025, 70000, true, true],
    ]);
  });

  it('the threshold can be configured', () => {
    const rows = presenterYearTotals([ex('a', { presenterId: 'pr2', amountCents: 1000, paidOn: '2026-01-01' })], presenters, { thresholdCents: 1000 });
    expect(rows[0].atOrOverThreshold).toBe(true);
  });
});

describe('income against expenses per offering', () => {
  it('counts enrolled places, door money and expenses', () => {
    const enrolls = [
      rec('e1', enrollment('p1', 'o1', { priceCents: 8500 })),
      rec('e2', enrollment('p2', 'o1', { priceCents: 7000 })),
      rec('e3', enrollment('p3', 'o1', { priceCents: 8500, status: 'cancelled' })),
      rec('e4', enrollment('p3', 'o2')),
    ] as Enrollment[];
    const pays = [pay('a', { offeringId: 'o1', amountCents: 1000, kind: 'door', method: 'cash' })];
    const exps = [
      rec('x', expense({ offeringId: 'o1', amountCents: 30000 })),
      rec('y', expense({ offeringId: 'o1', amountCents: 2500, paidOn: null, kind: 'materials' })),
    ] as Expense[];
    const f = offeringFinances(['o1'], enrolls, pays, exps).get('o1')!;
    expect(f).toMatchObject({
      enrolledCount: 2, enrollmentFeesCents: 15500, directPaymentsCents: 1000, incomeCents: 16500,
      expensesCents: 32500, paidExpensesCents: 30000, netCents: -16000,
    });
  });
});
