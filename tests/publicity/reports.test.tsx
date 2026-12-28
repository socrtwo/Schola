import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryStore } from '../../src/core/memoryStore';
import type { CollectionName, RecordTypes } from '../../src/core/model';
import type { Collection, DataStore } from '../../src/core/store';
import Reports from '../../src/pages/admin/Reports';
import { offering, person, term } from '../helpers/factories';
import { GuardedStore } from '../helpers/standInOnline';
import { captureDownloads, enrollment, payment, registration, renderPage } from './helpers';

async function seed(store: DataStore) {
  await store.collection('terms').insert({ ...term({ name: 'Fall 2026', sequence: 2 }), id: 't1' });
  await store.collection('terms').insert({ ...term({ name: 'Spring 2026', sequence: 1, startDate: '2026-03-01', endDate: '2026-05-30', status: 'closed' }), id: 't0' });
  await store.collection('offerings').insert({ ...offering({ termId: 't1', capacity: 4 }), id: 'o1' });
  await store.collection('offerings').insert({ ...offering({ termId: 't1', number: '102', title: 'Tai Chi', capacity: null }), id: 'o2' });
  await store.collection('offerings').insert({ ...offering({ termId: 't0', number: '201', title: 'Spring Birding', capacity: 10 }), id: 'o4' });
  await store.collection('people').insert({ ...person({ firstName: 'Pat', lastName: 'Sample' }), id: 'p1' });
  await store.collection('people').insert({ ...person({ firstName: 'Lee', lastName: 'Adams', email: 'lee@example.org', phone: '555-0102' }), id: 'p2' });
  await store.collection('people').insert({ ...person({ firstName: 'Kim', lastName: 'Waiting', email: 'kim@example.org', phone: '555-0103' }), id: 'p3' });
  await store.collection('registrations').insert({ ...registration('p1', { termId: 't1', source: 'online', totalCents: 14500 }), id: 'r1' });
  await store.collection('registrations').insert({ ...registration('p2', { termId: 't1', source: 'paper', totalCents: 8500 }), id: 'r2' });
  await store.collection('registrations').insert({ ...registration('p3', { termId: 't1', source: 'paper', totalCents: 0 }), id: 'r3' });
  await store.collection('registrations').insert({ ...registration('p2', { termId: 't0', source: 'phone', totalCents: 8500 }), id: 'r0' });
  await store.collection('enrollments').insert({ ...enrollment('p1', 'o1', { registrationId: 'r1' }), id: 'e1' });
  await store.collection('enrollments').insert({ ...enrollment('p1', 'o2', { registrationId: 'r1', priceCents: 6000 }), id: 'e2' });
  await store.collection('enrollments').insert({ ...enrollment('p2', 'o1', { registrationId: 'r2' }), id: 'e3' });
  await store.collection('enrollments').insert({ ...enrollment('p3', 'o1', { registrationId: 'r3', status: 'waitlisted', waitlistPosition: 1 }), id: 'e4' });
  await store.collection('enrollments').insert({ ...enrollment('p2', 'o4', { registrationId: 'r0' }), id: 'e0' });
  await store.collection('payments').insert({ ...payment({ registrationId: 'r1', personId: 'p1', termId: 't1', amountCents: 14500, method: 'check' }), id: 'pay1' });
  await store.collection('payments').insert({ ...payment({ registrationId: 'r2', personId: 'p2', termId: 't1', amountCents: 5000, method: 'cash' }), id: 'pay2' });
  await store.collection('payments').insert({ ...payment({ offeringId: 'o2', kind: 'door', amountCents: 500, method: 'cash' }), id: 'pay3' });
  await store.collection('payments').insert({ ...payment({ kind: 'donation', amountCents: 10000, method: 'check' }), id: 'pay4' });
  await store.collection('payments').insert({ ...payment({ registrationId: 'r0', personId: 'p2', termId: 't0', amountCents: 8500, method: 'card' }), id: 'pay0' });
  await store.collection('sessions').insert({ id: 's1', offeringId: 'o1', date: '2026-09-08', held: true, walkInCount: 3, recordedByUserId: null });
  await store.collection('attendance').insert({ id: 'a1', offeringId: 'o1', date: '2026-09-08', personId: 'p1', present: true });
  await store.collection('attendance').insert({ id: 'a2', offeringId: 'o1', date: '2026-09-08', personId: 'p2', present: false });
}

