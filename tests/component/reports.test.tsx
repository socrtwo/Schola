import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Reports from '../../src/components/Reports';
import { formatCents, parseMoney, sumCents } from '../../src/domain/money';
import { PAYMENT_CATEGORIES, PAYMENT_METHODS } from '../../src/domain/types';
import type { Cell } from '../../src/io/csv';
import { downloadCSV } from '../../src/io/csv';
import { attendanceByCourse } from '../../src/reports/attendance';
import {
  balanceTotals, donations, ledgerTotals, reconcile, revenueByCourse, revenueByMonth, studentBalances,
} from '../../src/reports/finance';
import { saveSession } from '../../src/store/attendance';
import { addCourse, setCourseArchived } from '../../src/store/courses';
import { getDb, mutate } from '../../src/store/db';
import { enroll } from '../../src/store/enrollments';
import { addPayment, voidPayment } from '../../src/store/payments';
import { addStudent } from '../../src/store/students';
import { renderScreen } from '../helpers/render';

// The file download itself cannot happen in the test browser; what matters is the rows handed to it.
vi.mock('../../src/io/csv', async importOriginal => {
  const actual = await importOriginal<typeof import('../../src/io/csv')>();
  return { ...actual, downloadCSV: vi.fn(() => true) };
});
// `reconcile` runs for real unless a test forces a failure.
vi.mock('../../src/reports/finance', async importOriginal => {
  const actual = await importOriginal<typeof import('../../src/reports/finance')>();
  return { ...actual, reconcile: vi.fn(actual.reconcile) };
});

const download = vi.mocked(downloadCSV);
const reconcileMock = vi.mocked(reconcile);

beforeEach(async () => {
  const actual = await vi.importActual<typeof import('../../src/reports/finance')>('../../src/reports/finance');
  reconcileMock.mockReset();
  reconcileMock.mockImplementation(actual.reconcile);
  download.mockReset();
  download.mockReturnValue(true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const panel = () => screen.getByRole('tabpanel');
const openTab = async (user: ReturnType<typeof renderScreen>['user'], name: string) => {
  await user.click(screen.getByRole('tab', { name }));
};
const cents = (cell: Cell): number => {
  const value = parseMoney(String(cell), { allowNegative: true });
  if (value === null) throw new Error(`not an amount: ${String(cell)}`);
  return value;
};
/** The rows handed to the most recent CSV download. */
const exported = (): { fileName: string; rows: Cell[][] } => {
  const call = download.mock.calls[download.mock.calls.length - 1];
  return { fileName: call[0], rows: call[1] };
};
const setDates = (from: string, to: string) => {
  fireEvent.change(screen.getByLabelText(/^From/), { target: { value: from } });
  fireEvent.change(screen.getByLabelText(/^To/), { target: { value: to } });
};

describe('Reports: overview of the demonstration ledger', () => {
  it('shows the ledger total $2,280.00 with $1,895.00 of course fees, and never the old wrong $2,005.00', () => {
    renderScreen(<Reports />, { route: '/reports' });

    expect(screen.getByRole('heading', { level: 1, name: 'Reports' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
    expect(within(screen.getByRole('group', { name: 'Ledger total' })).getByText('$2,280.00')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Received before refunds' })).getByText('$2,280.00')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Refunded' })).getByText('$0.00')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Entries counted' })).getByText('30')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Voided entries' })).getByText('0')).toBeInTheDocument();

    const byCategory = screen.getByRole('table', { name: /by category/i });
    expect(within(byCategory).getByRole('row', { name: 'Course Fee $1,895.00' })).toBeInTheDocument();
    expect(within(byCategory).getByRole('row', { name: 'Membership $100.00' })).toBeInTheDocument();
    expect(within(byCategory).getByRole('row', { name: 'Materials $70.00' })).toBeInTheDocument();
    expect(within(byCategory).getByRole('row', { name: 'Donation $200.00' })).toBeInTheDocument();
    expect(within(byCategory).getByRole('row', { name: 'Fee $15.00' })).toBeInTheDocument();
    // Categories with nothing recorded are still listed.
    expect(within(byCategory).getByRole('row', { name: 'Door $0.00' })).toBeInTheDocument();
    expect(within(byCategory).getByRole('row', { name: 'Other $0.00' })).toBeInTheDocument();
    expect(within(byCategory).getByRole('row', { name: 'Total $2,280.00' })).toBeInTheDocument();

    const byMethod = screen.getByRole('table', { name: /by payment method/i });
    expect(within(byMethod).getByRole('row', { name: 'Cash $495.00' })).toBeInTheDocument();
    expect(within(byMethod).getByRole('row', { name: 'Check $570.00' })).toBeInTheDocument();
    expect(within(byMethod).getByRole('row', { name: 'Credit Card $1,215.00' })).toBeInTheDocument();
    expect(within(byMethod).getByRole('row', { name: 'Total $2,280.00' })).toBeInTheDocument();

    expect(screen.queryByText(/2,005/)).not.toBeInTheDocument();
    expect(panel()).not.toHaveTextContent('2,005');
  });

  it('gives the month chart a spoken summary and the same figures in a table', () => {
    renderScreen(<Reports />, { route: '/reports' });

    const chart = screen.getByRole('img', { name: /money recorded each month/i });
    expect(chart).toHaveAccessibleName(expect.stringContaining('Jul 2025: $1,530.00'));
    expect(chart).toHaveAccessibleName(expect.stringContaining('Aug 2025: $750.00'));
    expect(chart).toHaveAccessibleName(expect.stringContaining('Total $2,280.00'));

    const byMonth = screen.getByRole('table', { name: /each month/i });
    expect(within(byMonth).getByRole('row', { name: 'July 2025 $1,530.00' })).toBeInTheDocument();
    expect(within(byMonth).getByRole('row', { name: 'August 2025 $750.00' })).toBeInTheDocument();
    expect(within(byMonth).getByRole('row', { name: 'Total $2,280.00' })).toBeInTheDocument();
  });

  it('confirms in words that the reports add up to the ledger', () => {
    renderScreen(<Reports />, { route: '/reports' });
    expect(panel()).toHaveTextContent('These reports add up to the ledger: $2,280.00');
    expect(screen.queryByText('These reports do not add up to the ledger')).not.toBeInTheDocument();
    expect(reconcileMock).toHaveBeenLastCalledWith(getDb(), undefined);
  });

  it('counts a voided entry as nothing and says how many are voided', () => {
    renderScreen(<Reports />, { route: '/reports' });
    act(() => { mutate(db => { voidPayment(db, 'pay-demo-01', 'entered twice'); }); });

    expect(within(screen.getByRole('group', { name: 'Ledger total' })).getByText('$2,205.00')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Entries counted' })).getByText('29')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Voided entries' })).getByText('1')).toBeInTheDocument();
    expect(panel()).toHaveTextContent('These reports add up to the ledger: $2,205.00');
  });
});

