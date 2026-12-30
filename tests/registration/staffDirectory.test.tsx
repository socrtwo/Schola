/** The staff side of the registration list: settings, first page, student IDs, paper entry and the printed form. */
import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_DIRECTORY } from '../../src/core/directory';
import { mergePeople } from '../../src/core/merge';
import { MemoryStore } from '../../src/core/memoryStore';
import { SETTINGS_ID, type DirectoryRules, type Person } from '../../src/core/model';
import { createLocalPublicApi } from '../../src/core/registration';
import { homeContent } from '../../src/core/site';
import type { DataStore } from '../../src/core/store';
import { PublicLayout } from '../../src/app/PublicLayout';
import PaperEntry from '../../src/pages/admin/PaperEntry';
import PaperForm from '../../src/pages/admin/PaperForm';
import People from '../../src/pages/admin/People';
import SettingsPage from '../../src/pages/admin/Settings';
import Website from '../../src/pages/admin/Website';
import { peopleExportRows } from '../../src/pages/admin/people/exportPeople';
import { applyPeopleImport, planPeopleImport } from '../../src/pages/admin/people/peopleImport';
import { parseOfferingNumbers, searchPeople } from '../../src/pages/admin/paper/entryModel';
import { Donate, Home } from '../../src/pages/public/SitePages';
import { offering, person } from '../helpers/factories';
import { renderWithSchool } from '../helpers/renderWithSchool';
import { seedSchool, settingsWith, TODAY, type Seeded } from './helpers';

beforeEach(() => { sessionStorage.clear(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 7, 15, 12)); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const PASSES: DirectoryRules['passes'] = [
  { id: 'all', number: '001', title: 'All evening events', kinds: ['lecture', 'performance'] },
  { id: 'perf', number: '002', title: 'All performances', kinds: ['performance'] },
];
let seeded: Seeded;
const seedWith = (over: Partial<DirectoryRules> = {}) => async (s: DataStore) => {
  seeded = await seedSchool(s, settingsWith({}, { directory: { ...DEFAULT_DIRECTORY, enabled: true, buildings: ['Birch Hall'], studentNumberPattern: 'S{n:000}', classesHeading: 'Day classes', passes: PASSES, ...over } }));
  await s.collection('people').update(seeded.pat.id, { building: 'Birch Hall', unit: '5', studentNumber: 'S001' });
  await s.collection('offerings').insert(offering({ termId: seeded.term.id, number: '110', title: 'Harp by Candlelight', kind: 'performance', feeCents: 1500, memberFeeCents: null, schedule: { kind: 'single', date: '2026-10-01', start: '19:00', end: null } }));
};

describe('Settings, registration list', () => {
  it('turns the list on, adds a line, and refuses one that ticks nothing', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<SettingsPage />, { route: '/admin/settings', seed: async s => { await seedSchool(s); } });
    await user.click(await screen.findByRole('tab', { name: 'Registration list' }));
    await user.click(screen.getByLabelText('People register by finding themselves in the school’s list'));
    await user.type(screen.getByLabelText(/^Buildings/), 'Birch Hall{Enter}Oak House');
    await user.click(screen.getByRole('button', { name: /Add a line/ }));
    await user.type(screen.getByLabelText('Title'), 'All lectures');
    await user.click(screen.getByRole('button', { name: /Save settings/ }));
    expect((await store.collection('settings').get(SETTINGS_ID))!.directory).toBeUndefined();
    await user.click(within(screen.getByRole('group', { name: 'Ticks all of these' })).getByLabelText('Lecture'));
    await user.click(screen.getByRole('button', { name: /Save settings/ }));
    await waitFor(async () => expect((await store.collection('settings').get(SETTINGS_ID))!.directory).toMatchObject({
      enabled: true, buildings: ['Birch Hall', 'Oak House'], passes: [{ number: '001', title: 'All lectures', kinds: ['lecture'] }],
    }));
  });
});

