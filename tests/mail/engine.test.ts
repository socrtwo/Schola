// The sending engine: what it plans by itself, what staff ask for, and what it does when the mail account refuses.
import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../../src/core/defaults';
import { handleRequest } from '../../src/core/mail/engine';
import { daysForNews, reserve } from '../../src/core/mail/types';
import { TOO_LATE } from '../../src/core/mail/queue';
import { UNCERTAIN } from '../../src/core/mail/smtp';
import { emailsByThemselves, nextWeekly, reminderDue, schoolNow, weeklyDue } from '../../src/core/mail/due';
import { person } from '../helpers/factories';
import { classes, ID, registered, school, ZONE } from './helpers';

const messages = async (s: Awaited<ReturnType<typeof school>>) => s.store.collection('messages').list();
const ask = (s: Awaited<ReturnType<typeof school>>, req: Parameters<typeof handleRequest>[1]) => handleRequest(s.deps, req, 'staff');

describe('confirmations by themselves', () => {
  it('go to everybody, also who registered on paper, once, and the registration says so', async () => {
    const s = await school();
    const { a, b } = await classes(s);
    const online = await registered(s, { email: 'ana@example.org' }, [{ of: a }]);
    await registered(s, { email: 'ben@example.org' }, [{ of: b }], { source: 'paper' });
    expect(await s.run()).toEqual({ sent: 2, failed: 0, problem: null });
    expect(s.sent.map(m => m.to.email).sort()).toEqual(['ana@example.org', 'ben@example.org']);
    expect((await s.store.collection('registrations').get(online.reg.id))!.confirmation.emailedAt).toBe('2026-09-01T14:00:00.000Z');
    expect(await messages(s)).toMatchObject([{ status: 'sent', purpose: 'confirmation', recipientCount: 1 }, { status: 'sent' }]);
    expect(await s.run()).toMatchObject({ sent: 0 });
    expect(s.sent[0].unsubscribe).toBeNull();
  });

  it('leave out what is old, imported, cancelled, just being entered, already emailed or without an address', async () => {
    const s = await school();
    const { a } = await classes(s);
    s.queue.current.since = '2026-08-25T00:00:00.000Z';
    const one = [{ of: a }];
    await registered(s, { email: 'old@example.org' }, one, { submittedAt: '2026-08-24T12:00:00.000Z' });
    await registered(s, { email: 'import@example.org' }, one, { source: 'import' });
    await registered(s, { email: 'cancelled@example.org' }, one, { status: 'cancelled' });
    await registered(s, { email: 'now@example.org' }, one, { submittedAt: '2026-09-01T13:59:00.000Z' });
    await registered(s, { email: 'done@example.org' }, one, { confirmation: { emailedAt: 'x', textedAt: null, mailedAt: null, printedAt: null } });
    await registered(s, { email: undefined }, one);
    await registered(s, { email: 'no@example.org', contactPrefs: { email: false, sms: false, mail: true } }, one);
    expect(await s.run()).toMatchObject({ sent: 0, problem: null });
    s.at('2026-09-01T14:02:00.000Z');
    await s.run();
    expect(s.sent.map(m => m.to.email)).toEqual(['now@example.org']);
  });

  it('do not go out when switched off, or when only confirmations are switched off', async () => {
    const s = await school({ confirmations: false });
    const { a } = await classes(s);
    await registered(s, {}, [{ of: a }]);
    expect(await s.run()).toMatchObject({ sent: 0 });
    await s.set({ confirmations: true });
    s.queue.current.on = false;
    expect(await s.run()).toMatchObject({ sent: 0 });
    expect(s.queue.reports).toHaveLength(1);
    await expect(ask(s, { kind: 'group', audience: { who: 'news' }, subject: 'a', text: 'b' })).rejects.toThrow('switched off');
  });

  it('asked for by staff: the same email as the automatic one, and a second one only on a second request', async () => {
    const s = await school();
    const { a } = await classes(s);
    const { reg } = await registered(s, {}, [{ of: a }]);
    await ask(s, { kind: 'confirmation', registrationIds: [reg.id] });
    await s.run();
    expect(s.sent).toHaveLength(1);
    const again = () => ask(s, { kind: 'confirmation', registrationIds: [reg.id] });
    await again(); await again();
    await s.run();
    expect(s.sent).toHaveLength(2);
    expect(await ask(s, { kind: 'confirmation', registrationIds: [(await registered(s, { email: undefined }, [{ of: a }])).reg.id] }))
      .toMatchObject({ queued: 0, cannot: [{ why: 'no-address' }] });
  });
});

