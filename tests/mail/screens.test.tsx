/** The screens around the school's emails and letters, with a server in memory and without one. */
import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataStore } from '../../src/core/store';
import type { MemoryStore } from '../../src/core/memoryStore';
import type { CommunicationSettings } from '../../src/core/model';
import type { PublicRegistrationApi } from '../../src/core/publicRegistration';
import type { Role } from '../../src/core/roles';
import CallOff from '../../src/pages/admin/CallOff';
import Confirmations from '../../src/pages/admin/Confirmations';
import Dashboard from '../../src/pages/admin/Dashboard';
import PaperEntry from '../../src/pages/admin/PaperEntry';
import Posters from '../../src/pages/admin/Posters';
import Registrations from '../../src/pages/admin/Registrations';
import Reminders from '../../src/pages/admin/Reminders';
import SettingsPage from '../../src/pages/admin/Settings';
import { LongList } from '../../src/pages/admin/mail/LongList';
import { StatusDialog } from '../../src/pages/admin/offerings/StatusDialog';
import LeaveList from '../../src/pages/public/LeaveList';
import { person } from '../helpers/factories';
import { MemoryMail } from '../helpers/memoryMail';
import { renderWithSchool } from '../helpers/renderWithSchool';
import { captureDownloads } from '../publicity/helpers';
import { classes, ID, registered, TUESDAY, ZONE } from './helpers';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(TUESDAY);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const home = { street: '12 Sample Street', city: 'Lakeside', state: 'OH', zip: '44101' };
const ORG = { name: 'Example Lifelong Learning', shortName: 'Example School', phone: '5555550100', email: 'office@example.org', ...home, checksPayableTo: 'Example School' };

/** Ana registered online, Ben on paper, Cy by phone without an email address. */
async function people(store: DataStore) {
  const s = { store: store as MemoryStore };
  const { a, b } = await classes(s);
  const ana = await registered(s, { firstName: 'Ana', lastName: 'Sample', email: 'ana@example.org', ...home }, [{ of: a }, { of: b }], { confirmationCode: 'AAA-111' });
  const ben = await registered(s, { firstName: 'Ben', lastName: 'Sample', email: 'ben@example.org', ...home }, [{ of: a }], { confirmationCode: 'BBB-222', source: 'paper' });
  const cy = await registered(s, { firstName: 'Cy', lastName: 'Sample', email: '', ...home }, [{ of: b }], { confirmationCode: 'CCC-333', source: 'phone' });
  return { a, b, ana, ben, cy };
}
type Seeded = Awaited<ReturnType<typeof people>>;

let mail!: MemoryMail;
let all!: Seeded;
/** `server`: true = sends, 'off' = installed but switched off, false = this storage mode has none. */
async function open(ui: React.ReactElement, server: boolean | 'off', opts: { roles?: Role[]; route?: string; c?: Partial<CommunicationSettings> } = {}) {
  return renderWithSchool(ui, {
    roles: opts.roles ?? ['admin'], route: opts.route,
    seed: async store => {
      const cur = (await store.collection('settings').get('settings'))!;
      await store.collection('settings').update('settings', { timezone: ZONE, org: ORG, currentTermId: ID(900), communications: { ...cur.communications, ...opts.c } });
      all = await people(store);
    },
    ...(server ? { mail: store => (mail = new MemoryMail(store, server === true)) } : {}),
  });
}
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const card = (name: RegExp) => screen.getByRole('heading', { name }).closest('section')!;

it('says so when the weekly email cannot reach everybody in a day', async () => {
  await renderWithSchool(<><LongList addresses={750} limit={400} /><LongList addresses={750} limit={1500} /></>, { roles: ['admin'] });
  expect(screen.getAllByText(/^The weekly email takes/)).toHaveLength(1);
  expect(screen.getByText('The weekly email takes 3 days to reach everybody')).toBeInTheDocument();
});