describe('Reports: revenue by class', () => {
  it('lists every class, the money not tied to a class, and a total equal to the ledger', async () => {
    const { user } = renderScreen(<Reports />, { route: '/reports' });
    await openTab(user, 'Revenue');

    expect(screen.getByRole('heading', { level: 2, name: 'Revenue by class' })).toBeInTheDocument();
    const table = screen.getByRole('table', { name: /revenue by class/i });
    const headers = within(table).getAllByRole('columnheader').map(h => h.textContent);
    expect(headers).toEqual(['Class', 'Enrolled', 'Fees charged', 'Course fees received', 'Fees outstanding',
      'Door money', 'Materials', 'Donations', 'Other', 'Total']);

    // "Tech for Life" payments belong to the technology class by id, not by matching words.
    expect(within(table).getByRole('row', { name: /^TK-06 Technology for Everyday Life 6 \$540\.00 \$90\.00 \$450\.00 .* \$90\.00$/ })).toBeInTheDocument();
    // Materials are counted for the watercolor class.
    expect(within(table).getByRole('row', { name: /^AR-04 Watercolor Painting for Beginners 4 \$480\.00 \$120\.00 \$360\.00 \$0\.00 \$70\.00 \$0\.00 \$0\.00 \$190\.00$/ })).toBeInTheDocument();
    // Memberships, the general donation and the late fee are not left out.
    const loose = within(table).getByRole('row', { name: /^Not tied to a class/ });
    expect(loose).toHaveTextContent('Memberships, general donations and credit on account');
    expect(within(loose).getAllByRole('cell').map(c => c.textContent)).toEqual(
      ['—Does not apply', '—Does not apply', '$0.00', '—Does not apply', '$0.00', '$0.00', '$200.00', '$115.00', '$315.00']);

    const total = within(table).getByRole('row', { name: /^Total/ });
    expect(within(total).getAllByRole('cell').map(c => c.textContent)).toEqual(
      ['60', '$4,615.00', '$1,895.00', '$2,720.00', '$0.00', '$70.00', '$200.00', '$115.00', '$2,280.00']);

    expect(panel()).toHaveTextContent('These reports add up to the ledger: $2,280.00');
    expect(panel()).not.toHaveTextContent('2,005');
    expect(table.querySelectorAll('tbody tr')).toHaveLength(getDb().courses.length + 1);
  });

  it('keeps archived classes in the report and says "Archived" in words', async () => {
    const { user } = renderScreen(<Reports />, { route: '/reports' });
    act(() => { mutate(db => { setCourseArchived(db, 'GD-01', true); }); });
    await openTab(user, 'Revenue');

    expect(getDb().courses.find(c => c.id === 'GD-01')?.archived).toBe(true);
    // The row is read out as code, title, the word "Archived", then the figures.
    const row = within(screen.getByRole('table', { name: /revenue by class/i }))
      .getByRole('row', { name: /^GD-01 Great Decisions 2025 Archived 13 \$975\.00 \$675\.00 / });
    expect(within(row).getAllByRole('cell').map(c => c.textContent)).toEqual(
      ['13', '$975.00', '$675.00', '$300.00', '$0.00', '$0.00', '$0.00', '$0.00', '$675.00']);
    // Its money still counts: the report still adds up to the whole ledger.
    const total = within(screen.getByRole('table', { name: /revenue by class/i })).getByRole('row', { name: /^Total/ });
    expect(within(total).getAllByRole('cell').pop()).toHaveTextContent('$2,280.00');
  });
});

describe('Reports: reconciliation failure', () => {
  const failure = {
    ok: false,
    ledgerCents: 228000,
    checks: [
      { name: 'Ledger total', expectedCents: 228000, actualCents: 228000, ok: true },
      { name: 'Revenue by offering plus unattributed', expectedCents: 228000, actualCents: 200500, ok: false },
      { name: 'Totals by month', expectedCents: 228000, actualCents: 227500, ok: false },
    ],
  };

  it('shows an alert listing each failed check with the expected and actual amounts', async () => {
    reconcileMock.mockReturnValue(failure);
    const { user } = renderScreen(<Reports />, { route: '/reports' });

    const alert = screen.getByText('These reports do not add up to the ledger').closest('[role="alert"]') as HTMLElement;
    expect(alert).not.toBeNull();
    expect(alert).toHaveTextContent('Do not rely on the figures on this page until this is fixed.');
    expect(alert).toHaveTextContent('report the problem');
    const items = within(alert).getAllByRole('listitem').map(li => li.textContent);
    expect(items).toEqual([
      'Revenue by offering plus unattributed: expected $2,280.00, but the report shows $2,005.00.',
      'Totals by month: expected $2,280.00, but the report shows $2,275.00.',
    ]);
    expect(panel()).not.toHaveTextContent('These reports add up to the ledger');

    // The failure is not hidden on any other tab.
    for (const name of ['Revenue', 'Balances', 'Attendance', 'Donations']) {
      await openTab(user, name);
      expect(within(panel()).getByText('These reports do not add up to the ledger')).toBeInTheDocument();
    }
  });
});

