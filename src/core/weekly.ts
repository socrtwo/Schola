/**
 * The weekly email ("This week at <school>"): which week it covers, what it
 * lists and who it goes to. Pure functions only: the Emails screen shows the
 * result; the server sends it by itself (src/core/mail/engine.ts) or staff
 * send it from their own email program.
 *
 * Every meeting in the week is listed, including each meeting of a repeating
 * course, with its number, title, time, place and presenter. Draft and
 * cancelled offerings are left out (sessionsBetween); a single meeting that
 * staff logged as "not held" is listed as cancelled so nobody makes the trip.
 */
import type {
  ID, ISODate, Offering, OfferingKind, OrgProfile, Person, Presenter, SessionLog, Venue,
} from './model';
import { personName } from './people';
import {
  addDays, formatTime, sessionDates, sessionsBetween, weekContaining, weekdayOf, type WeekRange,
} from './schedule';
import { formatPhone, isValidEmail, normalizeEmail } from './text';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const parts = (d: ISODate) => d.split('-').map(Number) as [number, number, number];

/** "Tuesday, September 8". */
export function dayHeading(d: ISODate): string {
  const [, m, day] = parts(d);
  return `${WEEKDAYS[weekdayOf(d)]}, ${MONTHS[m - 1]} ${day}`;
}

/** "Sep 6–12, 2026", "Sep 27 – Oct 3, 2026" or "Dec 27, 2026 – Jan 2, 2027". */
export function weekLabel(week: WeekRange): string {
  const [y1, m1, d1] = parts(week.start);
  const [y2, m2, d2] = parts(week.end);
  if (y1 !== y2) return `${SHORT_MONTHS[m1 - 1]} ${d1}, ${y1} – ${SHORT_MONTHS[m2 - 1]} ${d2}, ${y2}`;
  if (m1 !== m2) return `${SHORT_MONTHS[m1 - 1]} ${d1} – ${SHORT_MONTHS[m2 - 1]} ${d2}, ${y2}`;
  return `${SHORT_MONTHS[m1 - 1]} ${d1}–${d2}, ${y2}`;
}

/**
 * The week the next weekly email is about: find the next email day (today
 * counts), then the school week (weekStartsOn) that begins on or after it.
 * With a Sunday email and Sunday weeks that is the week starting that Sunday;
 * with a Sunday email and Monday weeks it is the week starting the next day.
 */
export function defaultEmailWeek(today: ISODate, weeklyEmailDay: number, weekStartsOn: 0 | 1): WeekRange {
  const emailDay = ((Math.floor(weeklyEmailDay) % 7) + 7) % 7;
  const sendOn = addDays(today, (emailDay - weekdayOf(today) + 7) % 7);
  const weekStart = addDays(sendOn, (weekStartsOn - weekdayOf(sendOn) + 7) % 7);
  return weekContaining(weekStart, weekStartsOn);
}

export interface WeeklyItem {
  date: ISODate;
  offeringId: ID;
  number: string;
  title: string;
  kindLabel: string;
  /** "10:00 AM–12:00 PM", or '' when no time is set. */
  timeText: string;
  /** "Main Library, Room 2" (plus the offering's location note), or ''. */
  venueText: string;
  presenterNames: string[];
  /** For offerings that meet more than once: which meeting this is. */
  meetingNumber: number | null;
  meetingCount: number | null;
  /** Staff logged this meeting as not held. */
  cancelled: boolean;
}

export interface WeeklyDay {
  date: ISODate;
  heading: string;
  items: WeeklyItem[];
}

export interface WeeklyEmail {
  week: WeekRange;
  subject: string;
  /** Only the days that have something on. */
  days: WeeklyDay[];
  /** Meetings listed (not counting cancelled ones). */
  meetingCount: number;
  /** Distinct offerings listed. */
  offeringIds: ID[];
  text: string;
  html: string;
}