describe('trouble', () => {
  async function four() {
    const s = await school({ confirmations: false });
    const { a } = await classes(s);
    for (const n of ['ana', 'ben', 'cleo', 'dora']) await registered(s, { firstName: n, email: `${n}@example.org` }, [{ of: a }]);
    await ask(s, { kind: 'group', audience: { who: 'offerings', offeringIds: [a.id], waitlist: false }, subject: 'Room change', text: 'We meet in Room 3.' });
    return s;
  }

  it('an address that refuses does not hold up the others, and the history says so', async () => {
    const s = await four();
    s.answers.set('ben@example.org', { result: 'refused', error: '550 no such user' });
    expect(await s.run()).toMatchObject({ sent: 3, failed: 1, problem: null });
    expect(await messages(s)).toMatchObject([{ status: 'sent', error: '1 of 4 could not be delivered.' }]);
    expect(s.sent[0].content.text).toContain('Dear ana Sample,');
  });

  it('an address that is busy is tried again three times, then given up', async () => {
    const s = await four();
    s.answers.set('ben@example.org', { result: 'later', error: '450 busy' });
    expect(await s.run()).toMatchObject({ sent: 3, failed: 0 });
    expect(await messages(s)).toMatchObject([{ status: 'scheduled' }]);
    for (const [at, attempts] of [['14:04', 1], ['14:05', 2], ['14:35', 3], ['17:35', 3]] as const) {
      s.at(`2026-09-01T${at}:00.000Z`);
      await s.run();
      expect(s.queue.rows.find(r => r.email === 'ben@example.org')!.attempts).toBe(attempts);
    }
    expect(s.queue.rows.find(r => r.email === 'ben@example.org')).toMatchObject({ status: 'failed', error: '450 busy' });
  });

  it('a wrong password stops the run, loses nothing, and is reported', async () => {
    const s = await four();
    s.answers.set('*', { result: 'stop', error: 'The password is wrong.' });
    expect(await s.run()).toEqual({ sent: 0, failed: 0, problem: 'The password is wrong.' });
    expect(s.queue.reports.at(-1)!.problem).toBe('The password is wrong.');
    expect(s.queue.rows.every(r => r.status === 'waiting' && r.attempts === 0)).toBe(true);
    s.answers.clear();
    s.at('2026-09-01T14:16:00.000Z');
    expect(await s.run()).toEqual({ sent: 4, failed: 0, problem: null });
  });

  it('an email that may have gone out is never sent a second time', async () => {
    const s = await four();
    s.answers.set('ben@example.org', { result: 'uncertain', error: UNCERTAIN });
    await s.run();
    s.at('2026-09-02T14:00:00.000Z');
    await s.run();
    expect(s.sent).toHaveLength(3);
    // The same when the server itself stopped in the middle of it.
    const t = await four();
    await t.queue.claim(1, { newsToo: true, now: '2026-09-01T14:00:00.000Z' });
    t.at('2026-09-01T14:11:00.000Z');
    expect(await t.run()).toMatchObject({ sent: 3 });
    expect(t.queue.rows.filter(r => r.status === 'failed')).toMatchObject([{ error: UNCERTAIN }]);
  });

  it('what could not go out in time is dropped and says so', async () => {
    const s = await four();
    s.at('2026-09-10T14:00:00.000Z');
    expect(await s.run()).toMatchObject({ sent: 0 });
    expect(s.queue.rows.every(r => r.error === TOO_LATE)).toBe(true);
    expect(await messages(s)).toMatchObject([{ status: 'failed' }]);
  });

  it('keeps to the daily limit, with room for confirmations before news', async () => {
    const s = await school({ dailyLimit: 20 });
    const { a } = await classes(s);
    for (let i = 0; i < 30; i += 1) await s.store.collection('people').insert(person({ id: ID(5000 + i), email: `p${i}@example.org` }));
    await ask(s, { kind: 'group', audience: { who: 'news' }, subject: 'News', text: 'Hello.' });
    expect(reserve(20)).toBe(2);
    expect((await s.run()).sent).toBe(18);
    await registered(s, { email: 'ana@example.org' }, [{ of: a }]);
    expect((await s.run()).sent).toBe(1);
    expect(s.sent.at(-1)!.to.email).toBe('ana@example.org');
    s.at('2026-09-02T14:00:01.000Z');
    expect((await s.run()).sent).toBe(12);
  });

  it('a registration that cannot be read does not stop the others', async () => {
    const s = await four();
    const list = s.store.collection('registrations').list;
    await s.set({ confirmations: true });
    const broken = new Proxy(s.store, { get: (t, k) => (k === 'collection' ? (n: string) => (n === 'registrations' ? { ...t.collection('registrations'), list: () => Promise.reject(new Error('offline')) } : t.collection(n as 'people')) : Reflect.get(t, k)) });
    void list;
    s.deps.store = broken;
    expect(await s.run()).toEqual({ sent: 4, failed: 0, problem: 'The confirmations could not be prepared: offline' });
  });
});

