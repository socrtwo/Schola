import { act, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Dashboard from '../../src/components/Dashboard';
import Reports from '../../src/components/Reports';
import { formatCents, sumCents } from '../../src/domain/money';
import { PAYMENT_CATEGORIES } from '../../src/domain/types';
import { balanceTotals, ledgerTotals } from '../../src/reports/finance';
import { recordBackupMade } from '../../src/store/backup';
import { batchablePayments } from '../../src/store/batches';
import { addCourse, setCourseArchived } from '../../src/store/courses';
import { getDb, mutate } from '../../src/store/db';
import { activeCourses, enroll, enrolledCount } from '../../src/store/enrollments';
import { setStorageForTests } from '../../src/store/kv';
import { updateSettings } from '../../src/store/misc';
import { addPayment, sortedPayments, voidPayment } from '../../src/store/payments';
import { submitRegistration } from '../../src/store/registrations';
import { addStudent } from '../../src/store/students';
import { renderScreen } from '../helpers/render';
import { FlakyStorage } from '../helpers/storage';

const DAY = 24 * 60 * 60 * 1000;

/** One of the at-a-glance boxes. */
const stat = (name: string): HTMLElement => screen.getByRole('group', { name });
/** The figure in an at-a-glance box, as text. */
const statValue = (name: string): string => within(stat(name)).getAllByRole('paragraph')[1].textContent ?? '';
const attention = (): HTMLElement => screen.getByRole('region', { name: 'Needs attention' });
const attentionItems = (): (string | null)[] => within(attention()).queryAllByRole('listitem').map(li => li.textContent);
const cellsOf = (table: HTMLElement, start: RegExp): (string | null)[] =>
  within(within(table).getByRole('row', { name: start })).getAllByRole('cell').map(c => c.textContent);

/** The school's own (not demonstration) records: one class of two seats with one person in it, backed up. */
function ownSchool() {
  const made = mutate(db => {
    const course = addCourse(db, { code: 'SM-1', title: 'Small Class', capacity: 2, feeCents: 4000, category: 'Arts' });
    const ann = addStudent(db, { firstName: 'Ann', lastName: 'Alpha', email: 'ann.alpha@example.org', phone: '555-0101' });
    enroll(db, ann.id, course.id);
    return { course, ann };
  });
  recordBackupMade();
  return made;
}

describe('Dashboard: demonstration data', () => {
  it('is titled "Dashboard" and shows honest figures that each link to the page that explains them', () => {
    renderScreen(<Dashboard />, { route: '/dashboard' });
    const db = getDb();

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.getByText('Schola Academy · Fall 2025')).toBeInTheDocument();

    expect(statValue('People in the directory')).toBe(String(db.students.length));
    expect(statValue('People in the directory')).toBe('32');
    expect(within(stat('People in the directory')).getByRole('link', { name: 'Open Students' })).toHaveAttribute('href', '/students');

    expect(statValue('Active classes')).toBe(String(activeCourses(db).length));
    expect(statValue('Active classes')).toBe('8');
    expect(within(stat('Active classes')).getByRole('link', { name: 'Open Offerings' })).toHaveAttribute('href', '/offerings');

    const filled = activeCourses(db).reduce((n, c) => n + enrolledCount(db, c.id), 0);
    const seats = activeCourses(db).reduce((n, c) => n + c.capacity, 0);
    expect(statValue('Seats filled')).toBe(`${filled} of ${seats}`);
    expect(statValue('Seats filled')).toBe('60 of 99');
    expect(within(stat('Seats filled')).getByRole('link', { name: 'Open Rosters & Attendance' })).toHaveAttribute('href', '/rosters');

    expect(statValue('Money received')).toBe(formatCents(ledgerTotals(db).totalCents));
    expect(statValue('Money received')).toBe('$2,280.00');
    expect(stat('Money received')).toHaveTextContent('Ledger total for all dates: 30 entries');
    expect(within(stat('Money received')).getByRole('link', { name: 'See the breakdown on Reports' })).toHaveAttribute('href', '/reports');

    expect(statValue('Fees outstanding')).toBe(formatCents(balanceTotals(db).outstandingCents));
    expect(statValue('Fees outstanding')).toBe('$2,720.00');
    expect(within(stat('Fees outstanding')).getByRole('link', { name: 'See who owes on Reports' }))
      .toHaveAttribute('href', '/reports?tab=balances');

    // The old screen's wrong figure appears nowhere.
    expect(document.body).not.toHaveTextContent('2,005');
    expect(document.body).not.toHaveTextContent('NaN');
    // The banner at the top of every page already says this is demonstration data; the page does not repeat it.
    expect(screen.queryByText(/demonstration data/i)).not.toBeInTheDocument();
  });

  it('shows the same "Money received" and "Fees outstanding" as the Reports page', () => {
    const dashboard = renderScreen(<Dashboard />, { route: '/dashboard' });
    const money = statValue('Money received');
    const owed = statValue('Fees outstanding');
    expect(money).toBe('$2,280.00');
    expect(owed).toBe('$2,720.00');
    dashboard.unmount();

    const overview = renderScreen(<Reports />, { route: '/reports' });
    expect(statValue('Ledger total')).toBe(money);
    expect(screen.getByRole('tabpanel')).toHaveTextContent(`These reports add up to the ledger: ${money}`);
    expect(stat('Ledger total')).toHaveTextContent('The Dashboard shows this figure for all dates.');
    expect(statValue('Fees still owed')).toBe(owed);
    overview.unmount();

    renderScreen(<Reports />, { route: '/reports?tab=balances' });
    expect(statValue('Still owed')).toBe(owed);
  });

  it('still shows the same money as Reports after a refund and a voided payment', () => {
    const dashboard = renderScreen(<Dashboard />, { route: '/dashboard' });
    act(() => {
      mutate(db => {
        addPayment(db, { date: '2025-08-28', amountCents: -2000, category: 'Course Fee', method: 'Check',
          studentId: 'stu-demo-04', courseId: 'GD-01', description: 'Refund', checkNumber: '5001' });
        voidPayment(db, 'pay-demo-29', 'entered twice');
      });
    });
    const totals = ledgerTotals(getDb());
    expect(totals).toMatchObject({ totalCents: 224500, receivedCents: 226500, refundedCents: 2000, count: 30, voidedCount: 1 });
    const money = statValue('Money received');
    expect(money).toBe('$2,245.00');
    expect(stat('Money received')).toHaveTextContent(
      'Ledger total for all dates: 30 entries; $20.00 of refunds taken off; 1 voided entry counts as $0.00');
    dashboard.unmount();

    renderScreen(<Reports />, { route: '/reports' });
    expect(statValue('Ledger total')).toBe(money);
    expect(statValue('Received before refunds')).toBe('$2,265.00');
    expect(statValue('Refunded')).toBe('$20.00');
  });

  it('gives money by category as a table that matches the ledger, with a chart that only illustrates it', () => {
    renderScreen(<Dashboard />, { route: '/dashboard' });
    const totals = ledgerTotals(getDb());
    const section = screen.getByRole('region', { name: 'Money by category' });
    const table = within(section).getByRole('table', { name: 'Ledger totals by category, all dates' });
    for (const category of PAYMENT_CATEGORIES) {
      expect(cellsOf(table, new RegExp(`^${category} `)), category).toEqual([formatCents(totals.byCategory[category])]);
    }
    expect(cellsOf(table, /^Course Fee /)).toEqual(['$1,895.00']);
    expect(cellsOf(table, /^Door /)).toEqual(['$0.00']);
    expect(cellsOf(table, /^Total /)).toEqual(['$2,280.00']);
    expect(sumCents(PAYMENT_CATEGORIES.map(c => totals.byCategory[c]))).toBe(totals.totalCents);

    // The chart has a spoken summary with the same figures, and leaves out categories with nothing in them.
    const chart = within(section).getByRole('img');
    expect(chart).toHaveAccessibleName(
      'Bar chart of money on the ledger by category. Course Fee: $1,895.00; Membership: $100.00; Materials: $70.00; '
      + 'Donation: $200.00; Fee: $15.00. Total $2,280.00. The same figures are in the table that follows.');
    expect(within(section).getByRole('link', { name: 'See the full Reports' })).toHaveAttribute('href', '/reports');
  });

  it('lists each active class with seats in words, and enrollment by category', () => {
    renderScreen(<Dashboard />, { route: '/dashboard' });
    const db = getDb();
    const classes = screen.getByRole('table', { name: 'Active classes: people enrolled, capacity and seats left' });
    expect(classes.querySelectorAll('tbody tr')).toHaveLength(activeCourses(db).length);
    for (const course of activeCourses(db)) {
      const enrolled = enrolledCount(db, course.id);
      const left = course.capacity - enrolled;
      expect(cellsOf(classes, new RegExp(`^${course.code} `)), course.code)
        .toEqual([`${enrolled} of ${course.capacity}`, left === 1 ? '1 seat left' : `${left} seats left`]);
    }
    expect(cellsOf(classes, /^GD-01 Great Decisions 2025 /)).toEqual(['13 of 16', '3 seats left']);

    const byCategory = screen.getByRole('table', { name: /grouped by category/ });
    expect(cellsOf(byCategory, /^Current Events /)).toEqual(['1', '13', '16']);
    expect(within(screen.getByRole('region', { name: 'Classes' })).getByRole('link', { name: 'Open the Class Schedule' }))
      .toHaveAttribute('href', '/schedule');
  });

  it('lists the five latest payments, newest first, with a link to the ledger', () => {
    renderScreen(<Dashboard />, { route: '/dashboard' });
    const section = screen.getByRole('region', { name: 'Recent payments' });
    const rows = [...within(section).getByRole('table').querySelectorAll('tbody tr')];
    const latest = sortedPayments(getDb()).slice(0, 5);
    expect(latest.map(p => p.id)).toEqual(['pay-demo-30', 'pay-demo-29', 'pay-demo-28', 'pay-demo-27', 'pay-demo-26']);
    expect(rows).toHaveLength(5);
    rows.forEach((row, i) => {
      expect(row).toHaveTextContent(latest[i].payerName);
      expect(row.querySelector('td:last-child')).toHaveTextContent(formatCents(latest[i].amountCents));
    });
    expect(rows[0]).toHaveTextContent('Aug 25, 2025');
    expect(rows[0]).toHaveTextContent('Betty Mercer');
    expect(rows[0]).toHaveTextContent('Course Fee');
    expect(rows[0]).toHaveTextContent('GD-01 · Great Decisions 2025');
    expect(rows[0].querySelector('td:last-child')).toHaveTextContent(/^\$75\.00$/);
    expect(within(section).getByRole('link', { name: 'Open the Payments Ledger' })).toHaveAttribute('href', '/transactions');
  });

  it('says which checks and cash are not yet in a deposit, and never nags about backing up demonstration data', () => {
    renderScreen(<Dashboard />, { route: '/dashboard' });
    const waiting = batchablePayments(getDb());
    expect(waiting).toHaveLength(13);
    expect(sumCents(waiting.map(p => p.amountCents))).toBe(106500);
    expect(attentionItems()).toEqual(['13 check and cash payments are not yet in a deposit ($1,065.00 in total).Prepare a deposit on Deposits']);
    expect(within(attention()).getByRole('link', { name: 'Prepare a deposit on Deposits' })).toHaveAttribute('href', '/batches');
    // Demonstration data has never been backed up, and that is fine.
    expect(getDb().meta.lastBackupAt).toBeUndefined();
    expect(attention()).not.toHaveTextContent(/backup/i);
  });

  it('offers the everyday jobs as links', () => {
    renderScreen(<Dashboard />, { route: '/dashboard' });
    const actions = screen.getByRole('region', { name: 'Quick actions' });
    expect(within(actions).getByRole('link', { name: 'Register someone (paper form)' })).toHaveAttribute('href', '/register?mode=paper');
    expect(within(actions).getByRole('link', { name: 'Take attendance' })).toHaveAttribute('href', '/rosters');
    expect(within(actions).getByRole('link', { name: 'Record a payment' })).toHaveAttribute('href', '/transactions');
    expect(within(actions).getByRole('link', { name: 'Back up now' })).toHaveAttribute('href', '/data');
    const publicPage = within(actions).getByRole('link', { name: 'Open the self-service registration page (opens in a new tab)' });
    expect(publicPage).toHaveAttribute('href', '/register');
    expect(publicPage).toHaveAttribute('target', '_blank');
    expect(publicPage).toHaveAttribute('rel', 'noopener noreferrer');
  });
});