export interface WeeklyEmailInput {
  org: OrgProfile;
  offeringKinds?: readonly OfferingKind[];
  week: WeekRange;
  offerings: readonly Offering[];
  presenters?: readonly Presenter[];
  venues?: readonly Venue[];
  /** Logs with held = false mark single meetings as cancelled. */
  sessions?: readonly SessionLog[];
  /** Full address of the online registration page, or null when online registration is not available. */
  registerUrl?: string | null;
  /** A short note from staff, put under the heading. */
  intro?: string;
  /** Where somebody can leave the mailing list with one click; without it they are asked to reply. */
  unsubscribeUrl?: string | null;
}

function venueText(o: Offering, venues: ReadonlyMap<ID, Venue>): string {
  const v = o.venueId ? venues.get(o.venueId) : undefined;
  const place = v ? [v.name, v.room].map(s => s?.trim()).filter(Boolean).join(', ') : '';
  return [place, o.locationNote?.trim()].filter(Boolean).join(' — ');
}

function timeText(o: Offering): string {
  if (o.schedule.kind === 'tba' || !o.schedule.start) return '';
  return o.schedule.end ? `${formatTime(o.schedule.start)}–${formatTime(o.schedule.end)}` : formatTime(o.schedule.start);
}

/** The school's name as it should appear in the subject line. */
export function schoolName(org: OrgProfile): string {
  return org.shortName?.trim() || org.name?.trim() || 'our school';
}

/** Builds the subject, the day-by-day list and the plain-text and HTML versions. */
export function buildWeeklyEmail(input: WeeklyEmailInput): WeeklyEmail {
  const presenters = new Map((input.presenters ?? []).map(p => [p.id, p]));
  const venues = new Map((input.venues ?? []).map(v => [v.id, v]));
  const kinds = new Map((input.offeringKinds ?? []).map(k => [k.key, k]));
  const notHeld = new Set((input.sessions ?? []).filter(s => !s.held).map(s => `${s.offeringId}|${s.date}`));

  const items: WeeklyItem[] = sessionsBetween(input.offerings, input.week.start, input.week.end).map(({ offering: o, date }) => {
    const all = sessionDates(o.schedule);
    const repeating = all.length > 1;
    return {
      date,
      offeringId: o.id,
      number: o.number?.trim() ?? '',
      title: o.title.trim() || '(untitled)',
      kindLabel: kinds.get(o.kind)?.label ?? o.kind,
      timeText: timeText(o),
      venueText: venueText(o, venues),
      presenterNames: o.presenterIds.map(id => presenters.get(id)?.name?.trim()).filter((n): n is string => !!n),
      meetingNumber: repeating ? all.indexOf(date) + 1 : null,
      meetingCount: repeating ? all.length : null,
      cancelled: notHeld.has(`${o.id}|${date}`),
    };
  });

  const days: WeeklyDay[] = [];
  for (const item of items) {
    let day = days[days.length - 1];
    if (!day || day.date !== item.date) {
      day = { date: item.date, heading: dayHeading(item.date), items: [] };
      days.push(day);
    }
    day.items.push(item);
  }

  const name = schoolName(input.org);
  const subject = `This week at ${name}: ${weekLabel(input.week)}`;
  const listed = items.filter(i => !i.cancelled);
  const offeringIds = [...new Set(items.map(i => i.offeringId))];
  const footer = footerFor(input.org, input.registerUrl ?? null, input.unsubscribeUrl ?? null);
  return {
    week: input.week,
    subject,
    days,
    meetingCount: listed.length,
    offeringIds,
    text: plainText(name, input.week, days, input.intro, footer),
    html: htmlVersion(name, input.week, days, input.intro, footer),
  };
}

const titleLine = (i: WeeklyItem) => `${i.number ? `${i.number}  ` : ''}${i.title}`;
const meetingWords = (i: WeeklyItem) => (i.meetingNumber && i.meetingCount ? `meeting ${i.meetingNumber} of ${i.meetingCount}` : '');
const detailLine = (i: WeeklyItem) => [i.timeText, i.venueText].filter(Boolean).join(' · ');
const withLine = (i: WeeklyItem) => (i.presenterNames.length ? `With ${i.presenterNames.join(' and ')}` : '');

