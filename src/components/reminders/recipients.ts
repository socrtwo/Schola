import { formatPrice } from '../../domain/money';
import {
  formatDate, formatPhone, fullName, isISODate, isValidEmail, localISODate, normalizeEmail, normalizeName, phoneDigits,
} from '../../domain/text';
import type { Contact, Course, Db, ReminderLog, Settings, Student } from '../../domain/types';
import { rosterFor } from '../../store/enrollments';
import { datesLabel, dayTimeLabel, weekdayOf } from '../offerings/shared';

/** One person a reminder is meant for. People are told apart by record id, never by name. */
export interface Recipient {
  /** "stu:<student id>" or "con:<contact id>". */
  key: string;
  kind: 'student' | 'contact';
  name: string;
  /** A usable email address, or '' when there is none. */
  email: string;
  /** What is on file when it is not a usable address (so the screen can say why), else ''. */
  badEmail: string;
  /** Phone number as people read it, or '' when there is no usable number. */
  phone: string;
  /** The same number in the form a text-message link needs, or ''. */
  smsNumber: string;
  /** Titles of the chosen offerings this person is enrolled in. */
  courseTitles: string[];
  /** True when the person was added one at a time rather than through a class or the contact list. */
  individually: boolean;
  city: string;
}

/** Number to put in an `sms:` link: digits only (with a leading + for other countries), or '' if unusable. */
export function smsNumberOf(phone: string): string {
  const raw = String(phone ?? '').trim();
  const digits = phoneDigits(raw);
  if (digits.length < 7) return '';
  if (digits.length === 10) return digits;
  return raw.startsWith('+') ? `+${raw.replace(/\D/g, '')}` : digits;
}

export const studentKey = (id: string): string => `stu:${id}`;
export const contactKey = (id: string): string => `con:${id}`;

function fromStudent(s: Student): Recipient {
  const email = s.email?.trim() ?? '';
  const smsNumber = smsNumberOf(s.phone);
  return {
    key: studentKey(s.id), kind: 'student',
    name: fullName(s) || 'Name not recorded',
    email: isValidEmail(email) ? email : '',
    badEmail: email && !isValidEmail(email) ? email : '',
    phone: smsNumber ? formatPhone(s.phone) : '',
    smsNumber,
    courseTitles: [],
    individually: false,
    city: s.city?.trim() ?? '',
  };
}

function fromContact(c: Contact): Recipient {
  const email = c.email?.trim() ?? '';
  const smsNumber = smsNumberOf(c.phone);
  return {
    key: contactKey(c.id), kind: 'contact',
    name: c.name?.trim() || 'Name not recorded',
    email: isValidEmail(email) ? email : '',
    badEmail: email && !isValidEmail(email) ? email : '',
    phone: smsNumber ? formatPhone(c.phone) : '',
    smsNumber,
    courseTitles: [],
    individually: false,
    city: '',
  };
}

export interface Choice {
  /** Offerings whose whole roster is included. */
  courseIds: string[];
  /** Include everyone on the walk-in contact list. */
  includeContacts: boolean;
  /** Keys of people added one at a time. */
  extraKeys: string[];
}

const byName = (a: Recipient, b: Recipient): number =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.key.localeCompare(b.key);

/**
 * Everyone the choices cover: the people enrolled in the chosen offerings, the
 * walk-in contact list when asked for, and anyone added one at a time. Each
 * record appears once however many ways it was chosen; two people who share a
 * name are two entries. Records that no longer exist are left out.
 */
export function buildRecipients(db: Db, choice: Choice): Recipient[] {
  const byKey = new Map<string, Recipient>();
  for (const courseId of choice.courseIds) {
    const course = db.courses.find(c => c.id === courseId);
    if (!course) continue;
    for (const { student } of rosterFor(db, courseId)) {
      const key = studentKey(student.id);
      const r = byKey.get(key) ?? fromStudent(student);
      r.courseTitles.push(course.title);
      byKey.set(key, r);
    }
  }
  if (choice.includeContacts) {
    for (const c of db.contacts) byKey.set(contactKey(c.id), fromContact(c));
  }
  for (const key of choice.extraKeys) {
    const existing = byKey.get(key);
    if (existing) { existing.individually = true; continue; }
    const id = key.slice(4);
    const student = key.startsWith('stu:') ? db.students.find(s => s.id === id) : undefined;
    const contact = key.startsWith('con:') ? db.contacts.find(c => c.id === id) : undefined;
    const r = student ? fromStudent(student) : contact ? fromContact(contact) : null;
    if (r) byKey.set(key, { ...r, individually: true });
  }
  return [...byKey.values()].sort(byName);
}

