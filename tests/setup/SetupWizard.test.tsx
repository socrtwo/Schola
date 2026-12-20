import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/pages/setup/appEnv', () => ({
  reloadApp: vi.fn(),
  today: () => '2026-12-20',
  now: () => '2026-12-20T17:00:00.000Z',
}));

import { StorageError } from '../../src/core/errors';
import { MemoryStore } from '../../src/core/memoryStore';
import { SETTINGS_ID } from '../../src/core/model';
import SetupWizard from '../../src/pages/setup/SetupWizard';
import { renderWithSchool } from '../helpers/renderWithSchool';
import { term } from '../helpers/factories';

function App() {
  return (
    <Routes>
      <Route path="/setup" element={<SetupWizard />} />
      <Route path="/admin/dashboard" element={<h1>Dashboard page</h1>} />
      <Route path="/admin/settings" element={<h1>Settings page</h1>} />
    </Routes>
  );
}

const next = () => userEvent.click(screen.getByRole('button', { name: /^Next/ }));

async function heading(text: RegExp | string) {
  return screen.findByRole('heading', { level: 2, name: text });
}

/** Walks from step 1 to the summary, choosing the Keese numbering and deadlines by term. */
async function walkToSummary() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /Guide me step by step/ }));
  await heading("Where to keep the school's records");
  expect((screen.getByLabelText(/Keep using: Temporary memory/) as HTMLInputElement).checked).toBe(true);
  await next();

  await heading('Your school');
  await next();
  expect(await screen.findByText('Enter the name of your school or program.', { selector: 'li' })).toBeTruthy();
  await user.type(screen.getByLabelText('Name of your school or program'), 'Example Lifelong Learning');
  await next();

  await heading('Terms');
  expect((screen.getByLabelText('Two terms a year') as HTMLInputElement).checked).toBe(true);
  expect((screen.getByLabelText('Term 1: Name') as HTMLInputElement).value).toBe('Fall 2026');
  expect((screen.getByLabelText('Term 2: Name') as HTMLInputElement).value).toBe('Spring 2027');
  expect((screen.getByLabelText('Which term is the current term?') as HTMLSelectElement).selectedOptions[0].textContent).toBe('Spring 2027');
  await next();

  await heading('Offering numbers');
  await user.click(screen.getByLabelText('Keese demonstration'));
  expect(screen.getByText((_, el) => el?.tagName === 'P' && /In Spring 2027: first number 200, last number 235/.test(el.textContent ?? ''))).toBeTruthy();
  expect(screen.getByText((_, el) => el?.tagName === 'P' && /In Spring 2027: first number 250, last number 260/.test(el.textContent ?? ''))).toBeTruthy();
  await next();

  await heading('Registration rules');
  await user.click(screen.getByLabelText('One deadline for each term'));
  expect(screen.getByText(/Fall 2026: opens Aug 3, 2026, closes Sep 7, 2026/)).toBeTruthy();
  await next();

  await heading('Kinds of offering and subjects');
  await next();

  await heading('The first administrator');
  expect(screen.getByText('Nothing to set up here')).toBeTruthy();
  await next();

  await heading('What to start with');
  expect((screen.getByLabelText('Start empty') as HTMLInputElement).checked).toBe(true);
  await next();

  await heading('Check your answers and finish');
}

beforeEach(() => sessionStorage.clear());
afterEach(cleanup);