describe('Website, first page', () => {
  it('adds news, a link and the page on giving; the public sees them', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<Website />, { route: '/admin/website', seed: async s => { await seedSchool(s); } });
    await user.click(await screen.findByRole('button', { name: 'Add news' }));
    await user.type(within(screen.getByRole('dialog')).getByLabelText('News'), 'Registration opens on Monday');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.click(screen.getByRole('button', { name: 'Add a link' }));
    await user.type(screen.getByLabelText('Word in the menu'), 'Overview');
    await user.type(within(screen.getByRole('dialog')).getByLabelText(/^Web address/), 'javascript:alert(1)');
    await user.click(screen.getByRole('button', { name: 'Save the link' }));
    expect(screen.getByText('Enter the whole web address, starting with https://.')).toBeInTheDocument();
    await user.clear(within(screen.getByRole('dialog')).getByLabelText(/^Web address/));
    await user.type(within(screen.getByRole('dialog')).getByLabelText(/^Web address/), 'https://example.org/overview.pdf');
    await user.click(screen.getByRole('button', { name: 'Save the link' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.type(screen.getByLabelText(/^Address of the large picture/), 'https://example.org/school.jpg');
    await user.click(screen.getByLabelText('Show a button and a page on giving to the school'));
    await user.type(screen.getByLabelText('What the page says'), 'Gifts keep the fees low.');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText(/Say in a few words what the picture shows/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^What the picture shows/), 'The school');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect(homeContent((await store.collection('settings').get(SETTINGS_ID))!)).toMatchObject({
      news: [{ text: 'Registration opens on Monday', published: true }], links: [{ label: 'Overview', url: 'https://example.org/overview.pdf' }],
      pictureUrl: 'https://example.org/school.jpg', pictureAlt: 'The school', donate: { published: true, body: 'Gifts keep the fees low.' },
    }));

    cleanup();
    const visit = (route: string) => renderWithSchool(<Routes><Route element={<PublicLayout />}><Route path="/" element={<Home />} /><Route path="/donate" element={<Donate />} /></Route></Routes>,
      { store, withSettings: false, roles: null, route, publicApi: s => createLocalPublicApi(s, { today: () => TODAY }) });
    await visit('/');
    expect(await screen.findByText('Registration opens on Monday')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'The school' })).toHaveAttribute('src', 'https://example.org/school.jpg');
    for (const a of screen.getAllByRole('link', { name: /^Overview/ })) expect(a).toHaveAttribute('rel', 'noopener noreferrer');
    cleanup();
    await visit('/donate');
    expect(await screen.findByText('Gifts keep the fees low.')).toBeInTheDocument();
  });
});

describe('student IDs, buildings and units', () => {
  it('gives an ID to everybody without one, and leaves the others alone', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<People />, { roles: ['registrar'], route: '/admin/people', seed: async s => {
      await seedWith()(s);
      await s.collection('people').insert(person({ firstName: 'Ann', lastName: 'Able' }));
      await s.collection('people').insert(person({ firstName: 'Zed', lastName: 'Zorn', building: 'Birch Hall', unit: '9' }));
    } });
    await user.type(await screen.findByLabelText(/Search people/), 'birch 9');
    expect(screen.getByText('1 person matches “birch 9”.')).toBeInTheDocument();
    await user.clear(screen.getByLabelText(/Search people/));
    await user.click(screen.getByRole('button', { name: 'Give them student IDs' }));
    await user.click(screen.getByRole('button', { name: 'Give student IDs' }));
    await waitFor(async () => expect((await store.collection('people').list()).map(p => `${p.lastName} ${p.studentNumber}`).sort()).toEqual(['Able S002', 'Sample S001', 'Zorn S003']));
  });

  it('refuses an ID that somebody else has', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<People />, { roles: ['registrar'], route: '/admin/people', seed: seedWith() });
    await user.click(await screen.findByRole('button', { name: 'Add a person' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.type(dialog.getByLabelText('First name'), 'Lee');
    await user.type(dialog.getByLabelText('Last name'), 'Example');
    await user.type(dialog.getByLabelText(/^Student ID/), 's001');
    await user.click(dialog.getByRole('button', { name: 'Add person' }));
    expect(await screen.findByText(/Pat Sample/, { selector: '[role=alert] *, .field-error, .field-error *' })).toBeInTheDocument();
    expect(await store.collection('people').count()).toBe(1);
  });

  it('leaves somebody out of the online list when they ask, also after a merge', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<People />, { roles: ['registrar'], route: '/admin/people', seed: seedWith() });
    const api = createLocalPublicApi(store, { today: () => TODAY });
    expect((await api.findPeople({ firstName: 'Pat', lastName: 'Sample' })).length).toBe(1);
    await user.click(await screen.findByRole('button', { name: /Sample, Pat/ }));
    await user.click(await screen.findByRole('button', { name: /^(Change|Edit)/ }));
    await user.click(screen.getByLabelText('Leave out of the online registration list'));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Save/ }));
    expect(await screen.findByText('Not on it: they register with staff')).toBeInTheDocument();
    expect(await api.findPeople({ firstName: 'Pat', lastName: 'Sample' })).toEqual([]);
    const twin = await store.collection('people').insert(person({ firstName: 'Pat', lastName: 'Sample', email: 'pat@example.org' }));
    await mergePeople(store, null, { keepId: twin.id, otherId: seeded.pat.id });
    expect(await api.findPeople({ firstName: 'Pat', lastName: 'Sample' })).toEqual([]);
  });

  it('imports them, and reads back its own export', async () => {
    const store = new MemoryStore();
    await store.open();
    const csv = 'First Name,Last Name,Student ID,Building,Unit,Cell\nAnn,Lee,S010,Birch Hall,111,555-0177\nBo,Park,S010,,,\nCy,Ng,S011,Oak House,2,';
    const plan = planPeopleImport(csv, []);
    expect(plan.toAdd.map(r => r.record)).toMatchObject([{ studentNumber: 'S010', building: 'Birch Hall', unit: '111', cellPhone: '555-0177' }, { studentNumber: 'S011', unit: '2' }]);
    expect(plan.problems.map(p => p.line)).toEqual([3]);
    await applyPeopleImport(store, null, plan, 'people.csv');
    const people = await store.collection('people').list();
    const rows = peopleExportRows(people, [], { contact: true, email: true, sensitive: true } as never);
    expect(rows[0]).toEqual(expect.arrayContaining(['Student ID', 'Building', 'Unit', 'Cell Phone']));
    // The same name with the same ID is the same person; the same ID under another name is not taken over.
    const again = planPeopleImport('First Name,Last Name,Student ID,City\nAnn,Lee,s010,Springfield\nAnn,Else,S010,Springfield', people);
    expect(again.matched.map(m => m.fill)).toEqual([{ city: 'Springfield' }]);
    expect([again.toAdd.length, again.problems.length]).toEqual([0, 1]);
  });
});