describe('Reports: balances', () => {
  function twoPeopleWithOneName() {
    return mutate(db => {
      const course = addCourse(db, { code: 'ART-1', title: 'Drawing for Everyone', capacity: 10, feeCents: 8500 });
      const first = addStudent(db, { firstName: 'Pat', lastName: 'Sample', email: 'pat.one@example.org' });
      const second = addStudent(db, { firstName: 'Pat', lastName: 'Sample', email: 'pat.two@example.org', phone: '555-0102' });
      enroll(db, first.id, course.id);
      enroll(db, second.id, course.id);
      addPayment(db, { date: '2025-09-02', amountCents: 8500, category: 'Course Fee', method: 'Check', studentId: first.id, checkNumber: '11' });
      // A donation and a membership from the second Pat must not pay for the class.
      addPayment(db, { date: '2025-09-03', amountCents: 5000, category: 'Donation', method: 'Cash', studentId: second.id });
      addPayment(db, { date: '2025-09-03', amountCents: 2500, category: 'Membership', method: 'Cash', studentId: second.id });
      return { first, second, course };
    });
  }

  it('lists two people with the same name as two rows with their own balances', async () => {
    const { user } = renderScreen(<Reports />, { route: '/reports', dataset: 'own' });
    let people!: ReturnType<typeof twoPeopleWithOneName>;
    act(() => { people = twoPeopleWithOneName(); });
    await openTab(user, 'Balances');

    const table = screen.getByRole('table', { name: /balance for each person/i });
    const rows = within(table).getAllByRole('row', { name: /^Pat Sample/ });
    expect(rows).toHaveLength(2);
    const paid = rows.find(r => r.textContent?.includes('pat.one@example.org')) as HTMLElement;
    const owes = rows.find(r => r.textContent?.includes('pat.two@example.org')) as HTMLElement;
    expect(within(paid).getAllByRole('cell').slice(1).map(c => c.textContent)).toEqual(['$85.00', '$85.00', '$0.00', '$0.00']);
    expect(within(owes).getAllByRole('cell').slice(1).map(c => c.textContent)).toEqual(['$85.00', '$0.00', '$85.00', '$0.00']);
    expect(owes).toHaveTextContent('ART-1 Drawing for Everyone ($85)');

    expect(within(screen.getByRole('group', { name: 'Still owed' })).getByText('$85.00')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Fees charged' })).getByText('$170.00')).toBeInTheDocument();
    expect(panel()).toHaveTextContent('Only course-fee payments reduce a balance: donations and memberships do not pay for a class.');
    expect(panel()).toHaveTextContent(/Balances are always as of now/);
    // What is on screen is what the report function returns for the stored data.
    const stored = new Map(studentBalances(getDb()).map(r => [r.student.id, r]));
    expect(stored.size).toBe(2);
    expect(stored.get(people.first.id)).toMatchObject({ feesCents: 8500, paidCents: 8500, balanceCents: 0, creditCents: 0 });
    expect(stored.get(people.second.id)).toMatchObject({ feesCents: 8500, paidCents: 0, balanceCents: 8500, creditCents: 0 });
    expect(balanceTotals(getDb()).outstandingCents).toBe(8500);
    // The totals line adds up the people shown.
    const totals = within(table).getByRole('row', { name: /^Total for the 2 people shown/ });
    expect(within(totals).getAllByRole('cell').map(c => c.textContent)).toEqual(['$170.00', '$85.00', '$85.00', '$0.00']);
  });

  it('filters to people who owe money or have a credit, and says how many are shown', async () => {
    const { user } = renderScreen(<Reports />, { route: '/reports?tab=balances', dataset: 'own' });
    act(() => { twoPeopleWithOneName(); });

    expect(screen.getByRole('radio', { name: 'Everyone (2)' })).toBeChecked();
    expect(screen.getByText('Showing 2 of 2 people.')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Owes money (1)' }));
    expect(screen.getByText('Showing 1 of 2 people.')).toBeInTheDocument();
    const rows = within(screen.getByRole('table', { name: /balance for each person/i })).getAllByRole('row', { name: /^Pat Sample/ });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('pat.two@example.org');

    await user.click(screen.getByRole('radio', { name: 'Has a credit (0)' }));
    expect(screen.getByText('Nobody has a credit on account.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('exports the balances of the people shown, using the stored figures', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2025, 8, 10, 12) });
    const { user } = renderScreen(<Reports />, { route: '/reports?tab=balances', dataset: 'own' });
    let people!: ReturnType<typeof twoPeopleWithOneName>;
    act(() => { people = twoPeopleWithOneName(); });

    await user.click(screen.getByRole('radio', { name: 'Owes money (1)' }));
    await user.click(screen.getByRole('button', { name: 'Export (CSV)' }));
    const { fileName, rows } = exported();
    expect(fileName).toBe('balances_owes-money_as-of_2025-09-10.csv');
    expect(rows[0]).toEqual(['Student ID', 'Last Name', 'First Name', 'Email', 'Phone', 'Offerings', 'Fees', 'Paid', 'Balance Due', 'Credit']);
    expect(rows.slice(1)).toEqual([
      [people.second.id, 'Sample', 'Pat', 'pat.two@example.org', '555-0102', 'ART-1', '85.00', '0.00', '85.00', '0.00'],
    ]);
  });

  it('points out course-fee money that is not linked to a person, with a link to the Ledger', async () => {
    renderScreen(<Reports />, { route: '/reports?tab=balances', dataset: 'own' });
    act(() => {
      twoPeopleWithOneName();
      mutate(db => { addPayment(db, { date: '2025-09-04', amountCents: 4000, category: 'Course Fee', method: 'Cash', payerName: 'Walk-in Example' }); });
    });

    expect(screen.getByText('Course-fee money not linked to a person: $40.00')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the Payments Ledger to link these payments' })).toHaveAttribute('href', '/transactions');
    expect(balanceTotals(getDb()).unlinkedCourseFeeCents).toBe(4000);
  });

  it('shows the demonstration balances straight from the report', async () => {
    renderScreen(<Reports />, { route: '/reports?tab=balances' });
    expect(within(screen.getByRole('group', { name: 'Still owed' })).getByText('$2,720.00')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Course fees paid' })).getByText('$1,895.00')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: /balance for each person/i });
    expect(table.querySelectorAll('tbody tr')).toHaveLength(studentBalances(getDb()).length);
    // Demo people are marked individually.
    expect(within(table).getAllByText('Demo').length).toBe(studentBalances(getDb()).length);
    expect(panel()).toHaveTextContent('Course-fee money not linked to a person: $0.00');
  });
});

describe('Reports: dates', () => {
  it('narrows the money reports to the dates chosen and still reconciles', async () => {
    const { user } = renderScreen(<Reports />, { route: '/reports' });
    setDates('2025-08-01', '2025-08-31');

    expect(within(screen.getByRole('group', { name: 'Ledger total' })).getByText('$750.00')).toBeInTheDocument();
    expect(panel()).toHaveTextContent('These reports add up to the ledger: $750.00');
    expect(panel()).toHaveTextContent('(Aug 1, 2025 to Aug 31, 2025)');
    const range = { from: '2025-08-01', to: '2025-08-31' };
    expect(reconcileMock).toHaveBeenLastCalledWith(getDb(), range);
    expect(reconcileMock.mock.results[reconcileMock.mock.results.length - 1].value).toMatchObject({ ok: true, ledgerCents: 75000 });
    expect(ledgerTotals(getDb(), range).totalCents).toBe(75000);

    const byMonth = screen.getByRole('table', { name: /each month/i });
    expect(within(byMonth).queryByRole('row', { name: /July 2025/ })).not.toBeInTheDocument();
    expect(within(byMonth).getByRole('row', { name: 'Total $750.00' })).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: /by category/i })).getByRole('row', { name: 'Course Fee $465.00' })).toBeInTheDocument();

    // The same dates apply to revenue by class; enrollment and fees outstanding stay as of today.
    await openTab(user, 'Revenue');
    const total = within(screen.getByRole('table', { name: /revenue by class/i })).getByRole('row', { name: /^Total/ });
    expect(within(total).getAllByRole('cell').map(c => c.textContent)).toEqual(
      ['60', '$4,615.00', '$465.00', '$2,720.00', '$0.00', '$70.00', '$200.00', '$15.00', '$750.00']);
    expect(panel()).toHaveTextContent('These reports add up to the ledger: $750.00');
    expect(panel()).toHaveTextContent('the money columns cover only the dates chosen');

    // Balances never follow the dates.
    await openTab(user, 'Balances');
    expect(screen.queryByLabelText(/^From/)).not.toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Still owed' })).getByText('$2,720.00')).toBeInTheDocument();
    expect(panel()).toHaveTextContent('These reports add up to the ledger: $2,280.00');

    // "All dates" brings everything back.
    await openTab(user, 'Overview');
    await user.click(screen.getByRole('button', { name: 'All dates' }));
    expect(within(screen.getByRole('group', { name: 'Ledger total' })).getByText('$2,280.00')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All dates' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('offers "This month" and "This year" as quick choices', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2025, 7, 15, 12) });
    const { user } = renderScreen(<Reports />, { route: '/reports' });

    await user.click(screen.getByRole('button', { name: 'This month' }));
    expect(screen.getByRole('button', { name: 'This month' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'All dates' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByLabelText(/^From/)).toHaveValue('2025-08-01');
    expect(screen.getByLabelText(/^To/)).toHaveValue('2025-08-31');
    expect(within(screen.getByRole('group', { name: 'Ledger total' })).getByText('$750.00')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'This year' }));
    expect(screen.getByLabelText(/^From/)).toHaveValue('2025-01-01');
    expect(screen.getByLabelText(/^To/)).toHaveValue('2025-12-31');
    expect(within(screen.getByRole('group', { name: 'Ledger total' })).getByText('$2,280.00')).toBeInTheDocument();
    expect(panel()).toHaveTextContent('(Jan 1, 2025 to Dec 31, 2025)');
  });

  it('says so when nothing was recorded in the dates, and offers to show all dates', async () => {
    const { user } = renderScreen(<Reports />, { route: '/reports' });
    setDates('2024-01-01', '2024-12-31');

    expect(screen.getByText('No ledger entries in these dates')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(panel()).toHaveTextContent('These reports add up to the ledger: $0.00');

    await user.click(screen.getByRole('button', { name: 'Show all dates' }));
    expect(within(screen.getByRole('group', { name: 'Ledger total' })).getByText('$2,280.00')).toBeInTheDocument();
  });

  it('refuses dates that are the wrong way round instead of showing a report of zeros', () => {
    renderScreen(<Reports />, { route: '/reports' });
    setDates('2025-09-01', '2025-08-01');

    expect(screen.getByText('This date is before the “From” date.')).toBeInTheDocument();
    expect(screen.getByLabelText(/^To/)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/so there is no report to show/).closest('[role="alert"]')).not.toBeNull();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Ledger total' })).not.toBeInTheDocument();
    // What was typed is kept so it can be corrected.
    expect(screen.getByLabelText(/^From/)).toHaveValue('2025-09-01');
    expect(screen.getByLabelText(/^To/)).toHaveValue('2025-08-01');
  });
});

describe('Reports: tabs', () => {
  it('moves between tabs with the arrow, Home and End keys', async () => {
    const { user } = renderScreen(<Reports />, { route: '/reports' });
    const tab = (name: string) => screen.getByRole('tab', { name });
    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['Overview', 'Revenue', 'Balances', 'Attendance', 'Donations']);

    tab('Overview').focus();
    await user.keyboard('{ArrowRight}');
    expect(tab('Revenue')).toHaveAttribute('aria-selected', 'true');
    expect(tab('Revenue')).toHaveFocus();
    expect(tab('Overview')).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tabpanel', { name: 'Revenue' })).toContainElement(screen.getByRole('heading', { name: 'Revenue by class' }));

    await user.keyboard('{ArrowRight}');
    expect(tab('Balances')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { level: 2, name: 'Balances' })).toBeInTheDocument();

    await user.keyboard('{End}');
    expect(tab('Donations')).toHaveAttribute('aria-selected', 'true');
    expect(tab('Donations')).toHaveFocus();
    expect(screen.getByRole('heading', { level: 2, name: 'Donations' })).toBeInTheDocument();

    await user.keyboard('{ArrowRight}');
    expect(tab('Overview')).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{ArrowLeft}');
    expect(tab('Donations')).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{Home}');
    expect(tab('Overview')).toHaveAttribute('aria-selected', 'true');
    expect(tab('Overview')).toHaveFocus();
  });

  it('opens the tab named in the address, so other pages can link straight to a report', () => {
    renderScreen(<Reports />, { route: '/reports?tab=donations' });
    expect(screen.getByRole('tab', { name: 'Donations' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { level: 2, name: 'Donations' })).toBeInTheDocument();
  });
});

describe('Reports: export and print', () => {
  it('exports revenue by class with amounts that add up to the ledger', async () => {
    const { user } = renderScreen(<Reports />, { route: '/reports?tab=revenue' });
    await user.click(screen.getByRole('button', { name: 'Export (CSV)' }));

    expect(download).toHaveBeenCalledTimes(1);
    const { fileName, rows } = exported();
    expect(fileName).toBe('revenue-by-class_all-dates.csv');
    expect(rows[0]).toEqual(['Class code', 'Class', 'Status', 'Enrolled', 'Fees charged', 'Course fees received',
      'Fees outstanding', 'Door money', 'Materials', 'Donations', 'Other', 'Total']);
    const totalColumn = rows[0].indexOf('Total');
    const body = rows.slice(1, -1);
    const totalRow = rows[rows.length - 1];
    expect(body).toHaveLength(getDb().courses.length + 1);
    expect(body[body.length - 1][1]).toBe('Not tied to a class');
    expect(totalRow[1]).toBe('Total');

    const ledger = ledgerTotals(getDb()).totalCents;
    expect(ledger).toBe(228000);
    expect(sumCents(body.map(r => cents(r[totalColumn])))).toBe(ledger);
    expect(cents(totalRow[totalColumn])).toBe(ledger);
    // Each line adds up across its own money columns, too.
    for (const r of [...body, totalRow]) {
      expect(cents(r[5]) + cents(r[7]) + cents(r[8]) + cents(r[9]) + cents(r[10]), String(r[1])).toBe(cents(r[totalColumn]));
    }
    // Course fees: every class plus the unattributed line equals the ledger's course fees.
    expect(sumCents(body.map(r => cents(r[5])))).toBe(ledgerTotals(getDb()).byCategory['Course Fee']);
    expect(rows.flat().some(c => String(c).includes('2005'))).toBe(false);

    expect(await screen.findByText(/Exported revenue-by-class_all-dates\.csv/)).toBeInTheDocument();
  });

  it('exports the overview exactly as shown, for the dates chosen', async () => {
    const { user } = renderScreen(<Reports />, { route: '/reports' });
    setDates('2025-08-01', '2025-08-31');
    await user.click(screen.getByRole('button', { name: 'Export (CSV)' }));

    const { fileName, rows } = exported();
    expect(fileName).toBe('ledger-overview_2025-08-01_to_2025-08-31.csv');
    expect(rows).toContainEqual(['Dates', 'Aug 1, 2025 to Aug 31, 2025']);
    expect(rows).toContainEqual(['Ledger total', '750.00']);
    expect(rows).toContainEqual(['Course Fee', '465.00']);
    expect(rows).toContainEqual(['August 2025', '750.00']);
    const start = rows.findIndex(r => r[0] === 'Category');
    const end = rows.findIndex((r, i) => i > start && r[0] === 'Total');
    expect(sumCents(rows.slice(start + 1, end).map(r => cents(r[1])))).toBe(75000);
    expect(rows[end]).toEqual(['Total', '750.00']);
  });

  it('does not claim an export happened when the device would not start it', async () => {
    download.mockReturnValue(false);
    const { user } = renderScreen(<Reports />, { route: '/reports?tab=revenue' });
    await user.click(screen.getByRole('button', { name: 'Export (CSV)' }));

    expect(await screen.findByText(/The export file could not be created on this device/)).toBeInTheDocument();
    expect(screen.queryByText(/^Exported /)).not.toBeInTheDocument();
  });

  it('prints with the organisation name, what the report covers and the date printed', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 0, 9, 12) });
    const { user } = renderScreen(<Reports />, { route: '/reports?tab=revenue' });

    await user.click(screen.getByRole('button', { name: 'Print this report' }));
    expect(print).toHaveBeenCalledTimes(1);

    const orgLine = screen.getByText('Schola Academy');
    expect(orgLine).toHaveClass('hidden', 'print:block');
    expect(screen.getByText('Printed Jan 9, 2026')).toHaveClass('hidden', 'print:block');
    expect(screen.getByRole('heading', { level: 2, name: 'Revenue by class' }).parentElement).toHaveTextContent('All dates');
    // Buttons, tabs and the date controls are left off the paper.
    expect(screen.getByRole('button', { name: 'Print this report' }).parentElement).toHaveClass('print:hidden');
    expect(screen.getByRole('tablist')).toHaveClass('print:hidden');
    expect(screen.getByRole('group', { name: 'Dates covered' })).toHaveClass('print:hidden');
    expect(screen.getByRole('heading', { level: 1, name: 'Reports' }).closest('.print\\:hidden')).not.toBeNull();
    // The banner that marks demonstration data is not printed, so the printed report says it itself.
    expect(screen.getByText(/^Demonstration data: the people, classes and payments in this report are made up\.$/))
      .toHaveClass('hidden', 'print:block');
    // Black on white on paper, whatever the colours on screen.
    expect(panel().firstElementChild).toHaveClass('print:[&_*]:!text-black', 'print:[&_*]:!bg-transparent');
  });

  it('prints the dates in use under the title of a dated report', () => {
    renderScreen(<Reports />, { route: '/reports' });
    setDates('2025-08-01', '2025-08-31');
    const heading = screen.getByRole('heading', { level: 2, name: 'Overview of money on the ledger' });
    // Organisation, title, dates and "Printed" are one block; the block itself is not hidden on paper.
    expect(heading.parentElement).toHaveTextContent(/^Schola AcademyOverview of money on the ledgerAug 1, 2025 to Aug 31, 2025Printed /);
    expect(heading.closest('.print\\:hidden')).toBeNull();
  });

  it('leaves the organisation line off the printout when no name is set', async () => {
    renderScreen(<Reports />, { route: '/reports?tab=balances', dataset: 'own' });
    act(() => {
      mutate(db => {
        const c = addCourse(db, { title: 'Chorus', capacity: 5, feeCents: 2000 });
        const s = addStudent(db, { firstName: 'Lee', lastName: 'Example' });
        enroll(db, s.id, c.id);
      });
    });
    expect(getDb().settings.orgName).toBe('');
    const heading = screen.getByRole('heading', { level: 2, name: 'Balances' });
    expect(heading.parentElement?.querySelectorAll('p.print\\:block')).toHaveLength(1); // only the "Printed" line
    expect(heading.parentElement).toHaveTextContent(/^BalancesAs of now \(.*\)Printed /);
    // The school's own records are not labelled as demonstration data.
    expect(screen.queryByText(/Demonstration data/)).not.toBeInTheDocument();
  });
});

