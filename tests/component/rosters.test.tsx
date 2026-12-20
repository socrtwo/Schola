import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ClassRosters from '../../src/components/ClassRosters';
import type { AttendanceSession } from '../../src/domain/types';
import { downloadCSV } from '../../src/io/csv';
import { donationPaymentId, doorPaymentId, saveSession } from '../../src/store/attendance';
import { createBatch, reconcileBatch } from '../../src/store/batches';
import { addCourse, setCourseArchived } from '../../src/store/courses';
import { getDb, initialize, mutate } from '../../src/store/db';
import { cancelEnrollment, enroll } from '../../src/store/enrollments';
import { setStorageForTests } from '../../src/store/kv';
import { addStudent } from '../../src/store/students';
import { renderScreen } from '../helpers/render';
import { FlakyStorage } from '../helpers/storage';

// The browser's file download is the edge of the application; everything up to it is real.
vi.mock('../../src/io/csv', async importOriginal => ({
  ...(await importOriginal<typeof import('../../src/io/csv')>()),
  downloadCSV: vi.fn(() => true),
}));

const DATE = '2025-09-02'; // a Tuesday
const LATER = '2025-09-09';

/** A small made-up school: one class with three people, and a second, empty class. */
function seed() {
  initialize('own');
  return mutate(db => {
    db.settings.orgName = 'Elmwood Learning Circle';
    const c = addCourse(db, {
      code: 'BW-1', title: 'Birdwatching Basics', instructor: 'Ima Teacher', day: 'Tuesday', time: '10:00 AM',
      location: 'Room 1', capacity: 10, feeCents: 8500, doorPriceCents: 1500, weeks: 6, startDate: DATE,
    });
    const other = addCourse(db, { code: 'KN-2', title: 'Knot Tying', capacity: 5, feeCents: 4000 });
    const people = [['Cy', 'Charlie'], ['Ann', 'Alpha'], ['Bob', 'Bravo']].map(([firstName, lastName], i) =>
      addStudent(db, { firstName, lastName, email: `${firstName.toLowerCase()}@example.org`, phone: `555-555-010${i}`, city: 'Testville' }));
    people.forEach(p => enroll(db, p.id, c.id));
    const [cy, ann, bob] = people;
    return { c, other, ann, bob, cy };
  });
}

const box = (name: string | RegExp) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
const dateField = () => screen.getByLabelText(/^Meeting date/) as HTMLInputElement;
const setDate = (value: string) => fireEvent.change(dateField(), { target: { value } });
const saveButton = () => screen.getByRole('button', { name: /^Save (attendance|corrections)$/ });
const sessions = () => getDb().attendance;
/** The page's own error notice (the message area for pop-up messages is also an alert, and is always there). */
const alertSaying = async (text: string | RegExp) => {
  const found = await screen.findByText(text);
  return found.closest<HTMLElement>('[role="alert"]')!;
};

async function openOn(date = DATE) {
  const view = renderScreen(<ClassRosters />, { route: '/rosters', dataset: 'own' });
  setDate(date);
  return view;
}

