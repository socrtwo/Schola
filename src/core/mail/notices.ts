/** Short messages about a change: a place cancelled or given, a class called off, a class tomorrow. */
import type { Enrollment, ISODate, Offering } from '../model';
import { howToPay } from '../org';
import { formatTime, sessionDates } from '../schedule';
import { dayHeading } from '../weekly';
import { heading, small, text, writeMail, type BodyItem, type BodyPart } from './body';
import { calendarAttachment, placeItem } from './confirmation';
import { inOrder, placeLine, placeOf, titleOf, type MailRecords, type PlaceLine } from './facts';
import type { MailContent } from './types';
import { contactWords, org } from './words';

const foot = (r: MailRecords): BodyPart[] => [small(org(r.settings).lines.join('\n'))];
const note = (n: string | undefined): BodyPart | null => (n?.trim() ? text(n.trim()) : null);
const lines = (enrollments: readonly Enrollment[], r: MailRecords): PlaceLine[] =>
  inOrder(enrollments, r).map(e => placeLine(e, r)).filter((l): l is PlaceLine => !!l);

/** Places that staff cancelled. null when the offerings no longer exist. */
export function cancelledEmail(name: string, enrollments: readonly Enrollment[], staffNote: string | undefined, r: MailRecords): MailContent | null {
  const places = lines(enrollments, r);
  if (!places.length) return null;
  const one = places.length === 1;
  return writeMail(one ? `Your place is cancelled: ${places[0].title}` : `${places.length} places are cancelled`, [
    text(`Dear ${name},`),
    text(`${one ? 'Your place in this class was' : 'Your places in these classes were'} cancelled at ${org(r.settings).name}:`),
    { kind: 'items', items: places.map(p => ({ title: [p.number, p.title].filter(Boolean).join('  '), lines: [p.when] })) },
    note(staffNote),
    text(`If you did not ask for this, or if you have a question about what you paid, please ${contactWords(r.settings, true)}.`),
    ...foot(r),
  ]);
}

/** Somebody on the waitlist got a place. */
export function placeEmail(name: string, code: string | null, enrollments: readonly Enrollment[], staffNote: string | undefined, r: MailRecords): MailContent | null {
  const places = lines(enrollments.map(e => ({ ...e, status: 'enrolled' as const })), r);
  if (!places.length) return null;
  const cents = places.reduce((n, p) => n + p.priceCents, 0);
  const offerings = places.map(p => r.offerings.get(p.offeringId)).filter((o): o is Offering => !!o);
  const calendar = r.settings.communications.confirmationCalendar === false ? null : calendarAttachment(offerings, r);
  return writeMail(`Good news: you have a place in ${places.length === 1 ? places[0].title : `${places.length} classes`}`, [
    text(`Dear ${name},`),
    text('A place became free. You were on the waitlist, and now you are registered for:'),
    { kind: 'items', items: places.map(p => placeItem(p)) },
    cents > 0 ? text(howToPay(r.settings.org, cents, code ?? undefined).join('\n')) : null,
    note(staffNote),
    text(`If you cannot come any more, please ${contactWords(r.settings, true)}, so that somebody else can have the place.`),
    ...foot(r),
  ], calendar ? [calendar] : []);
}

export interface CalledOff { offering: Offering; reason?: string }

function timeOf(o: Offering): string {
  if (o.schedule.kind === 'tba' || !o.schedule.start) return '';
  return o.schedule.end ? `${formatTime(o.schedule.start)}–${formatTime(o.schedule.end)}` : formatTime(o.schedule.start);
}

/** What one person would have come to on a day on which classes were called off. */
export function calledOffEmail(name: string, date: ISODate, off: readonly CalledOff[], staffNote: string | undefined, r: MailRecords): MailContent {
  const day = dayHeading(date);
  const one = off.length === 1;
  const items: BodyItem[] = off.map(({ offering: o, reason }) => {
    const next = sessionDates(o.schedule).find(d => d > date);
    return {
      title: titleOf(o), alert: `Called off on ${day}${timeOf(o) ? `, ${timeOf(o)}` : ''}.`,
      lines: [reason?.trim() ? `Reason: ${reason.trim()}` : '', next ? `The other meetings stay as planned. The next one is on ${dayHeading(next)}.` : ''].filter(Boolean),
    };
  });
  return writeMail(one ? `Called off: ${off[0].offering.title.trim()}, ${day}` : `${off.length} classes are called off on ${day}`, [
    text(`Dear ${name},`),
    text(one ? 'Please do not come: this class does not take place.' : 'Please do not come: these classes do not take place.', true),
    { kind: 'items', items },
    note(staffNote),
    text(`Questions? Please ${contactWords(r.settings, true)}.`),
    ...foot(r),
  ]);
}

/** What somebody is registered for on one day. */
export function reminderEmail(name: string, date: ISODate, offerings: readonly Offering[], r: MailRecords): MailContent {
  const day = dayHeading(date);
  const items: BodyItem[] = offerings.map(o => {
    const dates = sessionDates(o.schedule);
    const topic = o.topics?.find(t => t.date === date)?.title?.trim();
    return {
      title: titleOf(o),
      lines: [timeOf(o), placeOf(o, r), topic ? `Subject: ${topic}` : '', dates.length > 1 ? `Meeting ${dates.indexOf(date) + 1} of ${dates.length}` : ''].filter(Boolean),
    };
  });
  return writeMail(`Reminder: ${offerings.length === 1 ? offerings[0].title.trim() : `${offerings.length} classes`} on ${day}`, [
    text(`Dear ${name},`),
    text(`We look forward to seeing you at ${org(r.settings).name} on ${day}:`),
    { kind: 'items', items },
    text(`If you cannot come, please ${contactWords(r.settings, true)}.`),
    ...foot(r),
  ]);
}

/** What staff wrote, with the files for the printer. */
export function printerEmail(subject: string, body: string, r: MailRecords): MailContent {
  return writeMail(subject, [text(body.trim()), ...foot(r)]);
}

export function testEmail(r: MailRecords, at: Date): MailContent {
  const when = at.toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short', timeZone: r.settings.timezone || undefined });
  return writeMail(`Test from ${org(r.settings).name}`, [
    heading('It works'),
    text(`This email was sent by Schola for ${org(r.settings).name} on ${when}. If you can read it, Schola can send the school's emails.`),
    text('If it was in the spam folder, tell the mail program that it is not spam.'),
    ...foot(r),
  ]);
}

