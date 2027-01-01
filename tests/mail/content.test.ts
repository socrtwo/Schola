// What the emails say, and who needs which.
import { describe, expect, it } from 'vitest';
import { confirmationEmail } from '../../src/core/mail/confirmation';
import { byId, confirmationFacts, dateList, type MailRecords } from '../../src/core/mail/facts';
import { groupEmail, groupOf } from '../../src/core/mail/group';
import { NAME_MARK, personalize, UNSUBSCRIBE_MARK } from '../../src/core/mail/marks';
import { confirmationNeeds, emailProblem, sendableAddress } from '../../src/core/mail/needs';
import { calledOffEmail, cancelledEmail, placeEmail, reminderEmail } from '../../src/core/mail/notices';
import { siteAddress } from '../../src/core/mail/links';
import { smtpResult } from '../../src/core/mail/smtp';
import { weeklyRecipients } from '../../src/core/weekly';
import { person } from '../helpers/factories';
import { payment } from '../people-money/fixtures';
import { classes, registered, school, type School } from './helpers';

async function records(s: School): Promise<MailRecords> {
  return {
    settings: (await s.store.collection('settings').get('settings'))!, offerings: byId(await s.store.collection('offerings').list()),
    venues: byId(await s.store.collection('venues').list()), presenters: byId(await s.store.collection('presenters').list()),
  };
}
const both = async (s: School, reg: string) => ({ enrollments: await s.store.collection('enrollments').list({ where: { registrationId: reg } }), payments: await s.store.collection('payments').list() });

describe('the confirmation', () => {
  it('names every place with its dates, room, presenter and price, and says how to pay', async () => {
    const s = await school({ confirmationNote: 'Please park behind the hall.' });
    const { a, b } = await classes(s);
    const { person: p, reg } = await registered(s, { firstName: 'Ana', lastName: 'Sample' }, [{ of: b }, { of: a }]);
    const r = await records(s);
    const { enrollments, payments } = await both(s, reg.id);
    const mail = confirmationEmail(confirmationFacts(reg, p, enrollments, payments, r)!, r);
    expect(mail.subject).toBe('Your registration with Example School (ABC-234)');
    for (const t of [
      'Dear Ana Sample,', 'Your confirmation code: ABC-234', '101  Painting for Beginners ($85)', 'Tuesdays, 10:00 AM–12:00 PM, 6 meetings from Sep 8, 2026',
      'Dates: Sep 8, 15, 22, 29 and Oct 6, 13, 2026', 'Example Hall, Room 2 (1 Sample Road, Lakeside)', 'With Dr. Robin Example', '210  An Evening of Songs ($40)',
      'Total: $125.00', 'Still to pay: $125.00', 'Please pay $125.00 by check payable to “Example School”.', 'Write your confirmation code ABC-234 on the check.',
      'Please park behind the hall.', 'reply to this email or call (555) 555-0100', 'my-classes.ics',
    ]) expect(mail.text).toContain(t);
    expect(mail.html).toContain('<h2');
    expect(mail.attachments).toHaveLength(1);
    const file = mail.attachments![0];
    expect('text' in file && file.text.match(/BEGIN:VEVENT/g)).toHaveLength(7);
  });

  it('says what came in with a paper form, and that nothing is owed', async () => {
    const s = await school({ confirmationCalendar: false });
    const { a } = await classes(s);
    const { person: p, reg } = await registered(s, {}, [{ of: a }], { source: 'paper', totalCents: 9500 });
    await s.store.collection('payments').insert(payment({ registrationId: reg.id, amountCents: 9500 }));
    const r = await records(s);
    const { enrollments, payments } = await both(s, reg.id);
    const mail = confirmationEmail(confirmationFacts(reg, p, enrollments, payments, r)!, r);
    for (const t of ['received your registration form', 'Late registration fee: $10.00', 'Total: $95.00', 'Received, thank you: $95.00', 'Paid in full']) expect(mail.text).toContain(t);
    expect(mail.text).not.toContain('by check payable');
    expect(mail.attachments).toBeUndefined();
  });

  it('keeps the waitlist apart and charges nothing for it', async () => {
    const s = await school();
    const { a, b } = await classes(s);
    const { person: p, reg } = await registered(s, {}, [{ of: a, status: 'waitlisted', position: 3 }]);
    const r = await records(s);
    const mail = confirmationEmail(confirmationFacts(reg, p, await s.store.collection('enrollments').list(), [], r)!, r);
    expect(mail.text).toContain('101  Painting for Beginners (number 3 on the waitlist)');
    expect(mail.text).toContain('you are on the waitlist');
    expect(mail.text).not.toContain('WHAT IT COSTS');
    const second = await registered(s, {}, [{ of: b, status: 'cancelled' }]);
    expect(confirmationFacts(second.reg, second.person, second.enrollments, [], r)).toBeNull();
    expect(confirmationFacts({ ...reg, status: 'cancelled' }, p, await s.store.collection('enrollments').list(), [], r)).toBeNull();
  });

  it('cannot be broken by what somebody typed', async () => {
    const s = await school({ confirmationNote: '<script>alert(1)</script> see https://example.org/a?b=1&c=2.' });
    const { a } = await classes(s, { a: { title: 'Art & "Craft"\r\nBcc: everybody@example.org' } });
    const { person: p, reg, enrollments } = await registered(s, { firstName: '<b>Ana</b>' }, [{ of: a }]);
    const r = await records(s);
    const mail = confirmationEmail(confirmationFacts(reg, p, enrollments, null, r)!, r);
    expect(mail.html).not.toMatch(/<script|<b>Ana/);
    expect(mail.html).toContain('<a href="https://example.org/a?b=1&amp;c=2" style="color:#1d4ed8">https://example.org/a?b=1&amp;c=2</a>.');
    const off = cancelledEmail('Ana', enrollments, undefined, r)!;
    expect(off.subject).toBe('Your place is cancelled: Art & "Craft" Bcc: everybody@example.org');
  });
});

