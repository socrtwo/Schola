/** Overpayments given to the school, and invoices before payment. */
import { describe, expect, it } from 'vitest';
import type { SignedInUser } from '../../src/core/auth';
import { defaultSettings } from '../../src/core/defaults';
import { councilReport, DEFAULT_FINANCE } from '../../src/core/finance';
import { registrationAccount } from '../../src/core/ledger';
import { MemoryStore } from '../../src/core/memoryStore';
import { createExpense } from '../../src/pages/admin/expenses/expenseActions';
import { giveOverpayment } from '../../src/pages/admin/payments/recordPayment';
import { person } from '../helpers/factories';

const me: SignedInUser = { userId: 'u1', email: 'u@example.org', displayName: 'Registrar', roles: ['registrar'], presenterId: null };
const DAY = '2026-12-25';

async function setUp() {
  const s = new MemoryStore();
  await s.open();
  const p = await s.collection('people').insert(person());
  const reg = await s.collection('registrations').insert({
    confirmationCode: 'ABC-123', personId: p.id, termId: null, source: 'paper', submittedAt: '2026-12-20T00:00:00.000Z', status: 'confirmed', totalCents: 8500, enteredByUserId: null, custom: {},
  } as never);
  await s.collection('payments').insert({
    registrationId: reg.id, personId: p.id, offeringId: null, termId: null, kind: 'registration', method: 'check', amountCents: 10000, receivedOn: '2026-12-20', batchId: null, recordedByUserId: null,
  } as never);
  return { s, reg };
}
const paid = async (s: MemoryStore, registrationId: string) => s.collection('payments').list({ where: { registrationId } });

describe('an overpayment given to the school', () => {
  it('settles the registration and becomes a donation, without new money', async () => {
    const { s, reg } = await setUp();
    const gift = await giveOverpayment(s, me, reg.id, 1500, DAY);
    expect(gift).toMatchObject({ kind: 'donation', amountCents: 1500, personId: reg.personId, registrationId: null });
    expect(registrationAccount(reg, await paid(s, reg.id)).balanceCents).toBe(0);
    const all = await s.collection('payments').list();
    expect(all.reduce((n, p) => n + p.amountCents, 0)).toBe(10000);
    const report = councilReport({ payments: all, expenses: [], rules: DEFAULT_FINANCE, from: '2026-01-01', to: '2026-12-31' });
    expect(report.incomeCents).toBe(10000);
    expect(report.accounts.reduce((n, a) => n + a.cents, 0)).toBe(10000);
    expect((await s.collection('audit').list())[0].summary).toMatch(/\$15\.00 paid too much on registration ABC-123 as a donation/);
  });

  it('is refused, saving nothing, when the amount changed or nothing is left over', async () => {
    const { s, reg } = await setUp();
    await expect(giveOverpayment(s, me, reg.id, 1000, DAY)).rejects.toMatchObject({ code: 'changed' });
    await giveOverpayment(s, me, reg.id, 1500, DAY);
    await expect(giveOverpayment(s, me, reg.id, 1500, DAY)).rejects.toMatchObject({ code: 'changed' });
    expect(await s.collection('payments').count()).toBe(3);
  });
});

describe('invoices before payment', () => {
  const bill = { kind: 'printing' as const, payee: 'Example Printer', amountCents: 4500, offeringId: null, termId: null, presenterId: null, paidOn: DAY, method: 'check' as const };
  const rule = async (requireVoucher: boolean) => {
    const s = new MemoryStore();
    await s.open();
    await s.collection('settings').putMany([{ ...defaultSettings(), finance: { ...DEFAULT_FINANCE, requireVoucher } }]);
    return s;
  };

  it('are asked for only where the school wants them', async () => {
    const strict = await rule(true);
    await expect(createExpense(strict, me, bill as never)).rejects.toMatchObject({ code: 'voucher-required' });
    expect(await strict.collection('expenses').count()).toBe(0);
    await createExpense(strict, me, { ...bill, voucherDate: '2026-12-20' } as never);
    await createExpense(strict, me, { ...bill, paidOn: null, method: null } as never);
    expect(await strict.collection('expenses').count()).toBe(2);
    const relaxed = await rule(false);
    await createExpense(relaxed, me, bill as never);
    expect(await relaxed.collection('expenses').count()).toBe(1);
  });
});