describe('the weekly email by itself', () => {
  const sunday = '2026-09-06T21:03:00.000Z'; // 17:03 in New York

  it('goes out on Sunday at five in the afternoon, once, with this week’s note and a way out for everybody', async () => {
    const s = await school({ weeklyEmailEnabled: true, weeklyNote: { week: '2026-09-06', text: 'Welcome back!' } });
    await classes(s);
    await s.store.collection('people').insert(person({ id: ID(1), email: 'ana@example.org' }));
    await s.store.collection('people').insert(person({ id: ID(2), email: 'ben@example.org', contactPrefs: { email: true, weekly: false, sms: false, mail: false } }));
    s.at('2026-09-06T20:59:00.000Z');
    expect(await s.run()).toMatchObject({ sent: 0 });
    s.at(sunday);
    expect(await s.run()).toEqual({ sent: 1, failed: 0, problem: null });
    const [mail] = s.sent;
    expect(mail.content.text).toContain('Welcome back!');
    expect(mail.content.text).toContain('Painting for Beginners');
    expect(mail.content.text).toContain(`To stop it, open https://school.example.org/#/leave-list/token-${ID(1)}`);
    expect(mail.unsubscribe).toEqual({ web: `https://school.example.org/#/leave-list/token-${ID(1)}`, oneClick: `https://server.example.org/mail?leave=token-${ID(1)}` });
    s.at('2026-09-07T12:00:00.000Z');
    expect(await s.run()).toMatchObject({ sent: 0 });
  });

  it('not when nothing is on, when staff sent it already, or when sending was switched on after the time', async () => {
    const empty = await school({ weeklyEmailEnabled: true });
    await empty.store.collection('people').insert(person({ id: ID(1) }));
    empty.at(sunday);
    expect(await empty.run()).toMatchObject({ sent: 0 });

    const s = await school({ weeklyEmailEnabled: true });
    await classes(s);
    await s.store.collection('people').insert(person({ id: ID(1) }));
    s.queue.current.since = '2026-09-06T21:01:00.000Z';
    s.at(sunday);
    expect(await s.run()).toMatchObject({ sent: 0 });
    s.queue.current.since = '2026-08-01T00:00:00.000Z';
    await ask(s, { kind: 'weekly', weekStart: '2026-09-06' });
    await s.run();
    s.at('2026-09-06T21:10:00.000Z');
    await s.run();
    expect(s.sent).toHaveLength(1);
  });

  it('reaches a list that is longer than the daily limit, over several days', async () => {
    expect([daysForNews(360, 400), daysForNews(361, 400), daysForNews(750, 400), daysForNews(750, 1500)]).toEqual([1, 2, 3, 1]);
    const s = await school({ weeklyEmailEnabled: true, dailyLimit: 10 });
    await classes(s);
    for (let i = 0; i < 20; i += 1) await s.store.collection('people').insert(person({ id: ID(5000 + i), email: `p${i}@example.org` }));
    const sent: number[] = [];
    for (const at of ['2026-09-06T21:03:00Z', '2026-09-07T21:04:00Z', '2026-09-08T21:05:00Z']) {
      s.at(new Date(at).toISOString());
      sent.push((await s.run()).sent);
    }
    expect(sent).toEqual([9, 9, 2]);
    expect(new Set(s.sent.map(m => m.to.email)).size).toBe(20);
  });

  it('keeps to the school’s clock, also where summer time ends', () => {
    const c = { communications: { weeklyEmailDay: 0, weeklyEmailTime: '17:00', weeklyEmailEnabled: true }, timezone: ZONE, weekStartsOn: 0 as const };
    expect(schoolNow(new Date('2026-09-07T03:30:00Z'), ZONE)).toEqual({ date: '2026-09-06', minutes: 23 * 60 + 30 });
    expect(nextWeekly(c, new Date('2026-10-26T00:00:00Z')).at.toISOString()).toBe('2026-11-01T22:00:00.000Z');
    expect(nextWeekly(c, new Date('2026-10-20T00:00:00Z')).at.toISOString()).toBe('2026-10-25T21:00:00.000Z');
    expect(weeklyDue(c, new Date('2026-11-01T21:59:00Z'), null)).toBeNull();
    expect(weeklyDue(c, new Date('2026-11-01T22:00:00Z'), null)?.date).toBe('2026-11-01');
    expect(weeklyDue(c, new Date('2026-11-02T23:00:00Z'), null)).toBeNull();
    expect(schoolNow(new Date('2026-09-07T03:30:00Z'), 'Not/AZone').minutes).toBeGreaterThanOrEqual(0);
  });
});