describe('the notices', () => {
  it('say what was called off, why, and when it goes on', async () => {
    const s = await school();
    const { a, b } = await classes(s);
    const r = await records(s);
    const mail = calledOffEmail(NAME_MARK, '2026-09-08', [{ offering: a, reason: 'Snow' }, { offering: b }], 'Stay warm.', r);
    expect(mail.subject).toBe('2 classes are called off on Tuesday, September 8');
    for (const t of ['Please do not come', 'Called off on Tuesday, September 8, 10:00 AM–12:00 PM.', 'Reason: Snow', 'The next one is on Tuesday, September 15.', 'Stay warm.']) expect(mail.text).toContain(t);
    expect(mail.text.match(/next one/g)).toHaveLength(1);
    const mine = personalize(mail, 'Ana & Ben', null);
    expect(mine.text).toContain('Dear Ana & Ben,');
    expect(mine.html).toContain('Dear Ana &amp; Ben,');
  });

  it('tell somebody from the waitlist about the place, its price and how to pay', async () => {
    const s = await school();
    const { a } = await classes(s);
    const { enrollments } = await registered(s, {}, [{ of: a }]);
    const mail = placeEmail('Ana Sample', 'ABC-234', enrollments, undefined, await records(s))!;
    expect(mail.subject).toBe('Good news: you have a place in Painting for Beginners');
    expect(mail.text).toContain('Please pay $85.00 by check');
    expect(mail.attachments).toHaveLength(1);
  });

  it('remind with the time, the place and the subject of that day', async () => {
    const s = await school();
    const { a } = await classes(s, { a: { topics: [{ date: '2026-09-15', title: 'Skies' }] } });
    const mail = reminderEmail('Ana', '2026-09-15', [a], await records(s));
    for (const t of ['Tuesday, September 15', '10:00 AM–12:00 PM', 'Example Hall, Room 2', 'Subject: Skies', 'Meeting 2 of 6']) expect(mail.text).toContain(t);
  });
});

describe('writing to a group', () => {
  it('finds the people of a class once per address, and says who has none', async () => {
    const s = await school();
    const { a, b, fall } = await classes(s);
    await registered(s, { firstName: 'Ana', email: 'home@example.org' }, [{ of: a }]);
    await registered(s, { firstName: 'Ben', email: 'HOME@example.org' }, [{ of: a }]);
    await registered(s, { firstName: 'Cleo', email: undefined }, [{ of: a }]);
    await registered(s, { firstName: 'Dora', email: 'dora@example.org' }, [{ of: a, status: 'waitlisted' }]);
    await registered(s, { firstName: 'Eve', email: 'eve@example.org' }, [{ of: b }]);
    await registered(s, { firstName: 'Finn', email: 'finn@example.org' }, [{ of: a, status: 'cancelled' }]);
    const all = {
      people: await s.store.collection('people').list(), enrollments: await s.store.collection('enrollments').list(),
      offerings: await s.store.collection('offerings').list(), presenters: await s.store.collection('presenters').list(),
    };
    const g = groupOf({ who: 'offerings', offeringIds: [a.id], waitlist: false }, all);
    expect(g.to.map(x => x.name)).toEqual(['Ana Sample and Ben Sample']);
    expect(g.cannot).toMatchObject([{ name: 'Cleo Sample', why: 'no-address' }]);
    expect(groupOf({ who: 'offerings', offeringIds: [a.id], waitlist: true }, all).to).toHaveLength(2);
    expect(groupOf({ who: 'term', termId: fall.id }, all).to).toHaveLength(2);
    expect(groupOf({ who: 'presenters', termId: fall.id }, all).to).toEqual([{ personId: null, name: 'Dr. Robin Example', email: 'robin@example.org' }]);
  });

  it('gives the mailing list a way out, and only the mailing list', async () => {
    const r = await records(await school());
    const news = groupEmail('News', 'One.\n\nTwo.', { who: 'news' }, r, true);
    expect(news.text).toContain(`To stop it, open ${UNSUBSCRIBE_MARK}`);
    const mine = personalize(news, 'Ana', 'https://school.example.org/#/leave-list/abc');
    expect(mine.html).toContain('<a href="https://school.example.org/#/leave-list/abc"');
    expect(mine.html + mine.text).not.toContain('unsubscribe.invalid');
    expect(groupEmail('News', 'One.', { who: 'term', termId: 'x' }, r, true).text).not.toContain('To stop it');
    expect(groupEmail('News', 'One.', { who: 'news' }, r, false).text).toContain('reply and we will take you off');
  });
});

