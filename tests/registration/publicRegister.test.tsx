import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StorageError } from '../../src/core/errors';
import type { PublicRegistrationApi } from '../../src/core/publicRegistration';
import { createLocalPublicApi } from '../../src/core/registration';
import type { DataStore } from '../../src/core/store';
import PublicRegister from '../../src/pages/public/PublicRegister';
import { IDLE_COUNTDOWN_MS, IDLE_WARNING_MS } from '../../src/pages/public/register/useInactivity';
import { renderWithSchool } from '../helpers/renderWithSchool';
import { fillSeats, seedSchool, settingsWith, TODAY, type Seeded } from './helpers';

const localApi = (s: DataStore) => createLocalPublicApi(s, { today: () => TODAY });
let seeded: Seeded;
const seed = async (s: DataStore) => {
  seeded = await seedSchool(s, settingsWith({}, {
    customFields: [{ key: 'lunch', label: 'Will you join us for lunch?', entity: 'registration', type: 'yesno', onRegistrationForm: true, required: true, order: 1 }],
    policies: [{ id: 'p', title: 'Refunds', body: 'Full refund **before** the first meeting.', includeInCatalog: true, order: 1 }],
  }));
};
/** The page's own alerts (the toast area is an always-present, empty alert region). */
const alert = () => {
  const found = screen.getAllByRole('alert').filter(a => a.textContent?.trim());
  expect(found).toHaveLength(1);
  return found[0];
};
const choose = (...ids: string[]) => sessionStorage.setItem('schola:registration-basket', JSON.stringify(ids));

beforeEach(() => sessionStorage.clear());
afterEach(() => { cleanup(); vi.useRealTimers(); });

async function fillDetails(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('First name'), 'Lee');
  await user.type(screen.getByLabelText('Last name'), 'Example');
  await user.type(screen.getByLabelText(/Email address/), 'lee@example.org');
  await user.click(within(screen.getByRole('group', { name: /Will you join us for lunch/ })).getByLabelText('Yes'));
}