describe('Reports: attendance', () => {
  function recordSessions() {
    mutate(db => {
      const roster = db.enrollments.filter(e => e.courseId === 'TK-06' && e.status === 'enrolled').map(e => e.studentId);
      expect(roster).toHaveLength(6);
      saveSession(db, { courseId: 'TK-06', sessionDate: '2025-09-02', presentStudentIds: roster, doorCount: 2, doorRevenueCents: 2000, donationsCents: 500 });
      saveSession(db, { courseId: 'TK-06', sessionDate: '2025-09-09', presentStudentIds: roster.slice(0, 3), doorCount: 0, doorRevenueCents: 0, donationsCents: 0 });
    });
  }

  it('summarises each class and shows who attended a chosen class', async () => {
    const { user } = renderScreen(<Reports />, { route: '/reports?tab=attendance' });
    act(() => { recordSessions(); });

    const table = screen.getByRole('table', { name: /attendance by class/i });
    const tech = within(table).getByRole('row', { name: /^TK-06 Technology for Everyday Life/ });
    expect(within(table).getAllByRole('columnheader').map(h => h.textContent)).toEqual(
      ['Class', 'Sessions', 'Enrolled present', 'Attendance rate', 'Average present', 'Walk-ins', 'Total attending',
        'Door money', 'Donations', 'Last session']);
    expect(within(tech).getAllByRole('cell').map(c => c.textContent)).toEqual(
      ['2', '9', '75%', '4.5', '2', '11', '$20.00', '$5.00', 'Sep 9, 2025']);
    // The same figures as the report function gives for the stored sessions.
    const stored = attendanceByCourse(getDb()).find(r => r.course.id === 'TK-06');
    expect(stored).toMatchObject({ sessions: 2, presentTotal: 9, rosterTotal: 12, rate: 0.75, averagePresent: 4.5,
      doorCount: 2, doorRevenueCents: 2000, donationsCents: 500, lastSessionDate: '2025-09-09' });
    // A class with nothing recorded shows a dash, not 0%.
    const idle = within(table).getByRole('row', { name: /^GD-01 Great Decisions 2025/ });
    expect(within(idle).getAllByRole('cell').map(c => c.textContent)).toEqual(
      ['0', '0', '—Nothing recorded', '—Nothing recorded', '0', '0', '$0.00', '$0.00', '—No session yet']);
    const totals = within(table).getByRole('row', { name: /^Total/ });
    expect(within(totals).getAllByRole('cell').map(c => c.textContent)).toEqual(
      ['2', '9', '—Does not apply', '—Does not apply', '2', '11', '$20.00', '$5.00', '—Does not apply']);

    // Only classes with a session can be chosen.
    const select = screen.getByLabelText('Choose a class');
    expect(within(select).getAllByRole('option').map(o => o.textContent)).toEqual(
      ['Choose a class…', 'TK-06 · Technology for Everyday Life — 2 sessions']);
    await user.selectOptions(select, 'TK-06');
    const people = screen.getByRole('table', { name: /how many sessions each person attended/i });
    const cells = within(people).getAllByRole('cell').map(c => c.textContent);
    expect(cells).toHaveLength(6);
    expect(cells.filter(c => c === 'Attended 2 of 2 sessions')).toHaveLength(3);
    expect(cells.filter(c => c === 'Attended 1 of 2 sessions')).toHaveLength(3);
    expect(screen.getByText('6 people on the roster of Technology for Everyday Life.')).toBeInTheDocument();

    // Door money and donations saved with attendance are on the ledger, so the money reports still reconcile.
    await openTab(user, 'Overview');
    expect(panel()).toHaveTextContent('These reports add up to the ledger: $2,305.00');
  });

  it('exports every session with the ready-made builder, and the summary as shown', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2025, 8, 10, 12) });
    const { user } = renderScreen(<Reports />, { route: '/reports?tab=attendance' });
    act(() => { recordSessions(); });
    expect(screen.getByRole('heading', { level: 2, name: 'Attendance' }).parentElement)
      .toHaveTextContent('Every session recorded so far (as of Sep 10, 2025)');

    await user.click(screen.getByRole('button', { name: 'Export (CSV)' }));
    expect(exported().fileName).toBe('attendance-sessions_as-of_2025-09-10.csv');
    expect(exported().rows).toEqual([
      ['Offering', 'Code', 'Date', 'Enrolled Present', 'On Roster', 'Door Count', 'Door Money', 'Donations', 'Notes'],
      ['Technology for Everyday Life', 'TK-06', '2025-09-02', 6, 6, 2, '20.00', '5.00', undefined],
      ['Technology for Everyday Life', 'TK-06', '2025-09-09', 3, 6, 0, '0.00', '0.00', undefined],
    ]);

    await user.click(screen.getByRole('button', { name: 'Export this summary (CSV)' }));
    expect(exported().fileName).toBe('attendance-by-class_as-of_2025-09-10.csv');
    const summary = exported().rows;
    expect(summary[0]).toEqual(['Class code', 'Class', 'Status', 'Sessions', 'Enrolled present', 'Attendance rate',
      'Average present', 'Walk-ins', 'Total attending', 'Door money', 'Donations', 'Last session']);
    expect(summary).toHaveLength(getDb().courses.length + 2);
    expect(summary).toContainEqual(['TK-06', 'Technology for Everyday Life', 'Active', 2, 9, '75%', '4.5', 2, 11, '20.00', '5.00', '2025-09-09']);
    expect(summary[summary.length - 1]).toEqual(['', 'Total', '', 2, 9, '', '', 2, 11, '20.00', '5.00', '']);

    // Who attended one class, one line for each person at each session.
    await user.selectOptions(screen.getByLabelText('Choose a class'), 'TK-06');
    await user.click(screen.getByRole('button', { name: 'Export who attended (CSV)' }));
    expect(exported().fileName).toBe('attendance-who-attended_TK-06_as-of_2025-09-10.csv');
    const detail = exported().rows;
    expect(detail[0]).toEqual(['Date', 'Student ID', 'Name', 'Present']);
    expect(detail).toHaveLength(1 + 12);
    expect(detail.slice(1).filter(r => r[3] === 'Yes')).toHaveLength(9);
    expect(detail.slice(1).filter(r => r[3] === 'No')).toHaveLength(3);
  });
});