/** Email, phone and city — whatever is on file — so two people with one name can be told apart. */
export function contactDetails(r: Recipient): string {
  return [
    r.email || (r.badEmail ? `email on file is not valid (${r.badEmail})` : 'no email address'),
    r.phone || 'no phone number',
    r.city,
  ].filter(Boolean).join(' · ');
}

/** Why the person is on the list: their classes, the contact list, or added by hand. */
export function sourceWords(r: Recipient): string {
  return [
    r.courseTitles.join(', '),
    r.kind === 'contact' ? 'walk-in contact' : '',
    r.individually ? 'added individually' : '',
  ].filter(Boolean).join(' · ');
}

/**
 * A label for each person that is unique on the list: the name, with the email
 * address (or phone, or city) added when someone else on the list has the same name.
 */
export function distinctLabels(recipients: Recipient[]): Map<string, string> {
  const counts = new Map<string, number>();
  for (const r of recipients) counts.set(normalizeName(r.name), (counts.get(normalizeName(r.name)) ?? 0) + 1);
  const labels = new Map<string, string>();
  for (const r of recipients) {
    const shared = (counts.get(normalizeName(r.name)) ?? 0) > 1;
    const extra = r.email || r.badEmail || r.phone || r.city || (r.kind === 'contact' ? 'walk-in contact' : 'no contact details');
    labels.set(r.key, shared ? `${r.name} (${extra})` : r.name);
  }
  return labels;
}

/**
 * People in the directory or on the walk-in contact list who match what was
 * typed (part of a name, an email address, or at least three digits of a phone number).
 */
export function searchPeople(db: Db, query: string, limit = 8): { matches: Recipient[]; total: number } {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return { matches: [], total: 0 };
  const digits = q.replace(/\D/g, '');
  const hit = (name: string, email: string, phone: string): boolean =>
    name.toLowerCase().includes(q) || email.toLowerCase().includes(q)
    || (digits.length >= 3 && phoneDigits(phone).includes(digits));
  const found = [
    ...db.students.filter(s => hit(fullName(s), s.email ?? '', s.phone ?? '')).map(fromStudent),
    ...db.contacts.filter(c => hit(c.name ?? '', c.email ?? '', c.phone ?? '')).map(fromContact),
  ].sort(byName);
  return { matches: found.slice(0, limit), total: found.length };
}

/** Distinct email addresses, in recipient order. Two people who share an address get one copy. */
export function uniqueEmails(recipients: Recipient[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of recipients) {
    if (!r.email || seen.has(normalizeEmail(r.email))) continue;
    seen.add(normalizeEmail(r.email));
    out.push(r.email);
  }
  return out;
}

export interface PhoneGroup {
  smsNumber: string;
  /** For display. */
  phone: string;
  /** Everyone who gave this number (a couple may share one). */
  names: string[];
}

/** Distinct phone numbers with the people who use each. */
export function phoneGroups(recipients: Recipient[], labels: Map<string, string>): PhoneGroup[] {
  const byNumber = new Map<string, PhoneGroup>();
  for (const r of recipients) {
    if (!r.smsNumber) continue;
    const name = labels.get(r.key) ?? r.name;
    const g = byNumber.get(r.smsNumber);
    if (g) g.names.push(name);
    else byNumber.set(r.smsNumber, { smsNumber: r.smsNumber, phone: r.phone, names: [name] });
  }
  return [...byNumber.values()];
}

/* ---------------- Links that hand the message to the device's own apps ---------------- */

/** Mail programs and browsers cut off or refuse very long links; stay comfortably under that. */
export const MAILTO_LIMIT = 1800;
/** Only pass the message text in the link when this much room is left for addresses. */
const ROOM_FOR_ADDRESSES = 600;

export interface MailtoLink {
  href: string;
  addresses: string[];
}

export interface MailtoPlan {
  links: MailtoLink[];
  /** False when the subject was too long to pass in a link. */
  subjectIncluded: boolean;
  /** False when the message was too long to pass in a link: it must be copied and pasted instead. */
  bodyIncluded: boolean;
}

/** One address as it goes in a link: everything escaped except the "@" (so "+", "&" and "?" cannot change the link). */
const encodeAddress = (address: string): string => encodeURIComponent(address).replace(/%40/g, '@');

/**
 * `mailto:` links with every address in BCC, so recipients do not see each
 * other's addresses. Anything that is not a valid address is left out. The
 * addresses are split over as many links as it takes to keep each link under
 * `limit` characters.
 */