const settings = { currentTermId: 't1' };
const route = '/admin/reports?tab=overview';

/** A memory store that cannot read one collection (a damaged file, say). */
class UnreadableStore extends MemoryStore {
  constructor(private readonly unreadable: CollectionName) { super(); }
  collection<K extends CollectionName>(name: K): Collection<RecordTypes[K]> {
    const inner = super.collection(name);
    if (name !== this.unreadable) return inner;
    return new Proxy(inner, {
      get: (target, prop, receiver) => {
        if (prop === 'list') return () => Promise.reject(new Error('The saved data could not be read.'));
        const v = Reflect.get(target, prop, receiver);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
  }
}

const region = (name: string | RegExp) => screen.getByRole('region', { name });
const stat = (name: string) => screen.getByRole('group', { name });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-09-20T12:00:00'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Reports: registrations and places', () => {
  it('shows registrations by source, how full each offering is (chart and table) and the waitlists', async () => {
    await renderPage(<Reports />, { roles: ['reports'], seed, settings, route });
    expect(await screen.findByRole('tab', { name: /Registrations and places/ })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByLabelText('Term')).toHaveValue('t1');

    expect(stat('Registrations')).toHaveTextContent('3');
    expect(stat('People with a place')).toHaveTextContent('2');
    expect(stat('Places taken')).toHaveTextContent('3');
    expect(stat('On waitlists')).toHaveTextContent('1');

    const sources = within(region('Registrations by how they came in'));
    expect(sources.getByRole('row', { name: /Online 1 33%/ })).toBeInTheDocument();
    expect(sources.getByRole('row', { name: /Paper form 2 67%/ })).toBeInTheDocument();

    const places = within(region('How full each offering is'));
    const chart = places.getByRole('img', { name: /Bar chart of how full each offering is in Fall 2026/ });
    // One bar (Tai Chi has no limit on places), labelled at its end; the "Full" marker at 100%.
    expect(chart.querySelectorAll('.recharts-bar-rectangle')).toHaveLength(1);
    expect(chart.querySelector('.recharts-label-list')).toHaveTextContent('50%');
    expect(within(chart).getByText('Full')).toBeInTheDocument();
    expect(places.getByRole('row', { name: /101 · Painting for Beginners 4 2 1 0 50%/ })).toBeInTheDocument();
    expect(places.getByRole('row', { name: /102 · Tai Chi No limit 1 0 0 —/ })).toBeInTheDocument();
    expect(places.getByText(/1 offering has no limit on places/)).toBeInTheDocument();

    const waitlists = within(region('Waitlists'));
    expect(waitlists.getByRole('row', { name: /101 · Painting for Beginners 1 2 of 4 2 free/ })).toBeInTheDocument();
  });

  it('switches term and says plainly when a term has nothing yet', async () => {
    const user = userEvent.setup();
    await renderPage(<Reports />, {
      roles: ['reports'], settings, route,
      seed: async store => {
        await seed(store);
        await store.collection('terms').insert({ ...term({ name: 'Winter 2027', sequence: 3, startDate: '2027-01-05', endDate: '2027-03-20', status: 'planning' }), id: 't2' });
      },
    });
    await user.selectOptions(await screen.findByLabelText('Term'), 't0');
    expect(stat('Registrations')).toHaveTextContent('1');
    expect(within(region('Registrations by how they came in')).getByRole('row', { name: /Phone 1 100%/ })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Term'), 't2');
    expect(screen.getByText('Nothing to report for Winter 2027 yet')).toBeInTheDocument();
  });

  it('downloads a table as CSV', async () => {
    const user = userEvent.setup();
    const downloads = captureDownloads();
    try {
      await renderPage(<Reports />, { roles: ['reports'], seed, settings, route });
      const card = await screen.findByRole('region', { name: 'How full each offering is' });
      await user.click(within(card).getByRole('button', { name: 'Download this table (CSV)' }));
      expect(downloads.files.map(f => f.name)).toEqual(['places-Fall-2026.csv']);
      const text = await downloads.files[0].text();
      expect(text).toContain('"Number","Offering","Status","Places","Taken","Waitlist","Cancelled places","How full (%)"');
      expect(text).toContain('"101","Painting for Beginners","published","4","2","1","0","50"');
      expect(text).toContain('"102","Tai Chi","published","No limit","1","0","0",""');
      expect(await screen.findByText(/Downloaded places-Fall-2026.csv/)).toBeInTheDocument();
    } finally {
      downloads.restore();
    }
  });

  it('says so when the file cannot be made, instead of claiming a download', async () => {
    const user = userEvent.setup();
    const original = URL.createObjectURL;
    // jsdom without the download machinery a browser has.
    (URL as unknown as { createObjectURL?: unknown }).createObjectURL = undefined;
    try {
      await renderPage(<Reports />, { roles: ['reports'], seed, settings, route });
      const card = await screen.findByRole('region', { name: 'Registrations by how they came in' });
      await user.click(within(card).getByRole('button', { name: 'Download this table (CSV)' }));
      const message = await screen.findByText(/The spreadsheet file could not be made on this device/);
      expect(message.closest('[role="alert"]')).not.toBeNull();
      expect(screen.queryByText(/^Downloaded/)).not.toBeInTheDocument();
    } finally {
      URL.createObjectURL = original;
    }
  });
});

describe('Reports: permissions', () => {
  it('turns away accounts without reports access', async () => {
    await renderPage(<Reports />, { roles: ['publicity'], seed, settings, route });
    expect(await screen.findByText(/not allowed to see reports/)).toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });

  it('hides money from accounts without finance access, while still allowing downloads', async () => {
    const user = userEvent.setup();
    await renderPage(<Reports />, { roles: ['program-chair'], seed, settings, route });
    await screen.findByRole('region', { name: 'Waitlists' });
    expect(screen.queryByRole('tab', { name: /Money/ })).not.toBeInTheDocument();
    expect(within(region('Waitlists')).getByRole('button', { name: 'Download this table (CSV)' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Compare two terms/ }));
    const compare = within(await screen.findByRole('region', { name: 'Fall 2026 compared with Spring 2026' }));
    expect(compare.getByRole('row', { name: /Registrations 3 1 \+2/ })).toBeInTheDocument();
    expect(compare.queryByText('Money received')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Money, side by side' })).not.toBeInTheDocument();
  });

  it('shows money without names or downloads to an executive (finance access, no people or export access)', async () => {
    const user = userEvent.setup();
    await renderPage(<Reports />, { roles: ['executive'], seed, settings, route });
    await user.click(await screen.findByRole('tab', { name: /Money/ }));
    await screen.findByRole('group', { name: 'Received for this term' });
    expect(stat('Received for this term')).toHaveTextContent('$200.00');
    const balances = within(region('Balances'));
    expect(balances.getByText(/1 person owes \$35.00/)).toBeInTheDocument();
    expect(balances.getByText(/not allowed to see people's names/)).toBeInTheDocument();
    expect(balances.queryByText('Lee Adams')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Download/ })).not.toBeInTheDocument();
  });
});

describe('Reports where a server keeps single payments from a role', () => {
  it('say so instead of showing sums of nothing', async () => {
    await renderPage(<Reports />, { roles: ['executive'], seed, settings, route, store: new GuardedStore() });
    expect(await screen.findByText(/Your account does not show single payments, so there are no money figures here/)).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Money/ })).not.toBeInTheDocument();
    expect(screen.queryByText('$0.00')).not.toBeInTheDocument();
  });
});

describe('Reports: money, attendance and comparison', () => {
  it('shows money by method, by purpose, by offering and the balances to the treasurer', async () => {
    const user = userEvent.setup();
    await renderPage(<Reports />, { roles: ['treasurer'], seed, settings, route });
    await user.click(await screen.findByRole('tab', { name: /Money/ }));
    await screen.findByRole('group', { name: 'Received for this term' });
    expect(stat('Received for this term')).toHaveTextContent('$200.00');
    expect(stat('Still owed to the school')).toHaveTextContent('$35.00');
    expect(screen.getByText(/\$100.00 in 1 payment is not tied to any term/)).toBeInTheDocument();

    const method = within(region('Money received, by how it was paid'));
    expect(method.getByRole('row', { name: /Check 1 \$145.00/ })).toBeInTheDocument();
    expect(method.getByRole('row', { name: /Cash 2 \$55.00/ })).toBeInTheDocument();
    expect(method.getByRole('row', { name: /Total 3 \$200.00/ })).toBeInTheDocument();

    const kind = within(region('Money received, by what it was for'));
    expect(kind.getByRole('row', { name: /At the door 1 \$5.00/ })).toBeInTheDocument();

    const byOffering = within(region('Money for each offering'));
    expect(byOffering.getByRole('row', { name: /101 · Painting for Beginners \$135.00 \$0.00 \$0.00 \$135.00/ })).toBeInTheDocument();
    expect(byOffering.getByRole('row', { name: /102 · Tai Chi \$60.00 \$5.00 \$0.00 \$65.00/ })).toBeInTheDocument();

    const balances = within(region('Balances'));
    expect(balances.getByRole('row', { name: /Lee Adams \$85.00 \$50.00 Owes \$35.00/ })).toBeInTheDocument();
    expect(balances.queryByText('Pat Sample')).not.toBeInTheDocument();
  });

  it('shows attendance rates per offering from the marks taken', async () => {
    const user = userEvent.setup();
    await renderPage(<Reports />, { roles: ['reports'], seed, settings, route });
    await user.click(await screen.findByRole('tab', { name: /Attendance/ }));
    await screen.findByRole('group', { name: 'Walk-ins' });
    expect(stat('Attendance')).toHaveTextContent('50%');
    expect(stat('Walk-ins')).toHaveTextContent('3');
    const card = within(region('Attendance in each offering'));
    expect(card.getByRole('img', { name: /Bar chart of attendance in each offering/ })).toBeInTheDocument();
    expect(card.getByRole('row', { name: /101 · Painting for Beginners 2 1 of 6 0 1 50% 3/ })).toBeInTheDocument();
    expect(card.getByRole('row', { name: /102 · Tai Chi 1 0 of 6 0 0 No marks yet 0/ })).toBeInTheDocument();
  });

  it('compares two terms side by side with separate count and money charts', async () => {
    const user = userEvent.setup();
    await renderPage(<Reports />, { roles: ['reports'], seed, settings, route });
    await user.click(await screen.findByRole('tab', { name: /Compare two terms/ }));
    expect(await screen.findByLabelText('First term')).toHaveValue('t1');
    expect(screen.getByLabelText('Second term')).toHaveValue('t0');
    const table = within(region('Fall 2026 compared with Spring 2026'));
    expect(table.getByRole('row', { name: /Places taken 3 1 \+2/ })).toBeInTheDocument();
    expect(table.getByRole('row', { name: /Money received \$200.00 \$85.00 \+\$115.00/ })).toBeInTheDocument();
    expect(table.getByRole('row', { name: /Attendance 50% No marks yet —/ })).toBeInTheDocument();
    const counts = screen.getByRole('img', { name: /comparing registrations, people, places/ });
    expect(counts.querySelectorAll('.recharts-bar-rectangle')).toHaveLength(10);
    expect(within(counts).getByText('Fall 2026')).toBeInTheDocument();
    expect(within(counts).getByText('Spring 2026')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /comparing money received and still owed/ })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Second term'), 't1');
    expect(screen.getByText(/Choose two different terms to compare/)).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
});

describe('Reports: failures and empty states', () => {
  it('says what could not be loaded instead of showing wrong totals', async () => {
    await renderPage(<Reports />, { roles: ['treasurer'], seed, settings, route, store: new UnreadableStore('payments') });
    const heading = await screen.findByText('Could not load the payments.');
    const alert = heading.closest('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert).toHaveTextContent('The saved data could not be read.');
    expect(screen.queryByRole('region', { name: 'How full each offering is' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Received for this term/)).not.toBeInTheDocument();
  });

  it('explains an empty school', async () => {
    await renderPage(<Reports />, { roles: ['admin'], route });
    await waitFor(() => expect(screen.getByText('Nothing to report yet')).toBeInTheDocument());
  });
});