describe('Confirmations', () => {
  it('without a server: makes the letters, and notes as mailed and emailed only what staff say', async () => {
    const dl = captureDownloads();
    try {
      const { store } = await open(<Confirmations />, false);
      await screen.findByRole('heading', { name: 'Letters to mail (2)' });
      // Ana registered online and has an address for email: no letter.
      expect(within(card(/^Letters to mail/)).queryByText('Ana Sample')).not.toBeInTheDocument();
      expect(within(card(/^Letters to mail/)).getByText('Cy Sample')).toBeInTheDocument();
      await press('Make 2 letters (PDF)');
      await waitFor(() => expect(dl.files).toHaveLength(1));
      expect(await dl.files[0].text()).toMatch(/^%PDF/);
      const regs = () => store.collection('registrations').list();
      expect((await regs()).filter(r => r.confirmation.mailedAt)).toHaveLength(0);
      await press('They are in the mail');
      await press('Yes, note them as mailed');
      await screen.findByRole('heading', { name: 'Letters to mail (0)' });
      expect((await regs()).filter(r => r.confirmation.mailedAt).map(r => r.confirmationCode).sort()).toEqual(['BBB-222', 'CCC-333']);

      expect(screen.getByRole('heading', { name: 'Emails to send (2)' })).toBeInTheDocument();
      await press('Write the email to Ana Sample');
      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByRole('link', { name: 'Open in my email program' })).toHaveAttribute('href', expect.stringMatching(/^mailto:ana@example\.org\?subject=/));
      await userEvent.click(within(dialog).getByRole('button', { name: 'I have sent it' }));
      await screen.findByRole('heading', { name: 'Emails to send (1)' });
      expect((await regs()).find(r => r.confirmationCode === 'AAA-111')!.confirmation.emailedAt).toBeTruthy();
    } finally {
      dl.restore();
    }
  });

  it('a paper form with an email address is confirmed by email without a further tick, and not signed up for news; without an address, staff are told', async () => {
    const { store } = await open(<PaperEntry />, true);
    const enter = async (first: string, email: string) => {
      await userEvent.type(await screen.findByLabelText(/^First name/), first);
      await userEvent.type(screen.getByLabelText(/^Last name/), 'Newcomer');
      if (email) await userEvent.type(screen.getByLabelText(/^Email address/), email);
      await userEvent.type(screen.getByLabelText(/^Offering numbers/), all.a.number);
      await press('Save registration');
      await screen.findByRole('heading', { name: /Saved: registration/ });
    };
    await enter('Eve', 'eve@example.org');
    expect(screen.getByText(/The confirmation goes out by email in a few minutes/)).toBeInTheDocument();
    await press('Enter the next form');
    await enter('Fay', '');
    expect(screen.getByText('No confirmation by email: no email address')).toBeInTheDocument();
    vi.setSystemTime(new Date(TUESDAY.getTime() + 5 * 60_000));
    await mail.run();
    expect(mail.sent.map(m => m.to.email)).toContain('eve@example.org');
    expect((await store.collection('people').list()).find(p => p.firstName === 'Eve')!.contactPrefs).toMatchObject({ email: true, weekly: false });
  });

  it('with a server: says what goes by itself, and it goes', async () => {
    const { store } = await open(<Confirmations />, true);
    expect(await screen.findByText(/2 emails will go out by themselves within a few minutes/)).toBeInTheDocument();
    await mail.run();
    await screen.findByRole('heading', { name: 'Emails to send (0)' });
    expect(mail.sent.map(m => m.to.email).sort()).toEqual(['ana@example.org', 'ben@example.org']);
    // Ben registered on paper: the letter is still to be mailed.
    expect(screen.getByRole('heading', { name: 'Letters to mail (2)' })).toBeInTheDocument();
    expect((await store.collection('registrations').list()).filter(r => r.confirmation.emailedAt)).toHaveLength(2);
  });

  it('with a server: registrations from before the switch are sent by hand', async () => {
    await open(<Confirmations />, true);
    mail.queue.current.since = TUESDAY.toISOString();
    cleanup();
    await renderWithSchool(<Confirmations />, { store: mail.deps.store, withSettings: false, mail: () => mail });
    expect(await screen.findByText(/2 emails will not go by themselves/)).toBeInTheDocument();
    await press('Look and send to Ana Sample');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send it now' }));
    expect((await screen.findAllByText(/1 email is on the way/)).length).toBeGreaterThan(0);
    expect(mail.requests).toEqual([{ kind: 'confirmation', registrationIds: [all.ana.reg.id] }]);
  });

  it('the dashboard counts the letters', async () => {
    await open(<Dashboard />, false, { roles: ['registrar'] });
    expect(await screen.findByText('2 confirmation letters are waiting to be mailed')).toBeInTheDocument();
  });
});

