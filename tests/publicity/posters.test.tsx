import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataStore } from '../../src/core/store';
import Posters from '../../src/pages/admin/Posters';
import { feeText } from '../../src/pages/admin/posters/Poster';
import { registerAddress } from '../../src/pages/admin/posters/registerAddress';
import { isOneOff, isSafeImageUrl } from '../../src/pages/admin/posters/select';
import { DEFAULT_OFFERING_KINDS, defaultSettings } from '../../src/core/defaults';
import { offering, presenter, term } from '../helpers/factories';
import { renderPage } from './helpers';

const single = (date: string, start = '14:00', end: string | null = '15:30') => ({ kind: 'single' as const, date, start, end });

async function seed(store: DataStore) {
  await store.collection('terms').insert({ ...term(), id: 't1' });
  await store.collection('presenters').insert({ ...presenter({ name: 'Dr. Robin Example', photoUrl: 'https://images.example.org/robin.jpg' }), id: 'pr1' });
  await store.collection('venues').insert({ id: 'v1', name: 'Main Library', room: 'Room 2', street: '1 Main St', city: 'Springfield', state: 'IL', capacity: null, active: true });
  await store.collection('offerings').insert({ ...offering({
    termId: 't1', number: '201', title: 'History of the Canal', kind: 'lecture', presenterIds: ['pr1'], venueId: 'v1',
    schedule: single('2026-09-08', '10:00', '12:00'), feeCents: 1500, memberFeeCents: 1000, doorPriceCents: 2000,
    catalogBlurb: 'Barges, locks and the towns they built.', imageUrl: 'https://images.example.org/canal.jpg',
  }), id: 'l1' });
  await store.collection('offerings').insert({ ...offering({ termId: 't1', number: '301', title: 'Bread Baking Workshop', kind: 'workshop', schedule: single('2026-09-10'), feeCents: 0, imageUrl: 'javascript:alert(1)' }), id: 'w1' });
  await store.collection('offerings').insert({ ...offering({ termId: 't1', number: '101', title: 'Painting for Beginners' }), id: 'c1' });
  await store.collection('offerings').insert({ ...offering({ termId: 't1', number: '202', title: 'Cancelled Talk', kind: 'lecture', status: 'cancelled', schedule: single('2026-09-09') }), id: 'x1' });
  await store.collection('offerings').insert({ ...offering({ termId: 't1', number: '203', title: 'Draft Talk', kind: 'lecture', status: 'draft', schedule: single('2026-09-09') }), id: 'd1' });
  await store.collection('offerings').insert({ ...offering({ termId: 't1', number: '204', title: 'Autumn Birds', kind: 'trip', schedule: single('2026-10-03', '08:00', null) }), id: 'l2' });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-09-06T09:00:00')); // a Sunday
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const settings = { currentTermId: 't1' };

describe('Posters screen', () => {
  it('shows a poster for each one-off offering in the coming week, leaving out courses, cancelled and draft offerings', async () => {
    await renderPage(<Posters />, { roles: ['publicity'], seed, settings });
    expect(await screen.findByRole('heading', { name: /2 posters for the week of Sep 6–12, 2026/ })).toBeInTheDocument();
    const list = screen.getByRole('heading', { name: /2 posters/ }).closest('section')!;
    expect(within(list).getByText('201 · History of the Canal')).toBeInTheDocument();
    expect(within(list).getByText('301 · Bread Baking Workshop')).toBeInTheDocument();
    expect(within(list).queryByText(/Painting for Beginners/)).not.toBeInTheDocument();
    expect(within(list).queryByText(/Cancelled Talk|Draft Talk|Autumn Birds/)).not.toBeInTheDocument();
  });

  it('puts the details on the poster: date, time, place, presenter, fee, school and how to register', async () => {
    await renderPage(<Posters />, { roles: ['publicity'], seed, settings });
    const doc = await screen.findByTestId('print-document');
    const poster = within(doc).getByRole('article', { name: 'Poster for History of the Canal' });
    const p = within(poster);
    expect(p.getByText('Example Lifelong Learning')).toBeInTheDocument();
    expect(p.getByRole('heading', { name: 'History of the Canal' })).toBeInTheDocument();
    expect(p.getByText('Tuesday, September 8, 2026')).toBeInTheDocument();
    expect(p.getByText('10:00 AM to 12:00 PM')).toBeInTheDocument();
    expect(p.getByText('Main Library, Room 2')).toBeInTheDocument();
    expect(p.getByText('1 Main St, Springfield, IL')).toBeInTheDocument();
    expect(p.getByText('Dr. Robin Example')).toBeInTheDocument();
    expect(p.getByText('$15 · Members $10 · $20 at the door')).toBeInTheDocument();
    expect(p.getByText('Barges, locks and the towns they built.')).toBeInTheDocument();
    expect(p.getByText('(555) 555-0100')).toBeInTheDocument();
    expect(p.getByText('201')).toBeInTheDocument();
    const images = poster.querySelectorAll('img');
    expect([...images].map(i => i.getAttribute('src'))).toEqual(['https://images.example.org/canal.jpg', 'https://images.example.org/robin.jpg']);
    // An unsafe picture address is left off.
    const workshop = within(doc).getByRole('article', { name: 'Poster for Bread Baking Workshop' });
    expect(workshop.querySelectorAll('img')).toHaveLength(0);
    expect(within(workshop).getByText('Free')).toBeInTheDocument();
  });

  it('says honestly where PDF files come from, that emailing a printer comes later, and why no web address is shown', async () => {
    await renderPage(<Posters />, { roles: ['publicity'], seed, settings });
    expect(await screen.findByText(/choose “Save as PDF”/)).toBeInTheDocument();
    expect(screen.getByText(/Sending posters to a print shop by email automatically will come in a later version/)).toBeInTheDocument();
    expect(screen.getByText(/needs the online \(Supabase\) storage mode/)).toBeInTheDocument();
    const doc = screen.getByTestId('print-document');
    expect(within(doc).queryByText(/#\/register/)).not.toBeInTheDocument();
  });

  it('lists the whole term on request', async () => {
    await renderPage(<Posters />, { roles: ['publicity'], seed, settings });
    await screen.findByRole('heading', { name: /2 posters/ });
    await userEvent.selectOptions(screen.getByLabelText('Posters for'), 'term');
    expect(await screen.findByRole('heading', { name: /3 posters for Fall 2026/ })).toBeInTheDocument();
    expect(screen.getByText('204 · Autumn Birds')).toBeInTheDocument();
  });

  it('prints all posters, one per page, or just one', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    await renderPage(<Posters />, { roles: ['publicity'], seed, settings });
    await userEvent.click(await screen.findByRole('button', { name: 'Print all 2 posters' }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    expect(within(screen.getByTestId('print-document')).getAllByRole('article')).toHaveLength(2);

    await userEvent.click(screen.getByRole('button', { name: 'Print only the poster for Bread Baking Workshop' }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(2));
    expect(within(screen.getByTestId('print-document')).getAllByRole('article').map(a => a.getAttribute('aria-label')))
      .toEqual(['Poster for Bread Baking Workshop']);
    window.dispatchEvent(new Event('afterprint'));
    await waitFor(() => expect(within(screen.getByTestId('print-document')).getAllByRole('article')).toHaveLength(2));
  });

  it('shows an alert when printing cannot start from the button', async () => {
    vi.spyOn(window, 'print').mockImplementation(() => { throw new Error('blocked'); });
    await renderPage(<Posters />, { roles: ['publicity'], seed, settings });
    await userEvent.click(await screen.findByRole('button', { name: 'Print all 2 posters' }));
    expect(await screen.findByText(/Printing could not be started/)).toHaveAttribute('role', 'alert');
  });

  it('explains when a week has no one-off offerings', async () => {
    await renderPage(<Posters />, { roles: ['publicity'], seed, settings });
    await screen.findByRole('heading', { name: /2 posters/ });
    const day = screen.getByLabelText('Any day in the week');
    await userEvent.clear(day);
    await userEvent.type(day, '2026-11-18');
    expect(await screen.findByText('No one-off offerings in the week of Nov 15–21, 2026')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Print all/ })).not.toBeInTheDocument();
  });

  it('is closed to roles without publicity permission', async () => {
    await renderPage(<Posters />, { roles: ['registrar'], seed, settings });
    expect(await screen.findByText(/not allowed to make posters/)).toBeInTheDocument();
  });
});

describe('poster rules', () => {
  it('treats kinds marked as not recurring as one-off', () => {
    const base = { id: 'x', createdAt: '', updatedAt: '', version: 1 };
    expect(isOneOff({ ...base, ...offering({ kind: 'lecture' }) }, DEFAULT_OFFERING_KINDS)).toBe(true);
    expect(isOneOff({ ...base, ...offering({ kind: 'course' }) }, DEFAULT_OFFERING_KINDS)).toBe(false);
    expect(isOneOff({ ...base, ...offering({ kind: 'mystery', schedule: single('2026-09-08') }) }, DEFAULT_OFFERING_KINDS)).toBe(true);
  });
  it('accepts only https and embedded pictures', () => {
    expect(isSafeImageUrl('https://images.example.org/a.jpg')).toBe(true);
    expect(isSafeImageUrl('http://images.example.org/a.jpg')).toBe(false);
    expect(isSafeImageUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeImageUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
  });
  it('describes fees plainly', () => {
    expect(feeText({ feeCents: 0, memberFeeCents: null, doorPriceCents: null })).toBe('Free');
    expect(feeText({ feeCents: 0, memberFeeCents: null, doorPriceCents: 500 })).toBe('Free when you register · $5 at the door');
    expect(feeText({ feeCents: 2550, memberFeeCents: 0, doorPriceCents: null })).toBe('$25.50 · Free for members');
  });
  it('offers the registration address only where it would work for the public', () => {
    const s = defaultSettings();
    const site = { protocol: 'https:', host: 'school.example.org', pathname: '/' };
    expect(registerAddress(site, { publicRegistration: true }, s)).toEqual({ url: 'https://school.example.org/#/register', reason: null });
    expect(registerAddress(site, { publicRegistration: false }, s).url).toBeNull();
    expect(registerAddress({ ...site, host: 'localhost:5173' }, { publicRegistration: true }, s).url).toBeNull();
    expect(registerAddress({ ...site, protocol: 'file:' }, { publicRegistration: true }, s).url).toBeNull();
    const off = { ...s, registration: { ...s.registration, publicFormEnabled: false } };
    expect(registerAddress(site, { publicRegistration: true }, off).reason).toMatch(/switched off in Settings/);
  });
});
