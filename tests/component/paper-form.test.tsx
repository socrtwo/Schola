import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PaperForm from '../../src/components/PaperForm';
import { formatDate, localISODate } from '../../src/domain/text';
import { addCourse, setCourseArchived } from '../../src/store/courses';
import { getDb, initialize, mutate } from '../../src/store/db';
import { setStorageForTests } from '../../src/store/kv';
import { renderScreen } from '../helpers/render';
import { FlakyStorage } from '../helpers/storage';

/** A made-up school with three classes on offer and one that has been archived. */
function seed() {
  initialize('own');
  return mutate(db => {
    Object.assign(db.settings, {
      orgName: 'Maple Hollow Learning Circle',
      orgTagline: 'Classes for curious adults',
      helpPhone: '(555) 555-0100',
      termLabel: 'Spring Term',
      mailingAddress: 'Maple Hollow Learning Circle\nAttn: Registrar\n1 Example Road\nTestville, OH 44101',
    });
    addCourse(db, {
      code: 'BW-1', title: 'Birdwatching Basics', instructor: 'Ima Teacher', day: 'Tuesday', time: '10:00 AM',
      capacity: 10, feeCents: 8500,
    });
    addCourse(db, {
      code: 'KN-2', title: 'Knot Tying', day: 'Wednesday', time: '2:00 PM', capacity: 2, feeCents: 4050, format: 'workshop',
    });
    addCourse(db, { code: 'SG-3', title: 'Community Singalong', day: 'Friday', capacity: 30, feeCents: 0 });
    const old = addCourse(db, { code: 'OLD-9', title: 'Last Year’s Class', day: 'Monday', capacity: 5, feeCents: 2000 });
    setCourseArchived(db, old.id, true);
  });
}