describe('A registration', () => {
  it('offers the email when a place is cancelled, and sends it', async () => {
    await open(<Registrations />, true, { roles: ['registrar'], route: `/?registration=${'x'}` });
    cleanup();
    await renderWithSchool(<Registrations />, { store: mail.deps.store, withSettings: false, roles: ['registrar'], mail: () => mail, route: `/?registration=${all.ana.reg.id}` });
    await screen.findByRole('heading', { name: 'Registration AAA-111' });
    await press('Cancel the whole registration');
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getAllByRole('button').at(-1)!);
    expect(await screen.findByText('Does Ana Sample know?')).toBeInTheDocument();
    await press('Write the email');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send it now' }));
    await waitFor(() => expect(mail.requests).toHaveLength(1));
    expect(mail.requests[0]).toMatchObject({ kind: 'cancelled' });
    await mail.run();
    expect(mail.sent.find(m => m.to.email === 'ana@example.org')!.content.subject).toMatch(/cancel/i);
    await waitFor(() => expect(screen.queryByText('Does Ana Sample know?')).not.toBeInTheDocument());
  });
});

describe('Emails', () => {
  it('says when the weekly email goes by itself, keeps the note for it, and sends it now on request', async () => {
    const { store } = await open(<Reminders />, true, { c: { weeklyEmailEnabled: true, weeklyEmailDay: 0, weeklyEmailTime: '17:00' } });
    expect(await screen.findByText('It goes out by itself on Sunday, Sep 6, 2026 at 5:00 PM')).toBeInTheDocument();
    // Only the server's own sending needs no address lists.
    expect(screen.queryByLabelText('Email addresses')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/A note at the top/), 'Parking is free.');
    await press('Keep this note for the email that goes by itself');
    await waitFor(async () => expect((await store.collection('settings').get('settings'))!.communications.weeklyNote?.text).toBe('Parking is free.'));
    const note = (await store.collection('settings').get('settings'))!.communications.weeklyNote!;
    expect(note.week).toBe('2026-09-06');

    await press('Send it now…');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Send 2 emails now|^Send it now/ }));
    await waitFor(() => expect(mail.requests).toEqual([{ kind: 'weekly', weekStart: '2026-09-06', note: 'Parking is free.' }]));
    await mail.run();
    const weekly = mail.sent.filter(m => /^This week/.test(m.content.subject));
    expect(weekly).toHaveLength(2);
    expect(weekly[0].content.text).toContain('Parking is free.');
    expect(weekly[0].content.text).toContain('https://school.example.org/#/leave-list/token-');
  });

  it('writes to everybody in a class, and shows who got it, who did not, and tries again', async () => {
    await open(<Reminders />, true);
    await userEvent.click(await screen.findByRole('tab', { name: 'Write to a group' }));
    await userEvent.selectOptions(screen.getByLabelText('Send to'), 'offerings');
    await userEvent.click(await screen.findByLabelText(new RegExp(all.a.title)));
    expect(screen.getByText('2 addresses')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Subject'), 'Bring an apron');
    await userEvent.type(screen.getByLabelText('Text'), 'Please bring an apron.');
    mail.answers.set('ben@example.org', { result: 'refused', error: 'The address does not exist.' });
    await press('Send 2 emails…');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send 2 emails now' }));
    await waitFor(() => expect(mail.requests).toHaveLength(1));
    await mail.run();

    await userEvent.click(screen.getByRole('tab', { name: /^Sent and waiting/ }));
    // Ana's confirmation got through, Ben's did not. Letters to a group can be seen on their own.
    await userEvent.selectOptions(await screen.findByLabelText('Show'), 'trouble');
    expect(screen.getAllByText('Registration confirmation')).toHaveLength(1);
    await userEvent.selectOptions(screen.getByLabelText('Show'), 'groups');
    await waitFor(() => expect(screen.queryByText('Registration confirmation')).not.toBeInTheDocument());
    await userEvent.click(await screen.findByRole('button', { name: /^Open: Bring an apron/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Bring an apron' });
    expect(await within(dialog).findByText('Sent: 1. Not delivered: 1.')).toBeInTheDocument();
    expect(within(dialog).getByText('The address does not exist.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Try the others again' }));
    expect(await within(dialog).findByText('Waiting: 1. Sent: 1.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Stop the 1 still waiting' }));
    expect(await within(dialog).findByText('Sent: 1. Stopped: 1.')).toBeInTheDocument();
  });

  it('without a server, a letter to a group is written from the own email program and noted as handed over', async () => {
    const { store } = await open(<Reminders />, false);
    await userEvent.click(await screen.findByRole('tab', { name: 'Write to a group' }));
    await userEvent.type(screen.getByLabelText('Subject'), 'Our fall open house');
    await userEvent.type(screen.getByLabelText('Text'), 'Please come.');
    await press('Send it from my email program…');
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('link', { name: 'Open in my email program' })).toHaveAttribute('href', expect.stringMatching(/^mailto:\?bcc=/));
    await userEvent.click(within(dialog).getByRole('button', { name: 'I have sent it' }));
    await waitFor(async () => expect(await store.collection('messages').list()).toHaveLength(1));
    expect((await store.collection('messages').list())[0]).toMatchObject({ status: 'handed-off', purpose: 'custom', recipientCount: 2, sentAt: null });
  });

  it('cancelling a class leads to a letter that is ready for the people in it', async () => {
    const closed = vi.fn();
    await open(<div />, true);
    cleanup();
    await renderWithSchool(
      <Routes>
        <Route path="/" element={<StatusDialog offering={all.a} enrolled={2} onClose={closed} />} />
        <Route path="/admin/reminders" element={<Reminders />} />
      </Routes>, { store: mail.deps.store, withSettings: false, mail: () => mail });
    await userEvent.click(screen.getByRole('radio', { name: /Cancel it/ }));
    await press('Yes, cancel the offering');
    await userEvent.click(await screen.findByRole('link', { name: 'Write to them now' }));
    await waitFor(() => expect(screen.getByLabelText('Subject')).toHaveValue(`${all.a.title} is cancelled`));
    expect(await screen.findByText('2 addresses')).toBeInTheDocument();
    expect(closed).not.toHaveBeenCalled();
  });
});