describe('setup wizard', () => {
  it('happy path: writes settings, terms and series, then opens the dashboard', async () => {
    const { store } = await renderWithSchool(<App />, { route: '/setup', withSettings: false });
    await walkToSummary();
    expect(screen.getByText(/Example Lifelong Learning/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Finish setup' }));
    await screen.findByRole('heading', { name: 'Dashboard page' });

    const settings = (await store.collection('settings').get(SETTINGS_ID))!;
    expect(settings.setupMode).toBe('wizard');
    expect(settings.setupCompletedAt).toBe('2026-12-20T17:00:00.000Z');
    expect(settings.org.name).toBe('Example Lifelong Learning');
    expect(settings.termSystem).toBe('semesters-2');
    expect(settings.registration.deadlineMode).toBe('term');

    const terms = await store.collection('terms').list({ orderBy: [{ field: 'sequence' }] });
    expect(terms.map(t => [t.name, t.code, t.sequence, t.registrationCloses, t.status])).toEqual([
      ['Fall 2026', 'FA26', 1, '2026-09-07', 'closed'],
      ['Spring 2027', 'SP27', 2, '2027-01-11', 'open'],
    ]);
    expect(settings.currentTermId).toBe(terms[1].id);

    const series = await store.collection('series').list({ orderBy: [{ field: 'start' }] });
    expect(series.map(s => [s.name, s.pattern, s.start, s.end, s.perTerm])).toEqual([
      ['One-time events', '{term.seq}{n:00}', 0, 35, true],
      ['Courses', '{term.seq}{n:00}', 50, 60, true],
    ]);
    expect(series[1].kinds).toEqual(['course']);

    const audit = await store.collection('audit').list();
    expect(audit.some(a => a.action === 'settings' && /Finished the setup wizard/.test(a.summary))).toBe(true);
    expect(audit.some(a => a.collection === 'terms')).toBe(true);
    expect(sessionStorage.getItem('schola:setup-wizard')).toBeNull();
  });

  it('writes nothing when a save fails, and keeps the answers', async () => {
    const store = new MemoryStore();
    vi.spyOn(store.collection('settings'), 'insert').mockRejectedValue(new StorageError('write-failed', 'quota'));
    await renderWithSchool(<App />, { route: '/setup', withSettings: false, store });
    await walkToSummary();
    await userEvent.click(screen.getByRole('button', { name: 'Finish setup' }));

    expect(await screen.findByText('Nothing was saved', { selector: 'p' })).toBeTruthy();
    expect(screen.getAllByText(/storage is full or refused the change/).length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { level: 2, name: 'Check your answers and finish' })).toBeTruthy();
    expect(await store.collection('terms').count()).toBe(0);
    expect(await store.collection('series').count()).toBe(0);
    expect(await store.collection('settings').get(SETTINGS_ID)).toBeNull();
    expect(JSON.parse(sessionStorage.getItem('schola:setup-wizard')!).org.name).toBe('Example Lifelong Learning');
  });

  it('manual mode writes the standard settings and opens Settings', async () => {
    const { store } = await renderWithSchool(<App />, { route: '/setup', withSettings: false });
    await userEvent.click(await screen.findByRole('button', { name: /I will set it up myself/ }));
    await screen.findByRole('heading', { name: 'Settings page' });
    const settings = (await store.collection('settings').get(SETTINGS_ID))!;
    expect(settings.setupMode).toBe('manual');
    expect(settings.setupCompletedAt).toBe('2026-12-20T17:00:00.000Z');
    expect(settings.termSystem).toBe('semesters-2');
    expect((await store.collection('audit').list()).some(a => /manual setup/.test(a.summary))).toBe(true);
  });

  it('can be left and resumed: answers are kept in sessionStorage', async () => {
    const store = new MemoryStore();
    const first = await renderWithSchool(<App />, { route: '/setup', withSettings: false, store });
    await userEvent.click(await screen.findByRole('button', { name: /Guide me step by step/ }));
    await heading("Where to keep the school's records");
    await next();
    await heading('Your school');
    await userEvent.type(screen.getByLabelText('Name of your school or program'), 'Example Learning');
    first.unmount();

    await renderWithSchool(<App />, { route: '/setup', withSettings: false, store });
    await heading('Your school');
    expect((screen.getByLabelText('Name of your school or program') as HTMLInputElement).value).toBe('Example Learning');
    expect(screen.getByText('Step 3 of 10: School')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /^Back/ }));
    await heading("Where to keep the school's records");
  });

  it('a school without terms gets no terms and cannot use deadlines by term', async () => {
    const { store } = await renderWithSchool(<App />, { route: '/setup', withSettings: false });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Guide me step by step/ }));
    await heading("Where to keep the school's records");
    await next();
    await user.type(await screen.findByLabelText('Name of your school or program'), 'Example Learning');
    await next();
    await heading('Terms');
    await user.click(screen.getByLabelText('No terms'));
    expect(screen.queryByLabelText('Term 1: Name')).toBeNull();
    await next();
    await heading('Offering numbers');
    expect((screen.getByLabelText('Keese demonstration') as HTMLInputElement).disabled).toBe(true);
    await user.click(screen.getByLabelText('Year first'));
    expect((screen.getByLabelText('Pattern') as HTMLInputElement).value).toBe('2026-{n:000}');
    await next();
    await heading('Registration rules');
    expect((screen.getByLabelText('One deadline for each term') as HTMLInputElement).disabled).toBe(true);
    for (let i = 0; i < 4; i++) await next();
    await heading('Check your answers and finish');
    await user.click(screen.getByRole('button', { name: 'Finish setup' }));
    await screen.findByRole('heading', { name: 'Dashboard page' });
    const settings = (await store.collection('settings').get(SETTINGS_ID))!;
    expect([settings.termSystem, settings.currentTermId]).toEqual(['none', null]);
    expect(await store.collection('terms').count()).toBe(0);
    expect((await store.collection('series').list()).map(s => [s.pattern, s.perTerm])).toEqual([['2026-{n:000}', false]]);
  });

  it('a second run keeps existing terms and updates the settings it started from', async () => {
    const { store } = await renderWithSchool(<App />, {
      route: '/setup',
      seed: async s => { await s.collection('terms').insert(term({ name: 'Fall 2026', code: 'F26', sequence: 1 })); },
    });
    const user = userEvent.setup();
    expect(await screen.findByText('Schola is already set up')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Guide me step by step/ }));
    await heading("Where to keep the school's records");
    await next();
    await next(); // the school name comes from the existing settings
    await heading('Terms');
    expect(screen.getByText('Your school already has 1 term')).toBeTruthy();
    expect(screen.queryByLabelText('Term 1: Name')).toBeNull();
    for (let i = 0; i < 6; i++) await next();
    await heading('Check your answers and finish');
    await user.click(screen.getByRole('button', { name: 'Finish setup' }));
    await screen.findByRole('heading', { name: 'Dashboard page' });
    expect(await store.collection('terms').count()).toBe(1);
    const settings = (await store.collection('settings').get(SETTINGS_ID))!;
    expect(settings.setupMode).toBe('wizard');
    expect(settings.version).toBe(2);
    expect(settings.org.name).toBe('Example Lifelong Learning');
  });

  it('only administrators may run it once the school is set up', async () => {
    await renderWithSchool(<App />, { route: '/setup', roles: ['registrar'] });
    expect(await screen.findByText('Only an administrator can run the setup')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Guide me step by step/ })).toBeNull();
  });

  it('anyone may run it on first run before an administrator exists', async () => {
    await renderWithSchool(<App />, { route: '/setup', roles: null, withSettings: false });
    expect(await screen.findByRole('button', { name: /Guide me step by step/ })).toBeTruthy();
  });

  it('on a save conflict the answers are kept and the latest settings can be used', async () => {
    const { store } = await renderWithSchool(<App />, { route: '/setup' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Guide me step by step/ }));
    await heading("Where to keep the school's records");
    for (let i = 0; i < 8; i++) await next();
    await heading('Check your answers and finish');
    await store.collection('settings').update(SETTINGS_ID, { timezone: 'America/Chicago' });
    await user.click(screen.getByRole('button', { name: 'Finish setup' }));
    expect(await screen.findByText('Someone else changed the settings')).toBeTruthy();
    expect((await store.collection('settings').get(SETTINGS_ID))!.setupMode).toBe('manual');
    await user.click(screen.getByRole('button', { name: 'Keep my answers and use the latest settings' }));
    await waitFor(() => expect(screen.queryByText('Someone else changed the settings')).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Finish setup' }));
    await screen.findByRole('heading', { name: 'Dashboard page' });
    expect((await store.collection('settings').get(SETTINGS_ID))!.setupMode).toBe('wizard');
  });
});