const open = () => renderScreen(<PaperForm />, { route: '/paper-form', dataset: 'own' });
/** The printable sheet itself (everything else on the page is hidden on paper). */
const sheet = () => screen.getByRole('article', { name: 'Registration form (print preview)' });
const classRow = (title: string) => within(sheet()).getByRole('rowheader', { name: new RegExp(`^${title}`) }).closest('tr')!;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Blank Paper Form', () => {
  it('is named like its menu entry and has one main heading', () => {
    seed();
    open();
    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent(/^Blank Paper Form$/);
  });

  it('lists the classes on offer with their day, time and fee from the database, and leaves out archived ones', () => {
    seed();
    open();
    const table = within(sheet()).getByRole('table', { name: /Classes open for registration/ });
    expect(within(table).getAllByRole('columnheader').map(th => th.textContent)).toEqual(['Tick to choose', 'Code', 'Class', 'Day and time', 'Fee']);
    expect(within(table).getAllByRole('rowheader').map(th => th.querySelector('span')!.textContent))
      .toEqual(['Birdwatching Basics', 'Knot Tying', 'Community Singalong']);

    const birds = classRow('Birdwatching Basics');
    expect(birds).toHaveTextContent('BW-1');
    expect(birds).toHaveTextContent('With Ima Teacher · Course');
    expect(birds).toHaveTextContent('Tuesday · 10:00 AM');
    expect(within(birds).getAllByRole('cell').at(-1)).toHaveTextContent(/^\$85$/);

    const knots = classRow('Knot Tying');
    expect(knots).toHaveTextContent('Workshop');
    expect(knots).toHaveTextContent('Wednesday · 2:00 PM');
    expect(within(knots).getAllByRole('cell').at(-1)).toHaveTextContent(/^\$40\.50$/);

    const songs = classRow('Community Singalong');
    expect(songs).toHaveTextContent('Friday');
    expect(within(songs).getAllByRole('cell').at(-1)).toHaveTextContent(/^Free$/);

    expect(sheet()).not.toHaveTextContent('Last Year’s Class');
    expect(sheet()).toHaveTextContent('Total for the classes ticked');
  });

  it('prints the school’s name, term, address and phone number from Settings', () => {
    seed();
    open();
    const page = sheet();
    expect(page).toHaveTextContent('Maple Hollow Learning Circle');
    expect(page).toHaveTextContent('Classes for curious adults');
    expect(within(page).getByRole('heading', { name: 'Registration Form' })).toBeInTheDocument();
    expect(page).toHaveTextContent('Spring Term');
    expect(page).toHaveTextContent('Make checks payable to Maple Hollow Learning Circle.');
    expect(page).toHaveTextContent('Questions? Call (555) 555-0100.');
    expect(within(page).getByRole('heading', { name: 'Mail this form to' })).toBeInTheDocument();
    expect(page).toHaveTextContent('Attn: Registrar');
    expect(page).toHaveTextContent('1 Example Road');
    expect(page).toHaveTextContent('Testville, OH 44101');
    expect(page).toHaveTextContent(`Form printed ${formatDate(localISODate())}`);
    expect(screen.queryByText(/Not set, so not printed/)).not.toBeInTheDocument();
  });

  it('leaves out whatever Settings does not have, instead of printing a blank or an invented value', () => {
    initialize('own');
    mutate(db => {
      db.settings.orgTagline = '';
      addCourse(db, { title: 'Knot Tying', day: 'Wednesday', capacity: 2, feeCents: 4050 });
    });
    open();
    const page = sheet();
    expect(page).not.toHaveTextContent(/Make checks payable/);
    expect(page).not.toHaveTextContent(/Questions\? Call/);
    expect(within(page).queryByRole('heading', { name: 'Mail this form to' })).not.toBeInTheDocument();
    expect(page).toHaveTextContent('return this form with your payment.');
    expect(page).not.toHaveTextContent(/Schola|Academy|555|Main Street/);
    // No class has a catalog code, so there is no empty "Code" column either.
    expect(within(page).getAllByRole('columnheader').map(th => th.textContent)).toEqual(['Tick to choose', 'Class', 'Day and time', 'Fee']);
    // Staff are told what is missing, and where it is set.
    expect(screen.getByText('Not set, so not printed: school or program name, current term, mailing address, help phone number.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
  });

  it('has blanks for the person’s details, a payment section and a signature line', () => {
    seed();
    open();
    const page = sheet();
    expect(within(page).getByRole('heading', { name: 'Your information' })).toBeInTheDocument();
    for (const blank of ['First name', 'Last name', 'Date of birth (optional)', 'Street address', 'City', 'State', 'ZIP', 'Phone', 'Email', 'Signature', 'Date']) {
      expect(within(page).getByText(blank, { exact: true })).toBeInTheDocument();
    }
    expect(within(page).getByRole('heading', { name: 'Payment' })).toBeInTheDocument();
    expect(page).toHaveTextContent('Check enclosed — check number');
    expect(page).toHaveTextContent('Cash (in person only)');
    expect(page).toHaveTextContent('Please call me about paying by card');
    expect(page).toHaveTextContent('Amount enclosed: $');
    expect(page).toHaveTextContent(/keep it as a credit.*it is a donation/);
    // A sheet of paper has nothing to press or type into.
    expect(within(page).queryAllByRole('button')).toHaveLength(0);
    expect(within(page).queryAllByRole('textbox')).toHaveLength(0);
    expect(within(page).queryAllByRole('checkbox')).toHaveLength(0);
    expect(within(page).queryAllByRole('link')).toHaveLength(0);
  });

  it('prints when “Print form” is pressed', async () => {
    seed();
    const print = vi.fn();
    vi.stubGlobal('print', print);
    const { user } = open();
    await user.click(screen.getByRole('button', { name: 'Print form' }));
    expect(print).toHaveBeenCalledTimes(1);
  });

  it('links to the screen for typing in a completed form', () => {
    seed();
    open();
    expect(screen.getByRole('link', { name: 'Enter a completed paper form' })).toHaveAttribute('href', '/register?mode=paper');
  });

  it('warns when there are no classes to list, and says where to add them', () => {
    initialize('own');
    open();
    expect(screen.getByText('There are no active offerings')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Offerings' })).toHaveAttribute('href', '/offerings');
    expect(sheet()).toHaveTextContent('No classes are open for registration.');
    expect(within(sheet()).queryByRole('table')).not.toBeInTheDocument();
  });

  it('follows the database: a class added or archived elsewhere appears on or leaves the form', async () => {
    seed();
    open();
    expect(sheet()).not.toHaveTextContent('Beginning Whittling');
    const knots = getDb().courses.find(c => c.title === 'Knot Tying')!;
    mutate(db => {
      addCourse(db, { code: 'WH-4', title: 'Beginning Whittling', day: 'Thursday', capacity: 8, feeCents: 6000 });
      setCourseArchived(db, knots.id, true);
    });
    await screen.findByText('Beginning Whittling');
    expect(classRow('Beginning Whittling')).toHaveTextContent('Thursday');
    expect(sheet()).not.toHaveTextContent('Knot Tying');
  });
});

describe('Blank Paper Form: details printed on the form', () => {
  it('shows a change in the preview straight away, and stores it only when saved', async () => {
    seed();
    const { user } = open();
    const term = screen.getByLabelText(/^Current term/);
    expect(term).toHaveValue('Spring Term');
    await user.clear(term);
    await user.type(term, 'Autumn Term');

    expect(sheet()).toHaveTextContent('Autumn Term');
    expect(sheet()).not.toHaveTextContent('Spring Term');
    expect(screen.getByText(/Not saved yet\./)).toBeInTheDocument();
    expect(getDb().settings.termLabel).toBe('Spring Term');

    await user.click(screen.getByRole('button', { name: 'Save details' }));
    expect(await screen.findByText('Form details saved. They are also used on the registration page.')).toBeInTheDocument();
    expect(getDb().settings.termLabel).toBe('Autumn Term');
    // The other details are untouched.
    expect(getDb().settings).toMatchObject({ orgName: 'Maple Hollow Learning Circle', helpPhone: '(555) 555-0100', orgTagline: 'Classes for curious adults' });
    expect(screen.getByText('The preview below matches the saved settings.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo changes' })).not.toBeInTheDocument();
  });

  it('“Undo changes” puts back what is saved', async () => {
    seed();
    const { user } = open();
    await user.type(screen.getByLabelText(/^Help phone number/), '9');
    expect(sheet()).toHaveTextContent('Questions? Call (555) 555-01009.');
    await user.click(screen.getByRole('button', { name: 'Undo changes' }));
    expect(screen.getByLabelText(/^Help phone number/)).toHaveValue('(555) 555-0100');
    expect(sheet()).toHaveTextContent('Questions? Call (555) 555-0100.');
    expect(getDb().settings.helpPhone).toBe('(555) 555-0100');
  });

  it('says so, rather than doing nothing, when “Save details” is pressed with nothing changed', async () => {
    seed();
    const { user } = open();
    await user.click(screen.getByRole('button', { name: 'Save details' }));
    expect(await screen.findByText('Nothing to save: these details already match what is saved.')).toBeInTheDocument();
    expect(screen.queryByText(/Form details saved/)).not.toBeInTheDocument();
  });

  it('when the device refuses the save, shows no success message and keeps what was typed', async () => {
    const storage = new FlakyStorage();
    setStorageForTests(storage);
    seed();
    const { user } = open();
    const name = screen.getByLabelText(/^School or program name/);
    await user.clear(name);
    await user.type(name, 'Maple Hollow Lifelong Learning');
    storage.quotaChars = 0;

    await user.click(screen.getByRole('button', { name: 'Save details' }));

    expect(screen.queryByText(/Form details saved/)).not.toBeInTheDocument();
    expect(screen.getByText(/Nothing was saved: this device's storage is full or refused the change/)).toBeInTheDocument();
    expect(name).toHaveValue('Maple Hollow Lifelong Learning');
    expect(screen.getByText(/Not saved yet\./)).toBeInTheDocument();
    expect(getDb().settings.orgName).toBe('Maple Hollow Learning Circle');
  });
});