describe('Reports: donations', () => {
  it('lists donations from the ledger with a total, and says "Not recorded" when the donor is unknown', async () => {
    const { user } = renderScreen(<Reports />, { route: '/reports?tab=donations' });

    let table = screen.getByRole('table', { name: /donations/i });
    const demoRow = within(table).getByRole('row', { name: /Aug 5, 2025/ });
    expect(demoRow).toHaveTextContent('Helen Vernon');
    expect(demoRow).toHaveTextContent('Demo');
    expect(demoRow).toHaveTextContent('Donation – General Fund');
    expect(demoRow).toHaveTextContent('Check');
    expect(demoRow).toHaveTextContent('$200.00');
    expect(within(table).getByRole('row', { name: 'Total of 1 donation $200.00' })).toBeInTheDocument();
    expect(panel()).toHaveTextContent('These reports add up to the ledger: $2,280.00');

    act(() => {
      mutate(db => {
        addPayment(db, { date: '2025-09-01', amountCents: 2550, category: 'Donation', method: 'Cash', description: 'Collection jar' });
      });
    });
    table = screen.getByRole('table', { name: /donations/i });
    const anonymous = within(table).getByRole('row', { name: /Sep 1, 2025/ });
    expect(anonymous).toHaveTextContent('Not recorded');
    expect(anonymous).toHaveTextContent('Collection jar');
    expect(within(table).getByRole('row', { name: 'Total of 2 donations $225.50' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Export (CSV)' }));
    const { fileName, rows } = exported();
    expect(fileName).toBe('donations_all-dates.csv');
    expect(rows[0][0]).toBe('Payment ID');
    expect(rows).toHaveLength(3);
    const amount = rows[0].indexOf('Amount');
    expect(sumCents(rows.slice(1).map(r => cents(r[amount])))).toBe(22550);
  });

  it('follows the dates chosen', () => {
    renderScreen(<Reports />, { route: '/reports?tab=donations' });
    setDates('2025-07-01', '2025-07-31');
    expect(screen.getByText('No donations in these dates')).toBeInTheDocument();
    expect(panel()).toHaveTextContent('These reports add up to the ledger: $1,530.00');
  });
});

describe('Reports: empty database', () => {
  it('explains what to do on every tab instead of showing tables of zeros', async () => {
    const { user } = renderScreen(<Reports />, { route: '/reports', dataset: 'own' });

    const expectations: [string, string][] = [
      ['Overview', 'No payments recorded yet'],
      ['Revenue', 'No classes or payments yet'],
      ['Balances', 'Nobody has a balance yet'],
      ['Attendance', 'No attendance recorded yet'],
      ['Donations', 'No donations recorded yet'],
    ];
    for (const [tab, message] of expectations) {
      await openTab(user, tab);
      expect(within(panel()).getByText(message)).toBeInTheDocument();
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      expect(screen.queryByRole('img')).not.toBeInTheDocument();
      // Nothing to export or print yet, so those buttons are not offered.
      expect(screen.queryByRole('button', { name: 'Export (CSV)' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Print this report' })).not.toBeInTheDocument();
    }
    expect(download).not.toHaveBeenCalled();
  });

  it('still reports classes with fees owing before any payment has been recorded', async () => {
    const { user } = renderScreen(<Reports />, { route: '/reports', dataset: 'own' });
    act(() => {
      mutate(db => {
        const c = addCourse(db, { code: 'CH-1', title: 'Chorus', capacity: 5, feeCents: 2000 });
        const s = addStudent(db, { firstName: 'Lee', lastName: 'Example', email: 'lee@example.org' });
        enroll(db, s.id, c.id);
      });
    });
    await openTab(user, 'Revenue');
    const row = within(screen.getByRole('table', { name: /revenue by class/i })).getByRole('row', { name: /^CH-1 Chorus/ });
    expect(within(row).getAllByRole('cell').map(c => c.textContent)).toEqual(
      ['1', '$20.00', '$0.00', '$20.00', '$0.00', '$0.00', '$0.00', '$0.00', '$0.00']);
  });
});

/** The figure shown in one of the summary boxes, as text. */
const statValue = (name: string): string =>
  within(screen.getByRole('group', { name })).getAllByRole('paragraph')[1].textContent ?? '';
/** The text of each data cell of the row whose name starts with `start`, in one table. */
const cellsOf = (table: HTMLElement, start: RegExp): (string | null)[] =>
  within(within(table).getByRole('row', { name: start })).getAllByRole('cell').map(c => c.textContent);
const escapeForRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

describe('Reports: the screen shows exactly what the report functions return', () => {
  it('shows every ledger total from ledgerTotals and revenueByMonth, and they are $2,280.00 with $1,895.00 of course fees', () => {
    renderScreen(<Reports />, { route: '/reports' });
    const totals = ledgerTotals(getDb());
    // The figures the owner checked by hand. If the functions ever disagree with these, that is the bug to report.
    expect(totals.totalCents).toBe(228000);
    expect(totals.byCategory['Course Fee']).toBe(189500);
    expect(formatCents(totals.totalCents)).toBe('$2,280.00');
    expect(formatCents(totals.byCategory['Course Fee'])).toBe('$1,895.00');

    expect(statValue('Ledger total')).toBe(formatCents(totals.totalCents));
    expect(statValue('Ledger total')).toBe('$2,280.00');
    expect(statValue('Received before refunds')).toBe(formatCents(totals.receivedCents));
    expect(statValue('Refunded')).toBe(formatCents(totals.refundedCents));
    expect(statValue('Entries counted')).toBe(String(totals.count));
    expect(statValue('Voided entries')).toBe(String(totals.voidedCount));

    const byCategory = screen.getByRole('table', { name: /by category/i });
    for (const category of PAYMENT_CATEGORIES) {
      expect(cellsOf(byCategory, new RegExp(`^${escapeForRegExp(category)} `)), category).toEqual([formatCents(totals.byCategory[category])]);
    }
    expect(cellsOf(byCategory, /^Course Fee /)).toEqual(['$1,895.00']);
    expect(byCategory.querySelectorAll('tbody tr')).toHaveLength(PAYMENT_CATEGORIES.length);
    expect(cellsOf(byCategory, /^Total /)).toEqual(['$2,280.00']);
    // The rest of the money is exactly the other categories of the ledger: nothing is left over.
    const others = PAYMENT_CATEGORIES.filter(c => c !== 'Course Fee');
    expect(sumCents(others.map(c => totals.byCategory[c]))).toBe(228000 - 189500);

    const byMethod = screen.getByRole('table', { name: /by payment method/i });
    for (const method of PAYMENT_METHODS) {
      expect(cellsOf(byMethod, new RegExp(`^${escapeForRegExp(method)} `)), method).toEqual([formatCents(totals.byMethod[method])]);
    }
    expect(cellsOf(byMethod, /^Total /)).toEqual(['$2,280.00']);

    const months = revenueByMonth(getDb());
    const byMonth = screen.getByRole('table', { name: /each month/i });
    expect(byMonth.querySelectorAll('tbody tr')).toHaveLength(months.length);
    expect([...byMonth.querySelectorAll('tbody tr td')].map(td => td.textContent)).toEqual(months.map(m => formatCents(m.totalCents)));
    expect(sumCents(months.map(m => m.totalCents))).toBe(totals.totalCents);
    expect(cellsOf(byMonth, /^Total /)).toEqual(['$2,280.00']);
  });

  it('shows every class from revenueByCourse; the classes plus the money not tied to a class equal the ledger total', async () => {
    const { user } = renderScreen(<Reports />, { route: '/reports' });
    await openTab(user, 'Revenue');
    const report = revenueByCourse(getDb());
    const ledger = ledgerTotals(getDb());
    const table = screen.getByRole('table', { name: /revenue by class/i });

    expect(report.rows).toHaveLength(8);
    for (const row of report.rows) {
      const cells = cellsOf(table, new RegExp(`^${escapeForRegExp(`${row.course.code} ${row.course.title}`)} `));
      expect(cells[0], row.course.code).toBe(String(row.enrolled));
      expect(cells[1], row.course.code).toBe(formatCents(row.feesChargedCents));
      expect(cells[2], row.course.code).toBe(formatCents(row.byCategory['Course Fee']));
      expect(cells[3], row.course.code).toBe(formatCents(row.feesOutstandingCents));
      expect(cells[4], row.course.code).toBe(formatCents(row.byCategory.Door));
      expect(cells[5], row.course.code).toBe(formatCents(row.byCategory.Materials));
      expect(cells[6], row.course.code).toBe(formatCents(row.byCategory.Donation));
      expect(cells[8], row.course.code).toBe(formatCents(row.totalCents));
    }
    const loose = cellsOf(table, /^Not tied to a class/);
    expect(loose[8]).toBe(formatCents(report.unattributedCents));
    expect(loose[8]).toBe('$315.00');

    // Read the amounts back off the screen and add them up: classes + "not tied to a class" = ledger total.
    const lastCells = [...table.querySelectorAll('tbody tr')].map(tr => tr.querySelector('td:last-child')?.textContent ?? '');
    expect(lastCells).toHaveLength(report.rows.length + 1);
    expect(sumCents(lastCells.map(cents))).toBe(ledger.totalCents);
    const total = cellsOf(table, /^Total/);
    expect(total[8]).toBe(formatCents(report.totalCents));
    expect(total[8]).toBe(formatCents(ledger.totalCents));
    expect(total[8]).toBe('$2,280.00');
    expect(total[2]).toBe(formatCents(ledger.byCategory['Course Fee']));
    expect(total[2]).toBe('$1,895.00');
  });

  it('runs the real reconciliation, finds no difference, and says so in words on every money report', async () => {
    const { user } = renderScreen(<Reports />, { route: '/reports' });
    const actual = await vi.importActual<typeof import('../../src/reports/finance')>('../../src/reports/finance');
    const result = actual.reconcile(getDb());
    expect(result.ok).toBe(true);
    expect(result.ledgerCents).toBe(228000);
    expect(result.checks.length).toBeGreaterThanOrEqual(7);
    expect(result.checks.filter(c => !c.ok)).toEqual([]);
    expect(result.checks.every(c => c.actualCents === 228000 && c.expectedCents === 228000)).toBe(true);
    // The screen shows the result of that same function (not a figure of its own).
    expect(reconcileMock.mock.results[reconcileMock.mock.results.length - 1].value).toEqual(result);

    for (const name of ['Overview', 'Revenue', 'Balances', 'Donations']) {
      await openTab(user, name);
      expect(within(panel()).getByRole('status')).toHaveTextContent('These reports add up to the ledger: $2,280.00 (All dates)');
    }
    // Attendance is not a money report: it stays quiet while everything agrees.
    await openTab(user, 'Attendance');
    expect(within(panel()).queryByRole('status')).not.toBeInTheDocument();
  });

  it('keeps the ledger total, what came in and what was refunded apart when there is a refund', () => {
    renderScreen(<Reports />, { route: '/reports' });
    act(() => {
      mutate(db => {
        addPayment(db, { date: '2025-08-28', amountCents: -2000, category: 'Course Fee', method: 'Check',
          studentId: 'stu-demo-04', courseId: 'GD-01', description: 'Refund', checkNumber: '5001' });
      });
    });
    const totals = ledgerTotals(getDb());
    expect(totals).toMatchObject({ totalCents: 226000, receivedCents: 228000, refundedCents: 2000, count: 31 });
    expect(statValue('Ledger total')).toBe('$2,260.00');
    expect(statValue('Received before refunds')).toBe('$2,280.00');
    expect(statValue('Refunded')).toBe('$20.00');
    expect(cellsOf(screen.getByRole('table', { name: /by category/i }), /^Course Fee /)).toEqual(['$1,875.00']);
    expect(panel()).toHaveTextContent('These reports add up to the ledger: $2,260.00');
  });
});

describe('Reports: voiding a payment', () => {
  it('changes every report by exactly the amount of the voided payment', async () => {
    const { user } = renderScreen(<Reports />, { route: '/reports' });
    const payment = getDb().payments.find(p => p.id === 'pay-demo-01');
    expect(payment).toMatchObject({ amountCents: 7500, category: 'Course Fee', method: 'Credit Card', courseId: 'GD-01', date: '2025-07-02' });
    const amount = payment?.amountCents ?? 0;
    const before = {
      ledger: ledgerTotals(getDb()),
      revenue: revenueByCourse(getDb()),
      balances: balanceTotals(getDb()),
    };
    expect(statValue('Ledger total')).toBe(formatCents(before.ledger.totalCents));

    act(() => { mutate(db => { voidPayment(db, 'pay-demo-01', 'entered twice'); }); });
    expect(getDb().payments.find(p => p.id === 'pay-demo-01')).toMatchObject({ voided: true, voidReason: 'entered twice', amountCents: 7500 });
    expect(getDb().payments).toHaveLength(30); // voided, not deleted

    // Overview
    expect(statValue('Ledger total')).toBe(formatCents(before.ledger.totalCents - amount));
    expect(statValue('Ledger total')).toBe('$2,205.00');
    expect(statValue('Received before refunds')).toBe('$2,205.00');
    expect(statValue('Entries counted')).toBe('29');
    expect(statValue('Voided entries')).toBe('1');
    expect(cellsOf(screen.getByRole('table', { name: /by category/i }), /^Course Fee /)).toEqual(['$1,820.00']);
    expect(cellsOf(screen.getByRole('table', { name: /by category/i }), /^Donation /)).toEqual(['$200.00']);
    expect(cellsOf(screen.getByRole('table', { name: /by payment method/i }), /^Credit Card /)).toEqual(['$1,140.00']);
    expect(cellsOf(screen.getByRole('table', { name: /each month/i }), /^July 2025 /)).toEqual(['$1,455.00']);
    expect(cellsOf(screen.getByRole('table', { name: /each month/i }), /^August 2025 /)).toEqual(['$750.00']);
    expect(statValue('Fees still owed')).toBe(formatCents(before.balances.outstandingCents + amount));
    expect(panel()).toHaveTextContent('These reports add up to the ledger: $2,205.00');

    // Revenue by class: only the class the payment was for changes.
    await openTab(user, 'Revenue');
    const table = screen.getByRole('table', { name: /revenue by class/i });
    expect(cellsOf(table, /^GD-01 /)).toEqual(['13', '$975.00', '$600.00', '$375.00', '$0.00', '$0.00', '$0.00', '$0.00', '$600.00']);
    expect(cellsOf(table, /^WM-02 /)[8]).toBe(formatCents(before.revenue.rows.find(r => r.course.id === 'WM-02')?.totalCents ?? -1));
    expect(cellsOf(table, /^Total/)[8]).toBe('$2,205.00');
    expect(cellsOf(table, /^Total/)[2]).toBe('$1,820.00');
    expect(panel()).toHaveTextContent('These reports add up to the ledger: $2,205.00');

    // Balances: the person whose payment was voided owes that much again.
    await openTab(user, 'Balances');
    expect(statValue('Course fees paid')).toBe(formatCents(before.balances.paidCents - amount));
    expect(statValue('Still owed')).toBe(formatCents(before.balances.outstandingCents + amount));
    expect(statValue('Still owed')).toBe('$2,795.00');
    expect(balanceTotals(getDb()).outstandingCents).toBe(before.balances.outstandingCents + amount);

    // Restoring nothing else: the stored ledger still reconciles.
    const actual = await vi.importActual<typeof import('../../src/reports/finance')>('../../src/reports/finance');
    expect(actual.reconcile(getDb())).toMatchObject({ ok: true, ledgerCents: 220500 });
  });

  it('leaves a voided donation off the donations list and its total', () => {
    renderScreen(<Reports />, { route: '/reports?tab=donations' });
    const before = donations(getDb());
    expect(before.rows).toHaveLength(1);
    expect(before.totalCents).toBe(20000);
    expect(statValue('Donations in total')).toBe('$200.00');

    act(() => { mutate(db => { voidPayment(db, before.rows[0].id, 'cheque returned'); }); });
    expect(donations(getDb())).toEqual({ rows: [], totalCents: 0 });
    expect(screen.getByText('No donations recorded yet')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(panel()).toHaveTextContent('These reports add up to the ledger: $2,080.00');
  });
});

describe('Reports: more about dates', () => {
  it('offers "Last month" and "Last year", including across the turn of a year', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2025, 7, 15, 12) });
    const { user, unmount } = renderScreen(<Reports />, { route: '/reports' });
    expect(within(screen.getByRole('group', { name: 'Dates covered' })).getAllByRole('button').map(b => b.textContent))
      .toEqual(['All dates', 'This month', 'Last month', 'This year', 'Last year']);

    await user.click(screen.getByRole('button', { name: 'Last month' }));
    expect(screen.getByRole('button', { name: 'Last month' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText(/^From/)).toHaveValue('2025-07-01');
    expect(screen.getByLabelText(/^To/)).toHaveValue('2025-07-31');
    expect(statValue('Ledger total')).toBe('$1,530.00');
    expect(statValue('Ledger total')).toBe(formatCents(ledgerTotals(getDb(), { from: '2025-07-01', to: '2025-07-31' }).totalCents));

    await user.click(screen.getByRole('button', { name: 'Last year' }));
    expect(screen.getByLabelText(/^From/)).toHaveValue('2024-01-01');
    expect(screen.getByLabelText(/^To/)).toHaveValue('2024-12-31');
    expect(screen.getByText('No ledger entries in these dates')).toBeInTheDocument();
    unmount();

    // In January, "last month" is December of the year before.
    vi.setSystemTime(new Date(2026, 0, 9, 12));
    const second = renderScreen(<Reports />, { route: '/reports' });
    await second.user.click(screen.getByRole('button', { name: 'Last month' }));
    expect(screen.getByLabelText(/^From/)).toHaveValue('2025-12-01');
    expect(screen.getByLabelText(/^To/)).toHaveValue('2025-12-31');
    await second.user.click(screen.getByRole('button', { name: 'Last year' }));
    expect(screen.getByLabelText(/^From/)).toHaveValue('2025-01-01');
    expect(screen.getByLabelText(/^To/)).toHaveValue('2025-12-31');
    expect(statValue('Ledger total')).toBe('$2,280.00');
  });

  it('uses date boxes that do not block each other, and explains dates that are the wrong way round', () => {
    renderScreen(<Reports />, { route: '/reports' });
    const from = screen.getByLabelText(/^From/);
    const to = screen.getByLabelText(/^To/);
    expect(from).toHaveAttribute('type', 'date');
    expect(to).toHaveAttribute('type', 'date');

    setDates('2025-08-01', '2025-08-31');
    // Moving to a later month starts with either box: neither limits the other.
    expect(from).not.toHaveAttribute('max');
    expect(to).not.toHaveAttribute('min');

    // Someone typing in the "To" box makes the dates the wrong way round for a moment.
    fireEvent.change(from, { target: { value: '2025-09-01' } });
    to.focus();
    fireEvent.change(to, { target: { value: '2025-08-01' } });
    // The box they are typing in is still the same box and still has the keyboard.
    expect(to).toBeInTheDocument();
    expect(to).toHaveFocus();
    expect(screen.getByLabelText(/^To/)).toBe(to);
    const explanation = screen.getByText(/so there is no report to show/);
    expect(explanation).toHaveTextContent('The “To” date (Aug 1, 2025) is before the “From” date (Sep 1, 2025)');
    expect(explanation).toHaveTextContent('The dates have been left as you entered them.');
    expect(to).toHaveAccessibleDescription('This date is before the “From” date.');
    // Nothing was swapped, and no quick choice claims to be in use.
    expect(from).toHaveValue('2025-09-01');
    expect(to).toHaveValue('2025-08-01');
    for (const button of within(screen.getByRole('group', { name: 'Dates covered' })).getAllByRole('button')) {
      expect(button).toHaveAttribute('aria-pressed', 'false');
    }
    expect(reconcileMock).not.toHaveBeenLastCalledWith(getDb(), { from: '2025-08-01', to: '2025-09-01' });

    // Correcting one date brings the report back, for exactly the dates entered.
    fireEvent.change(to, { target: { value: '2025-09-30' } });
    expect(screen.queryByText(/so there is no report to show/)).not.toBeInTheDocument();
    expect(reconcileMock).toHaveBeenLastCalledWith(getDb(), { from: '2025-09-01', to: '2025-09-30' });
    expect(to).toHaveFocus();
    expect(to).not.toHaveAttribute('aria-invalid');
  });

  it('states the dates in words above the figures, including a range that is open at one end', () => {
    renderScreen(<Reports />, { route: '/reports' });
    const heading = screen.getByRole('heading', { level: 2, name: 'Overview of money on the ledger' });
    expect(heading.nextElementSibling).toHaveTextContent(/^All dates$/);

    fireEvent.change(screen.getByLabelText(/^From/), { target: { value: '2025-08-01' } });
    expect(screen.getByRole('heading', { level: 2, name: 'Overview of money on the ledger' }).nextElementSibling)
      .toHaveTextContent(/^From Aug 1, 2025 onwards$/);
    expect(statValue('Ledger total')).toBe(formatCents(ledgerTotals(getDb(), { from: '2025-08-01' }).totalCents));
    expect(statValue('Ledger total')).toBe('$750.00');

    fireEvent.change(screen.getByLabelText(/^From/), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText(/^To/), { target: { value: '2025-07-31' } });
    expect(screen.getByRole('heading', { level: 2, name: 'Overview of money on the ledger' }).nextElementSibling)
      .toHaveTextContent(/^Up to Jul 31, 2025$/);
    expect(statValue('Ledger total')).toBe('$1,530.00');
  });
});

describe('Reports: overview extras', () => {
  it('shows balances and attendance as of today, apart from the dated figures, with links to their reports', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2025, 8, 10, 12) });
    const { user } = renderScreen(<Reports />, { route: '/reports' });
    const section = screen.getByRole('region', { name: 'Balances and attendance today' });
    expect(section).toHaveTextContent('As of Sep 10, 2025.');
    expect(section).toHaveTextContent('they do not follow the dates chosen');
    expect(statValue('Fees still owed')).toBe(formatCents(balanceTotals(getDb()).outstandingCents));
    expect(statValue('Fees still owed')).toBe('$2,720.00');
    expect(statValue('Credit on account')).toBe('$0.00');
    expect(statValue('Class sessions recorded')).toBe('0');

    // Narrowing the dates changes the money above, not these.
    setDates('2025-08-01', '2025-08-31');
    expect(statValue('Ledger total')).toBe('$750.00');
    expect(statValue('Fees still owed')).toBe('$2,720.00');

    await user.click(screen.getByRole('button', { name: 'Export (CSV)' }));
    const { rows } = exported();
    expect(rows).toContainEqual(['As of today (not limited to the dates above)', 'Sep 10, 2025']);
    expect(rows).toContainEqual(['Fees still owed', '2720.00']);
    expect(rows).toContainEqual(['Received before refunds', '750.00']);

    await user.click(within(section).getByRole('link', { name: 'See who owes on Balances' }));
    expect(screen.getByRole('tab', { name: 'Balances' })).toHaveAttribute('aria-selected', 'true');
    expect(statValue('Still owed')).toBe('$2,720.00');
  });

  it('draws the month chart only when there are at least two months; the table is always there', () => {
    renderScreen(<Reports />, { route: '/reports' });
    expect(screen.getByRole('img', { name: /money recorded each month/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /money recorded each month/i })).toHaveClass('print:hidden');

    setDates('2025-08-01', '2025-08-31');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(cellsOf(screen.getByRole('table', { name: /each month/i }), /^August 2025 /)).toEqual(['$750.00']);
  });
});

describe('Reports: balances with an overpayment', () => {
  it('shows a credit apart from money owed, in the boxes, the filter, the table and the export', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2025, 8, 10, 12) });
    const { user } = renderScreen(<Reports />, { route: '/reports?tab=balances', dataset: 'own' });
    let ids!: { over: string; under: string };
    act(() => {
      ids = mutate(db => {
        const course = addCourse(db, { code: 'ART-1', title: 'Drawing for Everyone', capacity: 10, feeCents: 8500 });
        const over = addStudent(db, { firstName: 'Olive', lastName: 'Overpaid', email: 'olive@example.org' });
        const under = addStudent(db, { firstName: 'Una', lastName: 'Underpaid', phone: '555-0144' });
        enroll(db, over.id, course.id);
        enroll(db, under.id, course.id);
        addPayment(db, { date: '2025-09-02', amountCents: 10000, category: 'Course Fee', method: 'Check', studentId: over.id, checkNumber: '21' });
        addPayment(db, { date: '2025-09-02', amountCents: 5000, category: 'Course Fee', method: 'Cash', studentId: under.id });
        return { over: over.id, under: under.id };
      });
    });
    const totals = balanceTotals(getDb());
    expect(totals).toMatchObject({ feesCents: 17000, paidCents: 15000, outstandingCents: 3500, creditCents: 1500 });

    expect(statValue('Fees charged')).toBe('$170.00');
    expect(statValue('Course fees paid')).toBe('$150.00');
    expect(statValue('Still owed')).toBe('$35.00');
    expect(statValue('Credit on account')).toBe('$15.00');
    expect(screen.getByRole('group', { name: 'Still owed' })).toHaveTextContent('1 person owes money');
    expect(screen.getByRole('group', { name: 'Credit on account' })).toHaveTextContent('1 person has paid more than their fees');

    const table = screen.getByRole('table', { name: /balance for each person/i });
    expect(within(table).getAllByRole('columnheader').map(h => h.textContent)).toEqual(['Person', 'Classes', 'Fees', 'Paid', 'Balance due', 'Credit']);
    expect(cellsOf(table, /^Olive Overpaid/).slice(1)).toEqual(['$85.00', '$100.00', '$0.00', '$15.00']);
    expect(cellsOf(table, /^Una Underpaid/).slice(1)).toEqual(['$85.00', '$50.00', '$35.00', '$0.00']);
    // The credit is not set against what someone else owes.
    expect(cellsOf(table, /^Total for the 2 people shown/)).toEqual(['$170.00', '$150.00', '$35.00', '$15.00']);

    await user.click(screen.getByRole('radio', { name: 'Has a credit (1)' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Balances' }).nextElementSibling)
      .toHaveTextContent('As of now (Sep 10, 2025) · People who have a credit only');
    const credit = screen.getByRole('table', { name: /people who have a credit/i });
    expect(within(credit).getAllByRole('row', { name: /^(Olive|Una) / })).toHaveLength(1);
    expect(cellsOf(credit, /^Total for the 1 person shown/)).toEqual(['$85.00', '$100.00', '$0.00', '$15.00']);

    await user.click(screen.getByRole('button', { name: 'Export (CSV)' }));
    const { fileName, rows } = exported();
    expect(fileName).toBe('balances_has-credit_as-of_2025-09-10.csv');
    expect(rows.slice(1)).toEqual([[ids.over, 'Overpaid', 'Olive', 'olive@example.org', '', 'ART-1', '85.00', '100.00', '0.00', '15.00']]);
  });
});

