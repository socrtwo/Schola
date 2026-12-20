import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import OfferingsManager from '../../src/components/OfferingsManager';
import { formatTimeRange, normalizeClock, parseTimeRange } from '../../src/components/offerings/shared';
import { downloadCSV } from '../../src/io/csv';
import { listAttachments, MAX_ATTACHMENT_BYTES, saveAttachment } from '../../src/store/attachments';
import { addCourse, setCourseArchived } from '../../src/store/courses';
import { getDb, initialize, mutate } from '../../src/store/db';
import { enroll } from '../../src/store/enrollments';
import { setStorageForTests } from '../../src/store/kv';
import { addPayment } from '../../src/store/payments';
import { addStudent } from '../../src/store/students';
import { renderScreen } from '../helpers/render';
import { FlakyStorage } from '../helpers/storage';

// The browser's file download is the edge of the application; everything up to it is real.
vi.mock('../../src/io/csv', async importOriginal => ({
  ...(await importOriginal<typeof import('../../src/io/csv')>()),
  downloadCSV: vi.fn(() => true),
}));

/** A small made-up school: a class with two people in it, and a class nobody has touched. */
function seed() {
  initialize('own');
  return mutate(db => {
    db.settings.orgName = 'Elmwood Learning Circle';
    db.settings.termLabel = 'Fall 2025';
    const birds = addCourse(db, {
      code: 'BW-1', title: 'Birdwatching Basics', instructor: 'Ima Teacher', day: 'Tuesday', time: '10:00 AM – 12:00 PM',
      location: 'Room 1', capacity: 3, feeCents: 8500, doorPriceCents: 1500, weeks: 6, startDate: '2025-09-02',
      term: 'Fall 2025', category: 'Nature',
    });
    const knots = addCourse(db, { code: 'KN-2', title: 'Knot Tying', capacity: 5, feeCents: 4000, term: 'Fall 2025' });
    const ann = addStudent(db, { firstName: 'Ann', lastName: 'Alpha', email: 'ann@example.org', phone: '555-555-0101' });
    const bob = addStudent(db, { firstName: 'Bob', lastName: 'Bravo', email: 'bob@example.org', phone: '555-555-0102' });
    const cy = addStudent(db, { firstName: 'Cy', lastName: 'Charlie', email: 'cy@example.org', phone: '555-555-0103' });
    enroll(db, ann.id, birds.id);
    enroll(db, bob.id, birds.id);
    return { birds, knots, ann, bob, cy };
  });
}

const open = (route = '/offerings') => renderScreen(<OfferingsManager />, { route, dataset: 'none' });
const course = (title: string) => getDb().courses.find(c => c.title === title);
const row = (title: string) => screen.getByRole('rowheader', { name: new RegExp(title) }).closest('tr')!;
const dialog = (name: string | RegExp) => screen.getByRole('dialog', { name });
/** Date and time boxes are filled the way a picker fills them: with the finished value. */
const pick = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });

async function openAddForm(user: ReturnType<typeof open>['user']) {
  await user.click(screen.getAllByRole('button', { name: 'Add an offering' })[0]);
  return within(dialog('Add an offering'));
}

async function openEditForm(user: ReturnType<typeof open>['user'], title: string) {
  await user.click(screen.getByRole('button', { name: `Edit ${title}` }));
  return within(dialog(`Edit “${title}”`));
}

async function openMore(user: ReturnType<typeof open>['user'], title: string) {
  await user.click(screen.getByRole('button', { name: `More actions for ${title}` }));
  return within(dialog(`More actions for “${title}”`));
}

beforeEach(() => {
  vi.mocked(downloadCSV).mockClear();
  vi.mocked(downloadCSV).mockReturnValue(true);
});