interface Footer {
  registerUrl: string | null;
  phone: string;
  email: string;
  unsubscribe: string;
  unsubscribeUrl: string | null;
}

/** The last line of everything that is sent to the mailing list. */
export const leaveWords = (url: string | null): string =>
  `You receive this email because you asked to hear from us. ${url ? `To stop it, open ${url}` : 'If you would rather not, reply and we will take you off the list.'}`;

function footerFor(org: OrgProfile, registerUrl: string | null, unsubscribeUrl: string | null): Footer {
  return {
    registerUrl: registerUrl && /^https?:\/\//i.test(registerUrl) ? registerUrl : null,
    phone: org.phone?.trim() ? formatPhone(org.phone) : '',
    email: org.email?.trim() ?? '',
    unsubscribe: leaveWords(unsubscribeUrl),
    unsubscribeUrl,
  };
}

function registerSentence(f: Footer): string | null {
  if (f.registerUrl && f.phone) return `To register, go to ${f.registerUrl} or call ${f.phone}.`;
  if (f.registerUrl) return `To register, go to ${f.registerUrl}.`;
  if (f.phone) return `To register, call ${f.phone}.`;
  return null;
}

const questionsSentence = (f: Footer) => (f.email ? `Questions? Reply to this email or write to ${f.email}.` : 'Questions? Reply to this email.');

function plainText(name: string, week: WeekRange, days: WeeklyDay[], intro: string | undefined, footer: Footer): string {
  const lines: string[] = [`This week at ${name}`, `${dayHeading(week.start)} to ${dayHeading(week.end)}, ${week.end.slice(0, 4)}`, ''];
  if (intro?.trim()) lines.push(intro.trim(), '');
  if (days.length === 0) lines.push('Nothing is scheduled this week.', '');
  for (const day of days) {
    lines.push(day.heading.toUpperCase());
    for (const i of day.items) {
      const meeting = meetingWords(i);
      lines.push(`• ${titleLine(i)}${meeting ? ` (${meeting})` : ''}${i.cancelled ? ' — CANCELLED, this meeting will not take place' : ''}`);
      if (detailLine(i)) lines.push(`  ${detailLine(i)}`);
      if (withLine(i)) lines.push(`  ${withLine(i)}`);
    }
    lines.push('');
  }
  const register = registerSentence(footer);
  if (register) lines.push(register);
  lines.push(questionsSentence(footer), '', footer.unsubscribe, '', name);
  return lines.join('\n');
}

/** Escapes text for HTML element content and attribute values. */
export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function htmlVersion(name: string, week: WeekRange, days: WeeklyDay[], intro: string | undefined, footer: Footer): string {
  const h = escapeHtml;
  const out: string[] = [
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:18px;line-height:1.5;color:#111827;max-width:640px">',
    `<h1 style="font-size:26px;margin:0 0 4px">This week at ${h(name)}</h1>`,
    `<p style="margin:0 0 16px;color:#374151">${h(`${dayHeading(week.start)} to ${dayHeading(week.end)}, ${week.end.slice(0, 4)}`)}</p>`,
  ];
  if (intro?.trim()) out.push(`<p style="margin:0 0 16px">${h(intro.trim()).replace(/\n/g, '<br>')}</p>`);
  if (days.length === 0) out.push('<p>Nothing is scheduled this week.</p>');
  for (const day of days) {
    out.push(`<h2 style="font-size:20px;margin:20px 0 8px;border-bottom:2px solid #1e3a5f">${h(day.heading)}</h2>`);
    for (const i of day.items) {
      const meeting = meetingWords(i);
      out.push('<div style="margin:0 0 12px">');
      out.push(`<div style="font-weight:bold">${i.number ? `${h(i.number)}&nbsp;&nbsp;` : ''}${h(i.title)}${meeting ? ` <span style="font-weight:normal">(${h(meeting)})</span>` : ''}</div>`);
      if (i.cancelled) out.push('<div style="font-weight:bold;color:#b91c1c">Cancelled: this meeting will not take place.</div>');
      if (detailLine(i)) out.push(`<div>${h(detailLine(i))}</div>`);
      if (withLine(i)) out.push(`<div>${h(withLine(i))}</div>`);
      out.push('</div>');
    }
  }
  out.push('<hr style="margin:24px 0 12px;border:0;border-top:1px solid #9ca3af">');
  if (footer.registerUrl || footer.phone) {
    const link = footer.registerUrl ? `<a href="${h(footer.registerUrl)}" style="color:#1d4ed8">${h(footer.registerUrl)}</a>` : '';
    const how = link && footer.phone ? `go to ${link} or call ${h(footer.phone)}` : link ? `go to ${link}` : `call ${h(footer.phone)}`;
    out.push(`<p style="margin:0 0 8px">To register, ${how}.</p>`);
  }
  out.push(`<p style="margin:0 0 8px">${h(questionsSentence(footer))}</p>`);
  out.push(`<p style="margin:16px 0 0;font-size:15px;color:#374151">${footer.unsubscribeUrl
    ? h(footer.unsubscribe).replace(h(footer.unsubscribeUrl), url => `<a href="${url}" style="color:#1d4ed8">${url}</a>`) : h(footer.unsubscribe)}</p>`);
  out.push('</div>');
  return out.join('\n');
}