describe('reminders', () => {
  it('go out the day before in the daytime, one email per person, without what is called off', async () => {
    const s = await school({ confirmations: false, remindDaysBefore: 1 });
    const { a, b } = await classes(s);
    await registered(s, { firstName: 'Ana', email: 'ana@example.org' }, [{ of: a }, { of: b }]);
    await registered(s, { firstName: 'Ben', email: 'ben@example.org' }, [{ of: a }]);
    await registered(s, { firstName: 'Cleo', email: 'cleo@example.org' }, [{ of: a, status: 'waitlisted' }]);
    s.at('2026-09-07T12:59:00.000Z');
    expect(await s.run()).toMatchObject({ sent: 0 });
    s.at('2026-09-07T13:01:00.000Z');
    expect(await s.run()).toMatchObject({ sent: 2 });
    expect(s.sent.find(m => m.to.name === 'Ana Sample')!.content.subject).toBe('Reminder: 2 classes on Tuesday, September 8');
    expect(s.sent.find(m => m.to.name === 'Ben Sample')!.content.subject).toBe('Reminder: Painting for Beginners on Tuesday, September 8');
    s.at('2026-09-07T15:00:00.000Z');
    expect(await s.run()).toMatchObject({ sent: 0 });
    await s.store.collection('sessions').insert({ offeringId: a.id, date: '2026-09-15', held: false, recordedByUserId: null, walkInCount: 0 });
    s.at('2026-09-14T13:01:00.000Z');
    expect(await s.run()).toMatchObject({ sent: 0 });
  });
  it('only when the school wants them', () => {
    const c = { communications: { weeklyEmailDay: 0, weeklyEmailTime: '17:00', weeklyEmailEnabled: true }, timezone: ZONE, weekStartsOn: 0 as const };
    expect(reminderDue(c, new Date('2026-09-07T15:00:00Z'))).toBeNull();
    expect(reminderDue({ ...c, communications: { ...c.communications, remindDaysBefore: 2 } }, new Date('2026-09-07T15:00:00Z'))).toBe('2026-09-09');
    expect(reminderDue({ ...c, communications: { ...c.communications, remindDaysBefore: 2 } }, new Date('2026-09-08T00:30:00Z'))).toBeNull();
  });
});

