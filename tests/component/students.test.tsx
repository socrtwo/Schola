import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import StudentDirectory from '../../src/components/StudentDirectory';
import { formatCents } from '../../src/domain/money';
import { downloadCSV } from '../../src/io/csv';
import { studentsCsv } from '../../src/io/exports';
import { studentBalances } from '../../src/reports/finance';
import { addCourse } from '../../src/store/courses';
import { getDb, initialize, mutate } from '../../src/store/db';
import { enroll, enrolledCount, enrollmentsOf } from '../../src/store/enrollments';
import { setStorageForTests } from '../../src/store/kv';
import { addPayment } from '../../src/store/payments';
import { addStudent, possibleDuplicates } from '../../src/store/students';
import { renderScreen } from '../helpers/render';
import { FlakyStorage } from '../helpers/storage';

// The browser's file download is the edge of the application; everything up to it is real.
vi.mock('../../src/io/csv', async importOriginal => ({
  ...(await importOriginal<typeof import('../../src/io/csv')>()),
  downloadCSV: vi.fn(() => true),
}));

/**
 * A small made-up school. Ann is in the birdwatching class and has paid part of the fee; Bob fills the
 * one-seat class; Cy has no history at all.
 */
function seed() {
  initialize('own');
  return mutate(db => {
    const birds = addCourse(db, { code: 'BW-1', title: 'Birdwatching Basics', day: 'Tuesday', time: '10:00 AM', capacity: 10, feeCents: 8500 });
    const knots = addCourse(db, { code: 'KN-2', title: 'Knot Tying', capacity: 5, feeCents: 4000 });
    const tiny = addCourse(db, { code: 'TY-3', title: 'Tiny Workshop', capacity: 1, feeCents: 2000 });
    const ann = addStudent(db, { firstName: 'Ann', lastName: 'Alpha', email: 'ann@example.org', phone: '555-555-0101', city: 'Testville' });
    const bob = addStudent(db, { firstName: 'Bob', lastName: 'Bravo', email: 'bob@example.org', phone: '555-555-0102', city: 'Otherton' });
    const cy = addStudent(db, { firstName: 'Cy', lastName: 'Charlie', email: 'cy@example.org', phone: '555-555-0103', city: 'Middleburg' });
    enroll(db, ann.id, birds.id);
    enroll(db, bob.id, tiny.id);
    const annPayment = addPayment(db, {
      date: '2025-09-02', amountCents: 5000, category: 'Course Fee', method: 'Check', checkNumber: '1001',
      studentId: ann.id, description: 'Part payment',
    });
    return { birds, knots, tiny, ann, bob, cy, annPayment };
  });
}

/** Two directory records with one name: each has its own class and its own payment. */
function seedTwoPats() {
  const base = seed();
  return mutate(db => {
    const one = addStudent(db, { firstName: 'Pat', lastName: 'Sample', email: 'pat.one@example.org', phone: '555-555-0111' });
    const two = addStudent(db, { firstName: 'Pat', lastName: 'Sample', email: 'pat.two@example.org', city: 'Farfield' });
    enroll(db, one.id, base.birds.id);
    enroll(db, two.id, base.knots.id);
    const payOne = addPayment(db, { date: '2025-09-03', amountCents: 8500, category: 'Course Fee', method: 'Cash', studentId: one.id });
    const payTwo = addPayment(db, { date: '2025-09-04', amountCents: 4000, category: 'Course Fee', method: 'Check', checkNumber: '2002', studentId: two.id });
    return { ...base, one, two, payOne, payTwo };
  });
}

const open = () => renderScreen(<StudentDirectory />, { route: '/students', dataset: 'own' });
const people = () => getDb().students;
const named = (first: string, last: string) => people().filter(s => s.firstName === first && s.lastName === last);
/** The names in the list, top to bottom. */
const listedNames = () => within(screen.getByRole('table', { name: /^People in the directory/ }))
  .getAllByRole('rowheader').map(th => within(th).getByRole('button').textContent);
const rowFor = (label: RegExp) => screen.getByRole('button', { name: label }).closest('tr')!;
const dialog = (name: string | RegExp) => screen.getByRole('dialog', { name });

async function openRecord(user: UserEvent, label: RegExp) {
  await user.click(screen.getByRole('button', { name: label }));
  return screen.getByRole('dialog');
}

async function fillName(user: UserEvent, form: HTMLElement, first: string, last: string) {
  await user.type(within(form).getByLabelText('First name'), first);
  await user.type(within(form).getByLabelText('Last name'), last);
}

function csvFile(name: string, lines: string[]): File {
  return new File([lines.join('\r\n') + '\r\n'], name, { type: 'text/csv' });
}

beforeEach(() => {
  vi.mocked(downloadCSV).mockClear();
  vi.mocked(downloadCSV).mockReturnValue(true);
});

