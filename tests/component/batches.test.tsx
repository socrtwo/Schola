import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CheckBatches from '../../src/components/CheckBatches';
import { formatCents, sumCents } from '../../src/domain/money';
import { formatDate, localISODate } from '../../src/domain/text';
import { downloadCSV } from '../../src/io/csv';
import { batchCsv } from '../../src/io/exports';
import { ledgerTotals } from '../../src/reports/finance';
import { batchablePayments, batchSummary, createBatch, reconcileBatch } from '../../src/store/batches';
import { addCourse } from '../../src/store/courses';
import { getDb, initialize, mutate, storageKey } from '../../src/store/db';
import { setStorageForTests } from '../../src/store/kv';
import { addPayment, voidPayment } from '../../src/store/payments';
import { addStudent } from '../../src/store/students';
import { renderScreen } from '../helpers/render';
import { FlakyStorage } from '../helpers/storage';

// The browser's file download is the edge of the application; everything up to it is real.
vi.mock('../../src/io/csv', async importOriginal => ({
  ...(await importOriginal<typeof import('../../src/io/csv')>()),
  downloadCSV: vi.fn(() => true),
}));

/**
 * A small made-up school with six ledger entries. Only three of them can go to
 * the bank in a batch: two checks and one amount of cash, $190.30 in all.
 */
function seed() {
  initialize('own');
  return mutate(db => {
    db.settings.orgName = 'Elmwood Learning Circle';
    const c = addCourse(db, { code: 'BW-1', title: 'Birdwatching Basics', capacity: 10, feeCents: 8500 });
    const ann = addStudent(db, { firstName: 'Ann', lastName: 'Alpha', email: 'ann@example.org', phone: '555-555-0101' });
    const bob = addStudent(db, { firstName: 'Bob', lastName: 'Bravo', email: 'bob@example.org', phone: '555-555-0102' });
    const annCheck = addPayment(db, {
      date: '2025-09-02', amountCents: 8500, category: 'Course Fee', method: 'Check', checkNumber: '1042',
      studentId: ann.id, courseId: c.id, description: 'Registration – Birdwatching Basics',
    });
    const bobCheck = addPayment(db, {
      date: '2025-09-03', amountCents: 8510, category: 'Course Fee', method: 'Check', checkNumber: '77',
      studentId: bob.id, courseId: c.id,
    });
    const cash = addPayment(db, {
      date: '2025-09-04', amountCents: 2020, category: 'Donation', method: 'Cash', payerName: 'Dee Donor', description: 'Coffee fund',
    });
    const card = addPayment(db, { date: '2025-09-04', amountCents: 9000, category: 'Membership', method: 'Credit Card', payerName: 'Cy Card' });
    const voided = addPayment(db, { date: '2025-09-05', amountCents: 5000, category: 'Materials', method: 'Check', checkNumber: '900', payerName: 'Vera Void' });
    voidPayment(db, voided.id, 'entered twice');
    const refund = addPayment(db, { date: '2025-09-05', amountCents: -1000, category: 'Course Fee', method: 'Cash', payerName: 'Rae Refund' });
    return { c, ann, bob, annCheck, bobCheck, cash, card, voided, refund };
  });
}

type Seeded = ReturnType<typeof seed>;

/** The three batchable payments, already in one open batch called "Fall checks". */
function seedBatch(made: Seeded = seed()) {
  const batch = mutate(db => createBatch(db, {
    label: 'Fall checks', preparedBy: 'Reggie Strar', notes: 'Two envelopes',
    paymentIds: [made.annCheck.id, made.bobCheck.id, made.cash.id],
  }));
  return { ...made, batch };
}

const openList = () => renderScreen(<CheckBatches />, { route: '/batches', dataset: 'own' });
const openBatch = (id: string) => renderScreen(<CheckBatches />, { route: `/batches?batch=${id}`, dataset: 'own' });

const waitingTable = () => screen.getByRole('table', { name: /not yet in a deposit batch/ });
const waitingRows = () => within(waitingTable()).getAllByRole('row').slice(1);
const tick = (name: RegExp) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
const annBox = () => tick(/^Include Ann Alpha, check 1042, \$85\.00, received Sep 2, 2025$/);
const bobBox = () => tick(/^Include Bob Bravo, check 77, \$85\.10/);
const cashBox = () => tick(/^Include Dee Donor, cash, \$20\.20/);
const createButton = () => screen.getByRole('button', { name: 'Create batch' });
const report = () => screen.getByRole('article', { name: /^Deposit report:/ });
const reportRows = () => within(within(report()).getByRole('table')).getAllByRole('row').map(r => r.textContent);
const batchList = () => screen.getByRole('region', { name: 'Deposit batches' });
const batches = () => getDb().batches;
const payment = (id: string) => getDb().payments.find(p => p.id === id)!;
/** Every payment id that any batch lists, with repeats: a payment in two batches would appear twice. */
const batchedIds = () => batches().flatMap(b => b.paymentIds);