describe('what staff ask for', () => {
  it('called off: only who is in a class that really is called off, with the reason', async () => {
    const s = await school({ confirmations: false });
    const { a, b } = await classes(s);
    await registered(s, { firstName: 'Ana', email: 'ana@example.org' }, [{ of: a }, { of: b }]);
    await registered(s, { firstName: 'Ben', email: 'ben@example.org' }, [{ of: b }]);
    await registered(s, { firstName: 'Cleo', email: undefined }, [{ of: a }]);
    const req = { kind: 'called-off' as const, date: '2026-09-08', offeringIds: [a.id, b.id] };
    await expect(ask(s, req)).rejects.toThrow('called off');
    await s.store.collection('sessions').insert({ offeringId: a.id, date: '2026-09-08', held: false, calledOffReason: 'Snow', recordedByUserId: null, walkInCount: 0 });
    expect(await ask(s, req)).toMatchObject({ queued: 1, cannot: [{ name: 'Cleo Sample', why: 'no-address' }] });
    await s.run();
    expect(s.sent.map(m => m.to.email)).toEqual(['ana@example.org']);
    expect(s.sent[0].content.text).toContain('Reason: Snow');
    expect(s.sent[0].content.text).not.toContain('An Evening of Songs');
  });

  it('a cancelled place and a place from the waitlist', async () => {
    const s = await school({ confirmations: false });
    const { a, b } = await classes(s);
    const { enrollments } = await registered(s, {}, [{ of: a, status: 'cancelled' }, { of: b }]);
    const ids = enrollments.map(e => e.id);
    await ask(s, { kind: 'cancelled', enrollmentIds: ids, note: 'We will send back what you paid.' });
    await ask(s, { kind: 'place', enrollmentIds: ids });
    await s.run();
    expect(s.sent.map(m => m.content.subject)).toEqual(['Good news: you have a place in An Evening of Songs', 'Your place is cancelled: Painting for Beginners'].sort().reverse());
    expect(s.sent.find(m => m.content.subject.startsWith('Your place'))!.content.text).toContain('We will send back what you paid.');
  });

  it('what goes by itself: registrations since the switch, of the last two weeks, and not imported ones', () => {
    const now = new Date('2026-09-20T12:00:00.000Z');
    const settings = { communications: defaultSettings().communications };
    const is = (createdAt: string, since: string | null, source: 'online' | 'paper' | 'import' = 'paper') => emailsByThemselves(settings, { createdAt, source }, since, now);
    expect(is('2026-09-19T12:00:00.000Z', '2026-09-01T00:00:00.000Z')).toBe(true);
    expect(is('2026-09-19T12:00:00.000Z', '2026-09-20T00:00:00.000Z')).toBe(false);
    expect(is('2026-09-05T12:00:00.000Z', '2026-09-01T00:00:00.000Z')).toBe(false);
    expect(is('2026-09-19T12:00:00.000Z', '2026-09-01T00:00:00.000Z', 'import')).toBe(false);
    expect(is('2026-09-19T12:00:00.000Z', null)).toBe(false);
    expect(emailsByThemselves({ communications: { ...settings.communications, confirmations: false } }, { createdAt: '2026-09-19T12:00:00.000Z', source: 'online' }, '2026-09-01T00:00:00.000Z', now)).toBe(false);
  });

  it('the printer, with the files, and only to the address in the settings', async () => {
    const s = await school();
    const file = await s.store.collection('attachments').insert({ name: 'posters.pdf', mimeType: 'application/pdf', size: 10, blobKey: 'k1', ownerKind: 'other', ownerId: null } as never);
    const req = { kind: 'printer' as const, attachmentIds: [file.id], subject: 'Posters', text: 'Please print 20 copies.' };
    await expect(ask(s, req)).rejects.toThrow('address of the printer');
    await s.set({ printerEmail: 'print@example.org', printerName: 'Example Print Shop' });
    await expect(ask(s, { ...req, attachmentIds: [file.id, 'gone'] })).rejects.toThrow('no longer there');
    const large = await s.store.collection('attachments').insert({ name: 'catalog.pdf', mimeType: 'application/pdf', size: 30 * 1_048_576, blobKey: 'k2', purpose: 'other', offeringId: null, presenterId: null });
    await expect(ask(s, { ...req, attachmentIds: [large.id] })).rejects.toThrow('The file has 30 MB');
    await ask(s, req);
    await s.run();
    expect(s.sent[0]).toMatchObject({ to: { name: 'Example Print Shop', email: 'print@example.org' }, content: { attachments: [{ name: 'posters.pdf', type: 'application/pdf', blobKey: 'k1' }] } });
  });

  it('a test goes out at once, also while sending is off, and says what the mail account answered', async () => {
    const s = await school();
    s.queue.current.on = false;
    expect(await ask(s, { kind: 'test', to: 'me@example.org' })).toEqual({ queued: 1, cannot: [] });
    expect(s.sent[0].content.text).toContain('September 1, 2026');
    s.answers.set('*', { result: 'stop', error: 'The password is wrong.' });
    await expect(ask(s, { kind: 'test', to: 'me@example.org' })).rejects.toThrow('The password is wrong.');
    await expect(ask(s, { kind: 'test', to: 'nobody' })).rejects.toThrow('does not look right');
  });
});
