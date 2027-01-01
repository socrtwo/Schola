import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SETTINGS_ID } from '../../src/core/model';
import Settings from '../../src/pages/admin/Settings';
import { renderWithSchool } from '../helpers/renderWithSchool';

const nameBox = () => screen.getByLabelText('Name of your school or program') as HTMLInputElement;
const saveButton = () => screen.getByRole('button', { name: /Save settings/ });

beforeEach(() => sessionStorage.clear());
afterEach(cleanup);

describe('Settings page', () => {
  it('saves the school profile, with the version it started from, and records it in the audit trail', async () => {
    const { store } = await renderWithSchool(<Settings />, { route: '/admin/settings' });
    const user = userEvent.setup();
    await waitFor(() => expect(nameBox().value).toBe('Example Lifelong Learning'));
    await user.clear(nameBox());
    await user.type(nameBox(), 'Example Senior College');
    expect(screen.getByText('Not saved yet: school profile.')).toBeTruthy();
    await user.click(saveButton());
    expect(await screen.findByText('Settings saved.')).toBeTruthy();
    const s = (await store.collection('settings').get(SETTINGS_ID))!;
    expect([s.org.name, s.version]).toEqual(['Example Senior College', 2]);
    const audit = await store.collection('audit').list();
    expect(audit.map(a => [a.action, a.summary])).toEqual([['settings', 'Changed settings: school profile']]);
    expect(screen.getByText('All changes are saved.')).toBeTruthy();
  });

  it('refuses to save a missing name and saves nothing', async () => {
    const { store } = await renderWithSchool(<Settings />, { route: '/admin/settings' });
    const user = userEvent.setup();
    await waitFor(() => expect(nameBox().value).not.toBe(''));
    await user.clear(nameBox());
    await user.click(saveButton());
    expect(screen.getAllByText('Enter the name of your school or program.').length).toBeGreaterThan(0);
    expect(within(screen.getAllByRole('alert')[0]).getByText(/Please check these answers/)).toBeTruthy();
    expect((await store.collection('settings').get(SETTINGS_ID))!.version).toBe(1);
  });

  it('on a conflict keeps what was typed, saves nothing, and offers to reload', async () => {
    const { store } = await renderWithSchool(<Settings />, { route: '/admin/settings' });
    const user = userEvent.setup();
    await waitFor(() => expect(nameBox().value).toBe('Example Lifelong Learning'));
    await user.clear(nameBox());
    await user.type(nameBox(), 'My Change');
    await store.collection('settings').update(SETTINGS_ID, { org: { name: 'Their Change' } });
    await user.click(saveButton());

    expect(await screen.findByText('Someone else changed the settings')).toBeTruthy();
    expect(nameBox().value).toBe('My Change');
    expect((await store.collection('settings').get(SETTINGS_ID))!.org.name).toBe('Their Change');

    await user.click(screen.getByRole('button', { name: /Reload the settings/ }));
    await waitFor(() => expect(nameBox().value).toBe('Their Change'));
    expect(screen.queryByText('Someone else changed the settings')).toBeNull();
  });

  it('keeps unsaved input when switching tabs, and saves several sections at once', async () => {
    const { store } = await renderWithSchool(<Settings />, { route: '/admin/settings' });
    const user = userEvent.setup();
    await waitFor(() => expect(nameBox().value).not.toBe(''));
    await user.type(nameBox(), ' Online');
    await user.click(screen.getByRole('tab', { name: 'Registration' }));
    await user.click(screen.getByLabelText('A deadline before each offering starts'));
    const days = screen.getByLabelText('How many days before the first meeting does registration close?');
    await user.clear(days);
    await user.type(days, '3');
    await user.click(screen.getByRole('tab', { name: 'School profile' }));
    expect(nameBox().value).toBe('Example Lifelong Learning Online');
    await user.click(saveButton());
    await screen.findByText('Settings saved.');
    const s = (await store.collection('settings').get(SETTINGS_ID))!;
    expect(s.org.name).toBe('Example Lifelong Learning Online');
    expect([s.registration.deadlineMode, s.registration.daysBeforeFirstSession]).toEqual(['per-offering', 3]);
  });

  it('adds an extra field at once, and warns that removing it only hides stored answers', async () => {
    const { store } = await renderWithSchool(<Settings />, { route: '/admin/settings' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Extra fields' }));
    await user.click(screen.getByRole('button', { name: 'Add a field' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Question or name'), 'Shirt size');
    expect((within(dialog).getByLabelText('Key') as HTMLInputElement).value).toBe('shirt_size');
    await user.selectOptions(within(dialog).getByLabelText('Kind of answer'), 'choice');
    await user.click(within(dialog).getByRole('button', { name: 'Save field' }));
    expect(within(dialog).getAllByText('List at least two choices, one per line.').length).toBeGreaterThan(0);
    await user.type(within(dialog).getByLabelText('Choices, one per line'), 'Small{enter}Medium{enter}Large');
    await user.click(within(dialog).getByLabelText('Ask it on the registration form'));
    await user.click(within(dialog).getByRole('button', { name: 'Save field' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    let s = (await store.collection('settings').get(SETTINGS_ID))!;
    expect(s.customFields).toEqual([{
      key: 'shirt_size', label: 'Shirt size', entity: 'person', type: 'choice', options: ['Small', 'Medium', 'Large'],
      onRegistrationForm: true, order: 1,
    }]);

    await user.click(screen.getByRole('button', { name: 'Remove Shirt size' }));
    const confirm = screen.getByRole('dialog');
    expect(within(confirm).getByText(/stay stored with each record, but they are hidden/)).toBeTruthy();
    await user.click(within(confirm).getByRole('button', { name: 'Remove the field' }));
    await waitFor(async () => {
      s = (await store.collection('settings').get(SETTINGS_ID))!;
      expect(s.customFields).toEqual([]);
    });
    const audit = await store.collection('audit').list();
    expect(audit.map(a => a.summary)).toEqual(['Added the extra field "Shirt size"', 'Removed the extra field "Shirt size"']);
  });

  it('adds and orders policy pages', async () => {
    const { store } = await renderWithSchool(<Settings />, { route: '/admin/settings' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Policy pages' }));
    for (const title of ['Refunds', 'Bad weather']) {
      await user.click(screen.getByRole('button', { name: 'Add a policy page' }));
      const dialog = screen.getByRole('dialog');
      await user.type(within(dialog).getByLabelText('Title'), title);
      await user.type(within(dialog).getByLabelText('Text'), `${title} policy text.`);
      await user.click(within(dialog).getByRole('button', { name: 'Save policy' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    }
    await user.click(screen.getByRole('button', { name: 'Up: Bad weather' }));
    await waitFor(async () => {
      const s = (await store.collection('settings').get(SETTINGS_ID))!;
      expect([...s.policies].sort((a, b) => a.order - b.order).map(p => p.title)).toEqual(['Bad weather', 'Refunds']);
    });
  });

  it('opens the tab for emails from its address, and says that nothing is sent without a server', async () => {
    await renderWithSchool(<Settings />, { route: '/admin/settings?tab=communications' });
    expect((await screen.findByRole('tab', { name: 'Email' })).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('You send the emails yourself')).toBeTruthy();
  });

  it('"Run setup again" opens the setup wizard', async () => {
    await renderWithSchool(
      <Routes>
        <Route path="/admin/settings" element={<Settings />} />
        <Route path="/setup" element={<h1>Setup page</h1>} />
      </Routes>,
      { route: '/admin/settings' },
    );
    sessionStorage.setItem('schola:setup-wizard', '{"v":1}');
    await userEvent.click(await screen.findByRole('tab', { name: 'Run setup again' }));
    await userEvent.click(screen.getByRole('button', { name: 'Run setup again' }));
    expect(await screen.findByRole('heading', { name: 'Setup page' })).toBeTruthy();
    expect(sessionStorage.getItem('schola:setup-wizard')).toBeNull();
  });

  it('is closed to accounts without settings.manage', async () => {
    await renderWithSchool(<Settings />, { route: '/admin/settings', roles: ['registrar'] });
    expect(await screen.findByText('Only an administrator can change the settings.')).toBeTruthy();
  });
});