describe('Dashboard: voiding a payment', () => {
  it('lowers "Money received" and raises "Fees outstanding" by exactly the amount voided', () => {
    renderScreen(<Dashboard />, { route: '/dashboard' });
    const payment = getDb().payments.find(p => p.id === 'pay-demo-01');
    expect(payment).toMatchObject({ amountCents: 7500, category: 'Course Fee', method: 'Credit Card' });
    const amount = payment?.amountCents ?? 0;
    const before = { ledger: ledgerTotals(getDb()), balances: balanceTotals(getDb()) };
    expect(statValue('Money received')).toBe(formatCents(before.ledger.totalCents));
    expect(statValue('Fees outstanding')).toBe(formatCents(before.balances.outstandingCents));

    act(() => { mutate(db => { voidPayment(db, 'pay-demo-01', 'entered twice'); }); });

    expect(getDb().payments.find(p => p.id === 'pay-demo-01')).toMatchObject({ voided: true, amountCents: 7500 });
    expect(statValue('Money received')).toBe(formatCents(before.ledger.totalCents - amount));
    expect(statValue('Money received')).toBe('$2,205.00');
    expect(stat('Money received')).toHaveTextContent('Ledger total for all dates: 29 entries; 1 voided entry counts as $0.00');
    expect(statValue('Fees outstanding')).toBe(formatCents(before.balances.outstandingCents + amount));
    expect(statValue('Fees outstanding')).toBe('$2,795.00');

    const table = screen.getByRole('table', { name: 'Ledger totals by category, all dates' });
    expect(cellsOf(table, /^Course Fee /)).toEqual(['$1,820.00']);
    expect(cellsOf(table, /^Total /)).toEqual(['$2,205.00']);
    expect(within(screen.getByRole('region', { name: 'Money by category' })).getByRole('img'))
      .toHaveAccessibleName(expect.stringContaining('Course Fee: $1,820.00'));
    // A card payment was never waiting for a deposit, so that reminder is unchanged.
    expect(attention()).toHaveTextContent('13 check and cash payments are not yet in a deposit ($1,065.00 in total).');
  });

  it('keeps a voided payment visible, struck through and counted as $0.00, and drops it from the deposit reminder', () => {
    renderScreen(<Dashboard />, { route: '/dashboard' });
    act(() => {
      mutate(db => {
        voidPayment(db, 'pay-demo-28', 'entered twice'); // cash, $35.00, among the five latest
      });
    });
    expect(getDb().payments.find(p => p.id === 'pay-demo-28')).toMatchObject({ voided: true, method: 'Cash', amountCents: 3500 });

    const row = within(within(screen.getByRole('region', { name: 'Recent payments' })).getByRole('table'))
      .getByRole('row', { name: /Elaine Underwood/ });
    expect(row.querySelector('s')).toHaveTextContent('$35.00');
    expect(row).toHaveTextContent('Voided: counts as $0.00');
    expect(statValue('Money received')).toBe('$2,245.00');
    expect(attention()).toHaveTextContent('12 check and cash payments are not yet in a deposit ($1,030.00 in total).');
  });
});

