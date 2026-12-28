import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '../../src/core/errors';
import type { PublicRegistrationApi } from '../../src/core/publicRegistration';
import { createLocalPublicApi } from '../../src/core/registration';
import type { DataStore } from '../../src/core/store';
import PublicCatalog from '../../src/pages/public/PublicCatalog';
import { renderWithSchool } from '../helpers/renderWithSchool';
import { captureDownloads } from '../publicity/helpers';
import { fillSeats, seedSchool, settingsWith, TODAY, type Seeded } from './helpers';

const localApi = (s: DataStore) => createLocalPublicApi(s, { today: () => TODAY });

let seeded: Seeded;
async function seed(store: DataStore) {
  seeded = await seedSchool(store, settingsWith({}, { membership: { enabled: true, feeCents: 2500, label: 'Membership' } }));
  const presenter = await store.collection('presenters').insert({
    name: 'Dr. Robin Example', bio: 'Taught watercolor for thirty years.', photoUrl: 'https://example.org/robin.jpg',
    defaultFeeCents: 0, taxFormOnFile: false, active: true, custom: {},
  });
  await store.collection('offerings').update(seeded.painting.id, {
    presenterIds: [presenter.id], description: 'Learn washes, layering and color mixing.', imageUrl: 'https://example.org/paint.jpg',
  });
}

beforeEach(() => sessionStorage.clear());
afterEach(cleanup);