describe('Settings: the switch', () => {
  const settings = (server: boolean | 'off', c?: Partial<CommunicationSettings>) => open(<SettingsPage />, server, { route: '/?tab=communications', c });

  it('explains what is missing', async () => {
    await settings(false);
    expect(await screen.findByText('You send the emails yourself')).toBeInTheDocument();
    cleanup();
    await settings('off');
    await screen.findByText(/Everything is installed/);
    mail.installed = { state: 'missing' };
    await press('Look again');
    expect(await screen.findByText('Not installed yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Switch sending on…' })).not.toBeInTheDocument();
    mail.installed = { state: 'no-account' };
    await press('Look again');
    expect(await screen.findByText('The mail account is missing')).toBeInTheDocument();
  });

  it('says exactly what starts before it is switched on, sends a test, and switches off again', async () => {
    const { store } = await settings('off', { weeklyEmailEnabled: true, remindDaysBefore: 1 });
    expect(await screen.findByText('Sending is off')).toBeInTheDocument();
    await press('Send the test');
    await waitFor(() => expect(mail.sent).toHaveLength(1));
    expect(mail.sent[0].to.email).toBe('staff@example.org');

    // A short list fits into one day, so nothing is said about it.
    expect(screen.queryByText(/The weekly email takes/)).not.toBeInTheDocument();
    await press('Switch sending on…');
    const dialog = screen.getByRole('dialog', { name: 'Switch sending on?' });
    expect(dialog).toHaveTextContent('A confirmation to everybody who registers from now on');
    expect(dialog).toHaveTextContent('The weekly email to 2 addresses');
    expect(dialog).toHaveTextContent('the day before each meeting');
    expect(mail.queue.current.on).toBe(false);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Yes, switch it on' }));
    expect(await screen.findByText('Sending is on')).toBeInTheDocument();
    expect(mail.queue.current.on).toBe(true);
    await waitFor(async () => expect((await store.collection('audit').list()).map(a => a.summary)).toContain('Switched the sending of emails on.'));

    await press('Switch sending off');
    await press('Yes, switch it off');
    expect(await screen.findByText('Sending is off')).toBeInTheDocument();
  });

  it('wants unsaved changes saved first, and keeps them in the settings', async () => {
    const { store } = await settings('off');
    await screen.findByText(/Everything is installed/);
    await userEvent.type(screen.getByLabelText(/Email address of the printer/), 'print@example.org');
    expect(screen.getByRole('button', { name: 'Switch sending on…' })).toBeDisabled();
    await userEvent.click(screen.getByLabelText(/Email everybody who registers/));
    await press(/^Save/);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Switch sending on…' })).toBeEnabled());
    expect((await store.collection('settings').get('settings'))!.communications).toMatchObject({ printerEmail: 'print@example.org', confirmations: false });
  });
});

