/** The confirmation of a registration, by email. The letter is in letter.ts. */
import { calendarFile, meetingCount, type CalendarOffering } from '../calendar';
import type { Offering, RegistrationSource } from '../model';
import { formatCents, priceText } from '../money';
import { contactWords, org as orgLines, sentence } from './words';
import { heading, small, text, writeMail, type BodyItem, type BodyPart } from './body';
import { placeOf, type ConfirmationFacts, type MailRecords, type PlaceLine } from './facts';
import type { MailAttachment, MailContent } from './types';

export const CALENDAR_TYPE = 'text/calendar; charset=utf-8; method=PUBLISH';

/** How it began: somebody who sent in a form wants to know that it arrived. */
export const thanks = (source: RegistrationSource, school: string): string => {
  switch (source) {
    case 'paper': return `Thank you. ${school} received your registration form, and you are registered.`;
    case 'phone': return `Thank you for your call. You are registered with ${school}.`;
    default: return `Thank you for registering with ${school}.`;
  }
};

export const placeItem = (p: PlaceLine, price = true): BodyItem => ({
  title: [p.number, p.title].filter(Boolean).join('  '),
  right: price ? priceText(p.priceCents) : p.position ? `number ${p.position} on the waitlist` : undefined,
  alert: p.offeringCancelled ? 'This was cancelled and will not take place.' : undefined,
  lines: [p.when, p.dates && `Dates: ${p.dates}`, p.where, p.presenters.length ? `With ${p.presenters.join(' and ')}` : ''].filter(Boolean),
});

/** The money, as lines to read: what was charged, what came in, what is still owed. */
export function amounts(f: ConfirmationFacts): { label: string; value: string; strong?: boolean }[] {
  const rows: { label: string; value: string; strong?: boolean }[] = [];
  if (f.lateFeeCents) rows.push({ label: 'Late registration fee', value: formatCents(f.lateFeeCents) });
  rows.push({ label: f.changedSince ? 'Charged when you registered' : 'Total', value: formatCents(f.chargedCents) });
  if (f.paidCents) rows.push({ label: 'Received, thank you', value: formatCents(f.paidCents) });
  const owed = f.balanceCents ?? f.chargedCents;
  if (owed > 0) rows.push({ label: 'Still to pay', value: formatCents(owed), strong: true });
  else if (owed < 0) rows.push({ label: 'Paid more than charged', value: formatCents(-owed), strong: true });
  else if (f.chargedCents > 0) rows.push({ label: 'Paid in full', value: 'nothing is owed', strong: true });
  return rows;
}

export const WAITLIST_WORDS = 'These were full. We will tell you if a place becomes free. You pay only if you get one.';

/** The classes they have a place in, as a file that calendars open. null when none of them has a date. */
export function calendarAttachment(offerings: readonly Offering[], r: MailRecords): MailAttachment | null {
  const list: CalendarOffering[] = offerings.filter(o => o.status !== 'cancelled').map(o => ({
    id: o.id, number: o.number, title: o.title, schedule: o.schedule, place: placeOf(o, r),
    presenters: o.presenterIds.map(id => r.presenters.get(id)?.name).filter((n): n is string => !!n),
  }));
  if (!meetingCount(list, {})) return null;
  return { name: 'my-classes.ics', type: CALENDAR_TYPE, text: calendarFile(list, { name: orgLines(r.settings).name, timeZone: r.settings.timezone }) };
}

export function confirmationEmail(f: ConfirmationFacts, r: MailRecords): MailContent {
  const { settings } = r;
  const wantsCalendar = settings.communications.confirmationCalendar !== false;
  const offerings = f.places.map(p => r.offerings.get(p.offeringId)).filter((o): o is Offering => !!o);
  const calendar = wantsCalendar ? calendarAttachment(offerings, r) : null;
  const parts: (BodyPart | null)[] = [
    text(`Dear ${f.name},`),
    text(f.places.length ? thanks(f.source, f.school) : `Thank you for registering with ${f.school}. What you chose is full at the moment, and you are on the waitlist.`),
    { kind: 'rows', rows: [{ label: 'Your confirmation code', value: f.code, strong: true }] },
    ...(f.places.length ? [heading('You have a place in'), { kind: 'items' as const, items: f.places.map(p => placeItem(p)) }] : []),
    ...(f.waiting.length ? [heading('You are on the waitlist for'), text(WAITLIST_WORDS), { kind: 'items' as const, items: f.waiting.map(p => placeItem(p, false)) }] : []),
    ...(f.places.length && (f.chargedCents > 0 || f.paidCents) ? [heading('What it costs'), { kind: 'rows' as const, rows: amounts(f) }] : []),
    f.pay.length ? text(f.pay.join('\n')) : null,
    f.note ? text(f.note) : null,
    calendar ? text('The attached file “my-classes.ics” puts the dates into the calendar on your phone or computer: open it there.') : null,
    text(sentence('Something is not right, or you cannot come?', `Please ${contactWords(settings, true)}.`)),
    small(orgLines(settings).lines.join('\n')),
  ];
  return writeMail(`Your registration with ${orgLines(settings).name} (${f.code})`, parts, calendar ? [calendar] : []);
}