describe('the directory', () => {
  it('is titled "Students" and lists everyone with contact details, classes and balance', () => {
    const { ann } = seed();
    open();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Students$/);
    expect(screen.getByText('3 people in the directory')).toBeInTheDocument();
    expect(listedNames()).toEqual(['Ann Alpha', 'Bob Bravo', 'Cy Charlie']);

    const row = rowFor(/^Ann Alpha, ann@example\.org/);
    expect(row).toHaveTextContent('ann@example.org');
    expect(row).toHaveTextContent('(555) 555-0101');
    expect(row).toHaveTextContent('Testville');
    expect(row).toHaveTextContent('1: BW-1');
    const balance = studentBalances(getDb()).find(r => r.student.id === ann.id)!;
    expect(balance.balanceCents).toBe(3500);
    expect(row).toHaveTextContent(`Owes ${formatCents(balance.balanceCents)}`);
    expect(rowFor(/^Cy Charlie/)).toHaveTextContent('No fees');
  });

  it('lists two people who share a name as two rows, each with details that tell them apart', () => {
    const { one, two } = seedTwoPats();
    open();
    const rows = screen.getAllByRole('button', { name: /^Pat Sample, / }).map(b => b.closest('tr')!);
    expect(rows).toHaveLength(2);
    const first = rowFor(/^Pat Sample, pat\.one@example\.org/);
    const second = rowFor(/^Pat Sample, pat\.two@example\.org/);
    expect(first).not.toBe(second);
    expect(within(first).getByRole('rowheader')).toHaveTextContent('pat.one@example.org · (555) 555-0111');
    expect(within(second).getByRole('rowheader')).toHaveTextContent('pat.two@example.org · Farfield');
    expect(within(first).getByRole('rowheader')).toHaveTextContent('Shares a name');
    // Each row carries its own person's money, not a figure pooled by name.
    expect(first).toHaveTextContent('Paid up');
    expect(first).toHaveTextContent('1: BW-1');
    expect(second).toHaveTextContent('1: KN-2');
    expect(new Set([one.id, two.id]).size).toBe(2);
    expect(screen.getByText('One name appears more than once')).toBeInTheDocument();
  });

  it('searches by name, email, phone or city and announces how many match', async () => {
    seed();
    const { user } = open();
    const search = screen.getByLabelText('Search people');

    await user.type(search, 'otherton');
    const count = screen.getByText('Showing 1 of 3 people');
    expect(count).toHaveAttribute('aria-live', 'polite');
    expect(listedNames()).toEqual(['Bob Bravo']);

    await user.clear(search);
    await user.type(search, '555-0103');
    expect(listedNames()).toEqual(['Cy Charlie']);

    await user.clear(search);
    await user.type(search, 'nobody-by-this-name');
    expect(screen.getByText('Showing 0 of 3 people')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByText('No one matches')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: /^People in the directory/ })).not.toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: 'Clear search and filters' })[0]);
    expect(screen.getByText('3 people in the directory')).toBeInTheDocument();
    expect(listedNames()).toHaveLength(3);
  });

  it('filters by class and by who owes money', async () => {
    const { birds } = seed();
    const { user } = open();
    await user.selectOptions(screen.getByLabelText('Enrolled in'), birds.id);
    expect(listedNames()).toEqual(['Ann Alpha']);
    await user.selectOptions(screen.getByLabelText('Enrolled in'), '');
    await user.click(screen.getByRole('checkbox', { name: 'Owes a balance' }));
    // Ann owes $35.00 and Bob owes $20.00; Cy owes nothing.
    expect(listedNames()).toEqual(['Ann Alpha', 'Bob Bravo']);
  });

  it('sorts the list the way that is chosen', async () => {
    seed();
    mutate(db => { addStudent(db, { firstName: 'Zed', lastName: 'Aardvark', city: 'Appleton' }); });
    const { user } = open();
    expect(listedNames()).toEqual(['Zed Aardvark', 'Ann Alpha', 'Bob Bravo', 'Cy Charlie']);
    expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'ascending');

    await user.selectOptions(screen.getByLabelText('Sort by'), 'First name (A to Z)');
    expect(listedNames()).toEqual(['Ann Alpha', 'Bob Bravo', 'Cy Charlie', 'Zed Aardvark']);

    await user.selectOptions(screen.getByLabelText('Sort by'), 'City (A to Z)');
    expect(listedNames()).toEqual(['Zed Aardvark', 'Cy Charlie', 'Bob Bravo', 'Ann Alpha']);
    expect(screen.getByRole('columnheader', { name: 'City' })).toHaveAttribute('aria-sort', 'ascending');
    expect(screen.getByRole('columnheader', { name: 'Name' })).not.toHaveAttribute('aria-sort');

    await user.selectOptions(screen.getByLabelText('Sort by'), 'Largest balance owed first');
    expect(listedNames().slice(0, 2)).toEqual(['Ann Alpha', 'Bob Bravo']);
    expect(screen.getByRole('columnheader', { name: 'Balance' })).toHaveAttribute('aria-sort', 'descending');
  });

  it('explains an empty directory and offers the two ways to fill it', () => {
    initialize('own');
    open();
    expect(screen.getByText('No one is in the directory yet')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Add a person' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Import people (CSV)' }).length).toBeGreaterThan(0);
  });
});