describe('Calling off and the printer', () => {
  it('emails everybody who has a place on that day', async () => {
    vi.setSystemTime(new Date('2026-09-08T12:00:00.000Z'));
    await open(<CallOff />, true, { roles: ['president', 'registrar'] });
    await userEvent.click(await screen.findByLabelText('All of them'));
    await press(/^Call off these/);
    await press('Yes, call off');
    await userEvent.click(await screen.findByRole('button', { name: 'Email these people' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Cy Sample \(no email address\)/i)).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/A sentence of your own/), 'Stay warm.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send 2 emails now' }));
    await waitFor(() => expect(mail.requests).toHaveLength(1));
    expect(mail.requests[0]).toMatchObject({ kind: 'called-off', date: '2026-09-08', note: 'Stay warm.' });
  });

  it('sends the posters as a file to the printer, and says when the address is missing', async () => {
    vi.setSystemTime(new Date('2026-09-06T14:00:00.000Z'));
    await open(<Posters />, true, { roles: ['publicity'] });
    await userEvent.click(await screen.findByRole('button', { name: 'Send to the printer…' }));
    expect(screen.getByText("The printer's email address is missing")).toBeInTheDocument();
    cleanup();
    const { store } = await open(<Posters />, true, { roles: ['publicity'], c: { printerEmail: 'print@example.org', printerName: 'Example Print Shop' } });
    await store.collection('attachments').insert({ name: 'posters-old.pdf', mimeType: 'application/pdf', size: 9, purpose: 'other', offeringId: null, presenterId: null, blobKey: 'old' });
    await userEvent.click(await screen.findByRole('button', { name: 'Send to the printer…' }));
    await userEvent.click(await within(screen.getByRole('dialog')).findByRole('button', { name: 'Send it now' }));
    await waitFor(() => expect(mail.requests).toHaveLength(1), { timeout: 15_000 });
    await mail.run();
    const out = mail.sent.find(m => m.to.email === 'print@example.org')!;
    expect(out.to.name).toBe('Example Print Shop');
    expect(out.content.attachments).toHaveLength(1);
    expect(out.content.attachments![0]).toMatchObject({ type: 'application/pdf' });
    // The other file is not eight days old yet.
    expect(await store.collection('attachments').list({ where: { purpose: 'other' } })).toHaveLength(2);
  }, 30_000);

  it('without a server, offers the file and the email program, and claims nothing', async () => {
    vi.setSystemTime(new Date('2026-09-06T14:00:00.000Z'));
    await open(<Posters />, false, { roles: ['publicity'], c: { printerEmail: 'print@example.org' } });
    await userEvent.click(await screen.findByRole('button', { name: 'Send to the printer…' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('You send this one yourself')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: '2. Open in my email program' })).toHaveAttribute('href', expect.stringMatching(/^mailto:print@example\.org\?/));
    expect(within(dialog).queryByRole('button', { name: 'Send it now' })).not.toBeInTheDocument();
  });
});

describe('Leaving the mailing list', () => {
  const show = (leaveList: PublicRegistrationApi['leaveList']) => renderWithSchool(
    <Routes><Route path="/leave-list/:code" element={<LeaveList />} /></Routes>,
    { roles: null, route: '/leave-list/abc', publicApi: () => ({ schoolInfo: async () => ({ org: ORG }), leaveList }) as unknown as PublicRegistrationApi });

  it('asks first, then takes them off, and puts them back', async () => {
    const leave = vi.fn(async (_code: string, left: boolean) => ({ left, email: 'a••@example.org' }));
    await show(leave);
    expect(await screen.findByRole('heading', { name: 'Leave the mailing list?' })).toBeInTheDocument();
    expect(leave).not.toHaveBeenCalled();
    await press('Yes, take me off the list');
    expect(await screen.findByRole('heading', { name: 'You are off the mailing list' })).toBeInTheDocument();
    expect(leave).toHaveBeenLastCalledWith('abc', true);
    await press('That was a mistake: put me back on the list');
    expect(await screen.findByRole('heading', { name: 'You are on the mailing list again' })).toBeInTheDocument();
    expect(leave).toHaveBeenLastCalledWith('abc', false);
  });

  it('says so when the link is not known, and where the school has no server', async () => {
    await show(async () => null);
    await press('Yes, take me off the list');
    expect(await screen.findByText('This link does not work any more')).toBeInTheDocument();
    cleanup();
    await show(undefined);
    expect(await screen.findByText('This link does not work any more')).toBeInTheDocument();
  });
});

describe('The mailing list', () => {
  it('leaves out people who do not want the weekly email, who still get their confirmations', async () => {
    await open(<Reminders />, true);
    await mail.deps.store.collection('people').insert({ ...person({ firstName: 'Di', lastName: 'Sample', email: 'di@example.org' }), contactPrefs: { email: true, sms: false, mail: true, weekly: false } });
    await userEvent.click(await screen.findByRole('tab', { name: 'Write to a group' }));
    expect(await screen.findByText('2 addresses')).toBeInTheDocument();
  });
});