export function buildMailtoLinks(addresses: string[], subject: string, body: string, limit = MAILTO_LIMIT): MailtoPlan {
  const prefix = 'mailto:?bcc=';
  const subjectPart = subject.trim() ? `&subject=${encodeURIComponent(subject.trim())}` : '';
  const bodyPart = body.trim() ? `&body=${encodeURIComponent(body.replace(/\r?\n/g, '\r\n'))}` : '';

  let tail = subjectPart + bodyPart;
  let subjectIncluded = true;
  let bodyIncluded = true;
  if (prefix.length + tail.length + ROOM_FOR_ADDRESSES > limit) {
    tail = subjectPart;
    bodyIncluded = bodyPart === '';
  }
  if (prefix.length + tail.length + ROOM_FOR_ADDRESSES > limit) {
    tail = '';
    subjectIncluded = subjectPart === '';
  }

  const links: MailtoLink[] = [];
  let group: string[] = [];
  let encoded = '';
  const flush = () => {
    if (group.length > 0) links.push({ href: `${prefix}${encoded}${tail}`, addresses: group });
    group = [];
    encoded = '';
  };
  for (const address of addresses.map(a => a.trim()).filter(isValidEmail)) {
    const piece = encodeAddress(address);
    const next = encoded ? `${encoded},${piece}` : piece;
    if (group.length > 0 && prefix.length + next.length + tail.length > limit) {
      flush();
      group = [address];
      encoded = piece;
    } else {
      group.push(address);
      encoded = next;
    }
  }
  flush();
  return { links, subjectIncluded, bodyIncluded };
}

/**
 * A text-message link for one number. "?&body=" is the form that both iPhone
 * and Android accept. Group links are not used: phones disagree about them.
 */
export function smsHref(smsNumber: string, text: string): string {
  const number = smsNumber.replace(/[^\d+]/g, '');
  return `sms:${number}${text.trim() ? `?&body=${encodeURIComponent(text)}` : ''}`;
}

/* ---------------- Suggested wording ---------------- */

export type FileNames = Record<string, string[]>;

export type TemplateId = 'weekly' | 'starting' | 'cancelled';

export const TEMPLATES: { id: TemplateId; label: string }[] = [
  { id: 'weekly', label: 'Weekly class reminder' },
  { id: 'starting', label: 'Classes are starting soon' },
  { id: 'cancelled', label: 'A class is cancelled this week' },
];

export interface Suggestion { subject: string; body: string; sms: string }

const weekWords = (weekStart: string): string => (isISODate(weekStart) ? ` for the week of ${formatDate(weekStart)}` : '');

/** The closing lines: who to call, how to stop the reminders, and who it is from. Blank settings are left out. */
function closing(settings: Settings): string[] {
  const lines: string[] = [];
  if (settings.helpPhone.trim()) lines.push(`Questions? Call ${formatPhone(settings.helpPhone)}.`);
  lines.push('If you would rather not receive these messages, reply to this one and we will take you off the list.');
  const signature = [settings.orgName.trim(), settings.termLabel.trim()].filter(Boolean);
  if (signature.length > 0) lines.push('', ...signature);
  return lines;
}

const shortWhen = (c: Course): string => {
  const day = weekdayOf(c.day)?.slice(0, 3) ?? c.day.trim();
  return [day, c.time.trim()].filter(Boolean).join(' ');
};

const smsList = (courses: Course[], one: (c: Course) => string): string => {
  const listed = courses.slice(0, 3).map(one).join('; ');
  return `${listed}${courses.length > 3 ? `; and ${courses.length - 3} more` : ''}`;
};

/**
 * Wording for the subject, the email and the short text message, built from
 * the organisation's details in Settings and the offerings chosen. It is only
 * a starting point: the person can change every word before using it.
 */
