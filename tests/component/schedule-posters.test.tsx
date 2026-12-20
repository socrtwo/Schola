import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CourseSchedule from '../../src/components/CourseSchedule';
import Posters from '../../src/components/Posters';
import { scheduleDaysOf, timeRank, weekdaysOf } from '../../src/components/offerings/shared';
import { formatDate, localISODate } from '../../src/domain/text';
import { addCourse, setCourseArchived } from '../../src/store/courses';
import { initialize, mutate } from '../../src/store/db';
import { enroll } from '../../src/store/enrollments';
import { addStudent } from '../../src/store/students';
import { renderScreen } from '../helpers/render';

/** A made-up school with classes on several days, one with no day, one on two days, one archived. */
function seed(opts: { org?: boolean } = {}) {
  initialize('own');
  return mutate(db => {
    if (opts.org !== false) {
      db.settings.orgName = 'Elmwood Learning Circle';
      db.settings.orgTagline = 'Lifelong learning';
      db.settings.helpPhone = '555-555-0100';
    } else {
      db.settings.orgTagline = '';
    }
    const birds = addCourse(db, {
      code: 'BW-1', title: 'Birdwatching Basics', instructor: 'Ima Teacher', day: 'Tuesday', time: '10:00 AM – 12:00 PM',
      location: 'Room 1', capacity: 3, feeCents: 8500, doorPriceCents: 1500, weeks: 6, startDate: '2025-09-02',
      term: 'Fall 2025', category: 'Nature', description: 'Learn to spot the birds in your own garden.',
    });
    const chess = addCourse(db, {
      title: 'Evening Chess', day: 'Tuesday', time: '6:00 PM – 8:00 PM', capacity: 1, feeCents: 2000,
      term: 'Fall 2025', category: 'Games',
    });
    const walk = addCourse(db, { title: 'Morning Walk', day: 'Monday', time: '8:00 AM', capacity: 20, feeCents: 0, term: 'Spring 2026', category: 'Health' });
    const knots = addCourse(db, { title: 'Knot Tying', capacity: 5, feeCents: 4000, term: 'Fall 2025' });
    const yoga = addCourse(db, { title: 'Chair Yoga', day: 'Tuesday and Thursday', time: '2:00 PM – 3:00 PM', capacity: 8, feeCents: 6000, term: 'Fall 2025', category: 'Health' });
    const books = addCourse(db, { title: 'Book Circle', day: 'First Monday of the month', capacity: 8, feeCents: 0, term: 'Fall 2025' });
    const old = addCourse(db, { title: 'Last Year’s Quilting', day: 'Friday', time: '1:00 PM', capacity: 8, feeCents: 5000 });
    setCourseArchived(db, old.id, true);
    const ann = addStudent(db, { firstName: 'Ann', lastName: 'Alpha', email: 'ann@example.org' });
    const bob = addStudent(db, { firstName: 'Bob', lastName: 'Bravo', email: 'bob@example.org' });
    enroll(db, ann.id, birds.id);
    enroll(db, bob.id, birds.id);
    enroll(db, ann.id, chess.id);
    return { birds, chess, walk, knots, yoga, books, old };
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/* ============================== Class Schedule ============================== */

const openSchedule = () => renderScreen(<CourseSchedule />, { route: '/schedule', dataset: 'none' });
/** The section for one day in the detailed (printable) list. */
const day = (name: string) => screen.getByRole('region', { name: new RegExp(`^${name} — \\d+ class`) });
const titlesIn = (region: HTMLElement) => within(region).getAllByRole('heading', { level: 3 }).map(h => h.textContent);

describe('Class Schedule', () => {
  it('is titled "Class Schedule" and lists active offerings under their day, earliest first', () => {
    seed();
    openSchedule();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Class Schedule$/);

    const headings = screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent);
    expect(headings).toEqual([
      'Monday — 1 class', 'Tuesday — 3 classes', 'Thursday — 1 class', 'Other days — 1 class', 'Day to be announced — 1 class',
    ]);
    expect(titlesIn(day('Tuesday'))).toEqual(['Birdwatching Basics', 'Chair Yoga', 'Evening Chess']);
    expect(screen.getByText('Showing 6 of 6 active offerings.')).toBeInTheDocument();

    const birds = within(day('Tuesday')).getByRole('heading', { name: 'Birdwatching Basics' }).closest('li')!;
    expect(birds).toHaveTextContent('Time: 10:00 AM – 12:00 PM');
    expect(birds).toHaveTextContent('Instructor: Ima Teacher');
    expect(birds).toHaveTextContent('Location: Room 1');
    expect(birds).toHaveTextContent('Fee: $85');
    expect(birds).toHaveTextContent('Seats: 2 of 3 enrolled — 1 seat left');
    expect(birds).toHaveTextContent('Nature');
  });

  it('says "Full" in words, and "Free" for a class with no fee', () => {
    seed();
    openSchedule();
    const chess = within(day('Tuesday')).getByRole('heading', { name: 'Evening Chess' }).closest('li')!;
    expect(chess).toHaveTextContent('Seats: 1 of 1 enrolled — Full');
    const walk = within(day('Monday')).getByRole('heading', { name: 'Morning Walk' }).closest('li')!;
    expect(walk).toHaveTextContent('Fee: Free');
    expect(walk).toHaveTextContent('Instructor: To be announced');
  });

  it('lists offerings without a day separately instead of dropping them', () => {
    seed();
    openSchedule();
    const tba = day('Day to be announced');
    expect(titlesIn(tba)).toEqual(['Knot Tying']);
    expect(tba).toHaveTextContent('These offerings have no day set yet');
    expect(within(tba).getByRole('heading', { name: 'Knot Tying' }).closest('li')).toHaveTextContent('Time: Time to be announced');

    const other = day('Other days');
    expect(titlesIn(other)).toEqual(['Book Circle']);
    expect(within(other).getByRole('heading', { name: 'Book Circle' }).closest('li'))
      .toHaveTextContent('Time: Time to be announced (First Monday of the month)');
  });

  it('lists a class that meets on two days under both, saying which days', () => {
    seed();
    openSchedule();
    expect(titlesIn(day('Thursday'))).toEqual(['Chair Yoga']);
    expect(titlesIn(day('Tuesday'))).toContain('Chair Yoga');
    expect(within(day('Thursday')).getByRole('heading', { name: 'Chair Yoga' }).closest('li'))
      .toHaveTextContent('Time: 2:00 PM – 3:00 PM (Tuesday and Thursday)');
  });

  it('leaves archived offerings off, and links each class to its roster and its edit form', () => {
    const { birds } = seed();
    openSchedule();
    expect(screen.queryByText('Last Year’s Quilting')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Friday/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Roster for Birdwatching Basics' })).toHaveAttribute('href', `/rosters?course=${birds.id}`);
    expect(screen.getByRole('link', { name: 'Edit Birdwatching Basics' })).toHaveAttribute('href', `/offerings?edit=${birds.id}`);
    expect(screen.getByRole('link', { name: 'Manage offerings' })).toHaveAttribute('href', '/offerings');
  });

  it('narrows the schedule by day, category, term and search, and can show everything again', async () => {
    seed();
    const { user } = openSchedule();

    await user.selectOptions(screen.getByLabelText('Day'), 'Thursday');
    expect(screen.getByText('Showing 1 of 6 active offerings.')).toBeInTheDocument();
    // With one day chosen, a two-day class is listed under that day only.
    expect(screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent)).toEqual(['Thursday — 1 class']);

    await user.selectOptions(screen.getByLabelText('Day'), 'Day to be announced');
    expect(screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent)).toEqual(['Knot Tying']);

    await user.selectOptions(screen.getByLabelText('Day'), 'all');
    await user.selectOptions(screen.getByLabelText('Category'), 'Health');
    expect(screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent)).toEqual(['Morning Walk', 'Chair Yoga', 'Chair Yoga']);

    await user.selectOptions(screen.getByLabelText('Term'), 'Spring 2026');
    expect(screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent)).toEqual(['Morning Walk']);

    await user.type(screen.getByLabelText(/^Search/), 'chess');
    expect(screen.getByText('Showing 0 of 6 active offerings.')).toBeInTheDocument();
    expect(screen.getByText('No classes match')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show the whole schedule' }));
    expect(screen.getByText('Showing 6 of 6 active offerings.')).toBeInTheDocument();
    expect(screen.queryByText('No classes match')).not.toBeInTheDocument();
  });

  it('offers a week-at-a-glance view with the same days, times and seats', async () => {
    seed();
    const { user } = openSchedule();
    const details = screen.getByRole('button', { name: 'Full details' });
    const glance = screen.getByRole('button', { name: 'Week at a glance' });
    expect(details).toHaveAttribute('aria-pressed', 'true');
    expect(glance).toHaveAttribute('aria-pressed', 'false');

    await user.click(glance);
    expect(glance).toHaveAttribute('aria-pressed', 'true');
    const tuesday = screen.getByRole('region', { name: 'Tuesday' });
    expect(within(tuesday).getAllByRole('listitem').map(li => li.textContent)).toEqual([
      '10:00 AM – 12:00 PMBirdwatching Basics2 of 3 enrolled — 1 seat left',
      '2:00 PM – 3:00 PM (Tuesday and Thursday)Chair Yoga0 of 8 enrolled — 8 seats left',
      '6:00 PM – 8:00 PMEvening Chess1 of 1 enrolled — Full',
    ]);
    // The glance view is for the screen; the detailed list is still what prints.
    expect(tuesday.parentElement).toHaveClass('print:hidden');
    expect(day('Tuesday').closest('.schola-print-doc')).toHaveClass('hidden', 'print:block');
  });

  it('prints only the schedule, headed with the organisation name and the date', async () => {
    seed();
    const print = vi.fn();
    vi.stubGlobal('print', print);
    const { user } = openSchedule();

    await user.click(screen.getByRole('button', { name: 'Print schedule' }));
    expect(print).toHaveBeenCalledTimes(1);

    const doc = document.querySelector('.schola-print-doc')!;
    const header = doc.firstElementChild!;
    expect(header).toHaveClass('hidden', 'print:block');
    expect(header).toHaveTextContent('Elmwood Learning Circle');
    expect(header).toHaveTextContent('Class schedule');
    expect(header).toHaveTextContent(`Printed ${formatDate(localISODate())}`);
    // Everything that is not the schedule stays off the paper.
    expect(screen.getByRole('heading', { level: 1 }).closest('.print\\:hidden')).not.toBeNull();
    expect(screen.getByLabelText('Day').closest('.print\\:hidden')).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Roster for Knot Tying' }).closest('.print\\:hidden')).not.toBeNull();
    expect(doc.contains(day('Tuesday'))).toBe(true);
  });

  it('leaves the organisation line off the printed sheet when no name is set, and names the term when one is chosen', async () => {
    seed({ org: false });
    const { user } = openSchedule();
    const header = document.querySelector('.schola-print-doc')!.firstElementChild!;
    expect(header.querySelectorAll('p')[0]).toHaveTextContent(/^Class schedule$/);
    expect(header).not.toHaveTextContent(/Schola Academy|Elmwood/);

    await user.selectOptions(screen.getByLabelText('Term'), 'Fall 2025');
    await user.selectOptions(screen.getByLabelText('Day'), 'Tuesday');
    expect(header).toHaveTextContent('Class schedule — Fall 2025');
    expect(header).toHaveTextContent('Showing only: Tuesday');
  });

  it('says so when this device cannot start printing from the button', async () => {
    seed();
    vi.stubGlobal('print', undefined);
    const { user } = openSchedule();
    await user.click(screen.getByRole('button', { name: 'Print schedule' }));
    expect(screen.getByText(/Printing could not be started from this button on this device/)).toBeInTheDocument();
  });

  it('explains an empty schedule honestly: nothing added yet, or everything archived', () => {
    initialize('own');
    const first = openSchedule();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Class Schedule$/);
    expect(screen.getByText('Nothing is on the schedule')).toBeInTheDocument();
    expect(screen.getByText(/No offerings have been added yet/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Offerings' })).toHaveAttribute('href', '/offerings');
    expect(screen.queryByRole('button', { name: 'Print schedule' })).not.toBeInTheDocument();
    first.unmount();

    mutate(db => {
      const c = addCourse(db, { title: 'Knot Tying', capacity: 5, feeCents: 4000 });
      setCourseArchived(db, c.id, true);
    });
    openSchedule();
    expect(screen.getByText(/All 1 offering is archived/)).toBeInTheDocument();
  });

  it('reads day and time text the way people write it', () => {
    expect(weekdaysOf('Tuesday and Thursday')).toEqual(['Tuesday', 'Thursday']);
    expect(weekdaysOf('Thurs, Mon')).toEqual(['Monday', 'Thursday']);
    expect(weekdaysOf('wednesdays')).toEqual(['Wednesday']);
    expect(weekdaysOf('Every other week')).toEqual([]);
    expect(scheduleDaysOf('')).toEqual(['Day to be announced']);
    expect(scheduleDaysOf('Fortnightly')).toEqual(['Other days']);
    expect(timeRank('9:30 AM – 11:00 AM')).toBeLessThan(timeRank('1:00 PM – 3:00 PM'));
    expect(timeRank('12:15 PM')).toBeLessThan(timeRank('1:00 PM'));
    expect(timeRank('')).toBeGreaterThan(timeRank('11:59 PM'));
  });
});

