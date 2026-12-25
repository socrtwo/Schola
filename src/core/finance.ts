/**
 * Funds, fiscal years, the budget and the treasurer's report to the council.
 * Pure functions over payments and expenses. Everything is integer cents.
 *
 * Money counts on the day it moved: payments on receivedOn (refunds and
 * corrections are negative payments), expenses on paidOn. Bills not yet paid
 * are listed apart and are not part of any total.
 */
import type {
  BudgetLine, Cents, Expense, FinanceRules, Fund, ISODate, Payment, PaymentMethod, Settings,
} from './model';
import { addDays } from './schedule';

export const PROGRAM_FUND = 'program';

export const DEFAULT_FINANCE: FinanceRules = {
  fiscalYearStartMonth: 1,
  funds: [{ key: PROGRAM_FUND, label: 'Program of classes and events' }],
  donationFund: PROGRAM_FUND,
  accountByMethod: {},
  budget: [],
  transfers: [],
  thankFromCents: 2500,
  requireVoucher: false,
};

export function financeRules(s: Pick<Settings, 'finance'> | null | undefined): FinanceRules {
  const f = s?.finance;
  if (!f) return DEFAULT_FINANCE;
  const merged = { ...DEFAULT_FINANCE, ...f };
  return merged.funds.length ? merged : { ...merged, funds: DEFAULT_FINANCE.funds };
}

function known(key: string | undefined, rules: FinanceRules): string | null {
  return key && rules.funds.some(f => f.key === key) ? key : null;
}

export function fundOfPayment(p: Pick<Payment, 'fund' | 'kind'>, rules: FinanceRules): string {
  return known(p.fund, rules) ?? (p.kind === 'donation' ? known(rules.donationFund, rules) : null) ?? rules.funds[0].key;
}

export function fundOfExpense(e: Pick<Expense, 'fund'>, rules: FinanceRules): string {
  return known(e.fund, rules) ?? rules.funds[0].key;
}

/** Reference of the pair of entries that turns money already received into a donation: nothing new came in. */
export const MOVED_WITHIN_BOOKS = 'Moved within the books';
export const isMoveWithinBooks = (p: Pick<Payment, 'reference'>): boolean => p.reference === MOVED_WITHIN_BOOKS;

export const NO_ACCOUNT = 'No account named';

/** The bank account a payment belongs in: its fund's own account, else the one for the way it was paid. */
export function accountOfPayment(p: Pick<Payment, 'fund' | 'kind' | 'method'>, rules: FinanceRules): string {
  const fund = rules.funds.find(f => f.key === fundOfPayment(p, rules));
  return fund?.account?.trim() || rules.accountByMethod[p.method as PaymentMethod]?.trim() || NO_ACCOUNT;
}

/** The calendar year in which the fiscal year containing `date` starts. */
export function fiscalYearOf(date: ISODate, startMonth: number): number {
  const [y, m] = date.split('-').map(Number);
  return m >= startMonth ? y : y - 1;
}

export function fiscalYearRange(year: number, startMonth: number): { from: ISODate; to: ISODate } {
  const mm = String(startMonth).padStart(2, '0');
  return { from: `${year}-${mm}-01`, to: addDays(`${year + 1}-${mm}-01`, -1) };
}

/** "2026" for a calendar year, "2026–27" otherwise. */
export function fiscalYearLabel(year: number, startMonth: number): string {
  return startMonth === 1 ? String(year) : `${year}–${String((year + 1) % 100).padStart(2, '0')}`;
}

export interface KindLine { kind: string; cents: Cents; count: number }
export interface FundReport {
  fund: Fund;
  income: KindLine[];
  expenses: KindLine[];
  incomeCents: Cents;
  expenseCents: Cents;
  /** Moved in from other funds, less what was moved out. */
  transfersCents: Cents;
  netCents: Cents;
  /** At the end of the period; null when no opening balance was entered, or it is dated after the period. */
  balanceCents: Cents | null;
}
export interface CouncilReport {
  funds: FundReport[];
  accounts: { account: string; cents: Cents; count: number }[];
  incomeCents: Cents;
  expenseCents: Cents;
  /** Expenses recorded but not paid by the end of the period. */
  unpaid: Expense[];
  unpaidCents: Cents;
}

const within = (d: ISODate | null | undefined, from: ISODate, to: ISODate) => !!d && d >= from && d <= to;

function byKind<T>(rows: readonly T[], kind: (r: T) => string, cents: (r: T) => Cents): KindLine[] {
  const out = new Map<string, KindLine>();
  for (const r of rows) {
    const line = out.get(kind(r)) ?? { kind: kind(r), cents: 0, count: 0 };
    line.cents += cents(r);
    line.count += 1;
    out.set(line.kind, line);
  }
  return [...out.values()].sort((a, b) => b.cents - a.cents || a.kind.localeCompare(b.kind));
}