describe('Offerings: the catalog', () => {
  it('is titled "Offerings" and shows seats taken and left in words for each offering', () => {
    seed();
    open();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Offerings$/);

    expect(row('Birdwatching Basics')).toHaveTextContent('2 of 3 enrolled');
    expect(row('Birdwatching Basics')).toHaveTextContent('1 seat left');
    expect(row('Birdwatching Basics')).not.toHaveTextContent('Full');
    expect(row('Birdwatching Basics')).toHaveTextContent('Tuesday, 10:00 AM – 12:00 PM');
    expect(row('Birdwatching Basics')).toHaveTextContent('$85');
    expect(row('Knot Tying')).toHaveTextContent('0 of 5 enrolled');
    expect(row('Knot Tying')).toHaveTextContent('5 seats left');
    expect(screen.getByText('Showing 2 of 2 offerings.')).toBeInTheDocument();
  });

  it('says "Full" in words when the last seat is taken, and counts people over capacity', () => {
    const { birds, cy } = seed();
    mutate(db => { enroll(db, cy.id, birds.id); });
    open();
    expect(row('Birdwatching Basics')).toHaveTextContent('3 of 3 enrolled');
    expect(within(row('Birdwatching Basics')).getByText('Full')).toBeInTheDocument();
    expect(row('Birdwatching Basics')).not.toHaveTextContent('seats left');

    act(() => {
      mutate(db => {
        const extra = addStudent(db, { firstName: 'Dee', lastName: 'Delta', email: 'dee@example.org' });
        enroll(db, extra.id, birds.id, { allowOverCapacity: true });
      });
    });
    expect(row('Birdwatching Basics')).toHaveTextContent('4 of 3 enrolled');
    expect(row('Birdwatching Basics')).toHaveTextContent('Full');
    expect(row('Birdwatching Basics')).toHaveTextContent('1 over capacity');
  });

  it('explains an empty catalog and offers to add the first offering', async () => {
    initialize('own');
    const { user } = open();
    expect(screen.getByText('No offerings yet')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Add an offering' })[0]);
    expect(dialog('Add an offering')).toBeInTheDocument();
  });

  it('filters by search and by active or archived', async () => {
    const { knots } = seed();
    mutate(db => setCourseArchived(db, knots.id, true));
    const { user } = open();
    expect(screen.getByText('Showing 1 of 2 offerings.')).toBeInTheDocument();
    expect(screen.queryByRole('rowheader', { name: /Knot Tying/ })).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Show'), 'archived');
    expect(row('Knot Tying')).toHaveTextContent('Archived');
    expect(screen.queryByRole('rowheader', { name: /Birdwatching/ })).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Show'), 'all');
    await user.type(screen.getByLabelText(/^Search/), 'teacher');
    expect(screen.getByText('Showing 1 of 2 offerings.')).toBeInTheDocument();
    expect(row('Birdwatching Basics')).toBeInTheDocument();

    await user.clear(screen.getByLabelText(/^Search/));
    await user.type(screen.getByLabelText(/^Search/), 'zzz');
    expect(screen.getByText('No offerings match')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show all offerings' }));
    expect(screen.getByText('Showing 2 of 2 offerings.')).toBeInTheDocument();
  });

  it('downloads the list as a spreadsheet, and says so when the device will not start the download', async () => {
    seed();
    const { user } = open();
    await user.click(screen.getByRole('button', { name: /Download list/ }));
    expect(downloadCSV).toHaveBeenCalledTimes(1);
    const [name, rows] = vi.mocked(downloadCSV).mock.calls[0];
    expect(name).toBe('schola-offerings.csv');
    expect(rows.some(r => r.includes('Birdwatching Basics') && r.includes('85.00'))).toBe(true);

    vi.mocked(downloadCSV).mockReturnValue(false);
    await user.click(screen.getByRole('button', { name: /Download list/ }));
    expect(screen.getByText(/download could not be started on this device/i)).toBeInTheDocument();
  });
});

describe('Offerings: adding', () => {
  it('adds an offering with a fee in cents, a day, start and end times and dates', async () => {
    seed();
    const { user } = open();
    const form = await openAddForm(user);
    // The term set in Settings is offered as the starting point.
    expect(form.getByLabelText(/^Term/)).toHaveValue('Fall 2025');

    await user.type(form.getByLabelText('Title'), 'Seated Yoga');
    await user.type(form.getByLabelText(/^Code/), 'SY-3');
    await user.selectOptions(form.getByLabelText('Format'), 'workshop');
    await user.type(form.getByLabelText(/^Instructor/), 'Sam Stretch');
    await user.selectOptions(form.getByLabelText(/^Day/), 'Wednesday');
    pick(form.getByLabelText(/^Start time/), '14:00');
    pick(form.getByLabelText(/^End time/), '15:30');
    pick(form.getByLabelText(/^Start date/), '2025-09-03');
    await user.clear(form.getByLabelText('Number of weeks'));
    await user.type(form.getByLabelText('Number of weeks'), '8');
    expect(form.getByText(/Last meeting:/)).toHaveTextContent('Last meeting: Oct 22, 2025');
    await user.type(form.getByLabelText('Capacity'), '12');
    await user.type(form.getByLabelText('Fee'), '85.50');
    await user.type(form.getByLabelText(/^Door price/), '10');
    await user.click(form.getByRole('button', { name: 'Add offering' }));

    expect(course('Seated Yoga')).toMatchObject({
      code: 'SY-3', format: 'workshop', instructor: 'Sam Stretch', day: 'Wednesday', time: '2:00 PM – 3:30 PM',
      startDate: '2025-09-03', weeks: 8, capacity: 12, feeCents: 8550, doorPriceCents: 1000, term: 'Fall 2025',
    });
    expect(getDb().courses).toHaveLength(3);
    expect(screen.getByText('Added “Seated Yoga” to the offerings.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(row('Seated Yoga')).toHaveTextContent('Wednesday, 2:00 PM – 3:30 PM');
    expect(row('Seated Yoga')).toHaveTextContent('$85.50');
  });

  it('shows each problem next to its box, moves to the first one, and stores nothing', async () => {
    seed();
    const { user } = open();
    const form = await openAddForm(user);
    await user.click(form.getByRole('button', { name: 'Add offering' }));

    expect(form.getByLabelText('Title')).toBeInvalid();
    expect(form.getByLabelText('Title')).toHaveAccessibleDescription(/Enter a title/);
    expect(form.getByLabelText('Title')).toHaveFocus();
    expect(form.getByLabelText('Capacity')).toHaveAccessibleDescription(/Enter how many people/);
    expect(form.getByLabelText('Fee')).toHaveAccessibleDescription(/Enter the fee\. Enter 0 if the offering is free/);
    expect(getDb().courses).toHaveLength(2);
    expect(screen.queryByText(/^Added/)).not.toBeInTheDocument();

    await user.type(form.getByLabelText('Title'), 'Seated Yoga');
    await user.type(form.getByLabelText('Capacity'), '0');
    await user.type(form.getByLabelText('Fee'), 'eighty');
    await user.type(form.getByLabelText(/^Door price/), '-5');
    await user.clear(form.getByLabelText('Number of weeks'));
    await user.type(form.getByLabelText('Number of weeks'), '200');
    await user.click(form.getByRole('button', { name: 'Add offering' }));

    expect(form.getByLabelText('Title')).toBeValid();
    expect(form.getByLabelText('Capacity')).toHaveAccessibleDescription(/whole number of at least 1/);
    expect(form.getByLabelText('Fee')).toHaveAccessibleDescription(/not an amount of money/);
    expect(form.getByLabelText(/^Door price/)).toHaveAccessibleDescription(/not an amount of money/);
    expect(form.getByLabelText('Number of weeks')).toHaveAccessibleDescription(/from 1 to 104/);
    expect(form.getByLabelText('Number of weeks')).toHaveFocus();
    // What was typed is still there to correct.
    expect(form.getByLabelText('Fee')).toHaveValue('eighty');
    expect(getDb().courses).toHaveLength(2);

    await user.clear(form.getByLabelText('Capacity'));
    await user.type(form.getByLabelText('Capacity'), '2.5');
    await user.click(form.getByRole('button', { name: 'Add offering' }));
    expect(form.getByLabelText('Capacity')).toHaveAccessibleDescription(/whole number of at least 1/);
    expect(getDb().courses).toHaveLength(2);
  });

  it('refuses an end time that is before, or the same as, the start time, next to the End time box', async () => {
    seed();
    const { user } = open();
    const form = await openAddForm(user);
    await user.type(form.getByLabelText('Title'), 'Seated Yoga');
    await user.type(form.getByLabelText('Capacity'), '12');
    await user.type(form.getByLabelText('Fee'), '0');
    pick(form.getByLabelText(/^Start time/), '14:00');
    pick(form.getByLabelText(/^End time/), '13:00');
    await user.click(form.getByRole('button', { name: 'Add offering' }));

    const end = form.getByLabelText(/^End time/);
    expect(end).toBeInvalid();
    expect(end).toHaveAccessibleDescription(/The end time is before the start time/);
    expect(end).toHaveFocus();
    expect(course('Seated Yoga')).toBeUndefined();

    pick(end, '14:00');
    await user.click(form.getByRole('button', { name: 'Add offering' }));
    expect(end).toHaveAccessibleDescription(/same as the start time/);
    expect(course('Seated Yoga')).toBeUndefined();

    // An end time on its own makes no sense either.
    pick(form.getByLabelText(/^Start time/), '');
    await user.click(form.getByRole('button', { name: 'Add offering' }));
    expect(form.getByLabelText(/^Start time/)).toHaveAccessibleDescription(/Enter the start time as well/);
    expect(course('Seated Yoga')).toBeUndefined();

    pick(form.getByLabelText(/^Start time/), '13:00');
    await user.click(form.getByRole('button', { name: 'Add offering' }));
    expect(course('Seated Yoga')).toMatchObject({ time: '1:00 PM – 2:00 PM', feeCents: 0 });
  });

  it('points out a start date that falls on a different weekday, without blocking the save', async () => {
    seed();
    const { user } = open();
    const form = await openAddForm(user);
    await user.selectOptions(form.getByLabelText(/^Day/), 'Tuesday');
    pick(form.getByLabelText(/^Start date/), '2025-09-03');
    expect(form.getByText(/Sep 3, 2025 is a Wednesday, but the day chosen is Tuesday/)).toBeInTheDocument();
    pick(form.getByLabelText(/^Start date/), '2025-09-02');
    expect(form.queryByText(/but the day chosen is/)).not.toBeInTheDocument();
  });

  it('refuses a code another offering already uses, next to the Code box', async () => {
    seed();
    const { user } = open();
    const form = await openAddForm(user);
    await user.type(form.getByLabelText('Title'), 'Bird Photography');
    await user.type(form.getByLabelText(/^Code/), 'bw-1');
    await user.type(form.getByLabelText('Capacity'), '6');
    await user.type(form.getByLabelText('Fee'), '40');
    await user.click(form.getByRole('button', { name: 'Add offering' }));

    expect(form.getByLabelText(/^Code/)).toHaveAccessibleDescription(/Another offering already uses the code "bw-1"/);
    expect(form.getByLabelText(/^Code/)).toHaveFocus();
    expect(course('Bird Photography')).toBeUndefined();
  });

  it('does not report success, and keeps what was typed, when the device refuses the save', async () => {
    const storage = new FlakyStorage();
    setStorageForTests(storage);
    seed();
    const { user } = open();
    const form = await openAddForm(user);
    await user.type(form.getByLabelText('Title'), 'Seated Yoga');
    await user.type(form.getByLabelText('Capacity'), '12');
    await user.type(form.getByLabelText('Fee'), '85');

    storage.quotaChars = 10; // the device is now full
    await user.click(form.getByRole('button', { name: 'Add offering' }));

    expect(form.getByText('This offering was not saved.')).toBeInTheDocument();
    expect(form.getByText(/Nothing was saved: this device's storage is full/)).toBeInTheDocument();
    expect(screen.queryByText(/^Added “Seated Yoga”/)).not.toBeInTheDocument();
    expect(course('Seated Yoga')).toBeUndefined();
    expect(form.getByLabelText('Title')).toHaveValue('Seated Yoga');
    expect(form.getByLabelText('Capacity')).toHaveValue('12');
    expect(form.getByLabelText('Fee')).toHaveValue('85');

    // Once there is room again the same form saves.
    storage.quotaChars = Infinity;
    await user.click(form.getByRole('button', { name: 'Add offering' }));
    expect(course('Seated Yoga')).toMatchObject({ capacity: 12, feeCents: 8500 });
    expect(screen.getByText('Added “Seated Yoga” to the offerings.')).toBeInTheDocument();
  });

  it('asks before throwing away a half-filled form', async () => {
    seed();
    const { user } = open();
    const form = await openAddForm(user);
    await user.type(form.getByLabelText('Title'), 'Seated Yoga');
    await user.click(form.getByRole('button', { name: 'Cancel' }));
    const ask = within(dialog('Close without saving?'));
    await user.click(ask.getByRole('button', { name: 'Keep editing' }));
    expect(form.getByLabelText('Title')).toHaveValue('Seated Yoga');
    await user.click(form.getByRole('button', { name: 'Cancel' }));
    await user.click(within(dialog('Close without saving?')).getByRole('button', { name: 'Close without saving' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(course('Seated Yoga')).toBeUndefined();
  });
});

describe('Offerings: editing', () => {
  it('opens with the stored values, including the times, and saves changes', async () => {
    const { birds, ann } = seed();
    const { user } = open();
    const form = await openEditForm(user, 'Birdwatching Basics');
    expect(form.getByLabelText('Title')).toHaveValue('Birdwatching Basics');
    expect(form.getByLabelText(/^Start time/)).toHaveValue('10:00');
    expect(form.getByLabelText(/^End time/)).toHaveValue('12:00');
    expect(form.getByLabelText('Fee')).toHaveValue('85.00');
    expect(form.getByLabelText(/^Door price/)).toHaveValue('15.00');

    await user.clear(form.getByLabelText('Fee'));
    await user.type(form.getByLabelText('Fee'), '$1,095.25');
    pick(form.getByLabelText(/^End time/), '12:30');
    await user.click(form.getByRole('button', { name: 'Save changes' }));

    expect(course('Birdwatching Basics')).toMatchObject({ id: birds.id, feeCents: 109525, time: '10:00 AM – 12:30 PM' });
    // People already enrolled keep the fee they were charged.
    expect(getDb().enrollments.find(e => e.studentId === ann.id)?.feeCents).toBe(8500);
    expect(screen.getByText('Saved the changes to “Birdwatching Basics”.')).toBeInTheDocument();
    expect(getDb().courses).toHaveLength(2);
  });

  it('explains what happens when capacity is lowered below the number enrolled, and follows the store rule', async () => {
    seed();
    const { user } = open();
    const form = await openEditForm(user, 'Birdwatching Basics');
    expect(form.queryByText(/already enrolled, which is more than this/)).not.toBeInTheDocument();
    await user.clear(form.getByLabelText('Capacity'));
    await user.type(form.getByLabelText('Capacity'), '1');
    expect(form.getByText(/2 people are already enrolled, which is more than this/)).toHaveTextContent(
      /nobody is removed, the class will show as full/);
    await user.click(form.getByRole('button', { name: 'Save changes' }));

    expect(course('Birdwatching Basics')?.capacity).toBe(1);
    expect(getDb().enrollments.filter(e => e.status === 'enrolled')).toHaveLength(2);
    expect(row('Birdwatching Basics')).toHaveTextContent('2 of 1 enrolled');
    expect(row('Birdwatching Basics')).toHaveTextContent('Full');
    expect(row('Birdwatching Basics')).toHaveTextContent('1 over capacity');
  });

  it('keeps a time written in words unless a start time replaces it or it is removed', async () => {
    const { knots } = seed();
    mutate(db => { db.courses.find(c => c.id === knots.id)!.time = 'Mornings'; });
    const { user } = open();
    let form = await openEditForm(user, 'Knot Tying');
    expect(form.getByText('The time on record is written as “Mornings”.')).toBeInTheDocument();
    expect(form.getByLabelText(/^Start time/)).toHaveValue('');
    await user.clear(form.getByLabelText('Capacity'));
    await user.type(form.getByLabelText('Capacity'), '6');
    await user.click(form.getByRole('button', { name: 'Save changes' }));
    expect(course('Knot Tying')).toMatchObject({ time: 'Mornings', capacity: 6 });

    form = await openEditForm(user, 'Knot Tying');
    pick(form.getByLabelText(/^Start time/), '09:15');
    await user.click(form.getByRole('button', { name: 'Save changes' }));
    expect(course('Knot Tying')?.time).toBe('9:15 AM');

    act(() => { mutate(db => { db.courses.find(c => c.id === knots.id)!.time = 'Mornings'; }); });
    form = await openEditForm(user, 'Knot Tying');
    await user.click(form.getByRole('button', { name: 'Remove this time' }));
    await user.click(form.getByRole('button', { name: 'Save changes' }));
    expect(course('Knot Tying')?.time).toBe('');
  });

  it('opens the edit form straight away from a link such as /offerings?edit=<id>', () => {
    const { knots } = seed();
    open(`/offerings?edit=${knots.id}`);
    expect(within(dialog('Edit “Knot Tying”')).getByLabelText('Title')).toHaveValue('Knot Tying');
  });

  it('copies an offering as a new one without its code, leaving the original alone', async () => {
    const { birds } = seed();
    const { user } = open();
    const more = await openMore(user, 'Birdwatching Basics');
    await user.click(more.getByRole('button', { name: 'Copy as a new offering' }));
    const form = within(dialog('Copy as a new offering'));
    expect(form.getByLabelText('Title')).toHaveValue('Birdwatching Basics');
    expect(form.getByLabelText(/^Code/)).toHaveValue('');
    await user.clear(form.getByLabelText('Title'));
    await user.type(form.getByLabelText('Title'), 'Birdwatching Basics II');
    await user.click(form.getByRole('button', { name: 'Add offering' }));

    expect(getDb().courses).toHaveLength(3);
    expect(course('Birdwatching Basics II')).toMatchObject({ feeCents: 8500, capacity: 3, day: 'Tuesday', code: '' });
    expect(course('Birdwatching Basics II')?.id).not.toBe(birds.id);
    expect(getDb().enrollments.filter(e => e.courseId === course('Birdwatching Basics II')?.id)).toHaveLength(0);
  });

  it('reads times back from the text formats found in stored data, and never guesses', () => {
    expect(parseTimeRange('6:00 PM – 8:00 PM')).toEqual({ start: '18:00', end: '20:00' });
    expect(parseTimeRange('10:00 - 12:00 PM')).toEqual({ start: '10:00', end: '12:00' });
    expect(parseTimeRange('6 to 8pm')).toEqual({ start: '18:00', end: '20:00' });
    expect(parseTimeRange('9:30 AM')).toEqual({ start: '09:30', end: '' });
    expect(parseTimeRange('14:00-15:30')).toEqual({ start: '14:00', end: '15:30' });
    expect(parseTimeRange('1:00 – 3:00')).toBeNull(); // morning or afternoon? not for the program to decide
    expect(parseTimeRange('Mornings')).toBeNull();
    expect(parseTimeRange('')).toBeNull();
    expect(formatTimeRange('18:00', '20:00')).toBe('6:00 PM – 8:00 PM');
    expect(formatTimeRange('00:15', '')).toBe('12:15 AM');
    expect(formatTimeRange('12:00', '13:05')).toBe('12:00 PM – 1:05 PM');
    expect(normalizeClock('6:00 PM')).toBe('18:00');
    expect(normalizeClock('25:00')).toBeNull();
    expect(normalizeClock('6:00')).toBeNull();
  });
});

describe('Offerings: archive, restore and delete', () => {
  it('archives an offering, keeps its history, and restores it', async () => {
    const { birds } = seed();
    const { user } = open();
    let more = await openMore(user, 'Birdwatching Basics');
    await user.click(more.getByRole('button', { name: 'Archive this offering' }));

    expect(course('Birdwatching Basics')?.archived).toBe(true);
    expect(getDb().enrollments.filter(e => e.courseId === birds.id)).toHaveLength(2);
    expect(screen.getByText(/^Archived “Birdwatching Basics”/)).toBeInTheDocument();
    expect(screen.queryByRole('rowheader', { name: /Birdwatching Basics/ })).not.toBeInTheDocument();
    expect(screen.getByText('Showing 1 of 2 offerings.')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Show'), 'archived');
    expect(row('Birdwatching Basics')).toHaveTextContent('Archived');
    more = await openMore(user, 'Birdwatching Basics');
    await user.click(more.getByRole('button', { name: 'Restore this offering' }));
    expect(course('Birdwatching Basics')?.archived).toBeFalsy();
    expect(screen.getByText(/^Restored “Birdwatching Basics”/)).toBeInTheDocument();
  });

  it('refuses to delete an offering with enrollments or payments, says why, and offers to archive instead', async () => {
    const { birds, ann } = seed();
    mutate(db => {
      addPayment(db, { date: '2025-09-01', amountCents: 8500, category: 'Course Fee', method: 'Check', description: 'Fee', studentId: ann.id, payerName: 'Ann Alpha', courseId: birds.id });
    });
    const { user } = open();
    const more = await openMore(user, 'Birdwatching Basics');
    await user.click(more.getByRole('button', { name: /^Delete this offering/ }));

    const refusal = within(dialog('“Birdwatching Basics” cannot be deleted'));
    expect(refusal.getByText(/has enrollments, payments or attendance on record, so it cannot be deleted\. Archive it instead\./)).toBeInTheDocument();
    expect(refusal.getByText('On record for it: 2 enrollments and 1 payment.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete offering' })).not.toBeInTheDocument();
    expect(course('Birdwatching Basics')).toBeDefined();

    await user.click(refusal.getByRole('button', { name: 'Archive it instead' }));
    expect(course('Birdwatching Basics')?.archived).toBe(true);
    expect(getDb().courses).toHaveLength(2);
    expect(getDb().enrollments.filter(e => e.courseId === birds.id)).toHaveLength(2);
    expect(getDb().payments).toHaveLength(1);
  });

  it('deletes an offering with no history only after confirmation, along with its attached files', async () => {
    const { knots, birds } = seed();
    await saveAttachment(knots.id, new File(['how to tie a bowline'], 'bowline.txt', { type: 'text/plain' }));
    await saveAttachment(birds.id, new File(['field guide'], 'guide.txt', { type: 'text/plain' }));
    const { user } = open();
    await screen.findByRole('button', { name: 'Files (1) for Knot Tying' });

    let more = await openMore(user, 'Knot Tying');
    await user.click(more.getByRole('button', { name: /^Delete this offering/ }));
    let confirm = within(dialog('Delete “Knot Tying”?'));
    expect(confirm.getByText(/Its attached file will be deleted from this device too/)).toBeInTheDocument();
    await user.click(confirm.getByRole('button', { name: 'Cancel' }));
    expect(course('Knot Tying')).toBeDefined();

    more = await openMore(user, 'Knot Tying');
    await user.click(more.getByRole('button', { name: /^Delete this offering/ }));
    confirm = within(dialog('Delete “Knot Tying”?'));
    await user.click(confirm.getByRole('button', { name: 'Delete offering' }));

    expect(course('Knot Tying')).toBeUndefined();
    expect(getDb().courses.map(c => c.title)).toEqual(['Birdwatching Basics']);
    expect(screen.getByText('Deleted “Knot Tying”.')).toBeInTheDocument();
    expect(screen.queryByRole('rowheader', { name: /Knot Tying/ })).not.toBeInTheDocument();
    await waitFor(async () => expect(await listAttachments(knots.id)).toHaveLength(0));
    expect((await listAttachments(birds.id)).map(a => a.name)).toEqual(['guide.txt']);
  });

  it('does not claim an offering was archived when the device refuses the save', async () => {
    const storage = new FlakyStorage();
    setStorageForTests(storage);
    seed();
    const { user } = open();
    const more = await openMore(user, 'Knot Tying');
    storage.quotaChars = 10;
    await user.click(more.getByRole('button', { name: 'Archive this offering' }));

    expect(course('Knot Tying')?.archived).toBeFalsy();
    expect(screen.queryByText(/^Archived “Knot Tying”/)).not.toBeInTheDocument();
    expect(screen.getByText(/Nothing was saved: this device's storage is full/)).toBeInTheDocument();
  });
});

describe('Offerings: picture', () => {
  it('refuses an address that is not a web picture address, with a placeholder and an explanation instead of a picture', async () => {
    seed();
    const { user } = open();
    const form = await openEditForm(user, 'Knot Tying');
    expect(form.getByText(/No picture address entered/)).toBeInTheDocument();

    await user.type(form.getByLabelText(/^Picture address/), 'javascript:alert(1)');
    expect(form.getByRole('img', { name: /No picture for Knot Tying\. This picture address cannot be used/ })).toBeInTheDocument();
    expect(form.getByText(/This picture address cannot be used\. It must be a web address that starts with https:\/\//)).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();

    await user.click(form.getByRole('button', { name: 'Save changes' }));
    expect(form.getByLabelText(/^Picture address/)).toBeInvalid();
    expect(form.getByLabelText(/^Picture address/)).toHaveAccessibleDescription(/This picture address cannot be used/);
    expect(course('Knot Tying')?.imageUrl).toBeUndefined();

    await user.clear(form.getByLabelText(/^Picture address/));
    await user.type(form.getByLabelText(/^Picture address/), 'https://example.org/knots.jpg');
    expect(document.querySelector('img')).toHaveAttribute('src', 'https://example.org/knots.jpg');
    await user.click(form.getByRole('button', { name: 'Save changes' }));
    expect(course('Knot Tying')?.imageUrl).toBe('https://example.org/knots.jpg');
  });

  it('shows a placeholder with an explanation, never a broken picture, when a picture will not load', async () => {
    const { knots } = seed();
    mutate(db => { db.courses.find(c => c.id === knots.id)!.imageUrl = 'https://example.org/gone.jpg'; });
    const { user } = open();

    // In the list: the small picture gives way to a marked placeholder.
    const thumb = row('Knot Tying').querySelector('img')!;
    expect(thumb).toHaveAttribute('src', 'https://example.org/gone.jpg');
    fireEvent.error(thumb);
    expect(row('Knot Tying').querySelector('img')).toBeNull();
    expect(within(row('Knot Tying')).getByRole('img', { name: /No picture for Knot Tying\. The picture could not be loaded/ })).toBeInTheDocument();

    // In the form: the same, with the reason written out.
    const form = await openEditForm(user, 'Knot Tying');
    const preview = dialog('Edit “Knot Tying”').querySelector('img')!;
    fireEvent.error(preview);
    expect(dialog('Edit “Knot Tying”').querySelector('img')).toBeNull();
    expect(form.getByText(/The picture could not be loaded\. Check the address, or try again when this device is online\./)).toBeInTheDocument();
  });

  it('never requests a stored address of a kind that is not allowed', () => {
    const { knots } = seed();
    // Older data may hold anything; it must not be handed to the browser as a picture.
    mutate(db => { db.courses.find(c => c.id === knots.id)!.imageUrl = 'file:///etc/hosts'; });
    open();
    expect(document.querySelector('img')).toBeNull();
    expect(within(row('Knot Tying')).getByRole('img', { name: /This picture address cannot be used/ })).toBeInTheDocument();
  });
});

describe('Offerings: attached files', () => {
  const clicked: { download: string; href: string }[] = [];

  beforeEach(() => {
    clicked.length = 0;
    vi.stubGlobal('URL', Object.assign(URL, {
      createObjectURL: vi.fn(() => 'blob:test-file'),
      revokeObjectURL: vi.fn(),
    }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ download: this.download, href: this.href });
    });
  });

  async function openFiles(user: ReturnType<typeof open>['user'], title: string) {
    await user.click(await screen.findByRole('button', { name: new RegExp(`^Files.* for ${title}$`) }));
    const files = within(dialog(`Files for “${title}”`));
    return files;
  }

  it('states the size limit before a file is chosen, then attaches, lists and counts the file', async () => {
    const { knots } = seed();
    const { user } = open();
    const files = await openFiles(user, 'Knot Tying');
    const mb = Math.round(MAX_ATTACHMENT_BYTES / 1024 / 1024);
    expect(files.getByLabelText('Add files')).toHaveAccessibleDescription(new RegExp(`Each file can be up to ${mb} MB`));
    expect(await files.findByText(/No files are attached to this offering yet/)).toBeInTheDocument();

    await user.upload(files.getByLabelText('Add files'), new File(['how to tie a bowline'], 'bowline.txt', { type: 'text/plain' }));

    expect(await files.findByText('Attached “bowline.txt”.')).toBeInTheDocument();
    const list = files.getByRole('list');
    expect(within(list).getByText('bowline.txt')).toBeInTheDocument();
    expect(within(list).getByText(/^20 bytes/)).toBeInTheDocument();
    const stored = await listAttachments(knots.id);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ name: 'bowline.txt', type: 'text/plain', size: 20, courseId: knots.id });

    await user.click(files.getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('button', { name: 'Files (1) for Knot Tying' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Files (0) for Birdwatching Basics' })).toBeInTheDocument();
  });

  it('refuses a file over the size limit, says which one, and does not list it', async () => {
    const { knots } = seed();
    const { user } = open();
    const files = await openFiles(user, 'Knot Tying');
    const huge = new File(['x'], 'lecture-video.mp4', { type: 'video/mp4' });
    Object.defineProperty(huge, 'size', { value: MAX_ATTACHMENT_BYTES + 1 });
    const fine = new File(['notes'], 'notes.txt', { type: 'text/plain' });

    await user.upload(files.getByLabelText('Add files'), [huge, fine]);

    expect(await files.findByText(/“?"?lecture-video\.mp4"?”? is larger than 20 MB and was not attached\./)).toBeInTheDocument();
    expect(files.getByText('Attached “notes.txt”.')).toBeInTheDocument();
    expect(files.getByRole('button', { name: 'Download notes.txt' })).toBeInTheDocument();
    expect(files.queryByRole('button', { name: /lecture-video\.mp4/ })).not.toBeInTheDocument();
    expect((await listAttachments(knots.id)).map(a => a.name)).toEqual(['notes.txt']);
  });

  it('never shows a file as attached when the device fails to store it', async () => {
    const { knots } = seed();
    const { user } = open();
    const files = await openFiles(user, 'Knot Tying');
    await files.findByText(/No files are attached to this offering yet/);
    vi.spyOn(globalThis.IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new Error('The quota has been exceeded.');
    });

    await user.upload(files.getByLabelText('Add files'), new File(['how to tie a bowline'], 'bowline.txt', { type: 'text/plain' }));

    expect(await files.findByText(/“bowline\.txt” was not attached: The quota has been exceeded\./)).toBeInTheDocument();
    expect(files.queryByText(/^Attached “/)).not.toBeInTheDocument();
    expect(files.getByText(/No files are attached to this offering yet/)).toBeInTheDocument();
    expect(await listAttachments(knots.id)).toHaveLength(0);
    await user.click(files.getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('button', { name: 'Files (0) for Knot Tying' })).toBeInTheDocument();
  });

  it('downloads a file with its own name and type', async () => {
    const { knots } = seed();
    await saveAttachment(knots.id, new File(['how to tie a bowline'], 'bowline.txt', { type: 'text/plain' }));
    const { user } = open();
    const files = await openFiles(user, 'Knot Tying');

    await user.click(await files.findByRole('button', { name: 'Download bowline.txt' }));

    await waitFor(() => expect(clicked).toHaveLength(1));
    expect(clicked[0].download).toBe('bowline.txt');
    expect(clicked[0].href).toBe('blob:test-file');
    const blob = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
    expect(blob.size).toBe(20);
    expect(blob.type).toBe('text/plain');
  });

  it('explains when a file cannot be handed over for download', async () => {
    const { knots } = seed();
    await saveAttachment(knots.id, new File(['how to tie a bowline'], 'bowline.txt', { type: 'text/plain' }));
    vi.mocked(URL.createObjectURL).mockImplementation(() => { throw new Error('This device blocked the download.'); });
    const { user } = open();
    const files = await openFiles(user, 'Knot Tying');

    await user.click(await files.findByRole('button', { name: 'Download bowline.txt' }));

    expect(await files.findByText(/“bowline\.txt” could not be downloaded: This device blocked the download\./)).toBeInTheDocument();
    expect(clicked).toHaveLength(0);
  });

  it('deletes a file only after confirmation', async () => {
    const { knots } = seed();
    await saveAttachment(knots.id, new File(['how to tie a bowline'], 'bowline.txt', { type: 'text/plain' }));
    const { user } = open();
    const files = await openFiles(user, 'Knot Tying');

    await user.click(await files.findByRole('button', { name: 'Delete bowline.txt' }));
    await user.click(within(dialog('Delete this file?')).getByRole('button', { name: 'Cancel' }));
    expect(await listAttachments(knots.id)).toHaveLength(1);
    expect(files.getByText('bowline.txt')).toBeInTheDocument();

    await user.click(files.getByRole('button', { name: 'Delete bowline.txt' }));
    await user.click(within(dialog('Delete this file?')).getByRole('button', { name: 'Delete file' }));

    expect(await files.findByText('Deleted “bowline.txt”.')).toBeInTheDocument();
    expect(files.getByText(/No files are attached to this offering yet/)).toBeInTheDocument();
    expect(await listAttachments(knots.id)).toHaveLength(0);
  });

  it('keeps a file listed, and says so, when the device fails to delete it', async () => {
    const { knots } = seed();
    await saveAttachment(knots.id, new File(['how to tie a bowline'], 'bowline.txt', { type: 'text/plain' }));
    const { user } = open();
    const files = await openFiles(user, 'Knot Tying');
    await user.click(await files.findByRole('button', { name: 'Delete bowline.txt' }));
    vi.spyOn(globalThis.IDBObjectStore.prototype, 'delete').mockImplementation(() => {
      throw new Error('The file store is locked.');
    });
    await user.click(within(dialog('Delete this file?')).getByRole('button', { name: 'Delete file' }));

    expect(await files.findByText(/“bowline\.txt” was not deleted: The file store is locked\./)).toBeInTheDocument();
    expect(files.queryByText(/^Deleted/)).not.toBeInTheDocument();
    expect(files.getByRole('button', { name: 'Download bowline.txt' })).toBeInTheDocument();
    expect(await listAttachments(knots.id)).toHaveLength(1);
  });

  it('says plainly when the device has no file storage, instead of showing an empty list', async () => {
    seed();
    vi.stubGlobal('indexedDB', undefined);
    const { user } = open();
    // Without file storage the buttons carry no count.
    await user.click(screen.getByRole('button', { name: 'Files for Knot Tying' }));
    const files = within(dialog('Files for “Knot Tying”'));

    expect(await files.findByText('The files for this offering could not be read.')).toBeInTheDocument();
    expect(files.getByText(/File storage is not available on this device\./)).toBeInTheDocument();
    expect(files.queryByText(/No files are attached/)).not.toBeInTheDocument();

    await user.upload(files.getByLabelText('Add files'), new File(['x'], 'x.txt', { type: 'text/plain' }));
    expect(await files.findByText(/“x\.txt” was not attached: File storage is not available on this device\./)).toBeInTheDocument();
    expect(files.queryByText(/^Attached “/)).not.toBeInTheDocument();
  });
});