export function suggest(
  template: TemplateId, settings: Settings, courses: Course[], weekStart: string, files: FileNames,
): Suggestion {
  const org = settings.orgName.trim();
  const term = settings.termLabel.trim();
  const phone = settings.helpPhone.trim() ? ` Questions? ${formatPhone(settings.helpPhone)}.` : '';
  const from = org ? `${org}: ` : '';
  const one = courses.length === 1;
  const lines: string[] = ['Hello,', ''];

  if (template === 'starting') {
    lines.push(`${term ? `${term} classes` : 'Classes'}${org ? ` at ${org}` : ''} are about to begin.${courses.length ? ' Here is when and where to come:' : ''}`, '');
    for (const c of courses) {
      lines.push(c.title);
      lines.push(`  ${datesLabel(c)}`);
      lines.push(`  When: ${dayTimeLabel(c) || 'to be announced'}`);
      if (c.location) lines.push(`  Where: ${c.location}`);
      if (c.instructor) lines.push(`  Instructor: ${c.instructor}`);
      lines.push('');
    }
    return {
      subject: `${from}${term ? `${term} classes` : 'classes'} start soon${one ? ` — ${courses[0].title}` : ''}`,
      body: [...lines, ...closing(settings)].join('\n'),
      sms: `${org || 'Reminder'}: ${term ? `${term} classes` : 'classes'} start soon`
        + `${courses.length ? `. ${smsList(courses, c => (c.startDate ? `${c.title} (${formatDate(c.startDate)})` : c.title))}` : ''}.${phone}`,
    };
  }

  if (template === 'cancelled') {
    lines.push(courses.length === 0
      ? `We are sorry to say that class is cancelled${weekWords(weekStart)}.`
      : `We are sorry to say that ${one ? 'this class is' : 'these classes are'} cancelled${weekWords(weekStart)}:`, '');
    for (const c of courses) lines.push(`${c.title}${dayTimeLabel(c) ? ` — ${dayTimeLabel(c)}` : ''}`);
    if (courses.length) lines.push('');
    lines.push('We apologise for the change of plan.', '');
    return {
      subject: `${from}${one ? `${courses[0].title} is cancelled` : 'class cancelled'}${weekWords(weekStart)}`,
      body: [...lines, ...closing(settings)].join('\n'),
      sms: `${org || 'Notice'}: cancelled${weekWords(weekStart)}`
        + `${courses.length ? ` — ${smsList(courses, c => (shortWhen(c) ? `${c.title} (${shortWhen(c)})` : c.title))}` : ''}.${phone}`,
    };
  }

  if (courses.length === 0) {
    lines.push(`This is a reminder${org ? ` from ${org}` : ''}${weekWords(weekStart)}.`, '');
  } else {
    lines.push(`This is a reminder${org ? ` from ${org}` : ''} about ${one ? 'this class' : 'these classes'}${weekWords(weekStart)}:`, '');
    for (const c of courses) {
      lines.push(c.title);
      lines.push(`  When: ${dayTimeLabel(c) || 'to be announced'}`);
      if (c.location) lines.push(`  Where: ${c.location}`);
      if (c.instructor) lines.push(`  Instructor: ${c.instructor}`);
      if (c.doorPriceCents > 0) lines.push(`  Not enrolled? Walk-ins are welcome: ${formatPrice(c.doorPriceCents)} at the door.`);
      const names = files[c.id] ?? [];
      if (names.length > 0) lines.push(`  Materials: ${names.join(', ')}`);
      lines.push('');
    }
  }
  return {
    subject: one ? `${from}reminder — ${courses[0].title}${weekWords(weekStart)}` : `${from}class reminder${weekWords(weekStart)}`,
    body: [...lines, ...closing(settings)].join('\n'),
    sms: `${org ? `${org} reminder` : 'Reminder'}`
      + `${courses.length ? `: ${smsList(courses, c => (shortWhen(c) ? `${c.title} (${shortWhen(c)})` : c.title))}` : ''}.${phone}`,
  };
}

/* ---------------- When the next reminder is due ---------------- */

export interface DueInfo {
  /** Time of the most recent log entry, or null when the log is empty. */
  lastPreparedAt: number | null;
  /** ISO date the next reminder is due. */
  dueDate: string | null;
  /** Days from today until it is due: 0 = today, negative = overdue. */
  daysUntilDue: number | null;
}

/**
 * The reminder log's `sentAt` is the moment an entry was written — that is,
 * when a reminder was prepared here. Whether it was sent is not something the
 * application can know.
 */
export function nextDue(log: ReminderLog[], cadenceDays: number, now: Date = new Date()): DueInfo {
  if (log.length === 0) return { lastPreparedAt: null, dueDate: null, daysUntilDue: null };
  const lastPreparedAt = Math.max(...log.map(r => r.sentAt));
  const last = new Date(lastPreparedAt);
  const due = new Date(last.getFullYear(), last.getMonth(), last.getDate() + cadenceDays);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const daysUntilDue = Math.round((due.getTime() - today.getTime()) / 86_400_000);
  return { lastPreparedAt, dueDate: localISODate(due), daysUntilDue };
}

/** Monday of the week containing `d`, as a local ISO date. */
export function mondayOf(d: Date = new Date()): string {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  copy.setDate(copy.getDate() - ((copy.getDay() + 6) % 7));
  return localISODate(copy);
}

export const CHANNEL_WORDS: Record<ReminderLog['channel'], string> = {
  email: 'Email',
  sms: 'Text message',
  both: 'Email and text message',
};