const sum = (lines: readonly { cents: Cents }[]) => lines.reduce((n, l) => n + l.cents, 0);

export function councilReport(input: {
  payments: readonly Payment[]; expenses: readonly Expense[]; rules: FinanceRules; from: ISODate; to: ISODate;
}): CouncilReport {
  const { payments, expenses, rules, from, to } = input;
  const moved = (fund: string, a: ISODate, b: ISODate) => rules.transfers
    .filter(t => within(t.on, a, b))
    .reduce((n, t) => n + (t.to === fund ? t.amountCents : 0) - (t.from === fund ? t.amountCents : 0), 0);

  const funds = rules.funds.map((fund): FundReport => {
    const mine = payments.filter(p => fundOfPayment(p, rules) === fund.key);
    const paid = expenses.filter(e => fundOfExpense(e, rules) === fund.key && e.paidOn);
    const income = byKind(mine.filter(p => within(p.receivedOn, from, to)), p => p.kind, p => p.amountCents);
    const out = byKind(paid.filter(e => within(e.paidOn, from, to)), e => e.kind, e => e.amountCents);
    const transfersCents = moved(fund.key, from, to);
    let balanceCents: Cents | null = null;
    if (fund.openingOn && fund.openingOn <= to) {
      const since = fund.openingOn;
      balanceCents = (fund.openingCents ?? 0)
        + mine.filter(p => within(p.receivedOn, since, to)).reduce((n, p) => n + p.amountCents, 0)
        - paid.filter(e => within(e.paidOn, since, to)).reduce((n, e) => n + e.amountCents, 0)
        + moved(fund.key, since, to);
    }
    return {
      fund, income, expenses: out, incomeCents: sum(income), expenseCents: sum(out), transfersCents,
      netCents: sum(income) - sum(out) + transfersCents, balanceCents,
    };
  });

  const accounts = new Map<string, { account: string; cents: Cents; count: number }>();
  for (const p of payments.filter(x => within(x.receivedOn, from, to) && !isMoveWithinBooks(x))) {
    const account = accountOfPayment(p, rules);
    const line = accounts.get(account) ?? { account, cents: 0, count: 0 };
    line.cents += p.amountCents;
    line.count += 1;
    accounts.set(account, line);
  }
  const unpaid = expenses.filter(e => !e.paidOn || e.paidOn > to)
    .sort((a, b) => (a.voucherDate ?? '').localeCompare(b.voucherDate ?? '') || a.payee.localeCompare(b.payee));
  return {
    funds,
    accounts: [...accounts.values()].sort((a, b) => b.cents - a.cents),
    incomeCents: funds.reduce((n, f) => n + f.incomeCents, 0),
    expenseCents: funds.reduce((n, f) => n + f.expenseCents, 0),
    unpaid,
    unpaidCents: unpaid.reduce((n, e) => n + e.amountCents, 0),
  };
}

export interface BudgetRow { line: BudgetLine; actualCents: Cents; /** actual − budget */ differenceCents: Cents }

/** Budget against what really came in and went out between two dates (usually the year so far). */
export function budgetRows(input: {
  payments: readonly Payment[]; expenses: readonly Expense[]; rules: FinanceRules; year: number; to?: ISODate;
}): BudgetRow[] {
  const { rules, year } = input;
  const range = fiscalYearRange(year, rules.fiscalYearStartMonth);
  const to = input.to && input.to < range.to ? input.to : range.to;
  const report = councilReport({ ...input, from: range.from, to });
  return rules.budget.filter(l => l.year === year).map(line => {
    const fund = report.funds.find(f => f.fund.key === line.fund);
    const lines = (line.direction === 'income' ? fund?.income : fund?.expenses) ?? [];
    const actualCents = lines.find(l => l.kind === line.kind)?.cents ?? 0;
    return { line, actualCents, differenceCents: actualCents - line.amountCents };
  });
}

/**
 * Donations to thank for: at or above the amount in the settings, not thanked
 * yet, and not cancelled out by a correction. Newest first.
 */
export function donationsToThank(payments: readonly Payment[], rules: FinanceRules): Payment[] {
  if (rules.thankFromCents === null) return [];
  const from = rules.thankFromCents;
  const reversed = new Set(payments.map(p => p.reversesPaymentId).filter(Boolean));
  return payments
    .filter(p => p.kind === 'donation' && p.amountCents >= from && !p.thankedOn && !p.reversesPaymentId && !reversed.has(p.id))
    .sort((a, b) => b.receivedOn.localeCompare(a.receivedOn));
}