/* ============================== Posters ============================== */

const openPosters = () => renderScreen(<Posters />, { route: '/posters', dataset: 'none' });
const poster = (title: string) => screen.getByRole('article', { name: `Poster for ${title}` });

describe('Posters', () => {
  it('is titled "Posters" and previews a poster for the chosen offering with its details', async () => {
    const { birds } = seed();
    const { user } = openPosters();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Posters$/);

    await user.selectOptions(screen.getByLabelText('Offering'), birds.id);
    const p = poster('Birdwatching Basics');
    expect(within(p).getByRole('heading', { name: 'Birdwatching Basics' })).toBeInTheDocument();
    expect(p).toHaveTextContent('with Ima Teacher');
    expect(p).toHaveTextContent('Learn to spot the birds in your own garden.');
    expect(p).toHaveTextContent('Tuesdays · 10:00 AM – 12:00 PM');
    expect(p).toHaveTextContent('Starts Sep 2, 2025 · 6 weeks');
    expect(p).toHaveTextContent('Room 1');
    expect(p).toHaveTextContent('$85 registered · $15 at the door');
    expect(p).toHaveTextContent('Nature');
    expect(p).toHaveTextContent('BW-1');
  });

  it('takes the organisation name, tagline and phone number from Settings', async () => {
    const { birds } = seed();
    const { user } = openPosters();
    await user.selectOptions(screen.getByLabelText('Offering'), birds.id);
    const p = poster('Birdwatching Basics');
    expect(p).toHaveTextContent('Elmwood Learning Circle');
    expect(p).toHaveTextContent('Lifelong learning');
    expect(p).toHaveTextContent('Sign up at the registration desk of Elmwood Learning Circle.');
    expect(p).toHaveTextContent('Questions? Call (555) 555-0100.');
  });

  it('omits organisation details that are empty, and never invents a school name or phone number', async () => {
    const { birds } = seed({ org: false });
    const { user } = openPosters();
    await user.selectOptions(screen.getByLabelText('Offering'), birds.id);
    const p = poster('Birdwatching Basics');
    expect(p).toHaveTextContent('Sign up at the registration desk.');
    expect(p).not.toHaveTextContent(/registration desk of/);
    expect(p).not.toHaveTextContent(/Questions\? Call/);
    expect(p).not.toHaveTextContent(/Schola|Academy|555/);
    // The person is told where the missing details come from.
    expect(screen.getByText(/The poster does not name your school yet/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
  });

  it('leaves out facts the offering does not have, and words a free offering plainly', async () => {
    const { knots, walk } = seed();
    const { user } = openPosters();
    await user.selectOptions(screen.getByLabelText('Offering'), knots.id);
    let p = poster('Knot Tying');
    expect(p).toHaveTextContent('Day and time to be announced');
    expect(p).toHaveTextContent('One session');
    expect(p).toHaveTextContent('$40 registered');
    expect(p).not.toHaveTextContent(/at the door|with |Offering code/);

    await user.selectOptions(screen.getByLabelText('Offering'), walk.id);
    p = poster('Morning Walk');
    expect(within(p).getAllByRole('definition').map(d => d.textContent)).toContain('Free');
    expect(p).toHaveTextContent('Mondays · 8:00 AM');
    expect(screen.queryByRole('article', { name: 'Poster for Knot Tying' })).not.toBeInTheDocument();
  });

  it('adds the line typed above the title', async () => {
    seed();
    const { user } = openPosters();
    await user.type(screen.getByLabelText(/^Line above the title/), 'Autumn series');
    expect(screen.getByRole('article')).toHaveTextContent('Autumn series');
  });

  it('prints only the poster: controls and page heading are marked to stay off the paper', async () => {
    const { birds } = seed();
    const print = vi.fn();
    vi.stubGlobal('print', print);
    const { user } = openPosters();
    await user.selectOptions(screen.getByLabelText('Offering'), birds.id);

    await user.click(screen.getByRole('button', { name: 'Print poster' }));
    expect(print).toHaveBeenCalledTimes(1);

    const frame = poster('Birdwatching Basics').parentElement!;
    expect(frame).toHaveClass('schola-print-doc');
    expect(document.querySelectorAll('.schola-print-doc')).toHaveLength(1);
    for (const control of [screen.getByLabelText('Offering'), screen.getByLabelText('Paper size'), screen.getByLabelText('Colours'),
      screen.getByRole('heading', { level: 1 }), screen.getByRole('heading', { name: /^Preview/ })]) {
      expect(control.closest('.print\\:hidden')).not.toBeNull();
      expect(frame.contains(control)).toBe(false);
    }
    // The sheet size sent to the printer follows the paper chosen.
    const styles = () => [...document.querySelectorAll('style')].map(s => s.textContent).join('\n');
    expect(styles()).toContain('@page { size: 8.5in 11in; margin: 0; }');
    await user.selectOptions(screen.getByLabelText('Paper size'), 'letter-landscape');
    expect(styles()).toContain('@page { size: 11in 8.5in; margin: 0; }');
  });

  it('says so when this device cannot start printing from the button', async () => {
    seed();
    vi.stubGlobal('print', undefined);
    const { user } = openPosters();
    await user.click(screen.getByRole('button', { name: 'Print poster' }));
    expect(screen.getByText(/Printing could not be started from this button on this device/)).toBeInTheDocument();
  });

  it('offers archived offerings only when asked', async () => {
    const { old } = seed();
    const { user } = openPosters();
    const select = screen.getByLabelText('Offering') as HTMLSelectElement;
    expect([...select.options].map(o => o.value)).not.toContain(old.id);

    await user.click(screen.getByRole('checkbox', { name: 'Include archived offerings (1)' }));
    expect([...select.options].map(o => o.value)).toContain(old.id);
    await user.selectOptions(select, old.id);
    expect(poster('Last Year’s Quilting')).toHaveTextContent('Fridays · 1:00 PM');
  });

  it('explains what to do when there is nothing to make a poster for', async () => {
    initialize('own');
    const first = openPosters();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Posters$/);
    expect(screen.getByText('No offerings to make a poster for')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Offerings' })).toHaveAttribute('href', '/offerings');
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    first.unmount();

    mutate(db => {
      const c = addCourse(db, { title: 'Knot Tying', capacity: 5, feeCents: 4000 });
      setCourseArchived(db, c.id, true);
    });
    const { user } = openPosters();
    expect(screen.getByText('Every offering is archived.')).toBeInTheDocument();
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Print poster' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Include archived offerings (1)' }));
    expect(poster('Knot Tying')).toBeInTheDocument();
  });

  it('shows the picture, and a screen-only explanation in its place if it will not load', async () => {
    const { birds } = seed();
    mutate(db => { db.courses.find(c => c.id === birds.id)!.imageUrl = 'https://example.org/birds.jpg'; });
    const { user } = openPosters();
    await user.selectOptions(screen.getByLabelText('Offering'), birds.id);
    const p = poster('Birdwatching Basics');
    const img = p.querySelector('img')!;
    expect(img).toHaveAttribute('src', 'https://example.org/birds.jpg');

    fireEvent.error(img);
    expect(p.querySelector('img')).toBeNull();
    const placeholder = within(p).getByRole('img', { name: /No picture for Birdwatching Basics/ });
    expect(placeholder).toHaveTextContent('The picture could not be loaded, so it will be left off the printed poster.');
    expect(placeholder).toHaveClass('print:hidden');
  });

  it('leaves a picture with an address that is not allowed off the poster, and says why', async () => {
    const { birds } = seed();
    mutate(db => { db.courses.find(c => c.id === birds.id)!.imageUrl = 'javascript:alert(1)'; });
    const { user } = openPosters();
    await user.selectOptions(screen.getByLabelText('Offering'), birds.id);
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getByText('This offering\'s picture is left off the poster.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Offerings page' })).toHaveAttribute('href', `/offerings?edit=${birds.id}`);
  });
});