describe('Entering a paper form', () => {
  const rec = { createdAt: '', updatedAt: '', version: 1 };
  it('finds people by student ID, building and unit, or cell phone', () => {
    const people = [
      { ...rec, id: 'a', ...person({ firstName: 'Ann', lastName: 'Lee', studentNumber: 'S010', building: 'Birch Hall', unit: '111', cellPhone: '555-0177' }) },
      { ...rec, id: 'b', ...person({ firstName: 'Bo', lastName: 'Park', building: 'Oak House', unit: '111' }) },
    ] as Person[];
    expect(['s010', 'birch 111', '0177'].map(t => searchPeople(people, t).map(p => p.id))).toEqual([['a'], ['a'], ['a']]);
  });

  it('001 adds every event of its kinds once', () => {
    const a = { ...rec, id: 'a', ...offering({ termId: 't', number: '102' }) };
    const b = { ...rec, id: 'b', ...offering({ termId: 't', number: '110' }) };
    expect(parseOfferingNumbers('001 110', [a, b], 't', [{ number: '001', title: 'All', offerings: [a, b] }])).toEqual({ offerings: [a, b], problems: [] });
    expect(parseOfferingNumbers('002', [a, b], 't', [{ number: '002', title: 'None', offerings: [] }]).problems).toHaveLength(1);
  });

  it('saves the events that 001 stands for', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<PaperEntry />, { roles: ['assistant-registrar'], seed: seedWith() });
    await user.type(await screen.findByLabelText('Find someone on file'), 'birch 5');
    await user.click(await screen.findByRole('button', { name: /^Use / }));
    await user.type(screen.getByLabelText(/^Offering numbers/), '001');
    expect(screen.getByText('Amount due $55.00')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    await waitFor(async () => expect(await store.collection('enrollments').count()).toBe(2));
    expect(await store.collection('registrations').list()).toMatchObject([{ personId: seeded.pat.id, source: 'paper', totalCents: 5500 }]);
  });
});

describe('the printed form', () => {
  it('has the lines, both sections, building and unit, and a copy to keep only when asked', async () => {
    const user = userEvent.setup();
    await renderWithSchool(<PaperForm />, { roles: ['registrar'], seed: seedWith() });
    const text = async () => (await screen.findAllByText('Registration Form')).length;
    expect((await screen.findAllByText('Day classes')).length).toBeGreaterThan(0);
    const page = document.body.textContent!;
    for (const t of ['001', 'All evening events', 'Harp by Candlelight', 'Painting for Beginners', 'Building', 'Unit', 'Student ID', 'separate check for each person']) expect(page).toContain(t);
    expect(page).not.toContain('Emergency contact');
    expect(page.indexOf('Harp by Candlelight')).toBeLessThan(page.indexOf('Painting for Beginners'));
    const twice = screen.getByLabelText(/Print the form twice/) as HTMLInputElement;
    const before = twice.checked;
    expect(screen.queryAllByText('Copy for your records')).toHaveLength(before ? 1 : 0);
    expect(await text()).toBe(before ? 2 : 1);
    await user.click(twice);
    expect(screen.queryAllByText('Copy for your records')).toHaveLength(before ? 0 : 1);
  });

  it('without a registration list it is the form it was', async () => {
    await renderWithSchool(<PaperForm />, { roles: ['registrar'], seed: async s => { await seedSchool(s); } });
    expect((await screen.findAllByText('Registration Form')).length).toBe(1);
    expect(document.body.textContent).toContain('Emergency contact');
    expect(document.body.textContent).not.toContain('Student ID');
  });
});
