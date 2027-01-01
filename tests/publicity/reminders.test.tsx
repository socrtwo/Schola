import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataStore } from '../../src/core/store';
import { defaultSettings } from '../../src/core/defaults';
import Reminders from '../../src/pages/admin/Reminders';
import { ComposeWeekly } from '../../src/pages/admin/reminders/ComposeWeekly';
import { offering, person, presenter } from '../helpers/factories';
import { captureDownloads, FailingStore, renderPage } from './helpers';

async function seed(store: DataStore) {
  await store.collection('presenters').insert({ ...presenter({ name: 'Dr. Robin Example' }), id: 'pr1' });
  await store.collection('venues').insert({ id: 'v1', name: 'Main Library', room: 'Room 2', capacity: null, active: true });
  await store.collection('offerings').insert({ ...offering({ presenterIds: ['pr1'], venueId: 'v1' }), id: 'c1' });
  await store.collection('offerings').insert({ ...offering({
    number: '201', title: 'History of the Canal', kind: 'lecture', schedule: { kind: 'single', date: '2026-09-16', start: '14:00', end: '15:30' },
  }), id: 'l1' });
  await store.collection('offerings').insert({ ...offering({
    number: '202', title: 'Cancelled Talk', kind: 'lecture', status: 'cancelled', schedule: { kind: 'single', date: '2026-09-16', start: '10:00', end: null },
  }), id: 'x1' });
  await store.collection('people').insert(person({ firstName: 'Ann', lastName: 'Able', email: 'ann@example.org' }));
  await store.collection('people').insert(person({ firstName: 'Ben', lastName: 'Baker', email: 'ben@example.org' }));
  await store.collection('people').insert(person({ firstName: 'Cy', lastName: 'Cole', email: 'cy@example.org' }));
  await store.collection('people').insert(person({ firstName: 'Dot', lastName: 'Dunn', email: 'dot@example.org', contactPrefs: { email: false, sms: false, mail: true } }));
  await store.collection('people').insert(person({ firstName: 'Eli', lastName: 'Eade', email: '' }));
  await store.collection('people').insert(person({ firstName: 'Ann', lastName: 'Able', email: 'ann.old@example.org', mergedIntoId: 'someone' }));
}

let originalClipboard: PropertyDescriptor | undefined;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-09-09T09:00:00')); // a Wednesday
  originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
  else delete (navigator as { clipboard?: unknown }).clipboard;
});

const textBox = () => screen.getByLabelText('The email as plain text') as HTMLTextAreaElement;