// ─────────────────────────────────────────────────────────────────────────────
// Recipients
// ─────────────────────────────────────────────────────────────────────────────

export interface WeeklyRecipient {
  personId: ID;
  name: string;
  email: string;
  /** Other people on file who share this address (a couple, say): they get this one copy. */
  sharedWith: string[];
}

export interface RecipientSummary {
  recipients: WeeklyRecipient[];
  /** People left out, by reason. */
  skipped: { optedOut: number; noEmail: number; invalidEmail: number; merged: number };
}

/**
 * Everyone who should get the weekly email: people with a usable email
 * address who allow email contact and did not leave the mailing list. Records merged into another are left
 * out (the kept record stands for them). An address shared by several
 * people gets one copy.
 */
export function weeklyRecipients(people: readonly Person[]): RecipientSummary {
  const skipped = { optedOut: 0, noEmail: 0, invalidEmail: 0, merged: 0 };
  const byEmail = new Map<string, WeeklyRecipient>();
  const sorted = [...people].sort((a, b) => personName(a).localeCompare(personName(b)) || a.id.localeCompare(b.id));
  for (const p of sorted) {
    if (p.mergedIntoId) { skipped.merged += 1; continue; }
    const email = p.email?.trim() ?? '';
    if (!email) { skipped.noEmail += 1; continue; }
    if (!isValidEmail(email)) { skipped.invalidEmail += 1; continue; }
    if (!p.contactPrefs?.email || p.contactPrefs.weekly === false) { skipped.optedOut += 1; continue; }
    const key = normalizeEmail(email);
    const existing = byEmail.get(key);
    if (existing) { existing.sharedWith.push(personName(p)); continue; }
    byEmail.set(key, { personId: p.id, name: personName(p) || email, email, sharedWith: [] });
  }
  return { recipients: [...byEmail.values()], skipped };
}

/** Mail programs and browsers cut off very long links; stay well under that. */
export const MAILTO_LIMIT = 1800;

/**
 * A mailto: link with every address in BCC (recipients do not see each
 * other's addresses) and the subject and plain text. null when it would be
 * too long to work reliably: then staff copy and paste instead.
 */
export function mailtoHref(addresses: readonly string[], subject: string, body: string, limit = MAILTO_LIMIT): string | null {
  const valid = addresses.map(a => a.trim()).filter(isValidEmail);
  if (valid.length === 0) return null;
  const bcc = valid.map(a => encodeURIComponent(a).replace(/%40/g, '@')).join(',');
  const href = `mailto:?bcc=${bcc}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\r?\n/g, '\r\n'))}`;
  return href.length <= limit ? href : null;
}
