/** The public website: welcome page, menu, the school's pages, directions, recordings, awards, and what is called off. */
import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import App from '../../src/app/App';
import { SETTINGS_ID, type Settings } from '../../src/core/model';
import { DomainError } from '../../src/core/errors';
import { createLocalPublicApi } from '../../src/core/registration';
import type { DataStore } from '../../src/core/store';
import { localISODate } from '../../src/core/text';
import { offering } from '../helpers/factories';
import { renderWithSchool } from '../helpers/renderWithSchool';

const WAIT = { timeout: 5000 };
const today = localISODate();
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
afterEach(cleanup);

const FULL: Partial<Settings> = {
  sitePages: [
    { id: '1', slug: 'home', title: 'Welcome to the school', body: 'Come and learn.', inMenu: false, published: true, order: 1 },
    { id: '2', slug: 'about', title: 'About us', body: '# History\nBegun by volunteers. See https://example.org/history.', inMenu: true, published: true, order: 2 },
    { id: '3', slug: 'secret', title: 'Not ready', body: 'Draft', inMenu: true, published: false, order: 3 },
  ],
  positions: [{ id: 'p', title: 'President', group: 'Executive Committee', duties: 'Leads the council.', holder: 'June Whitlock', email: 'president@example.org', published: true, order: 1 }],
  awardsProgram: { name: 'Education Awards', amountCents: 100000, qualifications: '- Study at a college', applicationsClose: '2027-03-15', published: true } as Settings['awardsProgram'],
};

async function seedFull(s: DataStore) {
  await s.collection('settings').update(SETTINGS_ID, FULL);
  await s.collection('venues').insert({ name: 'Example Hall', room: 'Room 2', street: '1 Example Way', city: 'Springfield', active: true, directions: 'Park behind it.' } as never);
  await s.collection('videos').insert({ title: 'Covered Bridges', url: 'https://example.org/v', recordedOn: '2026-01-02', offeringId: null, termId: null, permissionOnFile: true, published: true });
  await s.collection('videos').insert({ title: 'Bad link', url: 'javascript:alert(1)', recordedOn: '2026-01-01', offeringId: null, termId: null, permissionOnFile: true, published: true });
  const o = await s.collection('offerings').insert(offering({ title: 'Harp', number: '104', schedule: { kind: 'single', date: today, start: '19:00', end: null } }));
  await s.collection('sessions').insert({ offeringId: o.id, date: today, held: false, walkInCount: 0, recordedByUserId: null, calledOffReason: 'Snow', notes: 'staff only' });
}
const open = (route: string, seed?: (s: DataStore) => Promise<void>) => renderWithSchool(<App />, { roles: null, route, seed, publicApi: createLocalPublicApi });

describe('the public website', () => {
  it('opens with the welcome page, its menu and what is called off, and leads on', async () => {
    const user = userEvent.setup();
    await open('/', seedFull);
    expect(await screen.findByRole('heading', { level: 1, name: 'Welcome to the school' }, WAIT)).toBeInTheDocument();
    const menu = screen.getByRole('navigation', { name: 'About the school' });
    expect(within(menu).getAllByRole('link').map(a => a.textContent)).toEqual(['Home', 'About us', 'Who we are', 'Directions', 'Recordings', 'Education Awards']);
    const notice = screen.getByRole('region', { name: 'Called off' });
    expect(notice).toHaveTextContent('104 · Harp. Snow');
    expect(document.body.textContent).not.toMatch(/staff only|Not ready|Draft/);

    await user.click(within(menu).getByRole('link', { name: 'About us' }));
    expect(await screen.findByRole('heading', { name: 'History' }, WAIT)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'https://example.org/history' })).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(screen.getByRole('navigation', { name: 'About the school' })).getByRole('link', { name: 'About us' })).toHaveAttribute('aria-current', 'page');

    await user.click(screen.getByRole('link', { name: 'Who we are' }));
    const group = await screen.findByRole('region', { name: 'Executive Committee' }, WAIT);
    expect(group).toHaveTextContent('June Whitlock');
    await user.click(screen.getByRole('link', { name: 'Directions' }));
    expect(await screen.findByText('Park behind it.', {}, WAIT)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Show on a map/ })).toHaveAttribute('href', expect.stringContaining('1%20Example%20Way%2C%20Springfield'));
    await user.click(screen.getByRole('link', { name: 'Recordings' }));
    expect(await screen.findByRole('link', { name: /Watch\s*Covered Bridges/ }, WAIT)).toHaveAttribute('href', 'https://example.org/v');
    expect(screen.queryByRole('link', { name: /Bad link/ })).toBeNull();
    await user.click(screen.getByRole('link', { name: 'Education Awards' }));
    expect(await screen.findByText('Study at a college', {}, WAIT)).toBeInTheDocument();
    expect(screen.getByText('The usual award is $1,000.00.')).toBeInTheDocument();
  });

  it('opens with the list of classes, without a menu, when the school wrote no pages', async () => {
    await open('/', async s => { await s.collection('offerings').insert(offering({ title: 'Harp', schedule: { kind: 'single', date: today, start: '19:00', end: null } })); });
    expect(await screen.findByRole('heading', { name: 'Harp' }, WAIT)).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'About the school' })).toBeNull();
    expect(screen.queryByText('Called off')).toBeNull();
  });

  it('keeps the classes at their own address, and says when a page does not exist', async () => {
    await open('/classes', seedFull);
    expect(await screen.findByRole('heading', { name: 'Harp' }, WAIT)).toBeInTheDocument();
    cleanup();
    await open('/page/secret', seedFull);
    expect(await screen.findByText("We couldn't find that page", {}, WAIT)).toBeInTheDocument();
  });

  it('still offers the classes when the other pages cannot be loaded', async () => {
    const broken = (s: DataStore) => ({ ...createLocalPublicApi(s), site: async () => { throw new DomainError('down', 'Down'); } });
    const seed = async (s: DataStore) => { await s.collection('offerings').insert(offering({ title: 'Harp', schedule: { kind: 'single', date: today, start: '19:00', end: null } })); };
    await renderWithSchool(<App />, { roles: null, route: '/', seed, publicApi: broken });
    expect(await screen.findByRole('heading', { name: 'Harp' }, WAIT)).toBeInTheDocument();
    cleanup();
    await renderWithSchool(<App />, { roles: null, route: '/directions', seed, publicApi: broken });
    await waitFor(() => expect(screen.getByText('This page could not be loaded right now')).toBeInTheDocument(), WAIT);
  });
});
