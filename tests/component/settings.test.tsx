import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import SettingsPage from '../../src/components/Settings';
import { getDb, initialize } from '../../src/store/db';
import { setStorageForTests } from '../../src/store/kv';
import { renderScreen } from '../helpers/render';
import { FlakyStorage } from '../helpers/storage';

describe('Settings', () => {
  it('saves the school details exactly as typed and confirms only then', async () => {
    const { user } = renderScreen(<SettingsPage />, { dataset: 'own' });
    await user.type(screen.getByLabelText(/school or program name/i), 'Example Lifelong Learning');
    await user.type(screen.getByLabelText(/help phone number/i), '(555) 555-0142');
    await user.type(screen.getByLabelText(/usual state/i), 'oh');
    expect(screen.getByText(/changes that are not saved yet/i)).toBeInTheDocument();
    expect(getDb().settings.orgName).toBe('');

    await user.click(screen.getByRole('button', { name: 'Save settings' }));

    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    expect(getDb().settings).toMatchObject({ orgName: 'Example Lifelong Learning', helpPhone: '(555) 555-0142', defaultState: 'OH' });
    expect(screen.queryByText(/changes that are not saved yet/i)).not.toBeInTheDocument();
  });

  it('starts with no school details in an empty database (nothing is made up)', () => {
    renderScreen(<SettingsPage />, { dataset: 'own' });
    expect(screen.getByLabelText(/school or program name/i)).toHaveValue('');
    expect(screen.getByLabelText(/help phone number/i)).toHaveValue('');
    expect(screen.getByLabelText(/mailing address/i)).toHaveValue('');
  });

  it('rejects an impossible reminder interval, says why next to the field, and keeps the old value', async () => {
    const { user } = renderScreen(<SettingsPage />, { dataset: 'own' });
    const before = getDb().settings.reminderCadenceDays;
    const field = screen.getByLabelText(/days between reminders/i);
    await user.clear(field);
    await user.type(field, '0');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));

    expect(screen.getByText(/whole number of days from 1 to 60/i)).toBeInTheDocument();
    expect(field).toHaveFocus();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText('Settings saved.')).not.toBeInTheDocument();
    expect(getDb().settings.reminderCadenceDays).toBe(before);

    await user.clear(field);
    await user.type(field, '14');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    expect(getDb().settings.reminderCadenceDays).toBe(14);
  });

  it('rejects a state that is not a two-letter abbreviation', async () => {
    const { user } = renderScreen(<SettingsPage />, { dataset: 'own' });
    await user.type(screen.getByLabelText(/usual state/i), 'O1');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(screen.getByText(/two-letter abbreviation/i)).toBeInTheDocument();
    expect(getDb().settings.defaultState).toBe('');
  });

  it('changes the text size straight away', async () => {
    const { user } = renderScreen(<SettingsPage />, { dataset: 'own' });
    expect(screen.getByRole('radio', { name: 'Standard' })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: 'Extra large' }));
    expect(getDb().settings.textScale).toBe('xlarge');
    expect(screen.getByRole('radio', { name: 'Extra large' })).toBeChecked();
  });

  it('when the device refuses the save, shows no success message and keeps what was typed', async () => {
    const storage = new FlakyStorage();
    setStorageForTests(storage);
    initialize('own');
    const { user } = renderScreen(<SettingsPage />, { dataset: 'none' });
    await user.type(screen.getByLabelText(/school or program name/i), 'Example Lifelong Learning');
    storage.quotaChars = 0;

    await user.click(screen.getByRole('button', { name: 'Save settings' }));

    expect(screen.queryByText('Settings saved.')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/school or program name/i)).toHaveValue('Example Lifelong Learning');
    expect(screen.getByText(/changes that are not saved yet/i)).toBeInTheDocument();
    expect(getDb().settings.orgName).toBe('');
  });
});