describe('PublicCatalog', () => {
  it('lists open offerings with schedule, fee and places, and keeps choices for the tab', async () => {
    const user = userEvent.setup();
    await renderWithSchool(<PublicCatalog />, { roles: null, seed, publicApi: localApi });
    const card = (await screen.findByRole('heading', { name: 'Painting for Beginners' })).closest('article') as HTMLElement;
    expect(within(card).getByText(/No\. 101/)).toBeInTheDocument();
    expect(within(card).getByText('Tuesdays, 10:00 AM–12:00 PM, 6 meetings from Sep 8, 2026')).toBeInTheDocument();
    expect(within(card).getByText(/\$85 \(\$70 for members\)/)).toBeInTheDocument();
    expect(within(card).getByText(/2 places left/)).toBeInTheDocument();
    expect(within(card).getByText('With Dr. Robin Example')).toBeInTheDocument();
    expect(within(card).getByRole('img', { name: 'Dr. Robin Example' })).toHaveAttribute('src', 'https://example.org/robin.jpg');

    await user.click(within(card).getByRole('button', { name: /Add to my registration/ }));
    expect(screen.getByText('1 chosen')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Register' })).toHaveAttribute('href', '/register');
    expect(JSON.parse(sessionStorage.getItem('schola:registration-basket') ?? '[]')).toEqual([seeded.painting.id]);
    expect(within(card).getByText('In your registration')).toBeInTheDocument();

    await user.click(within(card).getByRole('button', { name: /Remove from my registration/ }));
    expect(screen.queryByText('1 chosen')).not.toBeInTheDocument();
    expect(sessionStorage.getItem('schola:registration-basket')).toBeNull();
  });

  it('searches and filters', async () => {
    const user = userEvent.setup();
    await renderWithSchool(<PublicCatalog />, { roles: null, seed, publicApi: localApi });
    await screen.findByRole('heading', { name: 'Painting for Beginners' });
    await user.type(screen.getByLabelText('Search'), 'history');
    expect(screen.queryByRole('heading', { name: 'Painting for Beginners' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Local History Walks' })).toBeInTheDocument();
    expect(screen.getByText('Showing 1 of 2.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Clear the search/ }));
    await user.selectOptions(screen.getByLabelText('Day of the week'), 'Tuesday');
    expect(screen.getByRole('heading', { name: 'Painting for Beginners' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Local History Walks' })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Day of the week'), '');
    await user.selectOptions(screen.getByLabelText('Subject'), 'History');
    expect(screen.queryByRole('heading', { name: 'Painting for Beginners' })).not.toBeInTheDocument();
  });

  it('shows waitlist and closed offerings honestly', async () => {
    await renderWithSchool(<PublicCatalog />, {
      roles: null,
      seed: async s => {
        await seed(s);
        await fillSeats(s, seeded.painting.id, 2);
        await s.collection('terms').update(seeded.term.id, { registrationOpens: '2026-09-01' });
        await s.collection('offerings').update(seeded.history.id, { termId: null });
      },
      publicApi: localApi,
    });
    const painting = (await screen.findByRole('heading', { name: 'Painting for Beginners' })).closest('article') as HTMLElement;
    expect(within(painting).getByText(/Closed\./)).toBeInTheDocument();
    expect(within(painting).getByText(/Registration opens Sep 1, 2026/)).toBeInTheDocument();
    expect(within(painting).queryByRole('button', { name: /Add/ })).not.toBeInTheDocument();
    cleanup();

    await renderWithSchool(<PublicCatalog />, {
      roles: null,
      seed: async s => { await seed(s); await fillSeats(s, seeded.painting.id, 2); },
      publicApi: localApi,
    });
    const full = (await screen.findByRole('heading', { name: 'Painting for Beginners' })).closest('article') as HTMLElement;
    expect(within(full).getByText(/Waitlist\./)).toBeInTheDocument();
    expect(within(full).getByRole('button', { name: /Add \(join the waitlist\)/ })).toBeInTheDocument();
  });

  it('opens the details with the full description and presenter biography', async () => {
    const user = userEvent.setup();
    await renderWithSchool(<PublicCatalog />, { roles: null, seed, publicApi: localApi });
    const card = (await screen.findByRole('heading', { name: 'Painting for Beginners' })).closest('article') as HTMLElement;
    await user.click(within(card).getByRole('button', { name: /Details/ }));
    const dialog = screen.getByRole('dialog', { name: 'Painting for Beginners' });
    expect(within(dialog).getByText('Learn washes, layering and color mixing.')).toBeInTheDocument();
    expect(within(dialog).getByText('Taught watercolor for thirty years.')).toBeInTheDocument();
    expect(within(dialog).getByText('All 6 dates')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /Add to my registration/ }));
    expect(screen.getByText('1 chosen')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Back to the list' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('offers a printable mail-in form built from the open offerings', async () => {
    const user = userEvent.setup();
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    await renderWithSchool(<PublicCatalog />, { roles: null, seed, publicApi: localApi });
    await user.click(await screen.findByRole('button', { name: /Print a mail-in form/ }));
    const sheet = screen.getByRole('article', { name: 'Registration form' });
    expect(within(sheet).getByText('Painting for Beginners')).toBeInTheDocument();
    expect(within(sheet).getByText('Example Lifelong Learning', { selector: 'strong' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Print the form/ }));
    expect(print).toHaveBeenCalled();
    expect(screen.getByText(/Save as PDF/)).toBeInTheDocument();
  });

  it('says online registration is not available here, with the office contact, when there is no public API', async () => {
    await renderWithSchool(<PublicCatalog />, {
      roles: null,
      seed: async s => { await s.collection('settings').putMany([settingsWith()]); },
    });
    expect(await screen.findByRole('heading', { name: 'Online registration is not available here' })).toBeInTheDocument();
    expect(await screen.findByText(/Call 555-0100 or email office@example.org/)).toBeInTheDocument();
  });

  it('explains a failed load and tries again', async () => {
    const user = userEvent.setup();
    let fail = true;
    let real: PublicRegistrationApi;
    const flaky = (s: DataStore): PublicRegistrationApi => {
      real = localApi(s);
      return {
        schoolInfo: () => (fail ? Promise.reject(new DomainError('down', 'Server is down')) : real.schoolInfo()),
        listOfferings: () => real.listOfferings(),
        submit: i => real.submit(i),
        site: () => real.site(),
        findPeople: q => real.findPeople(q),
        personPlaces: (id, check) => real.personPlaces(id, check),
      };
    };
    await renderWithSchool(<PublicCatalog />, { roles: null, seed, publicApi: flaky });
    expect(await screen.findByRole('heading', { name: 'We could not load the list right now' })).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Painting for Beginners' })).toBeInTheDocument());
  });
});

describe('calendar files on the public pages', () => {
  // The pages leave out meetings that are over.
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-08-20T12:00:00')); });
  afterEach(() => { vi.useRealTimers(); });

  it('hands over all classes, those found, or one, and says how to import the file', async () => {
    const captured = captureDownloads();
    try {
      const user = userEvent.setup();
      await renderWithSchool(<PublicCatalog />, { roles: null, seed, publicApi: localApi });
      await user.click(await screen.findByRole('button', { name: 'Calendar file of all classes' }));
      await waitFor(() => expect(captured.files).toHaveLength(1));
      expect(captured.files[0].name).toBe('classes.ics');
      const all = await captured.files[0].text();
      expect(all).toMatch(/^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\n/);
      expect(all.match(/BEGIN:VEVENT/g)!.length).toBeGreaterThan(6);

      await user.type(screen.getByLabelText('Search'), 'painting for');
      await user.click(screen.getByRole('button', { name: 'Calendar file of these dates' }));
      await waitFor(() => expect(captured.files).toHaveLength(2));
      expect((await captured.files[1].text()).match(/BEGIN:VEVENT/g)).toHaveLength(6);

      await user.click(screen.getByRole('button', { name: 'Details: Painting for Beginners' }));
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add to my calendar' }));
      await waitFor(() => expect(captured.files).toHaveLength(3));
      expect(captured.files[2].name).toBe('Painting-for-Beginners.ics');
    } finally { captured.restore(); }
  });

  it('names the calendar programs people use', async () => {
    await renderWithSchool(<PublicCatalog />, { roles: null, seed, publicApi: localApi });
    await userEvent.setup().click(await screen.findByText('How to put the calendar file into your calendar'));
    for (const app of ['Google Calendar', 'Outlook on the web, Outlook.com', 'Outlook on a computer', 'Thunderbird', 'Apple Calendar on a Mac']) expect(screen.getByText(app)).toBeInTheDocument();
  });
});