describe('who needs what', () => {
  const log = { emailedAt: null, textedAt: null, mailedAt: null, printedAt: null };
  const reg = { id: 'r', status: 'submitted' as const, source: 'paper' as const, confirmation: log };
  const p = { ...person({ street: '1 Sample Road', city: 'Lakeside' }), id: 'p', createdAt: '', updatedAt: '', version: 1 };
  const held = [{ status: 'enrolled' as const }];

  it('an email for everybody, and a letter for who registered on paper, by phone or in person', () => {
    for (const source of ['paper', 'phone', 'door', 'staff'] as const) expect(confirmationNeeds({ ...reg, source }, p, held)).toMatchObject({ email: 'needed', letter: 'needed' });
    expect(confirmationNeeds({ ...reg, source: 'online' }, p, held)).toMatchObject({ email: 'needed', letter: 'no' });
    expect(confirmationNeeds({ ...reg, source: 'import' }, p, held)).toMatchObject({ email: 'no', letter: 'no' });
    expect(confirmationNeeds({ ...reg, status: 'cancelled' }, p, held)).toMatchObject({ email: 'no', letter: 'no' });
    expect(confirmationNeeds(reg, p, [{ status: 'cancelled' }])).toMatchObject({ email: 'no', letter: 'no' });
  });
  it('a letter also for who registered online and cannot be emailed', () => {
    expect(confirmationNeeds({ ...reg, source: 'online' }, { ...p, email: undefined }, held)).toMatchObject({ email: 'impossible', emailProblem: 'no-address', letter: 'needed' });
    expect(confirmationNeeds({ ...reg, source: 'online' }, { ...p, contactPrefs: { ...p.contactPrefs, email: false } }, held)).toMatchObject({ email: 'impossible', letter: 'needed' });
    expect(confirmationNeeds(reg, { ...p, email: undefined, street: undefined }, held)).toMatchObject({ email: 'impossible', letter: 'impossible' });
  });
  it('nothing twice: what was mailed or handed over is done', () => {
    expect(confirmationNeeds({ ...reg, confirmation: { ...log, emailedAt: 'x', mailedAt: 'x' } }, p, held)).toMatchObject({ email: 'done', letter: 'done' });
    expect(confirmationNeeds({ ...reg, confirmation: { ...log, printedAt: 'x' } }, p, held).letter).toBe('done');
  });
  it('who left the mailing list still gets confirmations, but no weekly email', () => {
    const left = { ...p, contactPrefs: { ...p.contactPrefs, weekly: false } };
    expect(emailProblem(left)).toBeNull();
    expect(weeklyRecipients([left, { ...p, id: 'q', email: 'q@example.org' }]).recipients.map(r => r.email)).toEqual(['q@example.org']);
  });
  it('accepts addresses a mail server understands, and nothing that could add another', () => {
    for (const ok of ['a@example.org', 'first.last+tag@mail.example.org', "o'neil@example.org"]) expect(sendableAddress(` ${ok} `)).toBe(ok);
    for (const bad of ['', 'a', 'a@b', 'a@example.org, b@example.org', 'a@example.org\nBcc: b@example.org', '<a@example.org>', 'a b@example.org', 'a@exa mple.org', 'a@example.o']) expect(sendableAddress(bad)).toBeNull();
  });
});

describe('small things', () => {
  it('writes a list of dates', () => {
    expect(dateList([])).toBe('');
    expect(dateList(['2026-12-30', '2027-01-06', '2027-01-13', '2027-02-03'])).toBe('Dec 30, 2026; Jan 6, 13 and Feb 3, 2027');
  });
  it('makes links only for a public website', () => {
    expect(siteAddress('https://school.example.org/schola/?x=1#/admin')).toBe('https://school.example.org/schola/');
    for (const no of ['http://school.example.org/', 'https://localhost:5173/', 'file:///x', 'capacitor://localhost/', '', null]) expect(siteAddress(no)).toBeNull();
  });
  it('reads the answers of a mail account', () => {
    expect(smtpResult({ code: 'EAUTH', responseCode: 535, response: '535 5.7.8 Username and Password not accepted' }).result).toBe('stop');
    expect(smtpResult({ code: 'EENVELOPE', responseCode: 550, response: '550 5.4.5 Daily user sending limit exceeded.' }).result).toBe('stop');
    expect(smtpResult({ code: 'EENVELOPE', responseCode: 550, response: '550 5.1.1 The email account does not exist.' }).result).toBe('refused');
    expect(smtpResult({ code: 'EENVELOPE', responseCode: 450, response: '450 4.2.1 Mailbox busy' }).result).toBe('later');
    expect(smtpResult({ code: 'ESOCKET', message: 'connect ECONNREFUSED' }).result).toBe('stop');
    expect(smtpResult({ code: 'ETIMEDOUT', message: 'Timeout' }, true).result).toBe('uncertain');
  });
});
