import '@testing-library/jest-dom/vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Settings } from '../../src/core/model';
import type { DataStore } from '../../src/core/store';
import PaperForm from '../../src/pages/admin/PaperForm';
import { offering, term } from '../helpers/factories';
import { renderWithSchool } from '../helpers/renderWithSchool';
import { seedSchool, settingsWith } from './helpers';

/** Offerings in the seed meet in September 2026; the form is made in mid-August. */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 7, 15, 12));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const fullSettings: Settings = settingsWith({ waitlistEnabled: true, deadlineMode: 'term', allowLateRegistration: true, lateFeeCents: 1000 }, {
  membership: { enabled: true, feeCents: 2500, label: 'Annual membership' },
  customFields: [
    { key: 'tshirt', label: 'T-shirt size', entity: 'person', type: 'choice', options: ['Small', 'Medium', 'Large'], onRegistrationForm: true, order: 2 },
    { key: 'heard', label: 'How did you hear about us?', entity: 'registration', type: 'text', onRegistrationForm: true, order: 1 },
    { key: 'office', label: 'Office code', entity: 'person', type: 'text', onRegistrationForm: false, order: 3 },
  ],
  policies: [
    { id: 'pol-refunds', title: 'Refund policy', body: 'Refunds are given up to **one week** before the first meeting.', includeInCatalog: true, order: 1 },
    { id: 'pol-photos', title: 'Photo policy', body: 'We sometimes take photographs at events.', includeInCatalog: false, order: 2 },
  ],
});

/** The seeded term plus: a draft offering, an offering that already met, a spring term with one offering. */
async function seed(s: DataStore) {
  const seeded = await seedSchool(s, fullSettings);
  await s.collection('offerings').insert(offering({ termId: seeded.term.id, number: '103', title: 'Draft Workshop', status: 'draft' }));
  await s.collection('offerings').insert(offering({
    termId: seeded.term.id, number: '100', title: 'Summer Picnic', schedule: { kind: 'single', date: '2026-08-01', start: '12:00', end: '14:00' },
  }));
  await s.collection('offerings').insert(offering({ termId: seeded.term.id, number: '99', title: 'Bird Walk', feeCents: 1500 }));
  const spring = await s.collection('terms').insert(term({ name: 'Spring 2027', code: '2', sequence: 2, startDate: '2027-03-01', endDate: '2027-05-30' }));
  await s.collection('offerings').insert(offering({
    termId: spring.id, number: '201', title: 'Spring Gardening',
    schedule: { kind: 'weekly', firstDate: '2027-03-02', everyNWeeks: 1, count: 4, until: null, skipDates: [], start: '10:00', end: '11:00' },
  }));
}

const sheet = () => screen.getByRole('article', { name: 'Registration form' });
const offeringTitles = () => within(within(sheet()).getByRole('table')).getAllByRole('row').slice(1).map(r => within(r).getAllByRole('cell')[2].querySelector('.font-semibold')?.textContent);

describe('Printable registration form', () => {
  it('prints the current term with school header, details, school questions, offerings by number, payment and chosen policies', async () => {
    await renderWithSchool(<PaperForm />, { roles: ['registrar'], seed });
    await screen.findByRole('article', { name: 'Registration form' });
    const form = within(sheet());

    expect(form.getByText('Example Lifelong Learning', { selector: 'p' })).toBeInTheDocument();
    expect(form.getByText('Fall 2026')).toBeInTheDocument();
    expect(form.getByText('100 Example Way, Sampletown, OH 45000')).toBeInTheDocument();
    expect(form.getByText('First name')).toBeInTheDocument();
    expect(form.getByText('Are you a member (Annual membership)?')).toBeInTheDocument();
    // School questions marked for the registration form, in their order; others are left off.
    expect(form.getByText('How did you hear about us? (optional)')).toBeInTheDocument();
    expect(form.getByText('T-shirt size (optional):')).toBeInTheDocument();
    expect(form.queryByText(/Office code/)).not.toBeInTheDocument();

    // Published, still to come, sorted by number; drafts, past events and other terms are left off.
    expect(offeringTitles()).toEqual(['Bird Walk', 'Painting for Beginners', 'Local History Walks']);
    expect(form.getByText('$85')).toBeInTheDocument();
    expect(form.getByText('$70')).toBeInTheDocument();
    expect(form.getByRole('columnheader', { name: 'Members' })).toBeInTheDocument();
    expect(form.getByText('If a class is full, please put me on its waitlist.')).toBeInTheDocument();
    expect(screen.getByText(/1 published offering is left off/)).toBeInTheDocument();

    expect(form.getByText('Add Annual membership ($25.00)')).toBeInTheDocument();
    expect(form.getByText(/late fee of \$10\.00, once per form/)).toBeInTheDocument();
    expect(form.getByText('Total enclosed ($)')).toBeInTheDocument();
    expect(form.getAllByText('Example Lifelong Learning', { selector: 'strong' })).toHaveLength(1);

    // Only the policy marked for the catalog is included by default.
    expect(form.getByRole('heading', { name: 'Refund policy' })).toBeInTheDocument();
    expect(form.getByText('one week', { selector: 'strong' })).toBeInTheDocument();
    expect(form.queryByRole('heading', { name: 'Photo policy' })).not.toBeInTheDocument();

    // Plain, honest note about PDFs, and print-only US Letter page rules.
    expect(screen.getByText(/Schola does not make PDF files itself/)).toBeInTheDocument();
    expect(sheet().querySelector('style')?.textContent).toContain('size: letter');
    expect(screen.queryByText(/school details are not set/)).not.toBeInTheDocument();
  });

  it('lets staff choose another term and which policy pages to print, and prints', async () => {
    const user = userEvent.setup();
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    await renderWithSchool(<PaperForm />, { roles: ['registrar'], seed });
    await screen.findByRole('article', { name: 'Registration form' });

    await user.click(screen.getByLabelText('Photo policy'));
    await user.click(screen.getByLabelText('Refund policy'));
    expect(within(sheet()).getByRole('heading', { name: 'Photo policy' })).toBeInTheDocument();
    expect(within(sheet()).queryByRole('heading', { name: 'Refund policy' })).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Term'), 'Spring 2027');
    expect(within(sheet()).getByText('Spring 2027')).toBeInTheDocument();
    expect(offeringTitles()).toEqual(['Spring Gardening']);

    await user.click(screen.getByRole('button', { name: 'Print the form' }));
    expect(print).toHaveBeenCalledTimes(1);
  });

  it('says so plainly when a term has nothing to list and school details are missing', async () => {
    const user = userEvent.setup();
    const bare = settingsWith({}, { org: { name: 'Example Lifelong Learning' } as Settings['org'] });
    await renderWithSchool(<PaperForm />, {
      roles: ['admin'],
      seed: async s => {
        await seedSchool(s, bare);
        await s.collection('terms').insert(term({ name: 'Winter 2027', code: '3', sequence: 3 }));
      },
    });
    await screen.findByRole('article', { name: 'Registration form' });
    expect(screen.getByText('Some school details are not set, so they are left off the form')).toBeInTheDocument();
    expect(screen.getByText(/a mailing address, a phone number for questions/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add them in Settings' })).toHaveAttribute('href', '/admin/settings');

    await user.selectOptions(screen.getByLabelText('Term'), 'Winter 2027');
    expect(screen.getByText('No offerings to list')).toBeInTheDocument();
    expect(within(sheet()).getByText('No classes or events are open for registration on this form.')).toBeInTheDocument();
    // Without a mailing address the sheet does not invent one.
    expect(within(sheet()).getByText(/return this form with your payment/)).toBeInTheDocument();
  });
});