describe('Reports: donations by where they were recorded', () => {
  it('splits the total into donations collected at class sessions and all others', () => {
    renderScreen(<Reports />, { route: '/reports?tab=donations' });
    act(() => {
      mutate(db => {
        saveSession(db, { courseId: 'TK-06', sessionDate: '2025-08-26', presentStudentIds: [], doorCount: 0, doorRevenueCents: 0, donationsCents: 1250 });
      });
    });
    const report = donations(getDb());
    expect(report.totalCents).toBe(21250);
    expect(statValue('Donations in total')).toBe(formatCents(report.totalCents));
    expect(statValue('Donations in total')).toBe('$212.50');
    expect(statValue('Collected at class sessions')).toBe('$12.50');
    expect(statValue('All other donations')).toBe('$200.00');
    expect(screen.getByRole('group', { name: 'Donations in total' })).toHaveTextContent('2 entries on the ledger');

    const table = screen.getByRole('table', { name: /donations/i });
    const session = within(table).getByRole('row', { name: /Aug 26, 2025/ });
    expect(session).toHaveTextContent('Session donations');
    expect(session).toHaveTextContent('Donations collected at session – Technology for Everyday Life');
    expect(within(table).getByRole('row', { name: 'Total of 2 donations $212.50' })).toBeInTheDocument();
  });
});