describe('Dashboard: empty database', () => {
  it('shows how to get started instead of zeros, NaN or an empty chart', () => {
    renderScreen(<Dashboard />, { route: '/dashboard', dataset: 'own' });
    expect(getDb().students).toHaveLength(0);

    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
    const start = screen.getByRole('region', { name: 'Getting started' });
    expect(start).toHaveTextContent('There are no records yet, so there are no figures to show.');
    const links = within(start).getAllByRole('link').map(a => [a.textContent, a.getAttribute('href')]);
    expect(links).toEqual([
      ['Open Offerings', '/offerings'],
      ['Open Students', '/students'],
      ['Register someone (paper form)', '/register?mode=paper'],
      ['Open Settings', '/settings'],
      ['Open Data & Backup', '/data'],
    ]);
    expect(within(start).getAllByRole('listitem')).toHaveLength(5);

    // No figures of any kind: no boxes, tables or charts, and no money or ratio made of nothing.
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Needs attention' })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('NaN');
    expect(document.body).not.toHaveTextContent('$');
    expect(document.body).not.toHaveTextContent(/\b0 of 0\b/);
    expect(document.body).not.toHaveTextContent('%');
    // With no organisation name set, nothing is made up for the subtitle.
    expect(screen.getByText('Today’s picture of people, classes and money.')).toBeInTheDocument();
  });

  it('keeps showing "Getting started" when only the settings have been filled in, then the figures once a record exists', () => {
    renderScreen(<Dashboard />, { route: '/dashboard', dataset: 'own' });
    act(() => { mutate(db => { updateSettings(db, { orgName: 'Riverside Lifelong Learning', termLabel: 'Spring term' }); }); });
    expect(screen.getByText('Riverside Lifelong Learning · Spring term')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Getting started' })).toBeInTheDocument();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();

    act(() => { mutate(db => { addStudent(db, { firstName: 'Ann', lastName: 'Alpha', email: 'ann.alpha@example.org' }); }); });
    expect(screen.queryByRole('region', { name: 'Getting started' })).not.toBeInTheDocument();
    expect(statValue('People in the directory')).toBe('1');
  });

  it('makes no ratio out of nothing while there are people but no classes or money yet', () => {
    renderScreen(<Dashboard />, { route: '/dashboard', dataset: 'own' });
    act(() => { mutate(db => { addStudent(db, { firstName: 'Ann', lastName: 'Alpha', email: 'ann.alpha@example.org' }); }); });

    expect(statValue('Active classes')).toBe('0');
    expect(statValue('Seats filled')).toBe('0');
    expect(stat('Seats filled')).toHaveTextContent('There are no active classes to fill yet');
    expect(statValue('Money received')).toBe(formatCents(ledgerTotals(getDb()).totalCents));
    expect(statValue('Money received')).toBe('$0.00');
    expect(stat('Money received')).toHaveTextContent('Ledger total for all dates: 0 entries');
    expect(statValue('Fees outstanding')).toBe('$0.00');

    expect(screen.getByText('No active classes')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add a class on Offerings' })).toHaveAttribute('href', '/offerings');
    expect(screen.getByText('No registrations yet')).toBeInTheDocument();
    expect(screen.getByText('No money recorded yet')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('NaN');
    expect(document.body).not.toHaveTextContent(/\b0 of 0\b/);
    expect(document.body).not.toHaveTextContent('$0.00 of $0.00');
  });

  it('draws no chart for a single category of money; the table still gives the figure', () => {
    renderScreen(<Dashboard />, { route: '/dashboard', dataset: 'own' });
    act(() => {
      ownSchool();
      mutate(db => { addPayment(db, { date: '2025-09-02', amountCents: 2500, category: 'Donation', method: 'Credit Card', payerName: 'A. Donor' }); });
    });
    const section = screen.getByRole('region', { name: 'Money by category' });
    expect(within(section).queryByRole('img')).not.toBeInTheDocument();
    expect(cellsOf(within(section).getByRole('table'), /^Donation /)).toEqual(['$25.00']);
    expect(cellsOf(within(section).getByRole('table'), /^Total /)).toEqual(['$25.00']);
    expect(section).not.toHaveTextContent('The chart and the table show the same figures.');
  });
});

describe('Dashboard: needs attention (the school’s own records)', () => {
  it('says so when nothing needs attention', () => {
    renderScreen(<Dashboard />, { route: '/dashboard', dataset: 'own' });
    act(() => { ownSchool(); });
    expect(attentionItems()).toEqual([]);
    expect(attention()).toHaveTextContent('Nothing needs attention right now.');
    expect(statValue('Seats filled')).toBe('1 of 2');
    expect(statValue('Fees outstanding')).toBe('$40.00');
  });

  it('reminds about a backup only for changes made since a backup that is a week old or was never made', () => {
    renderScreen(<Dashboard />, { route: '/dashboard', dataset: 'own' });
    // Never backed up.
    act(() => { mutate(db => { addStudent(db, { firstName: 'Ann', lastName: 'Alpha', email: 'ann.alpha@example.org' }); }); });
    expect(attention()).toHaveTextContent('There are changes that are not in a backup. No backup has been made yet.');
    expect(within(attention()).getByRole('link', { name: 'Make a backup on Data & Backup' })).toHaveAttribute('href', '/data');

    // Backed up just now: nothing to say.
    act(() => { recordBackupMade(); });
    expect(attention()).not.toHaveTextContent(/backup/i);

    // A change three days after the last backup: not yet.
    act(() => { mutate(db => { db.meta.lastBackupAt = Date.now() - 3 * DAY; }); });
    expect(getDb().meta.lastChangeAt).toBeGreaterThan(getDb().meta.lastBackupAt ?? 0);
    expect(attention()).not.toHaveTextContent(/backup/i);

    // A change eight days after the last backup.
    act(() => { mutate(db => { db.meta.lastBackupAt = Date.now() - 8 * DAY; }); });
    expect(attention()).toHaveTextContent('There are changes that are not in a backup. Last backup: 8 days ago.');

    // An old backup with nothing changed since is not a problem.
    act(() => {
      mutate(db => { db.meta.lastBackupAt = Date.now() - 30 * DAY; db.meta.lastChangeAt = Date.now() - 31 * DAY; }, { touch: false });
    });
    expect(attention()).not.toHaveTextContent(/backup/i);
  });

  it('points out a class that is full, and one that is over capacity, with the numbers', () => {
    renderScreen(<Dashboard />, { route: '/dashboard', dataset: 'own' });
    let made!: ReturnType<typeof ownSchool>;
    act(() => { made = ownSchool(); });
    expect(attention()).not.toHaveTextContent('full');

    act(() => {
      mutate(db => {
        const bob = addStudent(db, { firstName: 'Bob', lastName: 'Bravo', phone: '555-0102' });
        enroll(db, bob.id, made.course.id);
      });
      recordBackupMade();
    });
    expect(attentionItems()).toEqual(['1 class is full: Small Class (2 enrolled, room for 2).Change capacity on Offerings']);
    expect(within(attention()).getByRole('link', { name: 'Change capacity on Offerings' })).toHaveAttribute('href', '/offerings');
    const classes = screen.getByRole('table', { name: 'Active classes: people enrolled, capacity and seats left' });
    expect(cellsOf(classes, /^SM-1 Small Class /)).toEqual(['2 of 2', 'Full']);

    act(() => {
      mutate(db => {
        const cy = addStudent(db, { firstName: 'Cy', lastName: 'Charlie', phone: '555-0103' });
        enroll(db, cy.id, made.course.id, { allowOverCapacity: true });
      });
      recordBackupMade();
    });
    expect(attentionItems()).toEqual(['1 class is full (1 over capacity): Small Class (3 enrolled, room for 2).Change capacity on Offerings']);
    expect(cellsOf(classes, /^SM-1 Small Class /)).toEqual(['3 of 2', 'Over capacity by 1']);

    // An archived class is not counted and needs nothing.
    act(() => { mutate(db => { setCourseArchived(db, made.course.id, true); }); recordBackupMade(); });
    expect(attentionItems()).toEqual([]);
    expect(statValue('Active classes')).toBe('0');
    expect(stat('Active classes')).toHaveTextContent('1 archived class is not counted');
  });

  it('counts payments that need a person confirmed, cash and checks awaiting deposit, and names that appear twice', () => {
    renderScreen(<Dashboard />, { route: '/dashboard', dataset: 'own' });
    act(() => {
      const { course } = ownSchool();
      mutate(db => {
        addStudent(db, { firstName: 'Ann', lastName: 'Alpha', phone: '555-0109' }); // a second Ann Alpha
        addPayment(db, { date: '2025-09-04', amountCents: 4000, category: 'Course Fee', method: 'Cash', payerName: 'Walk-in Example', courseId: course.id });
      });
      recordBackupMade();
    });
    expect(attentionItems()).toEqual([
      '1 check or cash payment is not yet in a deposit ($40.00 in total).Prepare a deposit on Deposits',
      '1 payment needs a person confirmed, so that the right person’s balance goes down.Open the Payments Ledger',
      '1 name appears more than once in the directory (2 records). They may be one person entered twice, or different people who share a name.Review on Students',
    ]);
    expect(within(attention()).getByRole('link', { name: 'Open the Payments Ledger' })).toHaveAttribute('href', '/transactions');
    expect(within(attention()).getByRole('link', { name: 'Review on Students' })).toHaveAttribute('href', '/students');
    // The unlinked money is on the ledger, but has not reduced anyone's balance.
    expect(statValue('Money received')).toBe('$40.00');
    expect(statValue('Fees outstanding')).toBe('$40.00');
  });
});

describe('Dashboard: confirmations to send', () => {
  function register(first: string, last: string, email: string, courseId: string) {
    return mutate(db => submitRegistration(db, {
      mode: 'paper', person: { firstName: first, lastName: last, email, phone: '555-0110' },
      courseIds: [courseId], paymentMethod: 'check', amountEnclosedCents: 4000, checkNumber: `7${first.length}${last.length}`,
    }).registration);
  }
  function seedTwo() {
    const course = mutate(db => addCourse(db, { code: 'CH-1', title: 'Chorus', capacity: 20, feeCents: 4000, day: 'Tuesday', time: '10:00 AM', location: 'Room 2' }));
    const dana = register('Dana', 'Delta', 'dana.delta@example.org', course.id);
    const eli = register('Eli', 'Echo', '', course.id);
    recordBackupMade();
    return { course, dana, eli };
  }

  it('lists registrations with no confirmation sent, writes the email, and ticks one off when it is really saved', async () => {
    const { user } = renderScreen(<Dashboard />, { route: '/dashboard', dataset: 'own' });
    let made!: ReturnType<typeof seedTwo>;
    act(() => { made = seedTwo(); });

    expect(attention()).toHaveTextContent('2 registrations have not had a confirmation sent.');
    await user.click(within(attention()).getByRole('button', { name: 'Go to the confirmations to send' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Confirmations to send' })).toHaveFocus();

    const section = screen.getByRole('region', { name: 'Confirmations to send' });
    expect(within(section).getAllByRole('listitem')).toHaveLength(2);
    const email = within(section).getByRole('link', { name: 'Write the email to Dana Delta' });
    const href = email.getAttribute('href') ?? '';
    expect(href.startsWith('mailto:dana.delta@example.org?subject=')).toBe(true);
    const body = decodeURIComponent(href.split('&body=')[1]);
    expect(body).toContain(`Confirmation code: ${made.dana.confirmationCode}`);
    expect(body).toContain('- Chorus, Tuesday 10:00 AM, Room 2');
    expect(body.split('\r\n').length).toBeGreaterThan(5);
    // No email address on the form: no email link is offered for that person.
    expect(within(section).queryByRole('link', { name: 'Write the email to Eli Echo' })).not.toBeInTheDocument();

    // The registrations and the money enclosed are also in the lists below.
    const recent = within(screen.getByRole('region', { name: 'Recent registrations' })).getByRole('table');
    expect(cellsOf(recent, /^Dana Delta/)).toEqual(['Chorus', expect.any(String), 'Paper form', '$40.00']);
    expect(statValue('Money received')).toBe('$80.00');

    await user.click(within(section).getByRole('button', { name: 'Mark as sent: Dana Delta' }));
    expect(getDb().registrations.find(r => r.id === made.dana.id)?.confirmationSent).toBe(true);
    expect(getDb().registrations.find(r => r.id === made.eli.id)?.confirmationSent).toBe(false);
    expect(await screen.findByText('Marked as sent: the confirmation for Dana Delta.')).toBeInTheDocument();
    expect(within(section).getAllByRole('listitem')).toHaveLength(1);
    expect(attention()).toHaveTextContent('1 registration has not had a confirmation sent.');
    // The button that was pressed is gone, so the keyboard is put on the list's heading.
    expect(screen.getByRole('heading', { level: 2, name: 'Confirmations to send' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Mark as sent: Eli Echo' }));
    expect(getDb().registrations.every(r => r.confirmationSent)).toBe(true);
    expect(screen.queryByRole('region', { name: 'Confirmations to send' })).not.toBeInTheDocument();
    expect(attention()).not.toHaveTextContent('confirmation');
    expect(screen.getByRole('heading', { level: 2, name: 'Needs attention' })).toHaveFocus();
  });

  it('does not claim a confirmation was marked as sent when the device refuses the save', async () => {
    const storage = new FlakyStorage();
    setStorageForTests(storage);
    const { user } = renderScreen(<Dashboard />, { route: '/dashboard', dataset: 'own' });
    let made!: ReturnType<typeof seedTwo>;
    act(() => { made = seedTwo(); });

    storage.quotaChars = 10; // the device is now full
    await user.click(screen.getByRole('button', { name: 'Mark as sent: Dana Delta' }));

    expect(await screen.findByText('Not saved.', { exact: false })).toBeInTheDocument();
    expect(screen.queryByText(/Marked as sent/)).not.toBeInTheDocument();
    expect(getDb().registrations.find(r => r.id === made.dana.id)?.confirmationSent).toBe(false);
    // Nothing on the page pretends otherwise: the person is still listed and still counted.
    expect(screen.getByRole('button', { name: 'Mark as sent: Dana Delta' })).toBeInTheDocument();
    expect(attention()).toHaveTextContent('2 registrations have not had a confirmation sent.');

    storage.quotaChars = Infinity; // space was freed
    await user.click(screen.getByRole('button', { name: 'Mark as sent: Dana Delta' }));
    expect(await screen.findByText('Marked as sent: the confirmation for Dana Delta.')).toBeInTheDocument();
    expect(getDb().registrations.find(r => r.id === made.dana.id)?.confirmationSent).toBe(true);
  });
});