describe('Weekly email: content', () => {
  it('lists the coming week, including each meeting of repeating courses, and leaves cancelled offerings out', async () => {
    await renderPage(<Reminders />, { roles: ['registrar'], seed });
    await waitFor(() => expect(textBox().value).toContain('History of the Canal'));
    expect(screen.getByLabelText('Subject')).toHaveValue('This week at Example Lifelong Learning: Sep 13–19, 2026');
    const text = textBox().value;
    expect(text).toContain('TUESDAY, SEPTEMBER 15\n• 101  Painting for Beginners (meeting 2 of 6)\n  10:00 AM–12:00 PM · Main Library, Room 2\n  With Dr. Robin Example');
    expect(text).toContain('WEDNESDAY, SEPTEMBER 16\n• 201  History of the Canal\n  2:00 PM–3:30 PM');
    expect(text).not.toContain('Cancelled Talk');
    expect(text).toContain('To register, call (555) 555-0100.');
    expect(screen.getByText(/It lists 2 meetings of 2 offerings/)).toBeInTheDocument();
    expect(screen.getByTitle('Formatted preview of the weekly email')).toHaveAttribute('srcdoc', expect.stringContaining('History of the Canal'));
  });

  it('says plainly that staff send it themselves here, and what automatic sending needs', async () => {
    await renderPage(<Reminders />, { roles: ['registrar'], seed });
    expect(await screen.findByText('You send this email yourself')).toBeInTheDocument();
    expect(screen.getByText(/To have it sent every Sunday by itself, the school's records must be in the online \(Supabase\) storage mode/)).toBeInTheDocument();
  });

  it('follows another week and the staff note', async () => {
    await renderPage(<Reminders />, { roles: ['registrar'], seed });
    await waitFor(() => expect(textBox().value).toContain('History of the Canal'));
    const day = screen.getByLabelText('Any day in the week');
    await userEvent.clear(day);
    await userEvent.type(day, '2026-09-08');
    await waitFor(() => expect(screen.getByLabelText('Subject')).toHaveValue('This week at Example Lifelong Learning: Sep 6–12, 2026'));
    expect(textBox().value).toContain('(meeting 1 of 6)');
    expect(textBox().value).not.toContain('History of the Canal');
    await userEvent.type(screen.getByLabelText(/A note at the top/), 'Parking is free this week.');
    expect(textBox().value).toContain('Parking is free this week.');
  });
});

describe('Weekly email: recipients and hand-off', () => {
  it('lists people who allow email, leaving out opted-out, merged and address-less records', async () => {
    await renderPage(<Reminders />, { roles: ['registrar'], seed });
    const box = await screen.findByLabelText('Email addresses');
    await waitFor(() => expect(box).toHaveValue('ann@example.org, ben@example.org, cy@example.org'));
    expect(screen.getByText(/have an email address and allow email from the school/).closest('p'))
      .toHaveTextContent('3 people have an email address and allow email from the school. Left out: 1 asked not to be emailed, 1 have no email address.');
    const link = screen.getByRole('link', { name: 'Open in my email program' });
    expect(link.getAttribute('href')).toMatch(/^mailto:\?bcc=ann@example\.org,ben@example\.org,cy@example\.org&subject=This%20week%20at/);
  });

  it('copies the addresses when the device allows, and says what to do when it does not', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    await renderPage(<Reminders />, { roles: ['registrar'], seed });
    const box = await screen.findByLabelText('Email addresses');
    await waitFor(() => expect(box).toHaveValue('ann@example.org, ben@example.org, cy@example.org'));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await userEvent.click(screen.getByRole('button', { name: 'Copy the addresses' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('ann@example.org, ben@example.org, cy@example.org'));
    expect(await screen.findByText('3 addresses are copied. Paste them into the BCC box.')).toBeInTheDocument();

    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    await userEvent.click(screen.getByRole('button', { name: 'Copy the email text' }));
    expect(await screen.findByText(/Copying is not available on this device/)).toHaveAttribute('role', 'alert');
  });

  it('downloads the recipients as CSV', async () => {
    const dl = captureDownloads();
    try {
      await renderPage(<Reminders />, { roles: ['registrar'], seed });
      await waitFor(() => expect(screen.getByLabelText('Email addresses')).toHaveValue('ann@example.org, ben@example.org, cy@example.org'));
      await userEvent.click(screen.getByRole('button', { name: 'Download the list (CSV)' }));
      await waitFor(() => expect(dl.files).toHaveLength(1));
      expect(dl.files[0].name).toBe('weekly-email-recipients-2026-09-13.csv');
      expect(await dl.files[0].text()).toContain('"Ann Able","ann@example.org"');
    } finally {
      dl.restore();
    }
  });

  it('never shows the addresses to an account that may not see email addresses', async () => {
    // No role that can open this screen lacks email access now; the composer still checks for itself.
    const settings = { ...defaultSettings(), org: { name: 'Example Lifelong Learning' } };
    await renderPage(<ComposeWeekly settings={settings} sending={{ mail: null, status: null, on: false, loading: false, error: null, reload: () => undefined }} />, { roles: ['treasurer'], seed });
    expect(await screen.findByText(/not allowed to see email addresses/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/have an email address and allow email/).closest('p')).toHaveTextContent('3 people'));
    expect(screen.queryByLabelText('Email addresses')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open in my email program' })).not.toBeInTheDocument();
  });

  it('shows publicity the email addresses (people.viewEmail), so they can send it themselves', async () => {
    await renderPage(<Reminders />, { roles: ['publicity'], seed });
    await waitFor(() => expect(screen.getByLabelText('Email addresses')).toHaveValue('ann@example.org, ben@example.org, cy@example.org'));
    expect(screen.queryByText(/not allowed to see email addresses/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open in my email program' }).getAttribute('href')).toMatch(/^mailto:\?bcc=ann@example\.org,ben@example\.org,cy@example\.org&/);
    expect(textBox().value).not.toContain('ann@example.org');
  });

  it('records a hand-off (never "sent") with an audit entry when staff confirm they sent it, and lists it in the history', async () => {
    const { store } = await renderPage(<Reminders />, { roles: ['registrar'], seed });
    await waitFor(() => expect(screen.getByLabelText('Email addresses')).toHaveValue('ann@example.org, ben@example.org, cy@example.org'));
    await userEvent.click(screen.getByRole('button', { name: 'I have sent this email' }));
    const dialog = screen.getByRole('dialog', { name: 'Record that you sent this email?' });
    expect(within(dialog).getByText('Schola did not send it. This only notes in the history that you did.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Yes, I sent it' }));

    await screen.findAllByText(/Recorded: you sent “This week at Example Lifelong Learning: Sep 13–19, 2026” to 3 people/);
    const messages = await store.collection('messages').list();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      channel: 'email', purpose: 'weekly', status: 'handed-off', sentAt: null, recipientCount: 3,
      sentByUserId: 'test-user', subject: 'This week at Example Lifelong Learning: Sep 13–19, 2026',
    });
    expect(messages[0].offeringIds.sort()).toEqual(['c1', 'l1']);
    const audit = await store.collection('audit').list();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: 'create', collection: 'messages', recordId: messages[0].id });
    expect(audit[0].summary).toMatch(/recorded as sent by staff from their own email program to 3 people \(Schola did not send it\)/);

    await userEvent.click(screen.getByRole('tab', { name: 'History' }));
    const table = await screen.findByRole('table', { name: 'Emails, newest first' });
    expect(within(table).getByText('Sent by staff from their own email program. Schola did not send it.')).toBeInTheDocument();
    expect(within(table).getByText('This week at Example Lifelong Learning: Sep 13–19, 2026')).toBeInTheDocument();
  });

  it('says it was not recorded when the store refuses, and writes no audit entry', async () => {
    const store = new FailingStore(['messages'], 'This device refused to save.');
    await renderPage(<Reminders />, { roles: ['registrar'], seed, store });
    store.failNow = true;
    await waitFor(() => expect(textBox().value).toContain('History of the Canal'));
    await userEvent.click(screen.getByRole('button', { name: 'I have sent this email' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Yes, I sent it' }));
    const heading = await screen.findByText('This was not recorded.');
    expect(heading.closest('[role="alert"]')).toHaveTextContent('This device refused to save.');
    expect(screen.queryByText(/^Recorded:/)).not.toBeInTheDocument();
    expect(await store.collection('messages').list()).toHaveLength(0);
    expect(await store.collection('audit').list()).toHaveLength(0);
  });

  it('shows an empty history before anything is recorded', async () => {
    await renderPage(<Reminders />, { roles: ['registrar'], seed });
    await userEvent.click(await screen.findByRole('tab', { name: 'History' }));
    expect(await screen.findByText('Nothing recorded yet')).toBeInTheDocument();
  });

  it('is closed to roles that may not send messages', async () => {
    await renderPage(<Reminders />, { roles: ['treasurer'], seed });
    expect(await screen.findByText(/not allowed to send messages/)).toBeInTheDocument();
  });
});
