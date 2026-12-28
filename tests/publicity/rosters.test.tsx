import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CustomFieldDef } from '../../src/core/model';
import type { DataStore } from '../../src/core/store';
import Rosters from '../../src/pages/admin/Rosters';
import { offering, person, presenter, term } from '../helpers/factories';
import { captureDownloads, enrollment, FailingStore, registration, renderPage } from './helpers';

const FIELDS: CustomFieldDef[] = [
  { key: 'lunch', label: 'Lunch choice', entity: 'enrollment', type: 'text', order: 1, onAttendanceSheet: true },
  { key: 'medical', label: 'Medical notes', entity: 'person', type: 'text', order: 2, onAttendanceSheet: true, sensitive: true },
  { key: 'parking', label: 'Parking permit', entity: 'registration', type: 'yesno', order: 3, onAttendanceSheet: true },
];

async function seed(store: DataStore) {
  await store.collection('terms').insert({ ...term(), id: 't1' });
  await store.collection('presenters').insert({ ...presenter({ name: 'Dr. Robin Example' }), id: 'pr1' });
  await store.collection('venues').insert({ id: 'v1', name: 'Main Library', room: 'Room 2', capacity: null, active: true });
  await store.collection('offerings').insert({ ...offering({ termId: 't1', presenterIds: ['pr1'], venueId: 'v1' }), id: 'o1' });
  await store.collection('offerings').insert({ ...offering({ termId: 't1', number: '102', title: 'Tai Chi', presenterIds: [] }), id: 'o2' });
  await store.collection('people').insert({ ...person({ firstName: 'Pat', lastName: 'Sample', street: '12 Elm St', city: 'Springfield', custom: { medical: 'Uses a cane' } }), id: 'p1' });
  await store.collection('people').insert({ ...person({ firstName: 'Lee', lastName: 'Adams', email: 'lee@example.org', phone: '555-0102' }), id: 'p2' });
  await store.collection('people').insert({ ...person({ firstName: 'Kim', lastName: 'Waiting', email: 'kim@example.org', phone: '555-0103' }), id: 'p3' });
  await store.collection('registrations').insert({ ...registration('p1', { custom: { parking: true } }), id: 'r1' });
  await store.collection('enrollments').insert({ ...enrollment('p1', 'o1', { registrationId: 'r1', custom: { lunch: 'Vegetarian' } }), id: 'e1' });
  await store.collection('enrollments').insert({ ...enrollment('p2', 'o1'), id: 'e2' });
  await store.collection('enrollments').insert({ ...enrollment('p3', 'o1', { status: 'waitlisted', waitlistPosition: 1 }), id: 'e3' });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-09-08T12:00:00'));
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const settings = { customFields: FIELDS, currentTermId: 't1' };

describe('Rosters: name tags', () => {
  it('makes a PDF for everybody enrolled', async () => {
    const captured = captureDownloads();
    try {
      await renderPage(<Rosters />, { roles: ['registrar'], seed, settings });
      await userEvent.setup({ advanceTimers: () => {} }).click(await screen.findByRole('button', { name: 'Name tags (PDF)' }));
      await waitFor(() => expect(captured.files.map(f => f.name)).toEqual(['name-tags-101.pdf']), { timeout: 8000 });
      expect(await captured.files[0].text()).toMatch(/^%PDF-/);
    } finally { captured.restore(); }
  });
});

describe('Rosters: class list', () => {
  it('shows the class list with contact details and custom columns to a registrar, and the waitlist separately', async () => {
    await renderPage(<Rosters />, { roles: ['registrar'], seed, settings });
    const list = await screen.findByRole('region', { name: /People enrolled in 101 · Painting for Beginners/ });
    const table = within(list);
    expect(table.getByRole('rowheader', { name: 'Adams, Lee' })).toBeInTheDocument();
    expect(table.getByRole('rowheader', { name: 'Sample, Pat' })).toBeInTheDocument();
    expect(table.getByRole('columnheader', { name: 'Email' })).toBeInTheDocument();
    expect(table.getByText('lee@example.org')).toBeInTheDocument();
    expect(table.getByText('12 Elm St, Springfield')).toBeInTheDocument();
    expect(table.getByRole('columnheader', { name: /Medical notes/ })).toBeInTheDocument();
    expect(table.getByText('Uses a cane')).toBeInTheDocument();
    expect(table.getByText('Vegetarian')).toBeInTheDocument();
    expect(table.getByText('Yes')).toBeInTheDocument();
    expect(table.queryByText('Waiting, Kim')).not.toBeInTheDocument();
    const waitlist = screen.getByRole('region', { name: /Waitlist for/ });
    expect(within(waitlist).getByText('Waiting, Kim')).toBeInTheDocument();
    expect(screen.getByText(/2 people are enrolled out of 20 places\. 1 waiting for a place\./)).toBeInTheDocument();
  });

  it('hides contact details and private columns from a role without contact access', async () => {
    await renderPage(<Rosters />, { roles: ['program-chair'], seed, settings });
    const list = await screen.findByRole('region', { name: /People enrolled in/ });
    expect(within(list).getByText('Sample, Pat')).toBeInTheDocument();
    expect(within(list).queryByRole('columnheader', { name: 'Email' })).not.toBeInTheDocument();
    expect(within(list).queryByText(/Medical notes/)).not.toBeInTheDocument();
    expect(screen.queryByText('lee@example.org')).not.toBeInTheDocument();
    expect(screen.queryByText('Uses a cane')).not.toBeInTheDocument();
    expect(screen.getByText(/your account is not allowed to see contact details/)).toBeInTheDocument();
  });

  it('downloads the class list as CSV, with contact columns only when allowed', async () => {
    const dl = captureDownloads();
    try {
      await renderPage(<Rosters />, { roles: ['registrar'], seed, settings });
      await screen.findByRole('region', { name: /People enrolled in/ });
      await userEvent.click(screen.getByRole('button', { name: 'Download class list (CSV)' }));
      await waitFor(() => expect(dl.files).toHaveLength(1));
      expect(dl.files[0].name).toBe('class-list-101.csv');
      const text = await dl.files[0].text();
      expect(text).toContain('"Email"');
      expect(text).toContain('"lee@example.org"');
      expect(text).toContain('"Waitlisted (1)"');
      expect(await screen.findByText(/Downloaded class-list-101\.csv/)).toBeInTheDocument();
    } finally {
      dl.restore();
    }
    cleanup();
    const dl2 = captureDownloads();
    try {
      await renderPage(<Rosters />, { roles: ['program-chair'], seed, settings });
      await screen.findByRole('region', { name: /People enrolled in/ });
      await userEvent.click(screen.getByRole('button', { name: 'Download class list (CSV)' }));
      await waitFor(() => expect(dl2.files).toHaveLength(1));
      const text = await dl2.files[0].text();
      expect(text).not.toContain('Email');
      expect(text).not.toContain('example.org');
    } finally {
      dl2.restore();
    }
  });

  it('says so when the device will not make the file, instead of claiming success', async () => {
    const original = URL.createObjectURL;
    // jsdom has no createObjectURL: the export must fail honestly.
    (URL as unknown as { createObjectURL?: unknown }).createObjectURL = undefined;
    try {
      await renderPage(<Rosters />, { roles: ['registrar'], seed, settings });
      await screen.findByRole('region', { name: /People enrolled in/ });
      await userEvent.click(screen.getByRole('button', { name: 'Download class list (CSV)' }));
      expect(await screen.findByText(/could not be made on this device/)).toBeInTheDocument();
      expect(screen.queryByText(/Downloaded/)).not.toBeInTheDocument();
    } finally {
      URL.createObjectURL = original;
    }
  });
});

describe('Rosters: presenters see only their own offerings', () => {
  it('lists only offerings the presenter presents', async () => {
    await renderPage(<Rosters />, { roles: ['presenter'], presenterId: 'pr1', seed, settings });
    const select = await screen.findByLabelText('Offering');
    const options = within(select).getAllByRole('option').map(o => o.textContent);
    expect(options).toEqual(['101 · Painting for Beginners']);
  });

  it('explains when the account is not linked to a presenter record', async () => {
    await renderPage(<Rosters />, { roles: ['presenter'], presenterId: null, seed, settings });
    expect(await screen.findByText(/not linked to a presenter record/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Offering')).not.toBeInTheDocument();
  });
});

describe('Rosters: taking attendance', () => {
  it('saves ticks, walk-ins and the meeting log, and only then says so', async () => {
    const { store } = await renderPage(<Rosters />, { roles: ['registrar'], seed, settings });
    await screen.findByRole('region', { name: /People enrolled in/ });
    await userEvent.click(screen.getByRole('tab', { name: 'Attendance' }));
    expect(screen.getByRole('heading', { name: 'Take attendance: Tuesday, Sep 8, 2026' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: /Sample, Pat/ }));
    const walkIns = screen.getByLabelText('Walk-ins');
    await userEvent.clear(walkIns);
    await userEvent.type(walkIns, '2');
    expect(screen.getByText('You have changes that are not saved yet.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save attendance' }));

    await screen.findAllByText('Attendance saved for Tuesday, Sep 8, 2026: 1 present, 1 absent, 2 walk-ins.');
    const logs = await store.collection('sessions').list();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ offeringId: 'o1', date: '2026-09-08', held: true, walkInCount: 2, recordedByUserId: 'test-user' });
    const marks = await store.collection('attendance').list();
    expect(marks.map(m => [m.personId, m.present]).sort()).toEqual([['p1', true], ['p2', false]]);
    const audit = await store.collection('audit').list();
    expect(audit.map(a => a.summary)).toEqual(['Attendance for 101 · Painting for Beginners on Sep 8, 2026: 1 present, 1 absent, 2 walk-ins.']);
    // The summary table below now shows the meeting.
    const history = screen.getByRole('table', { name: /Attendance at each meeting/ });
    expect(within(history).getByText('1 of 2')).toBeInTheDocument();
    expect(within(history).getByText('50%')).toBeInTheDocument();
  });

  it('updates earlier marks instead of adding duplicates', async () => {
    const { store } = await renderPage(<Rosters />, {
      roles: ['door-volunteer'], seed: async s => {
        await seed(s);
        await s.collection('attendance').insert({ offeringId: 'o1', date: '2026-09-08', personId: 'p1', present: true });
      }, settings,
    });
    await screen.findByRole('tab', { name: 'Attendance' });
    await userEvent.click(screen.getByRole('tab', { name: 'Attendance' }));
    const pat = await screen.findByRole('checkbox', { name: /Sample, Pat/ });
    await waitFor(() => expect(pat).toBeChecked());
    await userEvent.click(pat);
    await userEvent.click(screen.getByRole('button', { name: 'Save attendance' }));
    await screen.findAllByText(/Attendance saved for Tuesday, Sep 8, 2026: 0 present, 2 absent/);
    const marks = await store.collection('attendance').list();
    expect(marks).toHaveLength(2);
    expect(marks.find(m => m.personId === 'p1')).toMatchObject({ present: false, version: 2 });
  });

  it('keeps the ticks and says the attendance was not saved when the store refuses', async () => {
    const store = new FailingStore(['sessions', 'attendance'], 'This device refused to save.');
    await renderPage(<Rosters />, { roles: ['registrar'], seed, settings, store });
    store.failNow = true;
    await screen.findByRole('region', { name: /People enrolled in/ });
    await userEvent.click(screen.getByRole('tab', { name: 'Attendance' }));
    await userEvent.click(screen.getByRole('checkbox', { name: /Adams, Lee/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Save attendance' }));
    const alert = await screen.findByText('Attendance was not saved.');
    expect(alert.closest('[role="alert"]')).toHaveTextContent('This device refused to save.');
    expect(screen.queryByText(/Attendance saved for/)).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Adams, Lee/ })).toBeChecked();
    expect(await store.collection('sessions').list()).toHaveLength(0);
    expect(await store.collection('audit').list()).toHaveLength(0);
  });

  it('asks for a whole number of walk-ins', async () => {
    const { store } = await renderPage(<Rosters />, { roles: ['registrar'], seed, settings });
    await screen.findByRole('region', { name: /People enrolled in/ });
    await userEvent.click(screen.getByRole('tab', { name: 'Attendance' }));
    const walkIns = screen.getByLabelText('Walk-ins');
    await userEvent.clear(walkIns);
    await userEvent.type(walkIns, 'a few');
    await userEvent.click(screen.getByRole('button', { name: 'Save attendance' }));
    expect(await screen.findByText('Enter the number of walk-ins as a whole number, such as 0 or 3.')).toBeInTheDocument();
    expect(await store.collection('sessions').list()).toHaveLength(0);
  });

  it('records a cancelled meeting without marking anyone absent', async () => {
    const { store } = await renderPage(<Rosters />, { roles: ['registrar'], seed, settings });
    await screen.findByRole('region', { name: /People enrolled in/ });
    await userEvent.click(screen.getByRole('tab', { name: 'Attendance' }));
    await userEvent.click(screen.getByRole('radio', { name: 'No, it was cancelled' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save attendance' }));
    await screen.findAllByText('Saved: the meeting on Tuesday, Sep 8, 2026 is recorded as not held.');
    expect((await store.collection('sessions').list())[0]).toMatchObject({ held: false, walkInCount: 0 });
    expect(await store.collection('attendance').list()).toHaveLength(0);
  });

  it('asks before leaving a meeting with unsaved ticks', async () => {
    await renderPage(<Rosters />, { roles: ['registrar'], seed, settings });
    await screen.findByRole('region', { name: /People enrolled in/ });
    await userEvent.click(screen.getByRole('tab', { name: 'Attendance' }));
    await userEvent.click(screen.getByRole('checkbox', { name: /Adams, Lee/ }));
    await userEvent.selectOptions(screen.getByLabelText('Meeting date'), '2026-09-15');
    const dialog = await screen.findByRole('dialog', { name: 'Leave without saving the attendance?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Stay here' }));
    expect(screen.getByRole('heading', { name: 'Take attendance: Tuesday, Sep 8, 2026' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Adams, Lee/ })).toBeChecked();
  });

  it('shows attendance read-only to roles that may not record it', async () => {
    await renderPage(<Rosters />, { roles: ['reports'], seed, settings });
    await screen.findByRole('region', { name: /People enrolled in/ });
    await userEvent.click(screen.getByRole('tab', { name: 'Attendance' }));
    expect(screen.getByText('Your account can see attendance but not record it.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save attendance' })).not.toBeInTheDocument();
  });
});

describe('Rosters: printing sign-in sheets', () => {
  it('prints every meeting of an offering, one sheet each, with extra blank columns remembered on this device', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    await renderPage(<Rosters />, { roles: ['registrar'], seed, settings });
    await screen.findByRole('region', { name: /People enrolled in/ });
    await userEvent.click(screen.getByRole('tab', { name: 'Print sign-in sheets' }));
    await userEvent.click(screen.getByRole('radio', { name: /Every meeting of 101 · Painting for Beginners \(6 sheets\)/ }));
    await userEvent.type(screen.getByLabelText(/New column heading/), 'Paid');
    await userEvent.click(screen.getByRole('button', { name: 'Add column' }));
    expect(JSON.parse(localStorage.getItem('schola.pref.rosters.extraColumns') ?? '[]')).toEqual(['Paid']);
    expect(screen.getByText('6 sheets will print, each starting on a new page.', { exact: false })).toBeInTheDocument();

    const doc = await screen.findByTestId('print-document');
    const sheets = within(doc).getAllByRole('region', { name: /Sign-in sheet for Painting for Beginners/ });
    expect(sheets).toHaveLength(6);
    expect(within(sheets[0]).getByText(/Tuesday, Sep 8, 2026 \(meeting 1 of 6\)/)).toBeInTheDocument();
    expect(within(sheets[0]).getByRole('columnheader', { name: 'Paid' })).toBeInTheDocument();
    expect(within(sheets[0]).getByText('Main Library, Room 2')).toBeInTheDocument();
    expect(within(sheets[0]).getByText('Dr. Robin Example')).toBeInTheDocument();
    // Contact details are left off unless asked for.
    expect(within(doc).queryByText('lee@example.org')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Print sheets' }));
    expect(print).toHaveBeenCalledTimes(1);

    cleanup();
    await renderPage(<Rosters />, { roles: ['registrar'], seed, settings });
    await screen.findByRole('region', { name: /People enrolled in/ });
    await userEvent.click(screen.getByRole('tab', { name: 'Print sign-in sheets' }));
    expect(screen.getByRole('list', { name: 'Extra blank columns' })).toHaveTextContent('Paid');
  });

  it('prints the whole term: every meeting of every published offering', async () => {
    await renderPage(<Rosters />, { roles: ['registrar'], seed, settings });
    await screen.findByRole('region', { name: /People enrolled in/ });
    await userEvent.click(screen.getByRole('tab', { name: 'Print sign-in sheets' }));
    await userEvent.click(screen.getByRole('radio', { name: /Every meeting of every offering in Fall 2026 \(12 sheets\)/ }));
    const doc = await screen.findByTestId('print-document');
    await waitFor(() => expect(within(doc).getAllByRole('region', { name: /Sign-in sheet for/ })).toHaveLength(12));
    expect(within(doc).getAllByRole('region', { name: /Sign-in sheet for Tai Chi/ })).toHaveLength(6);
  });

  it('adds contact details only when asked, and only for roles allowed to see them', async () => {
    await renderPage(<Rosters />, { roles: ['registrar'], seed, settings });
    await screen.findByRole('region', { name: /People enrolled in/ });
    await userEvent.click(screen.getByRole('tab', { name: 'Print sign-in sheets' }));
    await userEvent.click(screen.getByRole('checkbox', { name: /Print addresses, phone numbers and email addresses/ }));
    const doc = await screen.findByTestId('print-document');
    expect(within(doc).getByText('lee@example.org')).toBeInTheDocument();
    cleanup();
    await renderPage(<Rosters />, { roles: ['door-volunteer'], seed, settings });
    await screen.findByRole('region', { name: /People enrolled in/ });
    await userEvent.click(screen.getByRole('tab', { name: 'Print sign-in sheets' }));
    expect(screen.queryByRole('checkbox', { name: /Print addresses/ })).not.toBeInTheDocument();
  });

  it('refuses an empty or duplicate column heading with a clear message', async () => {
    await renderPage(<Rosters />, { roles: ['registrar'], seed, settings });
    await screen.findByRole('region', { name: /People enrolled in/ });
    await userEvent.click(screen.getByRole('tab', { name: 'Print sign-in sheets' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add column' }));
    expect(screen.getByText(/Type a heading for the new column/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/New column heading/), 'Lunch');
    await userEvent.click(screen.getByRole('button', { name: 'Add column' }));
    await userEvent.type(screen.getByLabelText(/New column heading/), 'lunch');
    await userEvent.click(screen.getByRole('button', { name: 'Add column' }));
    expect(screen.getByText('There is already a column called “lunch”.')).toBeInTheDocument();
  });
});