beforeEach(() => {
  vi.mocked(downloadCSV).mockClear();
  vi.mocked(downloadCSV).mockReturnValue(true);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('roster', () => {
  it('lists the people enrolled in last-name order with contact details and the enrolled count', async () => {
    seed();
    await openOn();
    const group = screen.getByRole('group', { name: /Who is present/ });
    expect(within(group).getAllByRole('checkbox').map(el => el.getAttribute('aria-labelledby'))
      .map(id => document.getElementById(id!)!.textContent)).toEqual(['Ann Alpha', 'Bob Bravo', 'Cy Charlie']);
    expect(box('Ann Alpha')).toHaveAccessibleDescription(/ann@example\.org.*\(555\) 555-0101.*Testville/);
    const summary = screen.getByRole('region', { name: 'Birdwatching Basics' });
    expect(summary).toHaveTextContent('3 enrolled of 10 places (7 left)');
    expect(summary).toHaveTextContent('Ima Teacher · Tuesday, 10:00 AM · Room 1');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('keeps archived classes reachable under their own group', async () => {
    const { other } = seed();
    mutate(db => setCourseArchived(db, other.id, true));
    const { user } = await openOn();
    const select = screen.getByLabelText('Class') as HTMLSelectElement;
    const groups = [...select.querySelectorAll('optgroup')].map(g => [g.label, [...g.querySelectorAll('option')].map(o => o.textContent)]);
    expect(groups).toEqual([
      ['Current classes', ['BW-1 Birdwatching Basics (Tuesday, 10:00 AM)']],
      ['Archived classes (history)', ['KN-2 Knot Tying']],
    ]);
    await user.selectOptions(select, other.id);
    expect(screen.getByRole('region', { name: /^Knot Tying/ })).toHaveTextContent('Archived');
  });

  it('explains an empty roster and points to registration and People, while still taking walk-ins', async () => {
    const { other } = seed();
    const { user } = await openOn();
    await user.selectOptions(screen.getByLabelText('Class'), other.id);
    expect(screen.getByText('Nobody is enrolled in Knot Tying yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Register someone' })).toHaveAttribute('href', '/register?mode=paper');
    expect(screen.getByRole('link', { name: 'Go to People' })).toHaveAttribute('href', '/students');
    await user.type(screen.getByLabelText(/^Walk-ins who paid at the door/), '4');
    await user.type(screen.getByLabelText(/^Door money collected/), '40');
    await user.click(saveButton());
    expect(sessions()).toHaveLength(1);
    expect(sessions()[0]).toMatchObject({ courseId: other.id, doorCount: 4, doorRevenueCents: 4000, presentStudentIds: [] });
  });

  it('tells the people who share a name apart and marks them independently', async () => {
    const { c } = seed();
    const twins = mutate(db => {
      const one = addStudent(db, { firstName: 'Pat', lastName: 'Sample', email: 'pat.one@example.org', phone: '555-555-0111' });
      const two = addStudent(db, { firstName: 'Pat', lastName: 'Sample', email: 'pat.two@example.org', phone: '555-555-0112' });
      enroll(db, one.id, c.id);
      enroll(db, two.id, c.id);
      return { one, two };
    });
    const { user } = await openOn();
    expect(screen.getAllByRole('checkbox', { name: /^Pat Sample/ })).toHaveLength(2);
    await user.click(box('Pat Sample (pat.two@example.org)'));
    expect(box('Pat Sample (pat.two@example.org)')).toBeChecked();
    expect(box('Pat Sample (pat.one@example.org)')).not.toBeChecked();
    expect(screen.getByText('1 of 5 present')).toBeInTheDocument();
    await user.click(saveButton());
    expect(sessions()[0].presentStudentIds).toEqual([twins.two.id]);
    expect(sessions()[0].rosterStudentIds).toContain(twins.one.id);
  });
});

describe('taking attendance', () => {
  it('saves exactly the people who were ticked', async () => {
    const { c, ann, cy } = seed();
    const { user } = await openOn();
    expect(screen.getByText('0 of 3 present')).toBeInTheDocument();
    await user.click(box('Ann Alpha'));
    // The whole row is the label: clicking the contact details ticks the box too.
    await user.click(screen.getByText(/cy@example\.org/));
    expect(screen.getByText('2 of 3 present')).toBeInTheDocument();
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    await user.click(saveButton());

    expect(await screen.findByText(/Attendance saved for Birdwatching Basics, Tuesday, Sep 2, 2025: 2 of 3 present/)).toBeInTheDocument();
    expect(sessions()).toHaveLength(1);
    expect(sessions()[0]).toMatchObject({ courseId: c.id, sessionDate: DATE, individualsRecorded: true });
    expect([...sessions()[0].presentStudentIds].sort()).toEqual([ann.id, cy.id].sort());
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
    expect(getDb().payments).toHaveLength(0);
  });

  it('marks everyone present, clears all, and defaults to today', async () => {
    seed();
    const { user } = renderScreen(<ClassRosters />, { dataset: 'own' });
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    expect(dateField()).toHaveValue(today);
    await user.click(screen.getByRole('button', { name: 'Mark everyone present' }));
    expect(screen.getByText('3 of 3 present')).toBeInTheDocument();
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.getByText('0 of 3 present')).toBeInTheDocument();
  });

  it('reopens a saved date with its ticks, and correcting it updates the same record', async () => {
    const { ann, bob, cy } = seed();
    const first = await openOn();
    await first.user.click(box('Ann Alpha'));
    await first.user.click(box('Bob Bravo'));
    await first.user.click(saveButton());
    const original = sessions()[0];
    first.unmount();

    // Later: come back to the same class and date.
    const { user } = await openOn();
    expect(screen.getByText(/You are correcting the record saved on/)).toBeInTheDocument();
    expect(box('Ann Alpha')).toBeChecked();
    expect(box('Bob Bravo')).toBeChecked();
    expect(box('Cy Charlie')).not.toBeChecked();
    expect(screen.getByText('2 of 3 present')).toBeInTheDocument();

    await user.click(box('Bob Bravo'));
    await user.click(box('Cy Charlie'));
    await user.click(screen.getByRole('button', { name: 'Save corrections' }));

    expect(sessions()).toHaveLength(1);
    expect(sessions()[0].id).toBe(original.id);
    expect([...sessions()[0].presentStudentIds].sort()).toEqual([ann.id, cy.id].sort());
    expect([...sessions()[0].rosterStudentIds].sort()).toEqual([ann.id, bob.id, cy.id].sort());
  });

  it('keeps someone who has left the class on the record of a meeting they attended', async () => {
    const { c, ann, bob } = seed();
    mutate(db => {
      saveSession(db, { courseId: c.id, sessionDate: DATE, presentStudentIds: [ann.id, bob.id], doorCount: 0, doorRevenueCents: 0, donationsCents: 0 });
      cancelEnrollment(db, db.enrollments.find(e => e.studentId === bob.id)!.id);
    });
    const { user } = await openOn();
    expect(box('Bob Bravo')).toBeChecked();
    expect(box('Bob Bravo')).toHaveAccessibleDescription(/No longer enrolled/);
    await user.click(box('Cy Charlie'));
    await user.click(screen.getByRole('button', { name: 'Save corrections' }));
    expect(sessions()[0].presentStudentIds).toContain(bob.id);
    expect(sessions()[0].presentStudentIds).toHaveLength(3);
  });

  it('puts door money and donations on the ledger exactly once, however often it is saved', async () => {
    const { c } = seed();
    const { user } = await openOn();
    await user.type(screen.getByLabelText(/^Walk-ins who paid at the door/), '2');
    expect(screen.getByText(/Suggested: 2 × \$15 = \$30\.00/)).toBeInTheDocument();
    // The suggestion is only a hint: the amount box is never filled in for the person.
    expect(screen.getByLabelText(/^Door money collected/)).toHaveValue('');
    await user.type(screen.getByLabelText(/^Door money collected/), '30');
    await user.type(screen.getByLabelText(/^Donations collected/), '$12.50');
    await user.type(screen.getByLabelText(/^Notes/), 'Guest speaker');
    await user.click(saveButton());

    const id = sessions()[0].id;
    expect(sessions()[0]).toMatchObject({ doorCount: 2, doorRevenueCents: 3000, donationsCents: 1250, notes: 'Guest speaker' });
    const ledger = () => getDb().payments.map(p => [p.id, p.category, p.amountCents, p.courseId, p.date]).sort();
    const expected = [
      [donationPaymentId(id), 'Donation', 1250, c.id, DATE],
      [doorPaymentId(id), 'Door', 3000, c.id, DATE],
    ].sort();
    expect(ledger()).toEqual(expected);

    await user.click(screen.getByRole('button', { name: 'Save corrections' }));
    await user.click(screen.getByRole('button', { name: 'Save corrections' }));
    expect(sessions()).toHaveLength(1);
    expect(ledger()).toEqual(expected);

    // Correcting the amount changes that one ledger entry.
    const money = screen.getByLabelText(/^Door money collected/);
    expect(money).toHaveValue('30.00');
    await user.clear(money);
    await user.type(money, '45');
    await user.click(screen.getByRole('button', { name: 'Save corrections' }));
    expect(getDb().payments).toHaveLength(2);
    expect(getDb().payments.find(p => p.id === doorPaymentId(id))!.amountCents).toBe(4500);
  });

  it('refuses text that is not an amount of money instead of treating it as zero', async () => {
    seed();
    const { user } = await openOn();
    await user.click(box('Ann Alpha'));
    await user.type(screen.getByLabelText(/^Door money collected/), 'twenty');
    await user.type(screen.getByLabelText(/^Donations collected/), '5.5.5');
    await user.type(screen.getByLabelText(/^Walk-ins who paid at the door/), '2.5');
    await user.click(saveButton());

    expect(sessions()).toHaveLength(0);
    expect(getDb().payments).toHaveLength(0);
    const money = screen.getByLabelText(/^Door money collected/);
    expect(money).toBeInvalid();
    expect(money).toHaveValue('twenty');
    expect(money).toHaveAccessibleDescription(/This is not an amount of money/);
    expect(screen.getByLabelText(/^Donations collected/)).toBeInvalid();
    const count = screen.getByLabelText(/^Walk-ins who paid at the door/);
    expect(count).toBeInvalid();
    // Focus goes to the first field that needs attention, and the ticks are untouched.
    expect(count).toHaveFocus();
    expect(box('Ann Alpha')).toBeChecked();
    expect(screen.queryByText(/Attendance saved/)).not.toBeInTheDocument();

    await user.clear(count);
    await user.clear(money);
    await user.type(money, '20');
    await user.clear(screen.getByLabelText(/^Donations collected/));
    await user.click(saveButton());
    expect(sessions()[0]).toMatchObject({ doorCount: 0, doorRevenueCents: 2000, donationsCents: 0 });
  });

  it('refuses to save without a meeting date', async () => {
    seed();
    const { user } = await openOn('');
    await user.click(box('Ann Alpha'));
    await user.click(saveButton());
    expect(sessions()).toHaveLength(0);
    expect(dateField()).toBeInvalid();
    expect(dateField()).toHaveAccessibleDescription(/Choose the date of the class meeting/);
    expect(dateField()).toHaveFocus();
    expect(box('Ann Alpha')).toBeChecked();
  });

  it('tells the person, on the screen, that door money reaches the Ledger by itself', async () => {
    seed();
    await openOn();
    expect(screen.getByText('Door money and donations go to the Ledger automatically')).toBeInTheDocument();
    expect(screen.getByText(/Do not enter them there again/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ledger' })).toHaveAttribute('href', '/transactions');
  });
});

describe('records from the older version', () => {
  function seedLegacy() {
    const made = seed();
    mutate(db => {
      const legacy: AttendanceSession = {
        id: 'att-legacy-1', courseId: made.c.id, sessionDate: DATE, individualsRecorded: false,
        presentStudentIds: [made.ann.id], rosterStudentIds: [], legacyPresentCount: 5, legacyRosterCount: 9,
        doorCount: 1, doorRevenueCents: 0, donationsCents: 0, recordedAt: 1_700_000_000_000, updatedAt: 1_700_000_000_000,
      };
      db.attendance.push(legacy);
    });
    return made;
  }

  it('shows the totals it has, and says the individuals were not recorded', async () => {
    seedLegacy();
    await openOn();
    expect(screen.getByText(/5 of 9 present \(individuals were not recorded in the older version\)/)).toBeInTheDocument();
    const history = screen.getByRole('region', { name: /Meetings recorded for Birdwatching Basics/ });
    const row = within(history).getByRole('row', { name: /Tuesday, Sep 2, 2025/ });
    expect(row).toHaveTextContent('5 of 9');
    expect(row).toHaveTextContent('individuals were not recorded in the older version');
    // The one person the older record could identify comes back ticked.
    expect(box('Ann Alpha')).toBeChecked();
    expect(box('Bob Bravo')).not.toBeChecked();
    expect(screen.getByText(/1 older record has totals only/)).toBeInTheDocument();
  });

  it('lets staff re-enter who attended, which turns it into a full record', async () => {
    const { ann, bob } = seedLegacy();
    const { user } = await openOn();
    await user.click(box('Bob Bravo'));
    await user.click(screen.getByRole('button', { name: 'Save corrections' }));
    expect(sessions()).toHaveLength(1);
    expect(sessions()[0]).toMatchObject({ id: 'att-legacy-1', individualsRecorded: true, doorCount: 1 });
    expect([...sessions()[0].presentStudentIds].sort()).toEqual([ann.id, bob.id].sort());
    expect(screen.queryByText(/individuals were not recorded/)).not.toBeInTheDocument();
    const people = screen.getByRole('region', { name: 'Attendance by person' });
    expect(within(people).getByRole('row', { name: /Ann Alpha/ })).toHaveTextContent('Attended 1 of 1');
    expect(within(people).getByRole('row', { name: /Cy Charlie/ })).toHaveTextContent('Attended 0 of 1');
  });
});

describe('unsaved work', () => {
  const dialog = () => screen.queryByRole('dialog', { name: 'Discard unsaved changes?' });

  it('asks before another class replaces unsaved ticks', async () => {
    const { c, other } = seed();
    const { user } = await openOn();
    const select = screen.getByLabelText('Class') as HTMLSelectElement;
    await user.click(box('Ann Alpha'));
    await user.selectOptions(select, other.id);

    expect(dialog()).toBeInTheDocument();
    await user.click(within(dialog()!).getByRole('button', { name: 'Keep editing' }));
    expect(dialog()).not.toBeInTheDocument();
    expect(select).toHaveValue(c.id);
    expect(box('Ann Alpha')).toBeChecked();

    await user.selectOptions(select, other.id);
    await user.click(within(dialog()!).getByRole('button', { name: 'Discard changes' }));
    expect(select).toHaveValue(other.id);
    expect(screen.getByText('Nobody is enrolled in Knot Tying yet')).toBeInTheDocument();
    expect(sessions()).toHaveLength(0);

    // Nothing unsaved now, so going back does not ask.
    await user.selectOptions(select, c.id);
    expect(dialog()).not.toBeInTheDocument();
    expect(box('Ann Alpha')).not.toBeChecked();
  });

  it('asks before a saved date replaces unsaved amounts', async () => {
    const { c, bob } = seed();
    mutate(db => saveSession(db, { courseId: c.id, sessionDate: LATER, presentStudentIds: [bob.id], doorCount: 0, doorRevenueCents: 0, donationsCents: 0 }));
    const { user } = await openOn();
    await user.type(screen.getByLabelText(/^Donations collected/), '10');
    setDate(LATER);
    expect(dialog()).toBeInTheDocument();
    await user.click(within(dialog()!).getByRole('button', { name: 'Keep editing' }));
    expect(dateField()).toHaveValue(DATE);
    expect(screen.getByLabelText(/^Donations collected/)).toHaveValue('10');

    setDate(LATER);
    await user.click(within(dialog()!).getByRole('button', { name: 'Discard changes' }));
    expect(dateField()).toHaveValue(LATER);
    expect(box('Bob Bravo')).toBeChecked();
    expect(screen.getByLabelText(/^Donations collected/)).toHaveValue('');
  });

  it('keeps the entries of a record that was never saved when only its date is corrected', async () => {
    const { ann } = seed();
    const { user } = await openOn();
    await user.click(box('Ann Alpha'));
    setDate(LATER);
    expect(dialog()).not.toBeInTheDocument();
    expect(box('Ann Alpha')).toBeChecked();
    expect(screen.getByText(/Your unsaved entries were kept and now apply to Tuesday, Sep 9, 2025/)).toBeInTheDocument();
    await user.click(saveButton());
    expect(sessions()).toHaveLength(1);
    expect(sessions()[0]).toMatchObject({ sessionDate: LATER, presentStudentIds: [ann.id] });
  });

  it('does not report success, and keeps every tick, when the device refuses the save', async () => {
    const storage = new FlakyStorage();
    setStorageForTests(storage);
    const { ann } = seed();
    const { user } = await openOn();
    await user.click(box('Ann Alpha'));
    await user.click(box('Cy Charlie'));
    await user.type(screen.getByLabelText(/^Door money collected/), '15');

    storage.quotaChars = 10; // the device is now full
    await user.click(saveButton());

    const alert = await alertSaying('Not saved');
    expect(alert).toHaveTextContent(/Nothing was saved/);
    expect(alert).toHaveTextContent('Your ticks and amounts are still here.');
    expect(screen.queryByText(/Attendance saved/)).not.toBeInTheDocument();
    expect(sessions()).toHaveLength(0);
    expect(getDb().payments).toHaveLength(0);
    expect(box('Ann Alpha')).toBeChecked();
    expect(box('Cy Charlie')).toBeChecked();
    expect(box('Bob Bravo')).not.toBeChecked();
    expect(screen.getByLabelText(/^Door money collected/)).toHaveValue('15');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();

    storage.quotaChars = Infinity; // space was freed
    await user.click(saveButton());
    expect(await screen.findByText(/Attendance saved/)).toBeInTheDocument();
    expect(screen.queryByText('Not saved')).not.toBeInTheDocument();
    expect(sessions()[0].presentStudentIds).toContain(ann.id);
    expect(getDb().payments.map(p => p.amountCents)).toEqual([1500]);
  });
});

describe('history', () => {
  async function seedTwoMeetings() {
    const made = seed();
    mutate(db => {
      saveSession(db, { courseId: made.c.id, sessionDate: DATE, presentStudentIds: [made.ann.id, made.bob.id], doorCount: 2, doorRevenueCents: 3000, donationsCents: 500, notes: 'First meeting' });
      saveSession(db, { courseId: made.c.id, sessionDate: LATER, presentStudentIds: [made.ann.id], doorCount: 0, doorRevenueCents: 0, donationsCents: 0 });
    });
    return made;
  }
  const history = () => screen.getByRole('region', { name: /Meetings recorded for Birdwatching Basics/ });

  it('lists every meeting with its figures, totals and a per-person summary', async () => {
    await seedTwoMeetings();
    await openOn('2025-09-16');
    const rows = within(history()).getAllByRole('row');
    expect(rows.map(r => r.textContent)).toEqual([
      expect.stringContaining('Date'),
      expect.stringMatching(/Tuesday, Sep 9, 2025.*1 of 3.*0.*\$0\.00.*\$0\.00/),
      expect.stringMatching(/Tuesday, Sep 2, 2025.*2 of 3.*2.*\$30\.00.*\$5\.00.*First meeting/),
      expect.stringMatching(/Total: 2 meetings.*3 of 6.*2.*\$30\.00.*\$5\.00/),
    ]);
    const people = screen.getByRole('region', { name: 'Attendance by person' });
    expect(within(people).getByRole('row', { name: /Ann Alpha/ })).toHaveTextContent('Attended 2 of 2');
    expect(within(people).getByRole('row', { name: /Bob Bravo/ })).toHaveTextContent('Attended 1 of 2');
    expect(within(people).getByRole('row', { name: /Cy Charlie/ })).toHaveTextContent('Attended 0 of 2');
  });

  it('opens an earlier meeting to correct it', async () => {
    await seedTwoMeetings();
    const { user } = await openOn('2025-09-16');
    await user.click(within(history()).getByRole('button', { name: 'Open Tuesday, Sep 2, 2025 to correct' }));
    expect(dateField()).toHaveValue(DATE);
    expect(box('Ann Alpha')).toBeChecked();
    expect(box('Bob Bravo')).toBeChecked();
    expect(screen.getByLabelText(/^Door money collected/)).toHaveValue('30.00');
    expect(screen.getByRole('heading', { name: 'Attendance for Tuesday, Sep 2, 2025' })).toHaveFocus();
  });

  it('deleting a meeting also removes its door money and donations from the ledger', async () => {
    const { c } = await seedTwoMeetings();
    const { user } = await openOn(DATE);
    expect(getDb().payments).toHaveLength(2);
    await user.click(within(history()).getByRole('button', { name: 'Delete record for Tuesday, Sep 2, 2025' }));
    const confirm = screen.getByRole('dialog', { name: 'Delete the attendance record for Tuesday, Sep 2, 2025?' });
    expect(confirm).toHaveTextContent('The door money ($30.00) and donations ($5.00) entered with this record will also be removed from the ledger.');

    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(sessions()).toHaveLength(2);

    await user.click(within(history()).getByRole('button', { name: 'Delete record for Tuesday, Sep 2, 2025' }));
    await user.click(screen.getByRole('button', { name: 'Delete record' }));
    expect(sessions().map(s => s.sessionDate)).toEqual([LATER]);
    expect(getDb().payments).toHaveLength(0);
    expect(getDb().courses.find(x => x.id === c.id)).toBeDefined();
    expect(await screen.findByText(/The attendance record for Tuesday, Sep 2, 2025 was deleted/)).toBeInTheDocument();
    // The form was showing that record; it goes back to a blank one.
    await waitFor(() => expect(box('Ann Alpha')).not.toBeChecked());
    expect(screen.queryByText(/You are correcting the record/)).not.toBeInTheDocument();
  });

  it("shows the store's reason when a reconciled deposit blocks the delete", async () => {
    const { c } = await seedTwoMeetings();
    mutate(db => {
      const door = db.payments.find(p => p.category === 'Door')!;
      const batch = createBatch(db, { preparedBy: 'Reggie Strar', paymentIds: [door.id] });
      reconcileBatch(db, batch.id, { depositDate: '2025-09-05', depositAmountCents: 3000, reconciledBy: 'Tess Urer' });
    });
    const { user } = await openOn('2025-09-16');
    await user.click(within(history()).getByRole('button', { name: 'Delete record for Tuesday, Sep 2, 2025' }));
    await user.click(screen.getByRole('button', { name: 'Delete record' }));

    const alert = await alertSaying('The record was not deleted');
    expect(alert).toHaveTextContent('Money from this session is in a deposit the treasurer has already reconciled. Reopen that batch before changing it.');
    expect(within(alert).getByRole('link', { name: 'Go to Deposits' })).toHaveAttribute('href', '/batches');
    expect(sessions().filter(s => s.courseId === c.id)).toHaveLength(2);
    expect(getDb().payments).toHaveLength(2);
    expect(screen.queryByText(/was deleted/)).not.toBeInTheDocument();
  });
});

describe('paper and files', () => {
  it('prints a sign-in sheet with the organisation, the class details and numbered names', async () => {
    seed();
    const print = vi.fn();
    vi.stubGlobal('print', print);
    const { user } = await openOn();
    await user.click(screen.getByRole('button', { name: 'Print sign-in sheet' }));
    expect(print).toHaveBeenCalledTimes(1);

    const sheet = screen.getByRole('region', { name: /Sign-in sheet/ });
    expect(sheet).toHaveClass('hidden', 'print:block');
    expect(sheet).toHaveTextContent('Elmwood Learning Circle');
    expect(sheet).toHaveTextContent('Sign-in sheet: Birdwatching Basics (BW-1)');
    expect(sheet).toHaveTextContent('Instructor: Ima Teacher');
    expect(sheet).toHaveTextContent('Meets: Tuesday, 10:00 AM');
    expect(sheet).toHaveTextContent('Location: Room 1');
    expect(sheet).toHaveTextContent('Date: Tuesday, Sep 2, 2025');
    const [names, walkIns] = within(sheet).getAllByRole('table');
    expect(within(names).getAllByRole('row').slice(1).map(r => r.textContent)).toEqual(['1Alpha, Ann', '2Bravo, Bob', '3Charlie, Cy']);
    expect(within(names).getByRole('columnheader', { name: 'Signature or initials' })).toBeInTheDocument();
    expect(walkIns).toHaveTextContent('Name (please print)');
    expect(within(walkIns).getAllByRole('row').length).toBeGreaterThan(5);
    // Contact details stay off a sheet that is passed around, unless staff ask for them.
    expect(sheet).not.toHaveTextContent('ann@example.org');
    await user.click(screen.getByRole('checkbox', { name: /Print phone numbers and email addresses/ }));
    expect(sheet).toHaveTextContent('ann@example.org');

    // Everything else on the screen is kept off the paper.
    for (const region of [screen.getByRole('form'), screen.getByRole('region', { name: 'Birdwatching Basics' })]) {
      expect(region).toHaveClass('print:hidden');
    }
  });

  it('leaves out the organisation line when no name has been set', async () => {
    seed();
    mutate(db => { db.settings.orgName = ''; });
    await openOn('');
    const sheet = screen.getByRole('region', { name: /Sign-in sheet/ });
    expect(sheet.querySelector('header')!.firstElementChild!.tagName).toBe('H2');
    expect(sheet).toHaveTextContent(/Date: _{10,}/);
  });

  it('exports the roster and the attendance detail as CSV', async () => {
    const { c, ann } = seed();
    mutate(db => saveSession(db, { courseId: c.id, sessionDate: DATE, presentStudentIds: [ann.id], doorCount: 0, doorRevenueCents: 0, donationsCents: 0 }));
    const { user } = await openOn();
    await user.click(screen.getByRole('button', { name: 'Export roster (CSV)' }));
    expect(downloadCSV).toHaveBeenCalledTimes(1);
    const [rosterFile, rosterRows] = vi.mocked(downloadCSV).mock.calls[0];
    expect(rosterFile).toBe('BW-1-roster.csv');
    expect(rosterRows[0].slice(0, 4)).toEqual(['Student ID', 'Last Name', 'First Name', 'Email']);
    expect(rosterRows.slice(1).map(r => r[1])).toEqual(['Alpha', 'Bravo', 'Charlie']);

    await user.click(screen.getByRole('button', { name: 'Export attendance (CSV)' }));
    const [file, rows] = vi.mocked(downloadCSV).mock.calls[1];
    expect(file).toBe('BW-1-attendance.csv');
    expect(rows).toContainEqual([DATE, ann.id, 'Ann Alpha', 'Yes']);
    expect(rows.filter(r => r[3] === 'No')).toHaveLength(2);
  });

  it('says so instead of exporting an empty file', async () => {
    const { other } = seed();
    const { user } = await openOn();
    await user.click(screen.getByRole('button', { name: 'Export attendance (CSV)' }));
    expect(await screen.findByText(/nothing to export/)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Class'), other.id);
    await user.click(screen.getByRole('button', { name: 'Export roster (CSV)' }));
    expect(await screen.findByText(/there is no roster to export/)).toBeInTheDocument();
    expect(downloadCSV).not.toHaveBeenCalled();
  });
});

describe('before any class exists', () => {
  it('explains what to do first', () => {
    renderScreen(<ClassRosters />, { dataset: 'own' });
    expect(screen.getByText('There are no classes yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Offerings' })).toHaveAttribute('href', '/offerings');
  });

  it('works on the built-in demonstration data', async () => {
    const { user } = renderScreen(<ClassRosters />, { dataset: 'demo' });
    const group = screen.getByRole('group', { name: /Who is present/ });
    const boxes = within(group).getAllByRole('checkbox');
    expect(boxes.length).toBeGreaterThan(3);
    await user.click(boxes[0]);
    await user.click(saveButton());
    expect(sessions()).toHaveLength(1);
    expect(sessions()[0].presentStudentIds).toHaveLength(1);
  });
});
