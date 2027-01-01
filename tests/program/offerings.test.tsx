import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StorageError } from '../../src/core/errors';
import { SETTINGS_ID } from '../../src/core/model';
import type { DataStore } from '../../src/core/store';
import Offerings from '../../src/pages/admin/Offerings';
import { renderAs } from './render';
import { enrollment, seedProgram, type ProgramSeed } from './seed';

afterEach(cleanup);

async function open(opts: Parameters<typeof renderAs<ProgramSeed>>[1] = {}) {
  const out = await renderAs<ProgramSeed>(<Offerings />, { seed: seedProgram, ...opts });
  await screen.findByText(/offerings? in Fall 2026, by number/);
  return out;
}

const rowFor = (title: string) => screen.getByText(title).closest('tr') as HTMLElement;
const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map(c => c.textContent?.trim());

describe('Offerings list', () => {
  it('shows the current term sorted by number with presenters, enrollment and status', async () => {
    await open();
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map(r => cells(r)[0])).toEqual(['101', '150']);
    expect(cells(rowFor('Painting for Beginners')).slice(2, 8)).toEqual([
      'Course (meets several times)', 'Sep 8 – Oct 13, 2026', 'Dr. Robin Example', '2 of 3', '$85.00', 'Published',
    ]);
    expect(cells(rowFor('Birds of the Valley'))[5]).toBe('1 (no limit)');
    expect(screen.queryByText('Spring Garden Talk')).toBeNull();
  });

  it('filters by term, search, kind and status', async () => {
    const user = userEvent.setup();
    await open();
    await user.selectOptions(screen.getByLabelText('Term'), 'All terms');
    expect(screen.getByText('Spring Garden Talk')).toBeTruthy();
    await user.type(screen.getByLabelText('Search'), 'robin');
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect(screen.getByText('Painting for Beginners')).toBeTruthy();
    await user.clear(screen.getByLabelText('Search'));
    await user.selectOptions(screen.getByLabelText('Kind'), 'lecture');
    expect(screen.queryByText('Painting for Beginners')).toBeNull();
    await user.selectOptions(screen.getByLabelText('Status'), 'draft');
    expect(screen.getByText('No offerings match what you chose.')).toBeTruthy();
  });

  it('hides changes from read-only roles and shows details instead', async () => {
    const user = userEvent.setup();
    await open({ roles: ['executive'] });
    expect(screen.queryByRole('button', { name: /Add an offering/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Edit/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Download grid/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Details of 101 “Birds of the Valley”' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Lee Sample')).toBeTruthy();
    expect(within(dialog).getByText(/Thursday, Sep 10, 2026, 2:00 PM–3:30 PM/)).toBeTruthy();
  });

  it('shows a presenter only the offerings they present', async () => {
    await renderAs<ProgramSeed>(<Offerings />, { seed: seedProgram, roles: ['presenter'], user: s => ({ presenterId: s.lee.id }) });
    await screen.findByText('Birds of the Valley');
    expect(screen.queryByText('Painting for Beginners')).toBeNull();
    expect(screen.getByText('You are seeing only the offerings you present.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Add an offering/ })).toBeNull();
  });

  it('a presenter account not linked to a presenter sees nothing and is told why', async () => {
    await renderAs<ProgramSeed>(<Offerings />, { seed: seedProgram, roles: ['presenter'] });
    await screen.findByText('Your account is not linked to a presenter.');
    expect(screen.queryByText('Birds of the Valley')).toBeNull();
  });
});

describe('The catalog editor (catalog text only)', () => {
  it('corrects the title, text and picture of an offering and cannot change anything else there', async () => {
    const user = userEvent.setup();
    const { store, seeded } = await open({ roles: ['catalog-editor'] });
    expect(screen.queryByRole('button', { name: /Add an offering/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Edit 101/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Edit the catalog text of 101 “Birds of the Valley”' }));
    const dialog = screen.getByRole('dialog', { name: /Catalog text: 101/ });
    for (const notHere of ['Fee', 'Member fee', 'Most people who can enroll', 'Number', 'Status', 'Venue', 'Host', 'Term']) {
      expect(within(dialog).queryByLabelText(notHere), notHere).toBeNull();
    }
    const title = within(dialog).getByLabelText('Title') as HTMLInputElement;
    await user.clear(title);
    await user.type(title, 'Birds of the Whole Valley');
    await user.type(within(dialog).getByLabelText(/Picture credit/), 'Photo: A. Example');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const saved = (await store.collection('offerings').get(seeded.birds.id))!;
    expect(saved).toMatchObject({ title: 'Birds of the Whole Valley', imageCredit: 'Photo: A. Example' });
    expect({ ...saved, title: seeded.birds.title, imageCredit: seeded.birds.imageCredit, version: 1, updatedAt: '' })
      .toEqual({ ...seeded.birds, version: 1, updatedAt: '' });
    const [audit] = await store.collection('audit').list();
    expect(audit.summary).toBe('Edited the catalog text of offering 101 “Birds of the Whole Valley”.');
  });

  it('saves only the catalog boxes, so a store that refuses other fields still accepts the change', async () => {
    const user = userEvent.setup();
    const { store, seeded } = await open({ roles: ['catalog-editor'] });
    const update = vi.spyOn(store.collection('offerings'), 'update');
    await user.click(screen.getByRole('button', { name: 'Edit the catalog text of 150 “Painting for Beginners”' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Description/), ' Bring an apron.');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(Object.keys(update.mock.calls[0][1])).toEqual(['description']);
    expect(update.mock.calls[0][2]).toEqual({ expectedVersion: seeded.painting.version });
  });

  it('does not claim nobody is enrolled when the account may not see registrations', async () => {
    await open({ roles: ['catalog-editor'] });
    expect(cells(rowFor('Painting for Beginners'))[5]).toBe('—');
  });

  it('with the add-on, also changes the number, dates, class size and prices, and records what changed', async () => {
    const user = userEvent.setup();
    const { store, seeded } = await open({ roles: ['catalog-editor', 'catalog-details'] });
    const update = vi.spyOn(store.collection('offerings'), 'update');
    await user.click(screen.getByRole('button', { name: 'Edit the catalog entry of 101 “Birds of the Valley”' }));
    const dialog = screen.getByRole('dialog', { name: /Catalog entry: 101/ });
    for (const notHere of [/^Status/, /^Venue/, /^Host/, /^Term/, /Presenter’s fee/, /Other costs/]) {
      expect(within(dialog).queryByLabelText(notHere), String(notHere)).toBeNull();
    }
    const retype = async (label: string, value: string) => {
      const box = within(dialog).getByLabelText(label);
      await user.clear(box);
      await user.type(box, value);
    };
    await retype('Fee', 'abc');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(within(dialog).getByText(/That is not an amount of money/)).toBeTruthy();
    expect(update).not.toHaveBeenCalled();

    await retype('Fee', '30');
    await retype('Number (optional)', '102');
    await retype('Most people who can enroll (optional)', '40');
    fireEvent.change(within(dialog).getByLabelText('Date'), { target: { value: '2026-09-17' } });
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(Object.keys(update.mock.calls[0][1]).sort()).toEqual(['capacity', 'feeCents', 'number', 'schedule']);
    const saved = (await store.collection('offerings').get(seeded.birds.id))!;
    expect(saved).toMatchObject({ number: '102', capacity: 40, feeCents: 3000, title: seeded.birds.title, status: seeded.birds.status });
    expect(saved.schedule).toEqual({ ...seeded.birds.schedule, date: '2026-09-17' });
    const [audit] = await store.collection('audit').list();
    expect(audit.summary).toMatch(/^Edited the catalog entry of offering 102 “Birds of the Valley” \(number from 101 to 102; dates and times; class size from no limit to 40; fee from .+ to \$30\.00\)\.$/);
  });

  it('is not offered to roles without catalog.edit', async () => {
    await open({ roles: ['executive'] });
    expect(screen.queryByRole('button', { name: /Edit the catalog text/ })).toBeNull();
  });
});

describe('Adding and editing offerings', () => {
  it('adds an offering with a suggested number and records it in the audit trail', async () => {
    const user = userEvent.setup();
    const { store, seeded } = await open();
    await user.click(screen.getByRole('button', { name: /Add an offering/ }));
    const dialog = screen.getByRole('dialog');
    const number = within(dialog).getByLabelText('Number (optional)') as HTMLInputElement;
    expect(number.value).toBe('151'); // "Courses" series, 150 is taken in Fall 2026
    await user.selectOptions(within(dialog).getByLabelText('Kind of offering'), 'lecture');
    expect(number.value).toBe('100'); // "One-time events" series follows the kind
    await user.type(within(dialog).getByLabelText('Title'), 'Stars Tonight');
    await user.type(within(dialog).getByLabelText('Fee'), '20');
    await user.click(within(dialog).getByRole('radio', { name: 'One date' }));
    fireEvent.change(within(dialog).getByLabelText('Date'), { target: { value: '2026-10-01' } });
    expect(within(dialog).getByTestId('schedule-preview').textContent).toContain('Thursday, Oct 1, 2026');
    await user.click(within(dialog).getByRole('button', { name: 'Add offering' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const saved = (await store.collection('offerings').list()).find(o => o.title === 'Stars Tonight');
    expect(saved).toMatchObject({
      number: '100', kind: 'lecture', feeCents: 2000, termId: seeded.fall.id, status: 'draft', capacity: null,
      doorPriceCents: null, memberFeeCents: null, schedule: { kind: 'single', date: '2026-10-01', start: null, end: null },
    });
    const audit = await store.collection('audit').list();
    expect(audit.some(a => a.action === 'create' && a.recordId === saved!.id && a.collection === 'offerings')).toBe(true);
    expect(await screen.findByText('Added 100 “Stars Tonight”.')).toBeTruthy();
  });

  it('refuses to save with missing title and fee, and keeps nothing', async () => {
    const user = userEvent.setup();
    const { store } = await open();
    await user.click(screen.getByRole('button', { name: /Add an offering/ }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Add offering' }));
    expect(within(dialog).getByRole('alert').textContent).toMatch(/Please fix the \d+ boxes marked in red/);
    expect(within(dialog).getByText('Enter a title for the offering.')).toBeTruthy();
    expect(within(dialog).getByText('Enter the fee. Enter 0 if it is free.')).toBeTruthy();
    expect(within(dialog).getByText('Enter the date of the first meeting.')).toBeTruthy();
    expect(await store.collection('offerings').count()).toBe(3);
  });

  it('warns about a number already used in the term and will not save it', async () => {
    const user = userEvent.setup();
    const { store } = await open();
    await user.click(screen.getByRole('button', { name: 'Edit 101 “Birds of the Valley”' }));
    const dialog = screen.getByRole('dialog');
    const number = within(dialog).getByLabelText('Number (optional)');
    await user.clear(number);
    await user.type(number, '150');
    expect(within(dialog).getByText('Another offering in this term already has number 150.')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(within(dialog).getByText(/Number 150 is already used by “Painting for Beginners” in this term/)).toBeTruthy();
    expect((await store.collection('offerings').list()).find(o => o.title === 'Birds of the Valley')?.number).toBe('101');
  });

  it('keeps the input and offers to reload when someone else changed the offering', async () => {
    const user = userEvent.setup();
    const { store, seeded } = await open();
    await user.click(screen.getByRole('button', { name: 'Edit 101 “Birds of the Valley”' }));
    const dialog = screen.getByRole('dialog');
    await store.collection('offerings').update(seeded.birds.id, { title: 'Birds (changed elsewhere)' });
    const title = within(dialog).getByLabelText('Title') as HTMLInputElement;
    await user.clear(title);
    await user.type(title, 'Birds of the River');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await within(dialog).findByText('Someone else changed this offering while you were editing it.')).toBeTruthy();
    expect(title.value).toBe('Birds of the River');
    expect((await store.collection('offerings').get(seeded.birds.id))?.title).toBe('Birds (changed elsewhere)');
    await user.click(within(dialog).getByRole('button', { name: /Load their version/ }));
    await waitFor(() => expect((within(dialog).getByLabelText('Title') as HTMLInputElement).value).toBe('Birds (changed elsewhere)'));
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('shows why nothing was saved when the device refuses the write', async () => {
    const user = userEvent.setup();
    const { store } = await open();
    vi.spyOn(store.collection('offerings'), 'update').mockRejectedValue(new StorageError('write-failed', 'quota'));
    await user.click(screen.getByRole('button', { name: 'Edit 101 “Birds of the Valley”' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Title'), '!');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await within(dialog).findByText('This offering was not saved.')).toBeTruthy();
    expect(within(dialog).getByText(/storage is full or refused the change/)).toBeTruthy();
    expect((within(dialog).getByLabelText('Title') as HTMLInputElement).value).toBe('Birds of the Valley!');
    expect(await store.collection('audit').count()).toBe(0);
  });

  it('edits every kind of schedule with a live preview', async () => {
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole('button', { name: /Add an offering/ }));
    const dialog = screen.getByRole('dialog');
    const preview = () => within(dialog).getByTestId('schedule-preview').textContent ?? '';
    // Weekly (the default for a course): count, every week, a skipped holiday.
    fireEvent.change(within(dialog).getByLabelText('First meeting'), { target: { value: '2026-09-08' } });
    await user.type(within(dialog).getByLabelText('Number of meetings'), '4');
    fireEvent.change(within(dialog).getByLabelText('Dates to skip (optional)'), { target: { value: '2026-09-22' } });
    await user.click(within(dialog).getByRole('button', { name: 'Add date to skip' }));
    fireEvent.change(within(dialog).getByLabelText('Start time (optional)'), { target: { value: '10:00' } });
    fireEvent.change(within(dialog).getByLabelText('End time (optional)'), { target: { value: '11:30' } });
    expect(preview()).toContain('Tuesdays, 10:00 AM–11:30 AM, 4 meetings from Sep 8, 2026');
    expect(preview()).toContain('Tue, Sep 29, 2026');
    expect(preview()).not.toContain('Sep 22');
    // Every other week, until a date.
    await user.clear(within(dialog).getByLabelText('Repeat every how many weeks'));
    await user.type(within(dialog).getByLabelText('Repeat every how many weeks'), '2');
    await user.click(within(dialog).getByRole('radio', { name: 'On a date' }));
    fireEvent.change(within(dialog).getByLabelText('Last possible date'), { target: { value: '2026-10-20' } });
    expect(preview()).toContain('Every 2 weeks on Tuesday');
    expect(preview()).toContain('Meets on these 3 dates'); // Sep 8, (Sep 22 skipped), Oct 6, Oct 20
    // Monthly on the last Tuesday.
    await user.click(within(dialog).getByRole('radio', { name: /Once a month/ }));
    await user.selectOptions(within(dialog).getByLabelText('Which week of the month'), '-1');
    expect(preview()).toContain('The last Tuesday of each month');
    expect(preview()).toContain('Tue, Sep 29, 2026');
    // A list of dates.
    await user.click(within(dialog).getByRole('radio', { name: 'A list of dates' }));
    fireEvent.change(within(dialog).getByLabelText('Meeting dates (optional)'), { target: { value: '2026-11-05' } });
    await user.click(within(dialog).getByRole('button', { name: 'Add this date' }));
    fireEvent.change(within(dialog).getByLabelText('Meeting dates (optional)'), { target: { value: '2026-11-03' } });
    await user.click(within(dialog).getByRole('button', { name: 'Add this date' }));
    expect(preview()).toContain('2 meetings: Nov 3, 2026; Nov 5, 2026');
    await user.click(within(dialog).getByRole('button', { name: 'Remove Nov 3, 2026' }));
    expect(preview()).toContain('1 meeting: Nov 5, 2026');
    // To be announced.
    await user.click(within(dialog).getByRole('radio', { name: 'To be announced' }));
    expect(preview()).toContain('Dates to be announced');
    // A textbook that is ordered with the form.
    await user.click(within(dialog).getByRole('radio', { name: 'No meetings: a book or another item' }));
    expect(preview()).toContain('No meetings');
    expect(within(dialog).queryByLabelText(/Start time/)).toBeNull();
  });

  it('warns about a room clash before saving', async () => {
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole('button', { name: 'Edit 101 “Birds of the Valley”' }));
    const dialog = screen.getByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText('Venue (optional)'), 'Community Hall, Room A');
    expect(within(dialog).queryByText(/Room clash/)).toBeNull(); // Thursday 2 PM; the course meets Tuesdays at 10
    await user.click(within(dialog).getByRole('radio', { name: 'One date' }));
    fireEvent.change(within(dialog).getByLabelText('Date'), { target: { value: '2026-09-15' } });
    fireEvent.change(within(dialog).getByLabelText('Start time (optional)'), { target: { value: '11:00' } });
    expect(within(dialog).getByText('Room clash: another offering uses this venue at the same time.')).toBeTruthy();
    expect(within(dialog).getByText(/Sep 15, 2026, 11:00 AM–12:00 PM: 150 “Painting for Beginners”/)).toBeTruthy();
  });
});

describe('Registration deadline per offering', () => {
  async function perOffering(s: DataStore) {
    const seed = await seedProgram(s);
    const settings = await s.collection('settings').get(SETTINGS_ID);
    await s.collection('settings').update(SETTINGS_ID, {
      registration: { ...settings!.registration, deadlineMode: 'per-offering', daysBeforeFirstSession: 3 },
    });
    await s.collection('offerings').update(seed.birds.id, { registrationCloses: '2026-09-01', catalogOrder: 2 });
    return seed;
  }

  it('sets a closing date or no deadline, and says so when a cleared setting could not be stored', async () => {
    const user = userEvent.setup();
    const { store, seeded } = await open({ seed: perOffering });
    await user.click(screen.getByRole('button', { name: 'Edit 101 “Birds of the Valley”' }));
    let dialog = screen.getByRole('dialog');
    expect((within(dialog).getByLabelText('Last day to register') as HTMLInputElement).value).toBe('2026-09-01');
    expect(within(dialog).getByRole('radio', { name: 'Follow the school’s rule: close 3 days before the first meeting (Sep 7, 2026)' })).toBeTruthy();
    await user.click(within(dialog).getByRole('radio', { name: 'No deadline for this offering' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await store.collection('offerings').get(seeded.birds.id))?.registrationCloses).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Edit 101 “Birds of the Valley”' }));
    dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: /Follow the school’s rule/ }));
    await user.clear(within(dialog).getByLabelText('Position in the catalog (optional)'));
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // The in-memory store cannot remove a field with a patch: the screen must not pretend it did.
    const after = await store.collection('offerings').get(seeded.birds.id);
    if (after?.registrationCloses !== undefined || after?.catalogOrder !== undefined) {
      expect(await screen.findByText(/Saved, but this kind of storage could not clear/)).toBeTruthy();
    } else {
      expect(screen.queryByText(/could not clear/)).toBeNull();
    }
  });
});

describe('Status, copying and the grid', () => {
  it('asks before cancelling an offering people are enrolled in, then records the change', async () => {
    const user = userEvent.setup();
    const { store, seeded } = await open();
    await user.click(screen.getByRole('button', { name: 'Change the status of 150 “Painting for Beginners”' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: /Cancel it/ }));
    expect(within(dialog).getByText('2 people are enrolled; they will need to be told.')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Yes, cancel the offering' }));
    // They are not told by themselves: Schola offers the letter.
    const told = await screen.findByRole('dialog', { name: '150 “Painting for Beginners” is cancelled' });
    expect(within(told).getByRole('link', { name: 'Write to them now' }).getAttribute('href')).toBe(`/admin/reminders?cancelled=${seeded.painting.id}`);
    await user.click(within(told).getByRole('button', { name: 'Later' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await store.collection('offerings').get(seeded.painting.id))?.status).toBe('cancelled');
    const audit = await store.collection('audit').list();
    expect(audit.map(a => a.summary)).toContain('Offering 150 “Painting for Beginners”: status changed from Published to Cancelled.');
  });

  it('asks again in the edit form when cancelling there', async () => {
    const user = userEvent.setup();
    const { store, seeded } = await open();
    await user.click(screen.getByRole('button', { name: 'Edit 150 “Painting for Beginners”' }));
    const dialog = screen.getByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText('Status'), 'cancelled');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    const confirm = await screen.findByRole('dialog', { name: 'Cancel 150 “Painting for Beginners”?' });
    await user.click(within(confirm).getByRole('button', { name: 'Do not cancel it' }));
    expect((await store.collection('offerings').get(seeded.painting.id))?.status).toBe('published');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await user.click(within(await screen.findByRole('dialog', { name: /^Cancel 150/ })).getByRole('button', { name: 'Yes, cancel the offering' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await store.collection('offerings').get(seeded.painting.id))?.status).toBe('cancelled');
  });

  it('copies an offering to the next term with that term\'s number and moved dates', async () => {
    const user = userEvent.setup();
    const { store, seeded } = await open();
    await user.click(screen.getByRole('button', { name: 'Copy 101 “Birds of the Valley” to another term' }));
    const dialog = screen.getByRole('dialog');
    expect((within(dialog).getByLabelText('Copy to which term') as HTMLSelectElement).value).toBe(seeded.spring.id);
    expect((within(dialog).getByLabelText('Number in the new term (optional)') as HTMLInputElement).value).toBe('200');
    expect(within(dialog).getByText('The copy will first meet on Jan 21, 2027.')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Make the copy' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const copy = (await store.collection('offerings').list()).find(o => o.termId === seeded.spring.id && o.title === 'Birds of the Valley');
    expect(copy).toMatchObject({ number: '200', status: 'draft', schedule: { kind: 'single', date: '2027-01-21' }, feeCents: 1500 });
    expect(await store.collection('enrollments').count({ where: { offeringId: copy!.id } })).toBe(0);
  });

  it('deletes an unused draft but refuses one with enrollments', async () => {
    const user = userEvent.setup();
    const { store, seeded } = await open({
      seed: async (s: DataStore) => {
        const seed = await seedProgram(s);
        await s.collection('offerings').update(seed.birds.id, { status: 'draft' });
        await s.collection('offerings').update(seed.painting.id, { status: 'draft' });
        await s.collection('enrollments').insert(enrollment(seed.painting.id, seed.people[2].id));
        return seed;
      },
    });
    await user.click(screen.getByRole('button', { name: 'Delete 150 “Painting for Beginners”' }));
    await user.click(screen.getByRole('button', { name: 'Yes, delete it' }));
    expect(await screen.findByText(/cannot be deleted because it has 3 enrollments/)).toBeTruthy();
    expect(await store.collection('offerings').get(seeded.painting.id)).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Keep it' }));
    await store.collection('enrollments').list({ where: { offeringId: seeded.birds.id } })
      .then(list => Promise.all(list.map(e => store.collection('enrollments').remove(e.id))));
    await user.click(screen.getByRole('button', { name: 'Delete 101 “Birds of the Valley”' }));
    await user.click(screen.getByRole('button', { name: 'Yes, delete it' }));
    await waitFor(() => expect(screen.queryByText('Birds of the Valley')).toBeNull());
    expect((await store.collection('audit').list()).some(a => a.action === 'delete' && a.recordId === seeded.birds.id)).toBe(true);
  });

  it('downloads the grid as a CSV file with a byte-order mark for Excel', async () => {
    const user = userEvent.setup();
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => { blobs.push(b); return 'blob:grid'; }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await open();
    await user.click(screen.getByRole('button', { name: /Download grid for Excel/ }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'CSV file' }));
    await waitFor(() => expect(blobs).toHaveLength(1));
    expect(click).toHaveBeenCalled();
    const bytes = new Uint8Array(await blobs[0].arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder().decode(bytes.slice(3));
    const lines = text.trim().split('\r\n');
    expect(lines[0]).toBe('Offering number,Title,Description,Presenter name,Presenter biography,Host,Image link,Cost,'
      + "Presenter's remuneration,Number registered,Enrollment maximum,Number paying at the door,Door price,Total attending,Profit or loss");
    expect(lines[1].startsWith('101,Birds of the Valley,')).toBe(true);
    expect(lines[1].endsWith(',15.00,50.00,1,,0,20.00,0,-35.00')).toBe(true);
    expect(lines[2]).toContain('Example Public Library');
    expect(await screen.findByText('Downloaded offerings-fall-2026.csv. Look for it in your Downloads folder.')).toBeTruthy();
  });

  it('says which grid columns are blank for a role that may not see the records behind them', async () => {
    const user = userEvent.setup();
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => { blobs.push(b); return 'blob:grid'; }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await open({ roles: ['registrar'] });
    await user.click(screen.getByRole('button', { name: /Download grid for Excel/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/may not see expenses, so profit or loss is left blank/)).toBeTruthy();
    expect(within(dialog).queryByText(/may not see meetings/)).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'CSV file' }));
    await waitFor(() => expect(blobs).toHaveLength(1));
    const lines = (await blobs[0].text()).trim().split('\r\n');
    expect(lines[1].endsWith(',15.00,50.00,1,,0,20.00,0,')).toBe(true);
  });
});
