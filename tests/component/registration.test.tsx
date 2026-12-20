import { act, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Registration from '../../src/components/Registration';
import {
  IDLE_COUNTDOWN_MS, IDLE_WARNING_MS, SUCCESS_RETURN_MS,
} from '../../src/components/registration/useInactivity';
import { localISODate } from '../../src/domain/text';
import type { Enrollment } from '../../src/domain/types';
import { addCourse, setCourseArchived } from '../../src/store/courses';
import { getDb, getStatus, initialize, mutate, storageKey } from '../../src/store/db';
import { enroll } from '../../src/store/enrollments';
import { setStorageForTests } from '../../src/store/kv';
import { addStudent } from '../../src/store/students';
import { renderScreen } from '../helpers/render';
import { FlakyStorage } from '../helpers/storage';

type User = ReturnType<typeof renderScreen>['user'];

/** A small made-up school: two paid classes (one with only two seats) and a free one. */
function seed() {
  if (getStatus() === 'uninitialized') initialize('own');
  return mutate(db => {
    Object.assign(db.settings, {
      orgName: 'Maple Hollow Learning Circle',
      orgTagline: 'Classes for curious adults',
      helpPhone: '(555) 555-0100',
      termLabel: 'Spring Term',
      defaultState: 'OH',
    });
    const birds = addCourse(db, {
      code: 'BW-1', title: 'Birdwatching Basics', instructor: 'Ima Teacher', day: 'Tuesday', time: '10:00 AM',
      location: 'Room 1', capacity: 10, feeCents: 8500,
    });
    const knots = addCourse(db, {
      code: 'KN-2', title: 'Knot Tying', day: 'Wednesday', time: '2:00 PM', location: 'Workshop',
      capacity: 2, feeCents: 4050,
    });
    const songs = addCourse(db, { code: 'SG-3', title: 'Community Singalong', capacity: 30, feeCents: 0 });
    return { birds, knots, songs };
  });
}

/** Two made-up people take the two seats in Knot Tying. */
function fillKnotTying() {
  mutate(db => {
    const knots = db.courses.find(c => c.title === 'Knot Tying')!;
    for (const first of ['Una', 'Dos']) {
      const s = addStudent(db, { firstName: first, lastName: 'Seatholder', email: `${first.toLowerCase()}@example.org` });
      enroll(db, s.id, knots.id);
    }
  });
}

/** The page's single main heading (fails when a step shows none, or more than one). */
function h1(): HTMLElement {
  const all = screen.getAllByRole('heading', { level: 1 });
  expect(all).toHaveLength(1);
  return all[0];
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const checkbox = (name: string | RegExp) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
const radio = (name: string | RegExp) => screen.getByRole('radio', { name }) as HTMLInputElement;
const field = (label: string | RegExp) => screen.getByLabelText(label) as HTMLInputElement;

const openPublic = () => renderScreen(<Registration />, { route: '/register', dataset: 'own' });
const openPaper = () => renderScreen(<Registration />, { route: '/register?mode=paper', dataset: 'own' });

interface Person { first: string; last: string; dob?: string; email?: string; phone?: string }

async function fillPersonal(user: User, p: Person) {
  await user.type(field('First name'), p.first);
  await user.type(field('Last name'), p.last);
  if (p.dob) await user.type(field(/^Date of birth/), p.dob);
  await user.click(button('Continue'));
}

async function fillContact(user: User, p: Person) {
  if (p.email) await user.type(field(/^Email address/), p.email);
  if (p.phone) await user.type(field(/^Phone number/), p.phone);
  await user.click(button('Continue'));
}

async function chooseClasses(user: User, titles: string[]) {
  for (const title of titles) await user.click(checkbox(title));
  await user.click(button('Continue'));
}

/** Welcome → review, the way a person would do it. Leaves the wizard on the review step. */
async function toReview(user: User, p: Person, titles: string[]) {
  await user.click(button(/^(Start registration|Begin entry)$/));
  await fillPersonal(user, p);
  await fillContact(user, p);
  await chooseClasses(user, titles);
  expect(h1()).toHaveTextContent(/review/i);
}

const PAT: Person = { first: 'Pat', last: 'Example', email: 'pat@example.org', phone: '555-555-0142' };

const enrollmentsOf = (studentId: string): Enrollment[] =>
  getDb().enrollments.filter(e => e.studentId === studentId && e.status === 'enrolled');

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/* ------------------------------------------------------------------ */

describe('public registration: the main flow', () => {
  it('goes welcome → about you → contact → classes → review → saved, and stores exactly what was entered', async () => {
    const { birds, knots } = seed();
    const { user } = openPublic();

    expect(h1()).toHaveTextContent('Welcome to Maple Hollow Learning Circle');
    expect(screen.getByText('Registration for Spring Term')).toBeInTheDocument();
    await user.click(button('Start registration'));

    expect(h1()).toHaveTextContent('About you');
    expect(h1()).toHaveFocus();
    expect(screen.getByText('Step 1 of 5: About you')).toBeInTheDocument();
    await user.type(field('First name'), 'Pat');
    await user.type(field('Last name'), 'Example');
    await user.type(field(/^Date of birth/), '1950-03-04');
    await user.click(button('Continue'));

    expect(h1()).toHaveTextContent('How can we reach you?');
    expect(h1()).toHaveFocus();
    await user.type(field(/^Email address/), 'pat@example.org');
    await user.type(field(/^Phone number/), '555-555-0142');
    await user.type(field('Street address'), '12 Example Lane');
    await user.type(field('City'), 'Testville');
    expect(field('State')).toHaveValue('OH'); // the organisation's usual state, from Settings
    await user.type(field('ZIP code'), '44101');
    await user.click(button('Continue'));

    expect(h1()).toHaveTextContent('Choose your classes');
    expect(h1()).toHaveFocus();
    expect(checkbox('Birdwatching Basics')).toHaveAccessibleDescription(/With Ima Teacher.*Tuesday · 10:00 AM.*Room 1.*\$85.*10 seats left/);
    await user.click(checkbox('Birdwatching Basics'));
    await user.click(checkbox('Knot Tying'));
    expect(screen.getByText('2 classes chosen')).toBeInTheDocument();
    expect(screen.getByText('Total $125.50')).toBeInTheDocument();
    await user.click(button('Continue'));

    expect(h1()).toHaveTextContent('Please review');
    expect(h1()).toHaveFocus();
    const review = screen.getByRole('main');
    expect(review).toHaveTextContent('Pat Example');
    expect(review).toHaveTextContent('Mar 4, 1950');
    expect(review).toHaveTextContent('pat@example.org');
    expect(review).toHaveTextContent('(555) 555-0142');
    expect(review).toHaveTextContent('12 Example Lane, Testville, OH 44101');
    expect(review).toHaveTextContent('Total fees$125.50');
    // Nothing is stored until the person submits.
    expect(getDb().students).toHaveLength(0);
    expect(getDb().registrations).toHaveLength(0);

    await user.click(button('Submit registration'));

    expect(h1()).toHaveTextContent('You’re registered!');
    expect(h1()).toHaveFocus();

    const db = getDb();
    expect(db.students).toHaveLength(1);
    const [pat] = db.students;
    expect(pat).toMatchObject({
      firstName: 'Pat', lastName: 'Example', dob: '1950-03-04', email: 'pat@example.org', phone: '(555) 555-0142',
      street: '12 Example Lane', city: 'Testville', state: 'OH', zip: '44101', source: 'registration',
    });
    expect(db.registrations).toHaveLength(1);
    const [reg] = db.registrations;
    expect(reg).toMatchObject({
      mode: 'online', studentId: pat.id, studentName: 'Pat Example', email: 'pat@example.org',
      courseIds: [birds.id, knots.id], expectedCents: 12550, amountEnclosedCents: 0,
      paymentMethod: 'none', paymentIds: [], studentMatch: 'new', confirmationSent: false,
    });
    expect(db.enrollments.map(e => ({ studentId: e.studentId, courseId: e.courseId, feeCents: e.feeCents, status: e.status, registrationId: e.registrationId })))
      .toEqual([
        { studentId: pat.id, courseId: birds.id, feeCents: 8500, status: 'enrolled', registrationId: reg.id },
        { studentId: pat.id, courseId: knots.id, feeCents: 4050, status: 'enrolled', registrationId: reg.id },
      ]);
    // Self-service never records money: staff do that when it arrives.
    expect(db.payments).toHaveLength(0);

    // The confirmation shows what was stored.
    const done = screen.getByRole('main');
    expect(done).toHaveTextContent(reg.confirmationCode);
    expect(done).toHaveTextContent('Birdwatching Basics');
    expect(done).toHaveTextContent('Knot Tying');
    expect(done).toHaveTextContent('Total fees$125.50');
    expect(done).toHaveTextContent('Amount due $125.50');
    expect(done).toHaveTextContent(/You have not paid yet/);
    expect(done).toHaveTextContent('Questions? Call us at (555) 555-0100');
  });

  it('never shows the staff-only fields (who is this, payment) on the public screen', async () => {
    seed();
    mutate(db => { addStudent(db, { firstName: 'Pat', lastName: 'Example', email: 'other.pat@example.org', phone: '555-555-0199' }); });
    const { user } = openPublic();
    await toReview(user, PAT, ['Birdwatching Basics']);

    expect(screen.queryByText(/How was it paid/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Amount enclosed/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Check number/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Already in the directory/)).not.toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    // Another person's details are not reachable from the public screen.
    expect(document.body).not.toHaveTextContent('other.pat@example.org');
    expect(screen.queryByText(/Staff entry/)).not.toBeInTheDocument();
    expect(screen.getByText('You do not pay now')).toBeInTheDocument();
  });

  it('lets the person go back from the review, change one thing, and return with everything else kept', async () => {
    seed();
    const { user } = openPublic();
    await toReview(user, PAT, ['Birdwatching Basics']);

    await user.click(button('Change contact details'));
    expect(h1()).toHaveTextContent('How can we reach you?');
    expect(field(/^Email address/)).toHaveValue('pat@example.org');
    await user.clear(field(/^Email address/));
    await user.type(field(/^Email address/), 'pat.new@example.org');
    await user.click(button('Return to review'));

    expect(h1()).toHaveTextContent('Please review');
    expect(screen.getByRole('main')).toHaveTextContent('pat.new@example.org');
    await user.click(button('Submit registration'));
    expect(h1()).toHaveTextContent('You’re registered!');
    expect(getDb().students[0]).toMatchObject({ firstName: 'Pat', email: 'pat.new@example.org' });
  });

  it('can be worked from the keyboard: Enter moves on, and going back keeps every answer', async () => {
    seed();
    const { user } = openPublic();
    await user.click(button('Start registration'));
    await user.type(field('First name'), 'Pat');
    await user.type(field('Last name'), 'Example{Enter}');
    expect(h1()).toHaveTextContent('How can we reach you?');
    await user.type(field(/^Phone number/), '5555550142{Enter}');
    expect(h1()).toHaveTextContent('Choose your classes');

    await user.click(button('Back'));
    expect(h1()).toHaveTextContent('How can we reach you?');
    expect(h1()).toHaveFocus();
    expect(field(/^Phone number/)).toHaveValue('5555550142');
    await user.click(button('Back'));
    expect(field('First name')).toHaveValue('Pat');
    await user.click(button('Back to start'));
    expect(h1()).toHaveTextContent(/^Welcome/);
    await user.click(button('Start registration'));
    expect(field('First name')).toHaveValue('Pat');
    expect(field('Last name')).toHaveValue('Example');

    await user.click(button('Continue'));
    await user.click(button('Continue'));
    await chooseClasses(user, ['Birdwatching Basics']);
    await user.click(button('Submit registration'));
    expect(h1()).toHaveTextContent('You’re registered!');
    // The phone number is stored in one format however it was typed.
    expect(getDb().students[0]).toMatchObject({ firstName: 'Pat', lastName: 'Example', phone: '(555) 555-0142' });
    expect(getDb().registrations[0].phone).toBe('(555) 555-0142');
  });

  it('records a free class with nothing owed', async () => {
    const { songs } = seed();
    const { user } = openPublic();
    await toReview(user, PAT, ['Community Singalong']);
    expect(screen.getByText('There is no fee for the classes you chose.')).toBeInTheDocument();
    await user.click(button('Submit registration'));

    expect(h1()).toHaveTextContent('You’re registered!');
    expect(getDb().registrations[0]).toMatchObject({ courseIds: [songs.id], expectedCents: 0, amountEnclosedCents: 0 });
    expect(screen.getByText('There is no fee for these classes.')).toBeInTheDocument();
    expect(screen.queryByText(/Amount due/)).not.toBeInTheDocument();
  });

  it('offers the confirmation by email and text, notes on the registration that it was sent, and prints', async () => {
    seed();
    const print = vi.fn();
    vi.stubGlobal('print', print);
    const { user } = openPublic();
    await toReview(user, PAT, ['Birdwatching Basics']);
    await user.click(button('Submit registration'));
    const reg = getDb().registrations[0];

    const email = screen.getByRole('link', { name: 'Email confirmation' }) as HTMLAnchorElement;
    const href = decodeURIComponent(email.getAttribute('href')!);
    expect(href).toMatch(/^mailto:pat@example\.org\?subject=Maple Hollow Learning Circle: registration confirmed/);
    expect(href).toContain(`Confirmation code: ${reg.confirmationCode}`);
    expect(href).toContain('Birdwatching Basics');
    expect(href).toContain('Total fees: $85.00');
    const text = screen.getByRole('link', { name: 'Text confirmation' });
    expect(decodeURIComponent(text.getAttribute('href')!)).toMatch(new RegExp(`^sms:5555550142\\?&body=.*Code ${reg.confirmationCode}.*Balance due \\$85\\.00`));

    expect(reg.confirmationSent).toBe(false);
    // The link opens the mail app (which jsdom cannot do); the screen notes that it was used.
    email.addEventListener('click', e => e.preventDefault());
    await user.click(email);
    expect(getDb().registrations[0].confirmationSent).toBe(true);
    expect(screen.getByText('Noted on the registration: confirmation sent.')).toBeInTheDocument();

    await user.click(button('Print this confirmation'));
    expect(print).toHaveBeenCalledTimes(1);
  });
});

/* ------------------------------------------------------------------ */

describe('organisation details', () => {
  it('come from Settings', async () => {
    seed();
    openPublic();
    expect(screen.getByRole('banner')).toHaveTextContent('Maple Hollow Learning Circle');
    expect(screen.getByRole('banner')).toHaveTextContent('Class registration · Spring Term');
    const help = screen.getByRole('link', { name: 'Need help? Call (555) 555-0100' });
    expect(help).toHaveAttribute('href', 'tel:5555550100');
    expect(screen.getByRole('contentinfo')).toHaveTextContent('Maple Hollow Learning Circle · Classes for curious adults');
  });

  it('are left out, not invented, when Settings is empty', async () => {
    initialize('own');
    mutate(db => {
      db.settings.orgTagline = '';
      addCourse(db, { title: 'Knot Tying', capacity: 2, feeCents: 4050 });
    });
    openPublic();
    expect(h1()).toHaveTextContent(/^Welcome$/);
    expect(screen.getByRole('banner')).toHaveTextContent(/^Class registration$/);
    expect(screen.queryByText(/Need help/)).not.toBeInTheDocument();
    expect(screen.queryByText(/call us/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Registration for/)).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/Schola Academy|555/);
  });
});

/* ------------------------------------------------------------------ */

describe('checking what was typed', () => {
  it('asks for both names, next to each box, and moves the keyboard to the first one', async () => {
    seed();
    const { user } = openPublic();
    await user.click(button('Start registration'));
    await user.click(button('Continue'));

    expect(h1()).toHaveTextContent('About you');
    expect(field('First name')).toHaveFocus();
    expect(field('First name')).toHaveAttribute('aria-invalid', 'true');
    expect(field('First name')).toHaveAccessibleDescription('Please enter your first name.');
    expect(field('Last name')).toHaveAccessibleDescription('Please enter your last name.');
    expect(screen.getByText('Please check the 2 items marked below.')).toBeInTheDocument();

    await user.type(field('First name'), 'Pat');
    expect(field('First name')).not.toHaveAttribute('aria-invalid');
    await user.click(button('Continue'));
    // Still on the same step, with what was typed kept, and now at the remaining problem.
    expect(h1()).toHaveTextContent('About you');
    expect(field('First name')).toHaveValue('Pat');
    expect(field('Last name')).toHaveFocus();
    expect(screen.getByText('Please check the item marked below.')).toBeInTheDocument();
  });

  it('refuses a date of birth that is not in the past', async () => {
    seed();
    const { user } = openPublic();
    await user.click(button('Start registration'));
    await user.type(field('First name'), 'Pat');
    await user.type(field('Last name'), 'Example');
    await user.type(field(/^Date of birth/), '2999-01-01');
    await user.click(button('Continue'));

    expect(h1()).toHaveTextContent('About you');
    expect(field(/^Date of birth/)).toHaveFocus();
    expect(field(/^Date of birth/)).toHaveAccessibleDescription(/The date of birth must be a date in the past\./);
  });

  it('needs an email address or a phone number, and checks the ones given', async () => {
    seed();
    const { user } = openPublic();
    await user.click(button('Start registration'));
    await fillPersonal(user, PAT);

    await user.click(button('Continue'));
    expect(h1()).toHaveTextContent('How can we reach you?');
    expect(screen.getByText(/Please enter an email address or a phone number/)).toBeInTheDocument();
    expect(field(/^Email address/)).toHaveFocus();
    expect(field(/^Email address/)).toHaveAttribute('aria-invalid', 'true');

    await user.type(field(/^Email address/), 'pat-at-example');
    await user.type(field(/^Phone number/), '555-0142');
    await user.type(field('ZIP code'), '4410');
    await user.click(button('Continue'));
    expect(h1()).toHaveTextContent('How can we reach you?');
    expect(field(/^Email address/)).toHaveFocus();
    expect(field(/^Email address/)).toHaveAccessibleDescription(/That email address does not look right/);
    expect(field(/^Phone number/)).toHaveAccessibleDescription(/full phone number with its area code/);
    expect(field('ZIP code')).toHaveAccessibleDescription(/A ZIP code has 5 digits/);
    // What was typed is still there to correct.
    expect(field(/^Email address/)).toHaveValue('pat-at-example');
    expect(field(/^Phone number/)).toHaveValue('555-0142');

    // A phone number alone is enough.
    await user.clear(field(/^Email address/));
    await user.clear(field(/^Phone number/));
    await user.type(field(/^Phone number/), '555-555-0142');
    await user.clear(field('ZIP code'));
    await user.click(button('Continue'));
    expect(h1()).toHaveTextContent('Choose your classes');
  });

  it('needs at least one class', async () => {
    seed();
    const { user } = openPublic();
    await user.click(button('Start registration'));
    await fillPersonal(user, PAT);
    await fillContact(user, PAT);

    await user.click(button('Continue'));
    expect(h1()).toHaveTextContent('Choose your classes');
    expect(screen.getByText('Please choose at least one class.')).toBeInTheDocument();
    expect(checkbox('Birdwatching Basics')).toHaveFocus();
    expect(getDb().registrations).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */

describe('who is who', () => {
  it('registers two different people who share a name as two separate people', async () => {
    const { birds } = seed();
    const { user } = openPublic();

    await toReview(user, { first: 'Pat', last: 'Example', email: 'pat.one@example.org', phone: '555-555-0101' }, ['Birdwatching Basics']);
    await user.click(button('Submit registration'));
    expect(h1()).toHaveTextContent('You’re registered!');

    await user.click(button('Register another person'));
    expect(h1()).toHaveTextContent(/^Welcome/);
    await toReview(user, { first: 'Pat', last: 'Example', email: 'pat.two@example.org', phone: '555-555-0102' }, ['Birdwatching Basics']);
    // The first Pat's details are not shown to the second.
    expect(document.body).not.toHaveTextContent('pat.one@example.org');
    await user.click(button('Submit registration'));
    expect(h1()).toHaveTextContent('You’re registered!');

    const db = getDb();
    expect(db.students).toHaveLength(2);
    const [one, two] = db.students;
    expect(one.id).not.toBe(two.id);
    expect(one).toMatchObject({ firstName: 'Pat', lastName: 'Example', email: 'pat.one@example.org', phone: '(555) 555-0101' });
    expect(two).toMatchObject({ firstName: 'Pat', lastName: 'Example', email: 'pat.two@example.org', phone: '(555) 555-0102' });

    expect(db.registrations).toHaveLength(2);
    const [first, second] = db.registrations;
    expect(first.studentId).toBe(one.id);
    expect(second.studentId).toBe(two.id);
    expect(first.studentMatch).toBe('new');
    expect(second.studentMatch).toBe('new');
    expect(first.confirmationCode).not.toBe(second.confirmationCode);
    // Each has their own seat in the class.
    expect(enrollmentsOf(one.id).map(e => e.courseId)).toEqual([birds.id]);
    expect(enrollmentsOf(two.id).map(e => e.courseId)).toEqual([birds.id]);
  });

  it('adds to the existing record when a returning person gives the same name AND the same email address', async () => {
    const { birds, knots } = seed();
    const { user } = openPublic();
    await toReview(user, PAT, ['Birdwatching Basics']);
    await user.click(button('Submit registration'));
    await user.click(button('Register another person'));

    // Same name, same email (typed in capitals), a different phone number.
    await toReview(user, { first: 'pat', last: 'EXAMPLE', email: 'PAT@example.org' }, ['Knot Tying']);
    await user.click(button('Submit registration'));
    expect(h1()).toHaveTextContent('You’re registered!');

    const db = getDb();
    expect(db.students).toHaveLength(1);
    const [pat] = db.students;
    // The directory keeps what it already had.
    expect(pat).toMatchObject({ firstName: 'Pat', lastName: 'Example', email: 'pat@example.org', phone: '(555) 555-0142' });
    expect(db.registrations.map(r => [r.studentId, r.studentMatch])).toEqual([[pat.id, 'new'], [pat.id, 'email']]);
    expect(enrollmentsOf(pat.id).map(e => e.courseId)).toEqual([birds.id, knots.id]);
  });
});

/* ------------------------------------------------------------------ */

describe('a class the person already has', () => {
  it('is refused in plain words when it is the only class chosen, and nothing new is stored', async () => {
    seed();
    const { user } = openPublic();
    await toReview(user, PAT, ['Birdwatching Basics']);
    await user.click(button('Submit registration'));
    await user.click(button('Register another person'));

    await toReview(user, PAT, ['Birdwatching Basics']);
    await user.click(button('Submit registration'));

    expect(h1()).toHaveTextContent('Please review');
    expect(screen.getByText('You are already registered')).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent(/Pat Example is already registered for this class\. Nothing new was saved/);
    expect(getDb().students).toHaveLength(1);
    expect(getDb().registrations).toHaveLength(1);
    expect(getDb().enrollments).toHaveLength(1);

    // A way forward: pick something else, with the form still filled in.
    await user.click(button('Choose different classes'));
    expect(h1()).toHaveTextContent('Choose your classes');
    expect(checkbox('Birdwatching Basics')).toBeChecked();
    await user.click(checkbox('Birdwatching Basics'));
    await user.click(checkbox('Knot Tying'));
    await user.click(button('Continue'));
    await user.click(button('Submit registration'));
    expect(h1()).toHaveTextContent('You’re registered!');
    expect(getDb().enrollments).toHaveLength(2);
  });

  it('is skipped, not charged again, and said so when another class is chosen with it', async () => {
    const { birds, knots } = seed();
    const { user } = openPublic();
    await toReview(user, PAT, ['Birdwatching Basics']);
    await user.click(button('Submit registration'));
    await user.click(button('Register another person'));

    await toReview(user, PAT, ['Birdwatching Basics', 'Knot Tying']);
    await user.click(button('Submit registration'));

    expect(h1()).toHaveTextContent('You’re registered!');
    const db = getDb();
    const [pat] = db.students;
    expect(db.students).toHaveLength(1);
    expect(enrollmentsOf(pat.id).map(e => e.courseId)).toEqual([birds.id, knots.id]);
    expect(db.registrations[1]).toMatchObject({
      courseIds: [knots.id], alreadyEnrolledCourseIds: [birds.id], expectedCents: 4050,
    });
    const done = screen.getByRole('main');
    expect(done).toHaveTextContent('Not added again: Birdwatching Basics — you were already registered for it.');
    expect(done).toHaveTextContent('Total fees$40.50');
    expect(done).toHaveTextContent('Amount due $40.50');
  });
});

/* ------------------------------------------------------------------ */

describe('a full class', () => {
  it('says "Full" in words and cannot be chosen on the public screen', async () => {
    seed();
    fillKnotTying();
    const { user } = openPublic();
    await user.click(button('Start registration'));
    await fillPersonal(user, PAT);
    await fillContact(user, PAT);

    const full = checkbox('Knot Tying');
    expect(full).toBeDisabled();
    expect(full).toHaveAccessibleDescription(/Full No seats left\./);
    await user.click(full);
    expect(full).not.toBeChecked();
    expect(screen.getByText('No classes chosen yet')).toBeInTheDocument();
    await user.click(button('Continue'));
    expect(h1()).toHaveTextContent('Choose your classes');
    expect(screen.getByText('Please choose at least one class.')).toBeInTheDocument();
  });

  it('that fills while the person is on the review step sends them back to choose again, and stores nothing', async () => {
    const { birds } = seed();
    const { user } = openPublic();
    await toReview(user, PAT, ['Knot Tying']);

    // Two other people take the last seats (for example at the front desk).
    act(() => fillKnotTying());
    expect(screen.getByRole('main')).toHaveTextContent('Full No seats left. Please go back and choose another class.');

    await user.click(button('Submit registration'));
    expect(h1()).toHaveTextContent('Choose your classes');
    expect(screen.getByText('“Knot Tying” is now full. Please untick it and choose another class.')).toBeInTheDocument();
    expect(getDb().registrations).toHaveLength(0);
    expect(getDb().students.map(s => s.lastName)).toEqual(['Seatholder', 'Seatholder']);

    await user.click(checkbox('Knot Tying'));
    expect(checkbox('Knot Tying')).toBeDisabled();
    await user.click(checkbox('Birdwatching Basics'));
    await user.click(button('Return to review'));
    await user.click(button('Submit registration'));
    expect(h1()).toHaveTextContent('You’re registered!');
    expect(getDb().registrations[0].courseIds).toEqual([birds.id]);
  });

  it('that fills at the very moment of submitting is refused by the database, explained, and can be swapped', async () => {
    const { knots, birds } = seed();
    const others = mutate(db => ['Una', 'Dos'].map(first =>
      addStudent(db, { firstName: first, lastName: 'Seatholder', email: `${first.toLowerCase()}@example.org` })));
    const { user } = openPublic();
    await toReview(user, PAT, ['Knot Tying']);

    // Another window fills the class and this screen has not heard about it yet.
    const key = storageKey('enrollments');
    const stored = JSON.parse(localStorage.getItem(key) ?? '[]') as Enrollment[];
    for (const s of others) {
      stored.push({ id: `enr-test-${s.id}`, studentId: s.id, courseId: knots.id, status: 'enrolled', feeCents: 4050, enrolledAt: 1 });
    }
    localStorage.setItem(key, JSON.stringify(stored));
    expect(screen.getByRole('main')).not.toHaveTextContent('Full');

    await user.click(button('Submit registration'));

    expect(h1()).toHaveTextContent('Please review');
    expect(screen.getByText('Sorry, a class you chose is now full')).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent('"Knot Tying" is full. Your registration has not been saved. Please choose another class.');
    expect(getDb().registrations).toHaveLength(0);
    expect(getDb().students).toHaveLength(2);
    expect(getDb().enrollments).toHaveLength(2);

    await user.click(button('Choose another class'));
    expect(h1()).toHaveTextContent('Choose your classes');
    expect(checkbox('Knot Tying')).not.toBeChecked();
    expect(checkbox('Knot Tying')).toBeDisabled();
    expect(screen.getByText(/“Knot Tying” is full and has been taken off your list/)).toBeInTheDocument();
    await user.click(checkbox('Birdwatching Basics'));
    await user.click(button('Continue'));
    await user.click(button('Submit registration'));
    expect(h1()).toHaveTextContent('You’re registered!');
    expect(getDb().registrations[0].courseIds).toEqual([birds.id]);
  });
});

/* ------------------------------------------------------------------ */

describe('when the device refuses to store the registration', () => {
  it('shows no success screen, keeps every answer, explains, and saves once storage works again', async () => {
    const storage = new FlakyStorage();
    setStorageForTests(storage);
    const { birds } = seed();
    const { user } = openPublic();
    await toReview(user, PAT, ['Birdwatching Basics']);

    storage.quotaChars = 0; // the device is full
    await user.click(button('Submit registration'));

    expect(h1()).toHaveTextContent('Please review');
    expect(screen.queryByText('You’re registered!')).not.toBeInTheDocument();
    expect(screen.queryByText(/Confirmation code/)).not.toBeInTheDocument();
    expect(screen.getByText('This registration was NOT saved')).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent(/This device could not store your registration, so nothing was recorded\. Your answers are still on this page\..*call \(555\) 555-0100/);
    // Nothing reached the database, in memory or in storage.
    expect(getDb().students).toHaveLength(0);
    expect(getDb().registrations).toHaveLength(0);
    expect(getDb().enrollments).toHaveLength(0);
    expect(JSON.parse(storage.getItem(storageKey('students')) ?? '[]')).toEqual([]);
    expect(JSON.parse(storage.getItem(storageKey('registrations')) ?? '[]')).toEqual([]);
    // Everything typed is still on the page.
    const review = screen.getByRole('main');
    expect(review).toHaveTextContent('Pat Example');
    expect(review).toHaveTextContent('pat@example.org');
    expect(review).toHaveTextContent('Birdwatching Basics');
    await user.click(button('Change name and date of birth'));
    expect(field('First name')).toHaveValue('Pat');
    expect(field('Last name')).toHaveValue('Example');
    await user.click(button('Return to review'));

    storage.quotaChars = Infinity;
    await user.click(button('Submit registration'));
    expect(h1()).toHaveTextContent('You’re registered!');
    expect(getDb().registrations).toHaveLength(1);
    expect(getDb().registrations[0].courseIds).toEqual([birds.id]);
    expect(JSON.parse(storage.getItem(storageKey('registrations'))!)).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------ */

describe('nothing to register for', () => {
  it('explains that no classes are open instead of offering an empty form', async () => {
    initialize('own');
    mutate(db => { db.settings.helpPhone = '(555) 555-0100'; });
    openPublic();
    expect(h1()).toHaveTextContent(/^Welcome$/);
    expect(screen.getByText('No classes are open for registration right now')).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent('Please call us at (555) 555-0100 or ask a member of staff.');
    expect(screen.queryByRole('button', { name: 'Start registration' })).not.toBeInTheDocument();
  });

  it('counts archived classes as closed, and tells staff where to add classes', async () => {
    const { birds, knots, songs } = seed();
    mutate(db => { for (const c of [birds, knots, songs]) setCourseArchived(db, c.id, true); });
    openPaper();
    expect(screen.getByText('No classes are open for registration right now')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Offerings' })).toHaveAttribute('href', '/offerings');
    expect(screen.queryByRole('button', { name: 'Begin entry' })).not.toBeInTheDocument();
  });

  it('does not crash when it is shown before a database exists', () => {
    renderScreen(<Registration />, { route: '/register', dataset: 'none' });
    expect(h1()).toHaveTextContent(/^Welcome$/);
    expect(screen.getByText('No classes are open for registration right now')).toBeInTheDocument();
  });

  it('takes a class off the form, and says so, when it is archived while the form is open', async () => {
    const { knots } = seed();
    const { user } = openPublic();
    await toReview(user, PAT, ['Birdwatching Basics', 'Knot Tying']);

    act(() => { mutate(db => { setCourseArchived(db, knots.id, true); }); });
    expect(screen.getByText(/A class that was chosen is no longer open for registration/)).toBeInTheDocument();
    expect(screen.getByRole('main')).not.toHaveTextContent('Knot Tying');
    expect(screen.getByRole('main')).toHaveTextContent('Total fees$85.00');
  });
});

/* ------------------------------------------------------------------ */

describe('staff entry of a paper form', () => {
  /** Welcome → review for a paper form that gives only a name. */
  async function paperToReview(user: User, p: Person, titles: string[]) {
    await toReview(user, p, titles);
    expect(h1()).toHaveTextContent('Review and record payment');
  }

  it('needs only a name and a class, and records a check with its number, an overpayment as a donation', async () => {
    const { birds } = seed();
    const { user } = openPaper();
    expect(h1()).toHaveTextContent('Enter a paper registration form');
    expect(screen.getByText(/Staff entry\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to the staff area' })).toHaveAttribute('href', '/dashboard');

    await user.click(button('Begin entry'));
    expect(h1()).toHaveTextContent('Who is registering?');
    await fillPersonal(user, { first: 'Pat', last: 'Example' });
    expect(h1()).toHaveTextContent('Contact details on the form');
    await user.click(button('Continue')); // the paper form gave no contact details
    expect(h1()).toHaveTextContent('Classes marked on the form');
    await chooseClasses(user, ['Birdwatching Basics']);
    expect(h1()).toHaveTextContent('Review and record payment');
    expect(h1()).toHaveFocus();

    await user.click(radio('Check'));
    await user.type(field(/^Amount enclosed/), '100');
    await user.type(field(/^Check number/), '1042');
    const sums = screen.getByRole('region', { name: 'Payment enclosed with the form' });
    expect(sums).toHaveTextContent('Fees for 1 class$85.00');
    expect(sums).toHaveTextContent('Amount enclosed$100.00');
    expect(sums).toHaveTextContent('Overpaid by $15.00');
    expect(radio('Keep as credit on their account')).toBeChecked();
    await user.click(radio('Record as a donation'));
    expect(getDb().registrations).toHaveLength(0);

    await user.click(button('Save registration'));

    expect(h1()).toHaveTextContent('Registration saved');
    expect(h1()).toHaveFocus();
    const db = getDb();
    expect(db.students).toHaveLength(1);
    const [pat] = db.students;
    expect(pat).toMatchObject({ firstName: 'Pat', lastName: 'Example', email: '', phone: '', source: 'registration' });
    expect(pat.state).toBeUndefined(); // the usual state is not recorded for a form without an address
    const [reg] = db.registrations;
    expect(reg).toMatchObject({
      mode: 'paper', studentId: pat.id, courseIds: [birds.id], expectedCents: 8500, amountEnclosedCents: 10000,
      paymentMethod: 'check', checkNumber: '1042', studentMatch: 'new',
    });
    expect(db.payments).toHaveLength(2);
    const [fee, gift] = db.payments;
    expect(fee).toMatchObject({
      amountCents: 8500, category: 'Course Fee', method: 'Check', checkNumber: '1042', studentId: pat.id,
      payerName: 'Pat Example', registrationId: reg.id, allocations: [{ courseId: birds.id, amountCents: 8500 }],
    });
    expect(gift).toMatchObject({
      amountCents: 1500, category: 'Donation', method: 'Check', checkNumber: '1042', studentId: pat.id, registrationId: reg.id,
    });
    expect(reg.paymentIds).toEqual([fee.id, gift.id]);

    // The confirmation agrees with the registration and the ledger.
    const done = screen.getByRole('main');
    expect(done).toHaveTextContent(reg.confirmationCode);
    expect(done).toHaveTextContent('Total fees$85.00');
    expect(done).toHaveTextContent('Amount received by check #1042$100.00');
    expect(done).toHaveTextContent('Overpaid by $15.00 — recorded as a donation');
    expect(done).toHaveTextContent('A new directory record was created for Pat Example. The payment is in the ledger.');
    expect(done).toHaveTextContent(/No email address or phone number was given/);
  });

  it('“Enter another paper form” starts a clean form at the first step', async () => {
    seed();
    const { user } = openPaper();
    await paperToReview(user, { first: 'Pat', last: 'Example', email: 'pat@example.org' }, ['Birdwatching Basics']);
    await user.click(radio('Cash'));
    await user.type(field(/^Amount enclosed/), '85');
    await user.click(button('Save registration'));
    expect(h1()).toHaveTextContent('Registration saved');

    await user.click(button('Enter another paper form'));
    expect(h1()).toHaveTextContent('Who is registering?');
    expect(h1()).toHaveFocus();
    expect(field('First name')).toHaveValue('');
    expect(field('Last name')).toHaveValue('');
    await fillPersonal(user, { first: 'Sam', last: 'Sample' });
    expect(field(/^Email address/)).toHaveValue('');
    await user.click(button('Continue'));
    expect(checkbox('Birdwatching Basics')).not.toBeChecked();
    await chooseClasses(user, ['Knot Tying']);
    // The payment boxes are empty again too.
    expect(radio('Cash')).not.toBeChecked();
    expect(screen.queryByLabelText(/^Amount enclosed/)).not.toBeInTheDocument();
    await user.click(radio('No payment enclosed'));
    await user.click(button('Save registration'));

    expect(h1()).toHaveTextContent('Registration saved');
    expect(getDb().students.map(s => s.firstName)).toEqual(['Pat', 'Sam']);
    expect(getDb().registrations.map(r => [r.amountEnclosedCents, r.paymentMethod])).toEqual([[8500, 'cash'], [0, 'none']]);
    expect(getDb().payments).toHaveLength(1);
  });

  it('records a part payment and shows the balance still due', async () => {
    const { birds } = seed();
    const { user } = openPaper();
    await paperToReview(user, { first: 'Pat', last: 'Example' }, ['Birdwatching Basics']);
    await user.click(radio('Cash'));
    await user.type(field(/^Amount enclosed/), '40.50');
    expect(screen.getByText('Balance still due $44.50')).toBeInTheDocument();
    await user.click(button('Save registration'));

    expect(h1()).toHaveTextContent('Registration saved');
    const db = getDb();
    expect(db.registrations[0]).toMatchObject({ expectedCents: 8500, amountEnclosedCents: 4050, paymentMethod: 'cash' });
    expect(db.registrations[0].checkNumber).toBeUndefined();
    expect(db.payments).toHaveLength(1);
    expect(db.payments[0]).toMatchObject({
      amountCents: 4050, category: 'Course Fee', method: 'Cash', allocations: [{ courseId: birds.id, amountCents: 4050 }],
      date: localISODate(), registrationId: db.registrations[0].id, studentId: db.students[0].id,
    });
    expect(db.registrations[0].paymentIds).toEqual([db.payments[0].id]);
    const done = screen.getByRole('main');
    expect(done).toHaveTextContent('Amount received in cash$40.50');
    expect(done).toHaveTextContent('Balance still due $44.50');
  });

  it('dates the payment today unless the registrar gives the day it arrived, and refuses a day in the future', async () => {
    seed();
    const { user } = openPaper();
    await paperToReview(user, { first: 'Pat', last: 'Example' }, ['Birdwatching Basics']);
    await user.click(radio('Cash'));
    await user.type(field(/^Amount enclosed/), '85');
    const received = field(/^Date received/);
    expect(received).toHaveValue(localISODate());

    await user.clear(received);
    await user.type(received, '2999-01-01');
    await user.click(button('Save registration'));
    expect(h1()).toHaveTextContent('Review and record payment');
    expect(received).toHaveFocus();
    expect(received).toHaveAccessibleDescription(/The date received cannot be in the future\./);
    expect(getDb().payments).toHaveLength(0);

    await user.clear(received);
    await user.type(received, '2025-01-15');
    await user.click(button('Save registration'));
    expect(h1()).toHaveTextContent('Registration saved');
    expect(getDb().payments[0]).toMatchObject({ date: '2025-01-15', amountCents: 8500, method: 'Cash' });
  });

  it('keeps an overpayment as credit on one ledger line unless told it is a donation', async () => {
    const { birds } = seed();
    const { user } = openPaper();
    await paperToReview(user, { first: 'Pat', last: 'Example' }, ['Birdwatching Basics']);
    await user.click(radio('Check'));
    await user.type(field(/^Amount enclosed/), '$100.00');
    await user.click(button('Save registration'));

    expect(h1()).toHaveTextContent('Registration saved');
    const db = getDb();
    expect(db.payments).toHaveLength(1);
    expect(db.payments[0]).toMatchObject({
      amountCents: 10000, category: 'Course Fee', method: 'Check', allocations: [{ courseId: birds.id, amountCents: 8500 }],
    });
    expect(db.payments[0].checkNumber).toBeUndefined();
    expect(screen.getByRole('main')).toHaveTextContent('Overpaid by $15.00 — kept as credit on the account');
  });

  it('records no money for “No payment enclosed” or for “call me about paying by card”', async () => {
    seed();
    const { user } = openPaper();
    await paperToReview(user, { first: 'Pat', last: 'Example' }, ['Birdwatching Basics']);
    await user.click(radio('No payment enclosed'));
    expect(screen.queryByLabelText(/^Amount enclosed/)).not.toBeInTheDocument();
    await user.click(button('Save registration'));
    expect(screen.getByRole('main')).toHaveTextContent('No payment received yet. Balance due $85.00');
    expect(getDb().payments).toHaveLength(0);
    expect(getDb().registrations[0]).toMatchObject({ amountEnclosedCents: 0, paymentMethod: 'none', paymentIds: [] });

    await user.click(button('Enter another paper form'));
    await fillPersonal(user, { first: 'Sam', last: 'Sample' });
    await user.click(button('Continue'));
    await chooseClasses(user, ['Knot Tying']);
    await user.click(radio('Card'));
    await user.click(button('Save registration')); // amount left blank: nothing has been charged yet
    expect(h1()).toHaveTextContent('Registration saved');
    expect(getDb().payments).toHaveLength(0);
    expect(getDb().registrations[1]).toMatchObject({ amountEnclosedCents: 0, paymentMethod: 'card', paymentIds: [] });
  });

  it('will not save until the payment is described properly, and never reads bad text as $0', async () => {
    seed();
    const { user } = openPaper();
    await paperToReview(user, { first: 'Pat', last: 'Example' }, ['Birdwatching Basics']);

    await user.click(button('Save registration'));
    expect(h1()).toHaveTextContent('Review and record payment');
    expect(screen.getByText('Choose how the form was paid, or choose “No payment enclosed”.')).toBeInTheDocument();
    expect(radio('Check')).toHaveFocus();
    expect(getDb().registrations).toHaveLength(0);

    await user.click(radio('Check'));
    await user.click(button('Save registration'));
    expect(field(/^Amount enclosed/)).toHaveFocus();
    expect(field(/^Amount enclosed/)).toHaveAccessibleDescription(/Enter the amount enclosed\. If no money came with the form, choose “No payment enclosed”\./);

    await user.type(field(/^Amount enclosed/), 'eighty five');
    await user.click(button('Save registration'));
    expect(field(/^Amount enclosed/)).toHaveFocus();
    expect(field(/^Amount enclosed/)).toHaveAttribute('aria-invalid', 'true');
    expect(field(/^Amount enclosed/)).toHaveAccessibleDescription(/“eighty five” is not an amount of money/);
    expect(field(/^Amount enclosed/)).toHaveValue('eighty five');
    expect(getDb().registrations).toHaveLength(0);
    expect(getDb().payments).toHaveLength(0);

    await user.clear(field(/^Amount enclosed/));
    await user.type(field(/^Amount enclosed/), '85');
    await user.click(button('Save registration'));
    expect(h1()).toHaveTextContent('Registration saved');
    expect(getDb().payments[0]).toMatchObject({ amountCents: 8500, method: 'Check' });
  });

  describe('someone with the same name is already in the directory', () => {
    function seedWithPat() {
      const classes = seed();
      const existing = mutate(db => {
        const s = addStudent(db, { firstName: 'Pat', lastName: 'Example', email: 'pat.first@example.org', phone: '555-555-0101', city: 'Testville' });
        enroll(db, s.id, classes.birds.id);
        return s;
      });
      return { ...classes, existing };
    }

    it('makes the registrar say who it is, showing a second detail, before anything is saved', async () => {
      seedWithPat();
      const { user } = openPaper();
      await paperToReview(user, { first: 'Pat', last: 'Example' }, ['Knot Tying']);

      const who = screen.getByRole('radiogroup', { name: 'Who is this registration for?' });
      const same = within(who).getByRole('radio', { name: /This is the same person: Pat Example/ });
      expect(same).toHaveAccessibleName(/Email: pat\.first@example\.org.*Phone: \(555\) 555-0101.*City: Testville.*Enrolled in: Birdwatching Basics/);
      const different = within(who).getByRole('radio', { name: 'A different person — create a new record' });
      // A shared name alone never picks the person.
      expect(same).not.toBeChecked();
      expect(different).not.toBeChecked();

      await user.click(radio('No payment enclosed'));
      await user.click(button('Save registration'));
      expect(h1()).toHaveTextContent('Review and record payment');
      expect(screen.getByText('Choose one of the people listed, or “A different person”, before saving.')).toBeInTheDocument();
      expect(same).toHaveFocus();
      expect(getDb().registrations).toHaveLength(0);
      expect(getDb().students).toHaveLength(1);
    });

    it('creates a second person when the registrar says it is a different person', async () => {
      const { existing, knots, birds } = seedWithPat();
      const { user } = openPaper();
      await paperToReview(user, { first: 'Pat', last: 'Example' }, ['Knot Tying']);
      await user.click(radio('A different person — create a new record'));
      await user.click(radio('No payment enclosed'));
      await user.click(button('Save registration'));

      expect(h1()).toHaveTextContent('Registration saved');
      const db = getDb();
      expect(db.students).toHaveLength(2);
      const added = db.students.find(s => s.id !== existing.id)!;
      expect(added).toMatchObject({ firstName: 'Pat', lastName: 'Example', email: '' });
      expect(db.registrations[0]).toMatchObject({ studentId: added.id, studentMatch: 'new' });
      expect(enrollmentsOf(added.id).map(e => e.courseId)).toEqual([knots.id]);
      expect(enrollmentsOf(existing.id).map(e => e.courseId)).toEqual([birds.id]);
      // Staff are told a possible duplicate exists, and where to merge it.
      expect(screen.getByText('Same name elsewhere in the directory')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Students' })).toHaveAttribute('href', '/students');
    });

    it('adds to the existing person when the registrar says it is the same person', async () => {
      const { existing, knots, birds } = seedWithPat();
      const { user } = openPaper();
      await paperToReview(user, { first: 'Pat', last: 'Example' }, ['Knot Tying']);
      await user.click(radio(/This is the same person: Pat Example/));
      await user.click(radio('No payment enclosed'));
      await user.click(button('Save registration'));

      expect(h1()).toHaveTextContent('Registration saved');
      const db = getDb();
      expect(db.students).toHaveLength(1);
      expect(db.registrations[0]).toMatchObject({ studentId: existing.id, studentMatch: 'manual' });
      expect(enrollmentsOf(existing.id).map(e => e.courseId)).toEqual([birds.id, knots.id]);
      expect(screen.getByRole('main')).toHaveTextContent('This registration was added to the existing directory record for Pat Example.');
    });

    it('suggests the person whose email also matches, but still lets the registrar overrule it', async () => {
      seedWithPat();
      const { user } = openPaper();
      await paperToReview(user, { first: 'Pat', last: 'Example', email: 'pat.first@example.org' }, ['Knot Tying']);
      const same = radio(/This is the same person: Pat Example/);
      expect(same).toBeChecked();
      expect(same).toHaveAccessibleName(/Same email address as on this form — selected for you\. Please check it is right\./);

      await user.click(radio('A different person — create a new record'));
      expect(same).not.toBeChecked();
      expect(same).not.toHaveAccessibleName(/selected for you/);
      await user.click(radio('No payment enclosed'));
      await user.click(button('Save registration'));
      expect(getDb().students).toHaveLength(2);
      expect(getDb().registrations[0].studentMatch).toBe('new');
    });

    it('flags a class the chosen person already has: not added, not charged again', async () => {
      const { existing, knots, birds } = seedWithPat();
      const { user } = openPaper();
      await paperToReview(user, { first: 'Pat', last: 'Example' }, ['Birdwatching Basics', 'Knot Tying']);
      const sums = screen.getByRole('region', { name: 'Payment enclosed with the form' });
      expect(sums).toHaveTextContent('Fees for 2 classes$125.50');

      await user.click(radio(/This is the same person: Pat Example/));
      expect(screen.getByText('Already enrolled — this class will not be added or charged again.')).toBeInTheDocument();
      expect(sums).toHaveTextContent('Fees for 1 class$40.50');
      await user.click(radio('Cash'));
      await user.type(field(/^Amount enclosed/), '40.50');
      expect(sums).toHaveTextContent('Paid in full');
      await user.click(button('Save registration'));

      expect(h1()).toHaveTextContent('Registration saved');
      const db = getDb();
      expect(enrollmentsOf(existing.id).map(e => e.courseId)).toEqual([birds.id, knots.id]);
      expect(db.registrations[0]).toMatchObject({
        studentId: existing.id, courseIds: [knots.id], alreadyEnrolledCourseIds: [birds.id], expectedCents: 4050, amountEnclosedCents: 4050,
      });
      expect(db.payments[0]).toMatchObject({ amountCents: 4050, allocations: [{ courseId: knots.id, amountCents: 4050 }] });
      const done = screen.getByRole('main');
      expect(done).toHaveTextContent('Not added again: Birdwatching Basics — this person was already registered for it.');
      expect(done).toHaveTextContent('Paid in full');
    });

    it('refuses a form whose only class the chosen person already has', async () => {
      const { existing } = seedWithPat();
      const { user } = openPaper();
      await paperToReview(user, { first: 'Pat', last: 'Example' }, ['Birdwatching Basics']);
      await user.click(radio(/This is the same person: Pat Example/));
      await user.click(radio('Check'));
      await user.type(field(/^Amount enclosed/), '85');
      await user.click(button('Save registration'));

      expect(h1()).toHaveTextContent('Review and record payment');
      expect(screen.getByText('Not saved: already registered')).toBeInTheDocument();
      expect(screen.getByRole('main')).toHaveTextContent('Pat Example is already registered for this class. Nothing was saved.');
      expect(getDb().registrations).toHaveLength(0);
      expect(getDb().payments).toHaveLength(0);
      expect(enrollmentsOf(existing.id)).toHaveLength(1);
      expect(field(/^Amount enclosed/)).toHaveValue('85');
    });
  });

  it('may seat someone in a full class, but only after the registrar confirms', async () => {
    const { knots } = seed();
    fillKnotTying();
    const { user } = openPaper();
    await user.click(button('Begin entry'));
    await fillPersonal(user, { first: 'Pat', last: 'Example' });
    await user.click(button('Continue'));
    expect(checkbox('Knot Tying')).toBeEnabled();
    expect(checkbox('Knot Tying')).toHaveAccessibleDescription(/Full No seats left\. You will be asked to confirm before seating over capacity\./);
    await chooseClasses(user, ['Knot Tying']);
    await user.click(radio('No payment enclosed'));

    await user.click(button('Save registration'));
    const dialog = screen.getByRole('dialog', { name: 'This class is full' });
    expect(dialog).toHaveTextContent('Knot Tying: 2 enrolled, capacity 2');
    expect(dialog).toHaveTextContent('Nothing has been saved yet.');
    expect(getDb().registrations).toHaveLength(0);

    await user.click(within(dialog).getByRole('button', { name: 'Don’t save yet' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(h1()).toHaveTextContent('Review and record payment');
    expect(screen.getByText('Not saved: a class is full')).toBeInTheDocument();
    expect(getDb().registrations).toHaveLength(0);

    await user.click(button('Save registration'));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Seat anyway (over capacity)' }));
    expect(h1()).toHaveTextContent('Registration saved');
    expect(getDb().enrollments.filter(e => e.courseId === knots.id && e.status === 'enrolled')).toHaveLength(3);
    expect(getDb().registrations[0].courseIds).toEqual([knots.id]);
  });

  it('stops the same check being entered twice unless the registrar confirms it is a second payment', async () => {
    const { existing } = (() => {
      const classes = seed();
      const s = mutate(db => addStudent(db, { firstName: 'Pat', lastName: 'Example', email: 'pat.first@example.org' }));
      return { ...classes, existing: s };
    })();
    const { user } = openPaper();
    await paperToReview(user, { first: 'Pat', last: 'Example' }, ['Birdwatching Basics']);
    await user.click(radio(/This is the same person: Pat Example/));
    await user.click(radio('Check'));
    await user.type(field(/^Amount enclosed/), '85');
    await user.type(field(/^Check number/), '500');
    await user.click(button('Save registration'));
    expect(h1()).toHaveTextContent('Registration saved');
    expect(getDb().payments).toHaveLength(1);

    // The same form's check is typed in again with another class.
    await user.click(button('Enter another paper form'));
    await fillPersonal(user, { first: 'Pat', last: 'Example' });
    await user.click(button('Continue'));
    await chooseClasses(user, ['Knot Tying']);
    await user.click(radio(/This is the same person: Pat Example/));
    await user.click(radio('Check'));
    await user.type(field(/^Amount enclosed/), '85');
    await user.type(field(/^Check number/), '500');
    await user.click(button('Save registration'));

    const dialog = screen.getByRole('dialog', { name: 'This check looks like one already recorded' });
    expect(dialog).toHaveTextContent('Check #500 from Pat Example for this amount is already recorded. Nothing was saved.');
    expect(getDb().payments).toHaveLength(1);
    expect(getDb().registrations).toHaveLength(1);
    await user.click(within(dialog).getByRole('button', { name: 'Don’t save yet' }));
    expect(h1()).toHaveTextContent('Review and record payment');
    expect(getDb().registrations).toHaveLength(1);

    await user.click(button('Save registration'));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Record it anyway' }));
    expect(h1()).toHaveTextContent('Registration saved');
    expect(getDb().payments.map(p => [p.studentId, p.amountCents, p.checkNumber])).toEqual([
      [existing.id, 8500, '500'], [existing.id, 8500, '500'],
    ]);
  });

  it('keeps the paper form’s details on the page when the device refuses the save', async () => {
    const storage = new FlakyStorage();
    setStorageForTests(storage);
    seed();
    const { user } = openPaper();
    await paperToReview(user, { first: 'Pat', last: 'Example' }, ['Birdwatching Basics']);
    await user.click(radio('Check'));
    await user.type(field(/^Amount enclosed/), '85');
    await user.type(field(/^Check number/), '1042');

    storage.quotaChars = 0;
    await user.click(button('Save registration'));

    expect(h1()).toHaveTextContent('Review and record payment');
    expect(screen.queryByText('Registration saved')).not.toBeInTheDocument();
    expect(screen.getByText('This registration was NOT saved')).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent(/Keep the paper form and its payment together/);
    expect(getDb().registrations).toHaveLength(0);
    expect(getDb().payments).toHaveLength(0);
    expect(getDb().students).toHaveLength(0);
    expect(radio('Check')).toBeChecked();
    expect(field(/^Amount enclosed/)).toHaveValue('85');
    expect(field(/^Check number/)).toHaveValue('1042');
  });

  it('is never cleared by the kiosk privacy timer', async () => {
    seed();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { user } = openPaper();
    await user.click(button('Begin entry'));
    await user.type(field('First name'), 'Pat');

    act(() => { vi.advanceTimersByTime(IDLE_WARNING_MS + IDLE_COUNTDOWN_MS + 60_000); });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(field('First name')).toHaveValue('Pat');
  });
});

/* ------------------------------------------------------------------ */

describe('kiosk privacy: a form left untouched', () => {
  async function startTyping() {
    seed();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const view = openPublic();
    await view.user.click(button('Start registration'));
    await view.user.type(field('First name'), 'Pat');
    await view.user.type(field('Last name'), 'Example');
    return view;
  }
  const quiet = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

  it('warns first, counts down in view, and clears the form only when nobody answers', async () => {
    await startTyping();

    quiet(IDLE_WARNING_MS - 2000);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    quiet(3000);
    const dialog = screen.getByRole('dialog', { name: 'Are you still there?' });
    expect(dialog).toHaveTextContent(/this form will be cleared in (1 minute|\d+ seconds)/);
    expect(dialog).toHaveTextContent('Nothing has been saved yet.');
    // The warning is up, and nothing has been cleared yet.
    expect(field('First name')).toHaveValue('Pat');

    quiet(IDLE_COUNTDOWN_MS - 5000);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(field('First name')).toHaveValue('Pat');

    quiet(6000);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(h1()).toHaveTextContent(/^Welcome/);
    expect(screen.getByText('The form was cleared')).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent(/everything that had been typed was erased to keep it private\. Nothing was saved\./);
    // The next visitor finds an empty form.
    await screen.getByRole('button', { name: 'Start registration' }).click();
    expect(await screen.findByLabelText('First name')).toHaveValue('');
    expect(field('Last name')).toHaveValue('');
    expect(getDb().students).toHaveLength(0);
    expect(getDb().registrations).toHaveLength(0);
  });

  it('can be answered from the keyboard, and then keeps everything typed', async () => {
    const { user } = await startTyping();
    quiet(IDLE_WARNING_MS + 1000);
    const dialog = screen.getByRole('dialog', { name: 'Are you still there?' });
    const stay = within(dialog).getByRole('button', { name: 'I\'m still here' });
    expect(stay).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(field('First name')).toHaveValue('Pat');
    expect(field('Last name')).toHaveValue('Example');

    // Answering starts the wait again from the beginning.
    quiet(IDLE_COUNTDOWN_MS + 5000);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(field('First name')).toHaveValue('Pat');

    // Escape also means "I'm still here".
    quiet(IDLE_WARNING_MS - IDLE_COUNTDOWN_MS);
    expect(screen.getByRole('dialog', { name: 'Are you still there?' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(field('Last name')).toHaveValue('Example');
    expect(h1()).toHaveTextContent('About you');
  });

  it('does not interrupt, let alone clear, a form that someone is still typing in', async () => {
    const { user } = await startTyping();
    // A slow typist: a key every two and a half minutes, for well over the limit in total.
    for (const letter of ['s', 'o', 'n']) {
      quiet(IDLE_WARNING_MS - 30_000);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await user.type(field('Last name'), letter);
    }
    quiet(IDLE_WARNING_MS - 30_000);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(field('Last name')).toHaveValue('Exampleson');
    expect(h1()).toHaveTextContent('About you');
  });

  it('“Start over” in the warning clears the form straight away', async () => {
    const { user } = await startTyping();
    quiet(IDLE_WARNING_MS + 1000);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Start over' }));
    expect(h1()).toHaveTextContent(/^Welcome/);
    await user.click(button('Start registration'));
    expect(field('First name')).toHaveValue('');
  });

  it('takes the confirmation off the screen after a while, with a visible countdown that can be extended', async () => {
    seed();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { user } = openPublic();
    await toReview(user, PAT, ['Birdwatching Basics']);
    await user.click(button('Submit registration'));
    expect(h1()).toHaveTextContent('You’re registered!');
    expect(screen.getByRole('main')).toHaveTextContent(/this page will go back to the start in (2 minutes|1 minute \d+ seconds)/);

    quiet(SUCCESS_RETURN_MS - 10_000);
    expect(h1()).toHaveTextContent('You’re registered!');
    await user.click(button('Stay on this page'));
    quiet(SUCCESS_RETURN_MS - 10_000);
    expect(h1()).toHaveTextContent('You’re registered!');

    quiet(15_000);
    expect(h1()).toHaveTextContent(/^Welcome/);
    expect(document.body).not.toHaveTextContent('Pat Example');
    // The registration itself is safe in the database.
    expect(getDb().registrations).toHaveLength(1);
  });
});