describe('adding and editing people', () => {
  it('adds a person and opens their record', async () => {
    seed();
    const { user } = open();
    await user.click(screen.getByRole('button', { name: 'Add a person' }));
    const form = dialog('Add a person');
    await fillName(user, form, 'Dee', 'Delta');
    await user.type(within(form).getByLabelText(/^Email/), 'dee@example.org');
    await user.type(within(form).getByLabelText(/^Phone/), '555-555-0104');
    await user.type(within(form).getByLabelText(/^City/), 'Newtown');
    await user.click(within(form).getByRole('button', { name: 'Add person' }));

    expect(await screen.findByText('Added Dee Delta to the directory.')).toBeInTheDocument();
    expect(named('Dee', 'Delta')).toHaveLength(1);
    expect(named('Dee', 'Delta')[0]).toMatchObject({ email: 'dee@example.org', phone: '555-555-0104', city: 'Newtown', source: 'manual' });
    expect(people()).toHaveLength(4);
    // The new record is opened, so the next step (enrolling, taking a payment) is right there.
    expect(dialog('Dee Delta')).toHaveTextContent('dee@example.org');
  });

  it('shows each problem next to its field, moves to the first one, and keeps what was typed', async () => {
    seed();
    const { user } = open();
    await user.click(screen.getByRole('button', { name: 'Add a person' }));
    const form = dialog('Add a person');
    await user.type(within(form).getByLabelText(/^Email/), 'not-an-email');
    await user.type(within(form).getByLabelText(/^City/), 'Newtown');
    await user.click(within(form).getByRole('button', { name: 'Add person' }));

    const first = within(form).getByLabelText('First name');
    expect(first).toHaveAccessibleDescription(/Enter at least a first or last name/);
    expect(first).toHaveFocus();
    expect(within(form).getByLabelText(/^Email/)).toHaveAccessibleDescription(/does not look right/);
    expect(within(form).getByLabelText(/^Email/)).toHaveValue('not-an-email');
    expect(within(form).getByLabelText(/^City/)).toHaveValue('Newtown');
    expect(people()).toHaveLength(3);
    expect(screen.queryByText(/to the directory\.$/)).not.toBeInTheDocument();
  });

  it('warns when the name is already in the directory and lets staff open the existing record instead', async () => {
    const { ann } = seed();
    const before = JSON.stringify(people());
    const { user } = open();
    await user.click(screen.getByRole('button', { name: 'Add a person' }));
    const form = dialog('Add a person');
    await fillName(user, form, 'ann', 'ALPHA');

    // The warning appears as soon as the name matches, before anything is saved.
    expect(within(form).getByText('1 person in the directory already has this name')).toBeInTheDocument();
    expect(form).toHaveTextContent('ann@example.org · (555) 555-0101 · Testville');
    expect(form).toHaveTextContent('Is this the same person?');

    await user.click(within(form).getByRole('button', { name: 'Add person' }));
    const question = dialog('Someone with this name is already in the directory');
    expect(question).toHaveTextContent('Is this the same person?');
    expect(question).toHaveTextContent('ann@example.org · (555) 555-0101 · Testville');
    expect(question).toHaveTextContent('1 class, 1 payment');
    // Asking is not saving.
    expect(JSON.stringify(people())).toBe(before);

    await user.click(within(question).getByRole('button', { name: /^Same person: open this record/ }));
    expect(dialog('Ann Alpha')).toHaveTextContent('ann@example.org');
    expect(screen.queryByRole('dialog', { name: 'Add a person' })).not.toBeInTheDocument();
    expect(JSON.stringify(people())).toBe(before);
    expect(named('Ann', 'Alpha').map(s => s.id)).toEqual([ann.id]);
  });

  it('adds a second person with the same name only when staff say so, and never merges the two', async () => {
    const { ann, annPayment } = seed();
    const annBefore = JSON.stringify(ann);
    const { user } = open();
    await user.click(screen.getByRole('button', { name: 'Add a person' }));
    const form = dialog('Add a person');
    await fillName(user, form, 'Ann', 'Alpha');
    await user.type(within(form).getByLabelText(/^Email/), 'ann.other@example.org');
    await user.click(within(form).getByRole('button', { name: 'Add person' }));

    // First answer: go back. Nothing is added and the form still holds what was typed.
    await user.click(within(dialog('Someone with this name is already in the directory')).getByRole('button', { name: 'Go back' }));
    expect(named('Ann', 'Alpha')).toHaveLength(1);
    expect(within(dialog('Add a person')).getByLabelText(/^Email/)).toHaveValue('ann.other@example.org');

    await user.click(within(dialog('Add a person')).getByRole('button', { name: 'Add person' }));
    await user.click(within(dialog('Someone with this name is already in the directory')).getByRole('button', { name: 'Add as a separate person' }));

    expect(await screen.findByText('Added Ann Alpha to the directory.')).toBeInTheDocument();
    const anns = named('Ann', 'Alpha');
    expect(anns).toHaveLength(2);
    const added = anns.find(s => s.id !== ann.id)!;
    expect(added.email).toBe('ann.other@example.org');
    // The first Ann is exactly as she was, and her class and payment are still hers alone.
    expect(JSON.stringify(anns.find(s => s.id === ann.id))).toBe(annBefore);
    expect(enrollmentsOf(getDb(), ann.id)).toHaveLength(1);
    expect(enrollmentsOf(getDb(), added.id)).toHaveLength(0);
    expect(getDb().payments.find(p => p.id === annPayment.id)!.studentId).toBe(ann.id);
    expect(possibleDuplicates(getDb())).toHaveLength(1);

    await user.click(within(dialog('Ann Alpha')).getAllByRole('button', { name: 'Close' })[0]);
    expect(screen.getAllByRole('button', { name: /^Ann Alpha, / })).toHaveLength(2);
    expect(rowFor(/^Ann Alpha, ann\.other@example\.org/)).toHaveTextContent('No fees');
    expect(rowFor(/^Ann Alpha, ann@example\.org/)).toHaveTextContent('Owes $35.00');
  });

  it('corrects a person’s details', async () => {
    const { bob } = seed();
    const { user } = open();
    const record = await openRecord(user, /^Bob Bravo/);
    await user.click(within(record).getByRole('button', { name: 'Edit details' }));
    const form = dialog('Edit Bob Bravo');
    const city = within(form).getByLabelText(/^City/);
    expect(city).toHaveValue('Otherton');
    await user.clear(city);
    await user.type(city, 'Newtown');
    await user.type(within(form).getByLabelText(/^Notes/), 'Prefers phone calls');
    await user.click(within(form).getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Saved the changes to Bob Bravo.')).toBeInTheDocument();
    const stored = people().find(s => s.id === bob.id)!;
    expect(stored).toMatchObject({ firstName: 'Bob', lastName: 'Bravo', city: 'Newtown', notes: 'Prefers phone calls', email: 'bob@example.org' });
    expect(people()).toHaveLength(3);
    expect(dialog('Bob Bravo')).toHaveTextContent('Newtown');
  });

  it('does not say "added", and keeps the form as typed, when the device refuses the save', async () => {
    const storage = new FlakyStorage();
    setStorageForTests(storage);
    seed();
    const { user } = open();
    await user.click(screen.getByRole('button', { name: 'Add a person' }));
    const form = dialog('Add a person');
    await fillName(user, form, 'Dee', 'Delta');
    await user.type(within(form).getByLabelText(/^Email/), 'dee@example.org');

    storage.quotaChars = 10; // the device is now full
    await user.click(within(form).getByRole('button', { name: 'Add person' }));

    expect(await screen.findByText(/Nothing was saved/)).toBeInTheDocument();
    expect(screen.queryByText(/Added Dee Delta/)).not.toBeInTheDocument();
    expect(people()).toHaveLength(3);
    const still = dialog('Add a person');
    expect(within(still).getByLabelText('First name')).toHaveValue('Dee');
    expect(within(still).getByLabelText('Last name')).toHaveValue('Delta');
    expect(within(still).getByLabelText(/^Email/)).toHaveValue('dee@example.org');

    storage.quotaChars = Infinity; // space was freed
    await user.click(within(still).getByRole('button', { name: 'Add person' }));
    expect(await screen.findByText('Added Dee Delta to the directory.')).toBeInTheDocument();
    expect(named('Dee', 'Delta')).toHaveLength(1);
  });
});

describe('deleting a person', () => {
  it('refuses, with the reason and the counts, when the person has classes or payments', async () => {
    const { ann } = seed();
    const { user } = open();
    const record = await openRecord(user, /^Ann Alpha/);
    await user.click(within(record).getByRole('button', { name: 'Delete this person' }));

    expect(within(record).getByText('Ann Alpha cannot be deleted')).toBeInTheDocument();
    expect(record).toHaveTextContent(/has enrollments, payments, registrations or attendance on record, so they cannot be deleted/);
    expect(record).toHaveTextContent('On record: 1 current enrollment, 1 payment, 0 registrations and 0 attendance marks.');
    // No "are you sure?" for something that cannot happen.
    expect(screen.queryByRole('dialog', { name: /^Delete Ann Alpha/ })).not.toBeInTheDocument();
    expect(people().some(s => s.id === ann.id)).toBe(true);
    expect(getDb().payments).toHaveLength(1);
  });

  it('deletes a person with no history only after a confirmation', async () => {
    const { cy } = seed();
    const { user } = open();
    const record = await openRecord(user, /^Cy Charlie/);
    await user.click(within(record).getByRole('button', { name: 'Delete this person' }));
    const confirm = dialog('Delete Cy Charlie?');
    expect(confirm).toHaveTextContent('cy@example.org');

    await user.click(within(confirm).getByRole('button', { name: 'Keep' }));
    expect(people().some(s => s.id === cy.id)).toBe(true);

    await user.click(within(dialog('Cy Charlie')).getByRole('button', { name: 'Delete this person' }));
    await user.click(within(dialog('Delete Cy Charlie?')).getByRole('button', { name: 'Delete this person' }));
    expect(await screen.findByText('Deleted Cy Charlie from the directory.')).toBeInTheDocument();
    expect(people().some(s => s.id === cy.id)).toBe(false);
    expect(people()).toHaveLength(2);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(listedNames()).toEqual(['Ann Alpha', 'Bob Bravo']);
  });
});

describe('a person’s record', () => {
  it('shows their classes, their payments and a balance that matches the balance report', async () => {
    const { ann } = seed();
    mutate(db => {
      addPayment(db, { date: '2025-09-05', amountCents: 2500, category: 'Donation', method: 'Cash', studentId: ann.id, description: 'Gift' });
    });
    const { user } = open();
    const record = await openRecord(user, /^Ann Alpha/);
    const balance = studentBalances(getDb()).find(r => r.student.id === ann.id)!;
    expect(balance).toMatchObject({ feesCents: 8500, paidCents: 5000, balanceCents: 3500 });

    const figures = within(record).getByRole('region', { name: 'Balance' });
    expect(figures).toHaveTextContent(`Fees for current classes${formatCents(balance.feesCents)}`);
    expect(figures).toHaveTextContent(`Course fees paid${formatCents(balance.paidCents)}`);
    // The $25.00 donation is on the record but does not pay for the class.
    expect(figures).toHaveTextContent(`Balance due${formatCents(balance.balanceCents)}`);

    const classes = within(record).getByRole('table', { name: 'Classes Ann Alpha is enrolled in' });
    expect(within(classes).getAllByRole('row')).toHaveLength(2);
    expect(classes).toHaveTextContent('BW-1 — Birdwatching Basics');
    expect(classes).toHaveTextContent('Tuesday, 10:00 AM');
    expect(classes).toHaveTextContent('$85.00');

    const payments = within(record).getByRole('table', { name: 'Payments recorded for Ann Alpha' });
    expect(within(payments).getAllByRole('row')).toHaveLength(3);
    expect(payments).toHaveTextContent('Sep 2, 2025');
    expect(payments).toHaveTextContent('Part payment');
    expect(payments).toHaveTextContent('$50.00');
    expect(payments).toHaveTextContent('Donation');
    expect(within(record).getByRole('link', { name: 'Open these in the Payments Ledger' }))
      .toHaveAttribute('href', `/transactions?person=${ann.id}`);
  });

  it('enrolls the person in a class and charges that class’s fee', async () => {
    const { cy, knots } = seed();
    const { user } = open();
    const record = await openRecord(user, /^Cy Charlie/);
    expect(record).toHaveTextContent('Cy Charlie is not enrolled in any class.');
    await user.selectOptions(within(record).getByLabelText('Enroll in a class'), knots.id);
    await user.click(within(record).getByRole('button', { name: 'Enroll' }));

    expect(await screen.findByText('Enrolled Cy Charlie in “Knot Tying”. Fee: $40.00.')).toBeInTheDocument();
    expect(enrollmentsOf(getDb(), cy.id)).toMatchObject([{ courseId: knots.id, feeCents: 4000, status: 'enrolled' }]);
    expect(within(record).getByRole('table', { name: 'Classes Cy Charlie is enrolled in' })).toHaveTextContent('KN-2 — Knot Tying');
    expect(within(record).getByRole('region', { name: 'Balance' })).toHaveTextContent('Balance due$40.00');
  });

  it('asks which class when Enroll is pressed with nothing chosen', async () => {
    const { cy } = seed();
    const { user } = open();
    const record = await openRecord(user, /^Cy Charlie/);
    await user.click(within(record).getByRole('button', { name: 'Enroll' }));
    expect(within(record).getByLabelText('Enroll in a class')).toHaveAccessibleDescription(/Choose a class first/);
    expect(enrollmentsOf(getDb(), cy.id)).toHaveLength(0);
  });

  it('refuses a full class, and seats someone over the limit only after an explicit confirmation', async () => {
    const { cy, tiny } = seed();
    const { user } = open();
    const record = await openRecord(user, /^Cy Charlie/);
    const choose = within(record).getByLabelText('Enroll in a class');
    expect(within(choose).getByRole('option', { name: /Tiny Workshop/ })).toHaveTextContent('full');
    await user.selectOptions(choose, tiny.id);
    await user.click(within(record).getByRole('button', { name: 'Enroll' }));

    // Refused: nothing is saved, and the question explains why.
    const full = dialog('“Tiny Workshop” is full');
    expect(full).toHaveTextContent('1 of 1 seats are taken, so Cy Charlie has not been enrolled.');
    expect(enrollmentsOf(getDb(), cy.id)).toHaveLength(0);

    await user.click(within(full).getByRole('button', { name: 'Do not enroll' }));
    expect(screen.queryByRole('dialog', { name: '“Tiny Workshop” is full' })).not.toBeInTheDocument();
    expect(enrollmentsOf(getDb(), cy.id)).toHaveLength(0);
    expect(enrolledCount(getDb(), tiny.id)).toBe(1);

    await user.click(within(record).getByRole('button', { name: 'Enroll' }));
    await user.click(within(dialog('“Tiny Workshop” is full')).getByRole('button', { name: 'Enroll anyway, over the limit' }));
    expect(await screen.findByText('Enrolled Cy Charlie in “Tiny Workshop”. Fee: $20.00.')).toBeInTheDocument();
    expect(enrollmentsOf(getDb(), cy.id)).toMatchObject([{ courseId: tiny.id, status: 'enrolled' }]);
    expect(enrolledCount(getDb(), tiny.id)).toBe(2);
  });

  it('does not enroll the same person twice in one class', async () => {
    const { ann, birds, knots } = seed();
    const { user } = open();
    const record = await openRecord(user, /^Ann Alpha/);
    const choose = within(record).getByLabelText('Enroll in a class');
    // A class she is already in cannot be chosen again.
    expect(within(choose).getByRole('option', { name: /Birdwatching Basics/ })).toBeDisabled();
    expect(within(choose).getByRole('option', { name: /Birdwatching Basics/ })).toHaveTextContent('already enrolled');

    // She is enrolled from another window while this one has the class selected.
    await user.selectOptions(choose, knots.id);
    mutate(db => { enroll(db, ann.id, knots.id); });
    await user.click(within(record).getByRole('button', { name: 'Enroll' }));

    expect(within(record).getByText('Already enrolled')).toBeInTheDocument();
    expect(record).toHaveTextContent('Ann Alpha is already enrolled in “Knot Tying”, so nothing was changed.');
    expect(enrollmentsOf(getDb(), ann.id).map(e => e.courseId).sort()).toEqual([birds.id, knots.id].sort());
    expect(getDb().enrollments.filter(e => e.studentId === ann.id && e.courseId === knots.id)).toHaveLength(1);
  });

  it('takes a person out of a class after a confirmation, keeping the record of the enrollment', async () => {
    const { ann, birds } = seed();
    const { user } = open();
    const record = await openRecord(user, /^Ann Alpha/);
    await user.click(within(record).getByRole('button', { name: /^Cancel enrollment in Birdwatching Basics/ }));
    const confirm = dialog('Cancel this enrollment?');
    expect(confirm).toHaveTextContent('Ann Alpha (ann@example.org · (555) 555-0101 · Testville) will be taken off the roster for “Birdwatching Basics”');

    await user.click(within(confirm).getByRole('button', { name: 'Keep enrollment' }));
    expect(enrollmentsOf(getDb(), ann.id)).toHaveLength(1);

    await user.click(within(record).getByRole('button', { name: /^Cancel enrollment in Birdwatching Basics/ }));
    await user.click(within(dialog('Cancel this enrollment?')).getByRole('button', { name: 'Cancel enrollment' }));
    expect(await screen.findByText('Cancelled Ann Alpha’s enrollment in “Birdwatching Basics”.')).toBeInTheDocument();
    expect(enrollmentsOf(getDb(), ann.id)).toHaveLength(0);
    expect(getDb().enrollments.find(e => e.studentId === ann.id && e.courseId === birds.id)).toMatchObject({ status: 'cancelled' });
    // The money she paid is still on the ledger.
    expect(getDb().payments).toHaveLength(1);
    expect(record).toHaveTextContent('Ann Alpha is not enrolled in any class.');
  });
});

describe('possible duplicates', () => {
  async function openMerge(user: UserEvent) {
    await user.click(screen.getByRole('tab', { name: 'Possible duplicates (1)' }));
    await user.click(screen.getByRole('button', { name: /^Compare and merge/ }));
    return dialog('Compare the records for Pat Sample');
  }

  it('lists people who share a name without changing anything', async () => {
    seedTwoPats();
    const before = JSON.stringify(getDb().students);
    const { user } = open();
    await user.click(screen.getByRole('tab', { name: 'Possible duplicates (1)' }));
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByRole('heading', { name: /^Pat Sample \(2 records\)/ })).toBeInTheDocument();
    expect(panel).toHaveTextContent('pat.one@example.org · (555) 555-0111 · 1 class, 1 payment');
    expect(panel).toHaveTextContent('pat.two@example.org · Farfield · 1 class, 1 payment');
    expect(JSON.stringify(getDb().students)).toBe(before);
  });

  it('says exactly what a merge will combine, and changes nothing if staff cancel', async () => {
    const { one, two } = seedTwoPats();
    const before = JSON.stringify({ s: getDb().students, e: getDb().enrollments, p: getDb().payments });
    const { user } = open();
    const compare = await openMerge(user);

    // Pressing merge without saying which record to keep is caught.
    await user.click(within(compare).getByRole('button', { name: /^Merge these records/ }));
    expect(compare).toHaveTextContent('Choose which record to keep.');
    expect(screen.queryByRole('dialog', { name: 'Merge these two records?' })).not.toBeInTheDocument();

    await user.click(within(compare).getByRole('radio', { name: /^Keep Record \d \(pat\.one@example\.org/ }));
    await user.click(within(compare).getByRole('button', { name: /^Merge these records/ }));
    const confirm = dialog('Merge these two records?');
    expect(confirm).toHaveTextContent(/Keep: Record \d, Pat Sample \(pat\.one@example\.org · \(555\) 555-0111\)/);
    expect(confirm).toHaveTextContent(/Remove: Record \d, Pat Sample \(pat\.two@example\.org · Farfield\)/);
    expect(confirm).toHaveTextContent('1 enrollment: “Knot Tying”');
    expect(confirm).toHaveTextContent('1 payment, counting for $40.00');
    expect(confirm).toHaveTextContent('0 registrations and 0 attendance marks');
    expect(confirm).toHaveTextContent(/Blank details on Record \d are filled in from Record \d: city \(Farfield\)/);
    expect(confirm).toHaveTextContent(/These details from Record \d will be lost: email \(pat\.two@example\.org\)/);
    expect(confirm).toHaveTextContent('Afterwards the one remaining record will have 2 classes and 2 payments, with nothing owed.');
    expect(confirm).toHaveTextContent('This cannot be undone.');

    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(JSON.stringify({ s: getDb().students, e: getDb().enrollments, p: getDb().payments })).toBe(before);
    expect(getDb().students.filter(s => s.id === one.id || s.id === two.id)).toHaveLength(2);
  });

  it('moves the enrollments and payments of the removed record to the one that is kept', async () => {
    const { one, two, birds, knots, payOne, payTwo } = seedTwoPats();
    const { user } = open();
    const compare = await openMerge(user);
    await user.click(within(compare).getByRole('radio', { name: /^Keep Record \d \(pat\.one@example\.org/ }));
    await user.click(within(compare).getByRole('button', { name: /^Merge these records/ }));
    await user.click(within(dialog('Merge these two records?')).getByRole('button', { name: 'Merge records' }));

    expect(await screen.findByText('Merged the two records for Pat Sample. One record remains.')).toBeInTheDocument();
    const db = getDb();
    expect(db.students.some(s => s.id === two.id)).toBe(false);
    expect(db.students.filter(s => s.firstName === 'Pat')).toHaveLength(1);
    const kept = db.students.find(s => s.id === one.id)!;
    // Kept details win; blanks are filled from the removed record.
    expect(kept).toMatchObject({ email: 'pat.one@example.org', phone: '555-555-0111', city: 'Farfield' });
    expect(enrollmentsOf(db, one.id).map(e => e.courseId).sort()).toEqual([birds.id, knots.id].sort());
    expect(db.enrollments.some(e => e.studentId === two.id)).toBe(false);
    expect(db.payments.find(p => p.id === payOne.id)!.studentId).toBe(one.id);
    expect(db.payments.find(p => p.id === payTwo.id)!.studentId).toBe(one.id);
    expect(db.payments.some(p => p.studentId === two.id)).toBe(false);
    // No money appeared or vanished: both payments are still there, for the same amounts.
    expect(db.payments.map(p => p.amountCents).sort()).toEqual([4000, 5000, 8500]);
    expect(studentBalances(db).find(r => r.student.id === one.id)).toMatchObject({ feesCents: 12500, paidCents: 12500, balanceCents: 0 });
    expect(possibleDuplicates(db)).toHaveLength(0);

    // The group is gone from the list and the comparison window has closed.
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('No possible duplicates')).toBeInTheDocument();
  });
});

describe('importing and exporting people', () => {
  const FILE = [
    'First Name,Last Name,Email,Phone Number,City',
    'Dee,Delta,dee@example.org,555-555-0104,Newtown',     // new
    'Ann,Alpha,,,Elsewhere',                               // same name as Ann, nothing else in common
    'Bob,Bravo,bob@example.org,555-555-0199,Changedville', // same name and email as Bob
    'Eve,Echo,not-an-email,,',                             // bad email
    ',,nobody@example.org,,',                              // no name
  ];

  async function choose(user: UserEvent, file: File) {
    await user.click(screen.getByRole('button', { name: 'Import people (CSV)' }));
    const box = dialog('Import people from a CSV file');
    await user.upload(within(box).getByLabelText('CSV file of people'), file);
    await within(box).findByRole('heading', { name: `What “${file.name}” would do` });
    return box;
  }
  const figure = (box: HTMLElement, label: string) =>
    within(box).getByText(label, { selector: 'dt, dt *', exact: false }).closest('div')!.querySelector('dd')!.textContent;

  it('states the rule for who counts as already in the directory', async () => {
    seed();
    const { user } = open();
    await user.click(screen.getByRole('button', { name: 'Import people (CSV)' }));
    const box = dialog('Import people from a CSV file');
    expect(box).toHaveTextContent('its Student ID is the ID of a record in the directory');
    expect(box).toHaveTextContent('it is the very same row, with the same details, that was imported before');
    expect(box).toHaveTextContent('its name and its email, phone number or date of birth match exactly one record');
    expect(box).toHaveTextContent('Nothing already recorded is changed or overwritten.');
    expect(box).toHaveTextContent('A name on its own is never enough.');
  });

  it('previews the file on a copy, lists the problems line by line, and saves nothing until Import is pressed', async () => {
    seed();
    const before = JSON.stringify(getDb());
    const { user } = open();
    const box = await choose(user, csvFile('people.csv', FILE));

    expect(figure(box, 'Rows in the file')).toBe('5');
    expect(figure(box, 'New people to add')).toBe('3');
    expect(figure(box, 'Already in the directory')).toBe('1');
    expect(figure(box, 'Rows skipped')).toBe('1');
    expect(figure(box, 'New people who share a name with someone else')).toBe('1');
    const problems = within(box).getByRole('list', { name: '2 problems found in the file' });
    expect(within(problems).getAllByRole('listitem').map(li => li.textContent)).toEqual([
      'Line 5: "not-an-email" is not an email address; left blank.',
      'Line 6: no name, skipped.',
    ]);
    // A preview is only a preview.
    expect(JSON.stringify(getDb())).toBe(before);

    await user.click(within(box).getByRole('button', { name: 'Cancel' }));
    expect(JSON.stringify(getDb())).toBe(before);
  });

  it('adds new people, never overwrites someone who shares a name, and only fills blanks for a real match', async () => {
    const { ann, bob } = seed();
    mutate(db => { db.students.find(s => s.id === bob.id)!.city = undefined; });
    const annBefore = JSON.stringify(people().find(s => s.id === ann.id));
    const { user } = open();
    const box = await choose(user, csvFile('people.csv', FILE));
    await user.click(within(box).getByRole('button', { name: 'Import 3 people' }));

    expect(await screen.findByText('Imported 3 people into the directory.')).toBeInTheDocument();
    expect(box).toHaveTextContent('3 people were added. 1 row was already in the directory and 1 row was skipped.');
    expect(people()).toHaveLength(6);
    expect(named('Dee', 'Delta')[0]).toMatchObject({ email: 'dee@example.org', city: 'Newtown', source: 'import' });
    expect(named('Eve', 'Echo')[0]).toMatchObject({ email: '' });

    // "Ann Alpha, Elsewhere" matched Ann by name only: she is untouched and a separate record was added.
    expect(JSON.stringify(people().find(s => s.id === ann.id))).toBe(annBefore);
    const anns = named('Ann', 'Alpha');
    expect(anns).toHaveLength(2);
    expect(anns.find(s => s.id !== ann.id)).toMatchObject({ city: 'Elsewhere', email: '' });
    expect(box).toHaveTextContent('1 new person shares a name with someone else');

    // Bob matched by name and email: his blank city is filled, his phone is not replaced, and he is not added again.
    expect(named('Bob', 'Bravo')).toHaveLength(1);
    expect(people().find(s => s.id === bob.id)).toMatchObject({ city: 'Changedville', phone: '555-555-0102' });

    await user.click(within(box).getByRole('button', { name: 'Review possible duplicates' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Possible duplicates (1)' })).toHaveAttribute('aria-selected', 'true');
  });

  it('adds nothing when the same file is imported a second time', async () => {
    seed();
    const { user } = open();
    const first = await choose(user, csvFile('people.csv', FILE));
    await user.click(within(first).getByRole('button', { name: 'Import 3 people' }));
    await screen.findByText('Imported 3 people into the directory.');
    await user.click(within(first).getAllByRole('button', { name: 'Close' }).at(-1)!);
    const count = people().length;

    const again = await choose(user, csvFile('people.csv', FILE));
    expect(figure(again, 'New people to add')).toBe('0');
    expect(again).toHaveTextContent('Nothing to import');
    expect(within(again).queryByRole('button', { name: /^Import \d/ })).not.toBeInTheDocument();
    expect(people()).toHaveLength(count);
  });

  it('explains a file that is not a list of people and offers nothing to import', async () => {
    seed();
    const { user } = open();
    await user.click(screen.getByRole('button', { name: 'Import people (CSV)' }));
    const box = dialog('Import people from a CSV file');
    await user.upload(within(box).getByLabelText('CSV file of people'), csvFile('ledger.csv', ['Date,Amount', '2025-09-02,85.00']));
    expect(await within(box).findByText('“ledger.csv” cannot be imported')).toBeInTheDocument();
    expect(box).toHaveTextContent('This file has no name columns.');
    expect(within(box).queryByRole('button', { name: /^Import \d/ })).not.toBeInTheDocument();
    expect(people()).toHaveLength(3);
  });

  it('exports the whole directory through the shared export', async () => {
    seed();
    const { user } = open();
    await user.click(screen.getByRole('button', { name: 'Export people (CSV)' }));
    expect(downloadCSV).toHaveBeenCalledTimes(1);
    const [fileName, rows] = vi.mocked(downloadCSV).mock.calls[0];
    expect(fileName).toMatch(/^schola-people-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(rows).toEqual(studentsCsv(getDb()));
    expect(rows).toHaveLength(4);
    expect(await screen.findByText(/^Download started: schola-people-.*\(3 people\)/)).toBeInTheDocument();
  });

  it('says so when the browser will not start the download', async () => {
    seed();
    vi.mocked(downloadCSV).mockReturnValue(false);
    const { user } = open();
    await user.click(screen.getByRole('button', { name: 'Export people (CSV)' }));
    expect(screen.getByText('The download could not start')).toBeInTheDocument();
    expect(screen.queryByText(/^Download started/)).not.toBeInTheDocument();
  });
});

describe('links from other pages', () => {
  it('opens the record named in the address', () => {
    const { bob } = seed();
    renderScreen(<StudentDirectory />, { route: `/students?person=${bob.id}`, dataset: 'own' });
    expect(dialog('Bob Bravo')).toHaveTextContent('bob@example.org');
  });

  it('records a payment for the person from their record', async () => {
    const { cy } = seed();
    const { user } = open();
    const record = await openRecord(user, /^Cy Charlie/);
    await user.click(within(record).getByRole('button', { name: 'Record a payment' }));
    const form = dialog('Record a payment');
    expect(form).toHaveTextContent('cy@example.org · (555) 555-0103 · Middleburg');
    fireEvent.change(within(form).getByLabelText('Date received'), { target: { value: '2025-09-10' } });
    await user.type(within(form).getByLabelText('Amount (dollars)'), '12.50');
    await user.selectOptions(within(form).getByLabelText('How it was paid'), 'Cash');
    await user.selectOptions(within(form).getByLabelText(/^Category/), 'Donation');
    await user.click(within(form).getByRole('button', { name: 'Record payment' }));

    expect(await screen.findByText('Recorded $12.50 from Cy Charlie.')).toBeInTheDocument();
    expect(getDb().payments.filter(p => p.studentId === cy.id)).toMatchObject([
      { amountCents: 1250, category: 'Donation', method: 'Cash', date: '2025-09-10', payerName: 'Cy Charlie' },
    ]);
    expect(within(dialog('Cy Charlie')).getByRole('table', { name: 'Payments recorded for Cy Charlie' })).toHaveTextContent('$12.50');
  });
});