describe('PublicRegister', () => {
  it('walks through choices, details and review, and confirms only what was saved', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<PublicRegister />, {
      roles: null, publicApi: localApi, seed: async s => { await seed(s); choose(seeded.painting.id); },
    });
    expect(await screen.findByRole('heading', { name: 'Your choices' })).toBeInTheDocument();
    expect(screen.getByText('Step 1 of 3: Your choices')).toBeInTheDocument();
    expect(screen.getByLabelText(/101 · Painting for Beginners/)).toBeChecked();
    await user.click(screen.getByLabelText(/102 · Local History Walks/));
    await user.click(screen.getByRole('button', { name: /Continue/ }));

    expect(await screen.findByRole('heading', { name: 'Your details' })).toHaveFocus();
    await fillDetails(user);
    await user.click(screen.getByRole('button', { name: /Continue/ }));

    expect(await screen.findByRole('heading', { name: 'Check and send' })).toBeInTheDocument();
    expect(screen.getByText('$125.00')).toBeInTheDocument();
    expect(screen.getByText('lee@example.org')).toBeInTheDocument();
    expect(screen.getByText('Refunds')).toBeInTheDocument();
    expect(await store.collection('registrations').count()).toBe(0);

    await user.click(screen.getByRole('button', { name: 'Send my registration' }));
    expect(await screen.findByRole('heading', { name: 'You’re registered' })).toBeInTheDocument();
    const regs = await store.collection('registrations').list();
    expect(regs).toHaveLength(1);
    expect(screen.getByTestId('confirmation-code')).toHaveTextContent(regs[0].confirmationCode);
    expect(regs[0]).toMatchObject({ source: 'online', totalCents: 12500, custom: { lunch: true } });
    expect(screen.getByText(/Please pay \$125\.00 by check payable to “Example Lifelong Learning”/)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`Write your confirmation code ${regs[0].confirmationCode}`))).toBeInTheDocument();
    expect(sessionStorage.getItem('schola:registration-basket')).toBeNull();
    expect(screen.queryByText(/also comes by email/)).not.toBeInTheDocument();
    const audit = await store.collection('audit').list({ where: { collection: 'registrations' } });
    expect(audit[0].userId).toBeNull();
  });

  it('promises an email only when the school sends them', async () => {
    const user = userEvent.setup();
    await renderWithSchool(<PublicRegister />, {
      roles: null, seed: async s => { await seed(s); choose(seeded.painting.id); },
      publicApi: s => { const api = localApi(s); return Object.assign(Object.create(api), { schoolInfo: async () => ({ ...await api.schoolInfo(), emailsConfirmations: true }) }); },
    });
    await user.click(await screen.findByRole('button', { name: /Continue/ }));
    await screen.findByRole('heading', { name: 'Your details' });
    await fillDetails(user);
    await user.click(screen.getByRole('button', { name: /Continue/ }));
    await user.click(await screen.findByRole('button', { name: 'Send my registration' }));
    expect(await screen.findByText(/this confirmation also comes by email within a few minutes/)).toBeInTheDocument();
  });

  it('asks for what is missing, says so clearly, and saves nothing', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<PublicRegister />, {
      roles: null, publicApi: localApi, seed: async s => { await seed(s); choose(seeded.history.id); },
    });
    await user.click(await screen.findByRole('button', { name: /Continue/ }));
    await screen.findByRole('heading', { name: 'Your details' });
    await user.type(screen.getByLabelText(/Email address/), 'not-an-email');
    await user.click(screen.getByRole('button', { name: /Continue/ }));
    const summary = alert();
    expect(summary).toHaveTextContent('Please enter your first name.');
    expect(summary).toHaveTextContent('Please enter your last name.');
    expect(summary).toHaveTextContent('That email address does not look right.');
    expect(summary).toHaveTextContent('Please answer “Will you join us for lunch?”.');
    expect(screen.getByLabelText('First name')).toHaveAttribute('aria-invalid', 'true');
    // The list takes the focus a frame later; only then is it read and pressed.
    await vi.waitFor(() => expect(within(summary).getByRole('button', { name: 'Please enter your first name.' })).toHaveFocus());
    await user.click(within(summary).getByRole('button', { name: 'Please enter your last name.' }));
    expect(screen.getByLabelText('Last name')).toHaveFocus();
    expect(screen.getByRole('heading', { name: 'Your details' })).toBeInTheDocument();
    expect(await store.collection('registrations').count()).toBe(0);
  });

  it('needs at least one choice', async () => {
    const user = userEvent.setup();
    await renderWithSchool(<PublicRegister />, { roles: null, publicApi: localApi, seed });
    await user.click(await screen.findByRole('button', { name: /Continue/ }));
    expect(alert()).toHaveTextContent('Please choose at least one class or event.');
  });

  it('asks before waitlisting, then shows the waitlist place', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<PublicRegister />, {
      roles: null, publicApi: localApi,
      seed: async s => { await seed(s); await fillSeats(s, seeded.painting.id, 2); choose(seeded.painting.id); },
    });
    await user.click(await screen.findByRole('button', { name: /Continue/ }));
    await screen.findByRole('heading', { name: 'Your details' });
    await fillDetails(user);
    await user.click(screen.getByRole('button', { name: /Continue/ }));
    expect(await screen.findByText('One choice is full')).toBeInTheDocument();
    expect(screen.getByText('If you leave this unticked, full choices will not be added.')).toBeInTheDocument();
    await user.click(screen.getByLabelText('Yes, put me on the waitlist for anything that is full'));
    await user.click(screen.getByRole('button', { name: 'Send my registration' }));
    expect(await screen.findByRole('heading', { name: 'You’re on the waitlist' })).toBeInTheDocument();
    expect(screen.getByText('Number 1 on the waitlist')).toBeInTheDocument();
    expect(screen.getByText('There is nothing to pay.')).toBeInTheDocument();
    expect((await store.collection('enrollments').list({ where: { status: 'waitlisted' } }))).toHaveLength(1);
  });

  it('keeps everything typed and explains when the registration could not be saved', async () => {
    const user = userEvent.setup();
    const failing = (s: DataStore): PublicRegistrationApi => {
      const real = localApi(s);
      return { ...real, schoolInfo: () => real.schoolInfo(), listOfferings: () => real.listOfferings(), submit: () => Promise.reject(new StorageError('write-failed', 'disk full')) };
    };
    const { store } = await renderWithSchool(<PublicRegister />, {
      roles: null, publicApi: failing, seed: async s => { await seed(s); choose(seeded.history.id); },
    });
    await user.click(await screen.findByRole('button', { name: /Continue/ }));
    await screen.findByRole('heading', { name: 'Your details' });
    await fillDetails(user);
    await user.click(screen.getByRole('button', { name: /Continue/ }));
    await user.click(await screen.findByRole('button', { name: 'Send my registration' }));
    await screen.findByText('Your registration was not sent.');
    expect(alert()).toHaveTextContent(/problem on our side\. Nothing was registered\. Please try again in a few minutes, or call 555-0100/);
    expect(screen.queryByRole('heading', { name: /You’re registered/ })).not.toBeInTheDocument();
    expect(screen.getByText('lee@example.org')).toBeInTheDocument();
    expect(await store.collection('registrations').count()).toBe(0);
  });

  it('shows the reason when nothing could be registered', async () => {
    const user = userEvent.setup();
    await renderWithSchool(<PublicRegister />, {
      roles: null, publicApi: localApi,
      seed: async s => {
        await seed(s);
        await s.collection('people').insert({ firstName: 'Lee', lastName: 'Example', email: 'lee@example.org', birthDate: null, memberStatus: 'non-member', memberSince: null, contactPrefs: { email: true, sms: false, mail: false }, mergedIntoId: null, custom: {} });
        const lee = (await s.collection('people').list({ where: { firstName: 'Lee' } }))[0];
        await s.collection('enrollments').insert({ registrationId: null, personId: lee.id, offeringId: seeded.history.id, priceCents: 4000, status: 'enrolled', waitlistPosition: null, custom: {} });
        choose(seeded.history.id);
      },
    });
    await user.click(await screen.findByRole('button', { name: /Continue/ }));
    await screen.findByRole('heading', { name: 'Your details' });
    await fillDetails(user);
    await user.click(screen.getByRole('button', { name: /Continue/ }));
    await user.click(await screen.findByRole('button', { name: 'Send my registration' }));
    await screen.findByText('Your registration was not sent.');
    expect(alert()).toHaveTextContent('Nothing was registered. Already registered for this offering.');
    expect(alert()).toHaveTextContent('Local History Walks: Already registered for this offering.');
  });

  it('clears the form for the next person after a quiet spell on a shared device', async () => {
    await renderWithSchool(<PublicRegister />, { roles: null, publicApi: localApi, seed });
    await screen.findByRole('heading', { name: 'Your choices' });
    vi.useFakeTimers();
    fireEvent.click(screen.getByLabelText(/102 · Local History Walks/));
    fireEvent.click(screen.getByRole('button', { name: /Continue/ }));
    fireEvent.change(screen.getByLabelText('First name'), { target: { value: 'Lee' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(IDLE_WARNING_MS + 1000); });
    const dialog = screen.getByRole('dialog', { name: 'Are you still there?' });
    expect(dialog).toHaveTextContent('Nothing has been saved yet.');
    await act(async () => { await vi.advanceTimersByTimeAsync(IDLE_COUNTDOWN_MS + 1000); });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your choices' })).toBeInTheDocument();
    expect(screen.getByText(/the form was cleared because nobody used it/)).toBeInTheDocument();
    expect(screen.getByLabelText(/102 · Local History Walks/)).not.toBeChecked();
    expect(sessionStorage.getItem('schola:registration-basket')).toBeNull();
  });

  it('"I\'m still here" keeps the form', async () => {
    await renderWithSchool(<PublicRegister />, { roles: null, publicApi: localApi, seed });
    await screen.findByRole('heading', { name: 'Your choices' });
    vi.useFakeTimers();
    fireEvent.click(screen.getByLabelText(/102 · Local History Walks/));
    await act(async () => { await vi.advanceTimersByTimeAsync(IDLE_WARNING_MS + 1000); });
    fireEvent.click(screen.getByRole('button', { name: 'I\'m still here' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(IDLE_COUNTDOWN_MS + 1000); });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/102 · Local History Walks/)).toBeChecked();
  });

  it('says online registration is closed when the school turned it off', async () => {
    await renderWithSchool(<PublicRegister />, {
      roles: null, publicApi: localApi, seed: async s => { await seedSchool(s, settingsWith({ publicFormEnabled: false })); },
    });
    expect(await screen.findByRole('heading', { name: 'Online registration is closed for now' })).toBeInTheDocument();
  });
});