const amountField = () => screen.getByLabelText(/^Amount on the bank deposit slip/) as HTMLInputElement;
const notesField = () => screen.getByLabelText(/^Notes/) as HTMLTextAreaElement;
const reconcileButton = () => screen.getByRole('button', { name: 'Record deposit and reconcile' });
const setDepositDate = (value: string) => fireEvent.change(screen.getByLabelText(/^Deposit date/), { target: { value } });

beforeEach(() => {
  vi.mocked(downloadCSV).mockClear();
  vi.mocked(downloadCSV).mockReturnValue(true);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('checks and cash waiting to be deposited', () => {
  it('offers only un-batched checks and cash: never a card payment, a refund or a voided entry', () => {
    seed();
    openList();
    expect(screen.getAllByRole('heading', { level: 1 }).map(h => h.textContent)).toEqual(['Deposits']);

    expect(waitingRows().map(r => r.textContent)).toEqual([
      expect.stringMatching(/Ann Alpha.*ann@example\.org.*Check 1042.*Sep 2, 2025.*Course Fee.*Registration – Birdwatching Basics.*\$85\.00/),
      expect.stringMatching(/Bob Bravo.*bob@example\.org.*Check 77.*Sep 3, 2025.*Course Fee.*\$85\.10/),
      expect.stringMatching(/Dee Donor.*Cash.*Sep 4, 2025.*Donation.*Coffee fund.*\$20\.20/),
    ]);
    // What the screen offers is exactly what the store says can be batched.
    expect(within(waitingTable()).getAllByRole('checkbox')).toHaveLength(batchablePayments(getDb()).length);
    for (const name of ['Cy Card', 'Vera Void', 'Rae Refund']) expect(screen.queryByText(name)).not.toBeInTheDocument();
    expect(screen.getByText('0 of 3 selected')).toBeInTheDocument();
    expect(within(batchList()).getByText(/No batch has been made yet/)).toBeInTheDocument();
  });

  it('creates a batch from the ticked payments and opens its report, with totals in whole cents', async () => {
    const { annCheck, bobCheck, cash } = seed();
    const { user } = openList();
    await user.click(annBox());
    // The whole row is the label: clicking the payer's name ticks the box too.
    await user.click(within(waitingTable()).getByText('Dee Donor'));
    expect(cashBox()).toBeChecked();
    expect(screen.getByText('2 of 3 selected').parentElement).toHaveTextContent('2 of 3 selected · total $105.20');

    await user.type(screen.getByLabelText(/^Batch label/), 'Fall checks');
    await user.type(screen.getByLabelText(/^Prepared by/), 'Reggie Strar');
    await user.type(screen.getByLabelText(/^Notes for the treasurer/), 'Two envelopes');
    await user.click(createButton());

    expect(await screen.findByText('Batch “Fall checks” created: 2 payments, $105.20.')).toBeInTheDocument();
    expect(batches()).toHaveLength(1);
    expect(batches()[0]).toMatchObject({
      label: 'Fall checks', preparedBy: 'Reggie Strar', notes: 'Two envelopes', status: 'open', paymentIds: [annCheck.id, cash.id],
    });
    expect(payment(annCheck.id).batchId).toBe(batches()[0].id);
    expect(payment(cash.id).batchId).toBe(batches()[0].id);
    expect(payment(bobCheck.id).batchId).toBeUndefined();
    // The preparer's name is remembered for next time.
    expect(getDb().settings.preparerName).toBe('Reggie Strar');

    // The batch opens straight away, under the same page title.
    const heading = await screen.findByRole('heading', { level: 2, name: 'Fall checks' });
    expect(heading).toHaveFocus();
    expect(screen.getAllByRole('heading', { level: 1 }).map(h => h.textContent)).toEqual(['Deposits']);
    expect(report()).toHaveTextContent('Elmwood Learning Circle');
    expect(report()).toHaveTextContent(/Prepared by\s*Reggie Strar/);
    expect(report()).toHaveTextContent('Notes from the preparer: Two envelopes');
    expect(reportRows()).toEqual([
      expect.stringContaining('Payer'),
      expect.stringMatching(/^1Ann Alphaann@example\.orgCheck 1042Course FeeRegistration – Birdwatching BasicsSep 2, 2025\$85\.00/),
      expect.stringMatching(/^2Dee DonorCashDonationCoffee fundSep 4, 2025\$20\.20/),
      expect.stringMatching(/Subtotal checks \(1 check\)\$85\.00/),
      expect.stringMatching(/Subtotal cash \(1 amount\)\$20\.20/),
      expect.stringMatching(/Total to deposit \(2 lines\)\$105\.20/),
    ]);
    const stored = batchSummary(getDb(), batches()[0]);
    expect(stored.totalCents).toBe(sumCents([annCheck.amountCents, cash.amountCents]));
    expect(stored.totalCents).toBe(10520);
  });

  it('asks for at least one payment and for the name of the preparer, next to each', async () => {
    seed();
    const { user } = openList();
    await user.click(createButton());

    expect(screen.getByText('Tick at least one check or amount of cash for the batch.')).toBeInTheDocument();
    const preparer = screen.getByLabelText(/^Prepared by/);
    expect(preparer).toBeInvalid();
    expect(preparer).toHaveAccessibleDescription(/Enter the name of the person preparing the batch\./);
    // Focus goes to the first thing that needs attention: the list of payments.
    expect(annBox()).toHaveFocus();
    expect(batches()).toHaveLength(0);

    await user.click(annBox());
    expect(screen.queryByText('Tick at least one check or amount of cash for the batch.')).not.toBeInTheDocument();
    await user.click(createButton());
    expect(preparer).toHaveFocus();
    expect(annBox()).toBeChecked();
    expect(batches()).toHaveLength(0);
    expect(getDb().payments.some(p => p.batchId)).toBe(false);
  });

  it('never offers a payment that is already in a batch, so it cannot be deposited twice', async () => {
    const { annCheck, bobCheck, cash } = seed();
    const { user } = openList();
    await user.click(annBox());
    await user.type(screen.getByLabelText(/^Prepared by/), 'Reggie Strar');
    await user.click(createButton());
    await user.click(await screen.findByRole('button', { name: 'Back to all deposits' }));

    expect(waitingRows()).toHaveLength(2);
    expect(within(waitingTable()).queryByText('Ann Alpha')).not.toBeInTheDocument();
    expect(screen.getByText('0 of 2 selected')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Select all' }));
    expect(screen.getByText('2 of 2 selected').parentElement).toHaveTextContent('total $105.30');
    await user.click(createButton());
    await screen.findByRole('article', { name: /^Deposit report:/ });

    expect(batches()).toHaveLength(2);
    expect(batches().map(b => [...b.paymentIds].sort())).toEqual([[annCheck.id], [bobCheck.id, cash.id].sort()]);
    expect(new Set(batchedIds()).size).toBe(batchedIds().length);
    for (const b of batches()) for (const id of b.paymentIds) expect(payment(id).batchId).toBe(b.id);
  });

  it('refuses, and says why, when a ticked payment was put in a batch from another window in the meantime', async () => {
    const { annCheck, bobCheck } = seed();
    const { user } = openList();
    await user.click(annBox());
    await user.click(bobBox());
    await user.type(screen.getByLabelText(/^Prepared by/), 'Reggie Strar');

    // Another window batches Ann's check. This window has not heard about it yet.
    const elsewhere = structuredClone(getDb());
    const theirs = createBatch(elsewhere, { preparedBy: 'Wanda Window', paymentIds: [annCheck.id] });
    localStorage.setItem(storageKey('payments'), JSON.stringify(elsewhere.payments));
    localStorage.setItem(storageKey('batches'), JSON.stringify(elsewhere.batches));

    await user.click(createButton());

    expect(await screen.findByText('The batch was not created')).toBeInTheDocument();
    expect(screen.getByText(/The payment from Ann Alpha is already in another batch\./)).toBeInTheDocument();
    expect(screen.queryByText(/^Batch “.*created/)).not.toBeInTheDocument();
    expect(batches().map(b => b.id)).toEqual([theirs.id]);
    expect(payment(annCheck.id).batchId).toBe(theirs.id);
    expect(payment(bobCheck.id).batchId).toBeUndefined();
    // Ann's check has left the list; Bob's is still ticked and can go in a batch of its own.
    expect(screen.getByText(/1 payment you had ticked is no longer waiting/)).toBeInTheDocument();
    expect(within(waitingTable()).queryByText('Ann Alpha')).not.toBeInTheDocument();
    expect(bobBox()).toBeChecked();

    await user.click(createButton());
    await screen.findByRole('article', { name: /^Deposit report:/ });
    expect(batches()).toHaveLength(2);
    expect(batchedIds().filter(id => id === annCheck.id)).toHaveLength(1);
    expect(batches().find(b => b.id !== theirs.id)!.paymentIds).toEqual([bobCheck.id]);
  });

  it('drops a payment that is voided after it was ticked: a voided payment never reaches a batch', async () => {
    const { bobCheck, voided } = seed();
    const { user } = openList();
    await user.click(bobBox());
    expect(screen.getByText('1 of 3 selected')).toBeInTheDocument();

    act(() => { mutate(db => voidPayment(db, bobCheck.id, 'returned by the bank')); });

    expect(within(waitingTable()).queryByText('Bob Bravo')).not.toBeInTheDocument();
    expect(screen.getByText('0 of 2 selected').parentElement).toHaveTextContent('total $0.00');
    expect(screen.getByText(/1 payment you had ticked is no longer waiting/)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/^Prepared by/), 'Reggie Strar');
    await user.click(createButton());
    expect(screen.getByText('Tick at least one check or amount of cash for the batch.')).toBeInTheDocument();
    expect(batches()).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Select all' }));
    await user.click(createButton());
    await screen.findByRole('article', { name: /^Deposit report:/ });
    expect(batchedIds()).not.toContain(bobCheck.id);
    expect(batchedIds()).not.toContain(voided.id);
    expect(report()).not.toHaveTextContent('Bob Bravo');
    expect(report()).not.toHaveTextContent('Vera Void');
  });

  it('does not report success, and keeps the ticks and what was typed, when the device refuses the save', async () => {
    const storage = new FlakyStorage();
    setStorageForTests(storage);
    const { annCheck } = seed();
    const { user } = openList();
    await user.click(annBox());
    await user.click(cashBox());
    await user.type(screen.getByLabelText(/^Batch label/), 'Fall checks');
    await user.type(screen.getByLabelText(/^Prepared by/), 'Reggie Strar');

    storage.quotaChars = 10; // the device is now full
    await user.click(createButton());

    const notice = (await screen.findByText('The batch was not created')).closest<HTMLElement>('[role="alert"]')!;
    expect(notice).toHaveTextContent(/Nothing was saved/);
    expect(notice).toHaveTextContent('Your selection and what you typed are still here.');
    expect(screen.queryByText(/^Batch “.*created/)).not.toBeInTheDocument();
    expect(batches()).toHaveLength(0);
    expect(getDb().payments.some(p => p.batchId)).toBe(false);
    expect(getDb().settings.preparerName).toBe('');
    // Still on the list, with everything as the person left it.
    expect(screen.queryByRole('article', { name: /^Deposit report:/ })).not.toBeInTheDocument();
    expect(annBox()).toBeChecked();
    expect(cashBox()).toBeChecked();
    expect(bobBox()).not.toBeChecked();
    expect(screen.getByLabelText(/^Batch label/)).toHaveValue('Fall checks');
    expect(screen.getByLabelText(/^Prepared by/)).toHaveValue('Reggie Strar');

    storage.quotaChars = Infinity; // space was freed
    await user.click(createButton());
    expect(await screen.findByText('Batch “Fall checks” created: 2 payments, $105.20.')).toBeInTheDocument();
    expect(batches()).toHaveLength(1);
    expect(payment(annCheck.id).batchId).toBe(batches()[0].id);
  });

  it('warns when only part of a check that is recorded on two lines is ticked', async () => {
    const { ann } = seed();
    const [fee, gift] = mutate(db => [
      addPayment(db, { date: '2025-09-06', amountCents: 8500, category: 'Course Fee', method: 'Check', checkNumber: '555', studentId: ann.id, description: 'Registration' }),
      addPayment(db, { date: '2025-09-06', amountCents: 1500, category: 'Donation', method: 'Check', checkNumber: '555', studentId: ann.id, description: 'Donation enclosed with registration' }),
    ]);
    const { user } = openList();
    await user.click(tick(/^Include Ann Alpha, check 555, \$85\.00/));

    expect(screen.getByText('Only part of check 555 from Ann Alpha is ticked')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tick the whole check' }));
    expect(tick(/^Include Ann Alpha, check 555, \$15\.00/)).toBeChecked();
    expect(screen.queryByText(/Only part of check 555/)).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/^Prepared by/), 'Reggie Strar');
    await user.click(createButton());
    await screen.findByRole('article', { name: /^Deposit report:/ });
    expect(batches()[0].paymentIds).toEqual([fee.id, gift.id]);
    // One piece of paper, two ledger lines: the report says so instead of counting two checks.
    expect(reportRows()[2]).toMatch(/Check 555Same check as line 1/);
    expect(report()).toHaveTextContent('Subtotal checks (1 check on 2 lines)$100.00');
  });

  it('explains an empty list and where checks and cash come from', () => {
    initialize('own');
    openList();
    expect(screen.getByText('No checks or cash are waiting to be deposited')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to the Payments Ledger' })).toHaveAttribute('href', '/transactions');
    expect(screen.queryByRole('button', { name: 'Create batch' })).not.toBeInTheDocument();
    expect(screen.getByText(/No batch has been made yet/)).toBeInTheDocument();
  });
});

describe('an open batch', () => {
  it('is listed with its item counts and total, and opens from the list', async () => {
    const { batch } = seedBatch();
    const { user } = openList();
    const row = within(batchList()).getByRole('row', { name: /Fall checks/ });
    expect(row).toHaveTextContent('Reggie Strar');
    expect(row).toHaveTextContent('3 lines');
    expect(row).toHaveTextContent('2 checks, 1 cash amount');
    expect(row).toHaveTextContent(formatCents(batchSummary(getDb(), batch).totalCents));
    expect(row).toHaveTextContent('$190.30');
    expect(row).toHaveTextContent('Open');
    // Everything is in the batch, so nothing is waiting.
    expect(screen.getByText('No checks or cash are waiting to be deposited')).toBeInTheDocument();

    await user.click(within(row).getByRole('button', { name: /^Open Fall checks, prepared / }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Fall checks' })).toHaveFocus();
    expect(report()).toHaveTextContent('Total to deposit (3 lines)$190.30');

    await user.click(screen.getByRole('button', { name: 'Back to all deposits' }));
    expect(screen.queryByRole('article', { name: /^Deposit report:/ })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Deposit batches' })).toHaveFocus();
  });

  it('takes one payment out of the batch, behind a confirmation, and puts it back on the waiting list', async () => {
    const { batch, annCheck, bobCheck, cash } = seedBatch();
    const { user } = openBatch(batch.id);
    const remove = () => screen.getByRole('button', { name: 'Remove line 2, Bob Bravo, $85.10, from this batch' });

    await user.click(remove());
    const dialog = screen.getByRole('dialog', { name: 'Take this payment out of the batch?' });
    expect(dialog).toHaveTextContent('Bob Bravo, check 77, $85.10, goes back to the list of checks and cash waiting to be deposited.');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(batches()[0].paymentIds).toEqual([annCheck.id, bobCheck.id, cash.id]);

    await user.click(remove());
    await user.click(screen.getByRole('button', { name: 'Remove from batch' }));

    expect(batches()[0].paymentIds).toEqual([annCheck.id, cash.id]);
    expect(payment(bobCheck.id)).toMatchObject({ amountCents: 8510, batchId: undefined });
    expect(payment(bobCheck.id).voided).toBeFalsy();
    expect(await screen.findByText(/The payment from Bob Bravo \(\$85\.10\) was taken out of this batch/)).toBeInTheDocument();
    expect(report()).not.toHaveTextContent('Bob Bravo');
    expect(report()).toHaveTextContent('Total to deposit (2 lines)$105.20');

    await user.click(screen.getByRole('button', { name: 'Back to all deposits' }));
    expect(waitingRows().map(r => r.textContent)).toEqual([expect.stringMatching(/Bob Bravo.*Check 77.*\$85\.10/)]);
  });

  it('deleting the batch returns its payments to the waiting list: none is deleted, none is counted twice', async () => {
    const { batch } = seedBatch();
    const ledger = () => getDb().payments.map(p => [p.id, p.amountCents, !!p.voided]);
    const before = ledger();
    const totalBefore = ledgerTotals(getDb()).totalCents;
    const { user } = openBatch(batch.id);

    await user.click(screen.getByRole('button', { name: 'Delete batch' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete “Fall checks”?' });
    expect(dialog).toHaveTextContent('Its 3 payments go back to the list of checks and cash waiting to be deposited.');
    expect(dialog).toHaveTextContent('Nothing is removed from the ledger');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(batches()).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Delete batch' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete batch' }));

    expect(batches()).toHaveLength(0);
    expect(ledger()).toEqual(before);
    expect(getDb().payments.some(p => p.batchId)).toBe(false);
    expect(ledgerTotals(getDb()).totalCents).toBe(totalBefore);
    expect(await screen.findByText(/Batch “Fall checks” was deleted\. 3 payments are back on the waiting list/)).toBeInTheDocument();

    // Back on the list: each payment is waiting exactly once.
    expect(screen.queryByText('That deposit batch is no longer here')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Deposit batches' })).toHaveFocus();
    expect(waitingRows()).toHaveLength(3);
    for (const name of ['Ann Alpha', 'Bob Bravo', 'Dee Donor']) expect(within(waitingTable()).getAllByText(name)).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Select all' }));
    expect(screen.getByText('3 of 3 selected').parentElement).toHaveTextContent('total $190.30');

    // Making the batch again holds the same money once.
    await user.click(createButton());
    await screen.findByRole('article', { name: /^Deposit report:/ });
    expect(batches()).toHaveLength(1);
    expect(batchSummary(getDb(), batches()[0]).totalCents).toBe(19030);
    expect(new Set(batchedIds()).size).toBe(3);
  });

  it('prints the deposit report on its own: organisation, date, every item and the total', async () => {
    const { batch } = seedBatch();
    const print = vi.fn();
    vi.stubGlobal('print', print);
    const { user } = openBatch(batch.id);

    await user.click(screen.getByRole('button', { name: 'Print deposit report' }));
    expect(print).toHaveBeenCalledTimes(1);

    expect(report()).toHaveClass('schola-print-doc', 'text-black');
    expect(report()).toHaveTextContent('Elmwood Learning Circle');
    expect(report()).toHaveTextContent(`Printed${formatDate(localISODate())}`);
    expect(report()).toHaveTextContent(/Date prepared.*\d{4}/);
    expect(reportRows().slice(1, 4)).toEqual([
      expect.stringMatching(/^1Ann Alpha.*Check 1042.*\$85\.00/),
      expect.stringMatching(/^2Bob Bravo.*Check 77.*\$85\.10/),
      expect.stringMatching(/^3Dee Donor.*Cash.*\$20\.20/),
    ]);
    expect(report()).toHaveTextContent('Subtotal checks (2 checks)$170.10');
    expect(report()).toHaveTextContent('Subtotal cash (1 amount)$20.20');
    expect(report()).toHaveTextContent('Total to deposit (3 lines)$190.30');
    expect(report()).toHaveTextContent('Counted by');

    // Controls stay off the paper.
    expect(screen.getByRole('button', { name: 'Back to all deposits' }).closest('.print\\:hidden')).not.toBeNull();
    expect(screen.getByRole('button', { name: /^Remove line 1,/ }).closest('td')).toHaveClass('print:hidden');
    expect(screen.getByRole('form', { name: /Treasurer: record the bank deposit/ })).toHaveClass('print:hidden');
    expect(screen.getByRole('heading', { level: 1 }).closest('.print\\:hidden')).not.toBeNull();
  });

  it('leaves the organisation line off the report when no name has been set', () => {
    const { batch } = seedBatch();
    mutate(db => { db.settings.orgName = ''; });
    openBatch(batch.id);
    expect(report().querySelector('header')!.firstElementChild!.firstElementChild!.tagName).toBe('H2');
  });

  it('exports the batch as CSV with the same lines and total', async () => {
    const { batch } = seedBatch();
    const { user } = openBatch(batch.id);
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));

    expect(downloadCSV).toHaveBeenCalledTimes(1);
    const [file, rows] = vi.mocked(downloadCSV).mock.calls[0];
    expect(file).toBe('Fall-checks.csv');
    expect(rows).toEqual(batchCsv(getDb(), batch));
    expect(rows.slice(1, 4).map(r => [r[2], r[4], r[7]])).toEqual([['Ann Alpha', '1042', '85.00'], ['Bob Bravo', '77', '85.10'], ['Dee Donor', undefined, '20.20']]);
    expect(rows[rows.length - 1].slice(-2)).toEqual(['TOTAL', '190.30']);
    expect(await screen.findByText(/Deposit report exported to Fall-checks\.csv/)).toBeInTheDocument();
  });

  it('points out a line whose ledger entry is gone, and lets staff remove it so the batch can be reconciled', async () => {
    const { batch, cash } = seedBatch();
    mutate(db => { db.payments = db.payments.filter(p => p.id !== cash.id); }); // damaged data
    const { user } = openBatch(batch.id);

    expect(screen.getByText('1 line in this batch refers to an entry that is no longer on the ledger')).toBeInTheDocument();
    expect(report()).toHaveTextContent('Total to deposit (2 lines)$170.10');
    await user.click(screen.getByRole('button', { name: 'Remove 1 missing line from this batch' }));

    expect(batches()[0].paymentIds).not.toContain(cash.id);
    expect(batches()[0].paymentIds).toHaveLength(2);
    expect(screen.queryByText(/no longer on the ledger$/)).not.toBeInTheDocument();
  });

  it('says so when the address names a batch that no longer exists', async () => {
    seed();
    const { user } = openBatch('batch-that-was-deleted');
    expect(screen.getByText('That deposit batch is no longer here')).toBeInTheDocument();
    expect(waitingRows()).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Show all deposits' }));
    expect(screen.queryByText('That deposit batch is no longer here')).not.toBeInTheDocument();
  });
});

describe('treasurer reconciliation', () => {
  it('records a deposit that matches the batch total, and locks the batch', async () => {
    const { batch } = seedBatch();
    const { user } = openBatch(batch.id);
    expect(screen.getByText('Enter the deposit amount to compare it with the batch total.')).toBeInTheDocument();
    // The amount is never filled in from the batch total: typing it from the receipt is the check.
    expect(amountField()).toHaveValue('');

    setDepositDate('2025-09-05');
    await user.type(amountField(), '$190.30');
    expect(screen.getByText('Matches the batch total of $190.30.')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Reconciled by/), 'Tess Urer');
    await user.click(reconcileButton());

    expect(batches()[0]).toMatchObject({
      status: 'reconciled', depositDate: '2025-09-05', depositAmountCents: 19030, reconciledBy: 'Tess Urer',
    });
    expect(batches()[0].reconcileNotes).toBeUndefined();
    expect(batchSummary(getDb(), batches()[0]).varianceCents).toBe(0);
    expect(await screen.findByText('Deposit recorded. “Fall checks” is reconciled: matches the batch total.')).toBeInTheDocument();

    expect(screen.getByText('Reconciled: the bank deposit matches the batch total')).toBeInTheDocument();
    const bank = within(report()).getByRole('region', { name: 'Bank deposit' });
    expect(bank).toHaveTextContent('Deposit dateSep 5, 2025');
    expect(bank).toHaveTextContent('Amount on the deposit slip$190.30');
    expect(bank).toHaveTextContent('Compared with the batch totalMatches the batch total');
    expect(bank).toHaveTextContent(/Reconciled byTess Urer on /);
    // Locked: nothing can be removed or deleted, and there is no second deposit to record.
    expect(screen.queryByRole('button', { name: /^Remove line/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete batch' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record deposit and reconcile' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back to all deposits' }));
    const row = within(batchList()).getByRole('row', { name: /Fall checks/ });
    expect(row).toHaveTextContent('Reconciled');
    expect(row).toHaveTextContent('Deposited Sep 5, 2025, $190.30: matches the batch total');
  });

  it('puts a difference into words, demands an explanation, and keeps both visible afterwards', async () => {
    const { batch } = seedBatch();
    const { user } = openBatch(batch.id);
    setDepositDate('2025-09-05');
    await user.type(screen.getByLabelText(/^Reconciled by/), 'Tess Urer');

    await user.type(amountField(), '200');
    expect(screen.getByText('Over by $9.70: the deposit is more than the batch total of $190.30.')).toBeInTheDocument();
    await user.clear(amountField());
    await user.type(amountField(), '185.30');
    expect(screen.getByText('Short by $5.00: the deposit is less than the batch total of $190.30.')).toBeInTheDocument();

    // A shortfall is never accepted silently.
    await user.click(reconcileButton());
    expect(batches()[0].status).toBe('open');
    expect(batches()[0].depositAmountCents).toBeUndefined();
    expect(notesField()).toBeInvalid();
    expect(notesField()).toHaveAccessibleDescription(/The deposit does not equal the batch total\. Add a note explaining the difference before reconciling\./);
    expect(notesField()).toHaveFocus();
    expect(amountField()).toHaveValue('185.30');
    expect(screen.queryByText(/^Deposit recorded/)).not.toBeInTheDocument();

    await user.type(notesField(), 'One $5 bill short; recounted.');
    await user.click(reconcileButton());

    expect(batches()[0]).toMatchObject({
      status: 'reconciled', depositAmountCents: 18530, reconciledBy: 'Tess Urer', reconcileNotes: 'One $5 bill short; recounted.',
    });
    expect(batchSummary(getDb(), batches()[0]).varianceCents).toBe(-500);
    expect(await screen.findByText('Deposit recorded. “Fall checks” is reconciled: short by $5.00.')).toBeInTheDocument();

    // Everything the store recorded about the discrepancy is on the screen and on the report.
    const notice = screen.getByText('Reconciled with a difference: the bank deposit is short by $5.00').parentElement!;
    expect(notice).toHaveTextContent('$185.30 was deposited on Sep 5, 2025; the batch total is $190.30.');
    expect(notice).toHaveTextContent("Treasurer's note: One $5 bill short; recounted.");
    const bank = within(report()).getByRole('region', { name: 'Bank deposit' });
    expect(bank).toHaveTextContent('Amount on the deposit slip$185.30');
    expect(bank).toHaveTextContent('Compared with the batch totalShort by $5.00');
    expect(bank).toHaveTextContent("Treasurer's noteOne $5 bill short; recounted.");
    expect(report()).toHaveTextContent('Total to deposit (3 lines)$190.30');

    await user.click(screen.getByRole('button', { name: 'Back to all deposits' }));
    expect(within(batchList()).getByRole('row', { name: /Fall checks/ })).toHaveTextContent('Deposited Sep 5, 2025, $185.30: short by $5.00');
  });

  it('refuses an amount that is not money, a missing name and a missing date, and stores nothing', async () => {
    const { batch } = seedBatch();
    const { user } = openBatch(batch.id);
    setDepositDate('');
    await user.type(amountField(), 'about 190');
    expect(screen.getByText('The deposit amount is not an amount of money yet.')).toBeInTheDocument();
    await user.click(reconcileButton());

    expect(batches()[0].status).toBe('open');
    expect(screen.getByLabelText(/^Deposit date/)).toBeInvalid();
    expect(screen.getByLabelText(/^Deposit date/)).toHaveFocus();
    expect(amountField()).toBeInvalid();
    expect(amountField()).toHaveAccessibleDescription(/This is not an amount of money/);
    expect(amountField()).toHaveValue('about 190');
    expect(screen.getByLabelText(/^Reconciled by/)).toHaveAccessibleDescription(/Enter the name of the person reconciling the deposit\./);

    await user.clear(amountField());
    await user.click(reconcileButton());
    expect(amountField()).toHaveAccessibleDescription(/Enter the amount of the bank deposit\./);
    expect(batches()[0].status).toBe('open');
  });

  it('does not report the deposit as recorded when the device refuses the save', async () => {
    const storage = new FlakyStorage();
    setStorageForTests(storage);
    const { batch } = seedBatch();
    const { user } = openBatch(batch.id);
    setDepositDate('2025-09-05');
    await user.type(amountField(), '190.30');
    await user.type(screen.getByLabelText(/^Reconciled by/), 'Tess Urer');

    storage.quotaChars = 10;
    await user.click(reconcileButton());

    const notice = (await screen.findByText('The deposit was not recorded')).closest<HTMLElement>('[role="alert"]')!;
    expect(notice).toHaveTextContent(/Nothing was saved/);
    expect(notice).toHaveTextContent('What you entered is still here.');
    expect(batches()[0].status).toBe('open');
    expect(batches()[0].depositAmountCents).toBeUndefined();
    expect(screen.queryByText(/^Deposit recorded/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Reconciled(:| with)/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reopen to correct' })).not.toBeInTheDocument();
    expect(report()).toHaveTextContent(/Status\s*Open/);
    expect(amountField()).toHaveValue('190.30');
    expect(screen.getByLabelText(/^Reconciled by/)).toHaveValue('Tess Urer');
  });

  it('reopens a reconciled batch only after confirmation, and shows what was recorded before', async () => {
    const { batch, bobCheck } = seedBatch();
    mutate(db => reconcileBatch(db, batch.id, {
      depositDate: '2025-09-05', depositAmountCents: 18530, reconciledBy: 'Tess Urer', notes: 'One $5 bill short; recounted.',
    }));
    const { user } = openBatch(batch.id);

    await user.click(screen.getByRole('button', { name: 'Reopen to correct' }));
    const dialog = screen.getByRole('dialog', { name: 'Reopen “Fall checks”?' });
    expect(dialog).toHaveTextContent('The batch will no longer count as reconciled');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(batches()[0].status).toBe('reconciled');

    await user.click(screen.getByRole('button', { name: 'Reopen to correct' }));
    await user.click(screen.getByRole('button', { name: 'Reopen batch' }));

    expect(batches()[0].status).toBe('open');
    expect(batches()[0].reconciledBy).toBeUndefined();
    expect(await screen.findByText('“Fall checks” is open again. Correct it, then record the bank deposit again.')).toBeInTheDocument();
    // The store keeps the earlier deposit figures; the screen says so, and says they no longer count.
    const earlier = screen.getByText('This batch was reconciled before and then reopened').parentElement!;
    expect(earlier).toHaveTextContent('The deposit recorded then was $185.30 on Sep 5, 2025 (short by $5.00 as the batch stands now).');
    expect(earlier).toHaveTextContent('Nothing counts as reconciled until the deposit is recorded again.');
    expect(within(report()).queryByRole('region', { name: 'Bank deposit' })).not.toBeInTheDocument();
    expect(report()).toHaveTextContent(/Status\s*Open/);
    expect(amountField()).toHaveValue('185.30');
    expect(notesField()).toHaveValue('One $5 bill short; recounted.');
    expect(screen.getByLabelText(/^Reconciled by/)).toHaveValue('');

    // Open again: the batch can be corrected, then reconciled afresh.
    await user.click(screen.getByRole('button', { name: 'Remove line 2, Bob Bravo, $85.10, from this batch' }));
    await user.click(screen.getByRole('button', { name: 'Remove from batch' }));
    expect(payment(bobCheck.id).batchId).toBeUndefined();
    expect(screen.getByText('Over by $80.10: the deposit is more than the batch total of $105.20.')).toBeInTheDocument();
    await user.clear(amountField());
    await user.type(amountField(), '105.20');
    await user.clear(notesField());
    await user.type(screen.getByLabelText(/^Reconciled by/), 'Tess Urer');
    await user.click(reconcileButton());
    expect(batches()[0]).toMatchObject({ status: 'reconciled', depositAmountCents: 10520 });
    expect(batches()[0].reconcileNotes).toBeUndefined();
    expect(await screen.findByText('Reconciled: the bank deposit matches the batch total')).toBeInTheDocument();
  });
});

describe('on the built-in demonstration data', () => {
  it('batches everything that is waiting, to the cent', async () => {
    const { user } = renderScreen(<CheckBatches />, { route: '/batches', dataset: 'demo' });
    const waiting = batchablePayments(getDb());
    expect(waiting.length).toBeGreaterThan(3);
    expect(waitingRows()).toHaveLength(waiting.length);
    const expected = sumCents(waiting.map(p => p.amountCents));

    await user.click(screen.getByRole('button', { name: 'Select all' }));
    await user.type(screen.getByLabelText(/^Prepared by/), 'Reggie Strar');
    await user.click(createButton());

    await screen.findByRole('article', { name: /^Deposit report:/ });
    expect(batches()).toHaveLength(1);
    expect(batchSummary(getDb(), batches()[0]).totalCents).toBe(expected);
    expect(report()).toHaveTextContent(`Total to deposit (${waiting.length} lines)${formatCents(expected)}`);
    expect(batchablePayments(getDb())).toHaveLength(0);
  });
});
