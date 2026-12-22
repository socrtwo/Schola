/**
 * Rosters and attendance: pure rules shared by the Rosters screen, the
 * printed sign-in sheets and the reports.
 *
 *  - assembleRoster() turns enrollments + people into the class list, with
 *    the custom columns that Settings marks "print on attendance sheets".
 *    Contact details and `sensitive` custom fields are only filled in for
 *    viewers allowed to see contact details (people.viewContact); viewers
 *    with people.viewEmail get the email address and nothing else.
 *  - meetingAttendance() / offeringAttendance() count who came. A meeting
 *    whose SessionLog says it was not held is never counted as absences.
 *  - attendanceChanges() works out the smallest set of writes that brings
 *    the stored Attendance records in line with a checklist.
 *
 * No React and no storage here (docs/ARCHITECTURE.md, "Layers").
 */
import type {
  Attendance, CustomFieldDef, CustomValue, Enrollment, ID, ISODate, NewRecord, Offering, Person,
  Registration, SessionLog,
} from './model';
import { personName } from './people';
import { formatShortDate, sessionDates } from './schedule';
import { formatPhone, normalizeName } from './text';

// ─────────────────────────────────────────────────────────────────────────────
// Custom columns
// ─────────────────────────────────────────────────────────────────────────────

/** Custom-field entities that belong to one row of a roster. */
export const ROSTER_FIELD_ENTITIES: readonly CustomFieldDef['entity'][] = ['person', 'registration', 'enrollment'];

/**
 * Custom fields printed as columns on attendance sheets, in their set order.
 * Sensitive fields (e.g. medical notes) are left out unless the viewer may
 * see contact details.
 */
export function attendanceSheetFields(
  defs: readonly CustomFieldDef[] | undefined,
  opts: { canViewContact: boolean },
): CustomFieldDef[] {
  return (defs ?? [])
    .filter(d => d.onAttendanceSheet && ROSTER_FIELD_ENTITIES.includes(d.entity))
    .filter(d => !d.sensitive || opts.canViewContact)
    .slice()
    .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
}

/** A custom value as people read it: "Yes"/"No", "Sep 8, 2026", the text… Blank for no value. */
export function formatCustomValue(def: Pick<CustomFieldDef, 'type'>, value: CustomValue | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  switch (def.type) {
    case 'yesno':
      if (typeof value === 'boolean') return value ? 'Yes' : 'No';
      if (/^(yes|y|true|1)$/i.test(String(value).trim())) return 'Yes';
      if (/^(no|n|false|0)$/i.test(String(value).trim())) return 'No';
      return String(value);
    case 'date':
      return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatShortDate(value) : String(value);
    default:
      return String(value);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Roster assembly
// ─────────────────────────────────────────────────────────────────────────────

export interface RosterContact {
  street: string;
  city: string;
  state: string;
  zip: string;
  /** One line: "12 Elm St, Springfield, IL 62701" ('' when nothing is on file). */
  address: string;
  /** As people read it, e.g. "(555) 555-0101". */
  phone: string;
  email: string;
}

export interface RosterRow {
  enrollmentId: ID;
  personId: ID;
  /** "Pat Sample". */
  name: string;
  /** "Sample, Pat" — paper lists are scanned by last name. */
  lastFirst: string;
  status: Enrollment['status'];
  waitlistPosition: number | null;
  /**
   * null when the viewer may not see contact details. For viewers who may see
   * email addresses only, everything but `email` is blank.
   */
  contact: RosterContact | null;
  /** Display text of each custom column, by field key. */
  custom: Record<string, string>;
  /** The enrollment points at a person record that no longer exists. */
  missingPerson: boolean;
}

export interface Roster {
  offeringId: ID;
  /** Enrolled people, by last name then first name. */
  enrolled: RosterRow[];
  /** Waitlisted people, in waitlist order. Not counted as enrolled anywhere. */
  waitlisted: RosterRow[];
  /** The custom columns, in order (already filtered for the viewer). */
  columns: CustomFieldDef[];
  /** Addresses, phone numbers and email addresses (people.viewContact). */
  contactVisible: boolean;
  /** Email addresses (people.viewContact or people.viewEmail). */
  emailVisible: boolean;
}

export interface RosterInput {
  offeringId: ID;
  enrollments: readonly Enrollment[];
  people: readonly Person[];
  registrations?: readonly Registration[];
  customFields?: readonly CustomFieldDef[];
  canViewContact: boolean;
  /** Email addresses only (people.viewEmail); implied by canViewContact. */
  canViewEmail?: boolean;
}

/** "Sample, Pat" (or whichever part is on file). */
export function lastFirst(p: Pick<Person, 'firstName' | 'lastName'>): string {
  const first = (p.firstName ?? '').trim();
  const last = (p.lastName ?? '').trim();
  return last && first ? `${last}, ${first}` : last || first;
}

/** "12 Elm St, Springfield, IL 62701". Blank parts are left out. */
export function oneLineAddress(p: Pick<Person, 'street' | 'city' | 'state' | 'zip'>): string {
  const stateZip = [p.state?.trim(), p.zip?.trim()].filter(Boolean).join(' ');
  return [p.street?.trim(), p.city?.trim(), stateZip].filter(Boolean).join(', ');
}

/** Follows mergedIntoId (a staff merge) to the record that is kept. */
function resolvePerson(id: ID, byId: ReadonlyMap<ID, Person>): Person | undefined {
  let p = byId.get(id);
  for (let guard = 0; p?.mergedIntoId && guard < 10; guard++) {
    const next = byId.get(p.mergedIntoId);
    if (!next) break;
    p = next;
  }
  return p;
}

const sortKey = (r: RosterRow) => `${normalizeName(r.lastFirst)}\u0000${r.personId}`;

/**
 * The class list for one offering. Cancelled enrollments are left out; a
 * person appears once even if they somehow hold two places (enrolled wins
 * over waitlisted). People are identified by record id, never by name.
 */
export function assembleRoster(input: RosterInput): Roster {
  const emailVisible = input.canViewContact || !!input.canViewEmail;
  const columns = attendanceSheetFields(input.customFields, { canViewContact: input.canViewContact });
  const peopleById = new Map(input.people.map(p => [p.id, p]));
  const regById = new Map((input.registrations ?? []).map(r => [r.id, r]));
  const chosen = new Map<ID, { enrollment: Enrollment; person: Person | undefined }>();

  for (const e of input.enrollments) {
    if (e.offeringId !== input.offeringId || e.status === 'cancelled') continue;
    const person = resolvePerson(e.personId, peopleById);
    const personId = person?.id ?? e.personId;
    const prev = chosen.get(personId);
    if (prev && !(prev.enrollment.status === 'waitlisted' && e.status === 'enrolled')) continue;
    chosen.set(personId, { enrollment: e, person });
  }

  const rows: RosterRow[] = [...chosen.entries()].map(([personId, { enrollment, person }]) => {
    const registration = enrollment.registrationId ? regById.get(enrollment.registrationId) : undefined;
    const custom: Record<string, string> = {};
    for (const def of columns) {
      const source = def.entity === 'person' ? person?.custom
        : def.entity === 'registration' ? registration?.custom
        : enrollment.custom;
      custom[def.key] = formatCustomValue(def, source?.[def.key]);
    }
    const contact: RosterContact | null = input.canViewContact && person ? {
      street: person.street?.trim() ?? '',
      city: person.city?.trim() ?? '',
      state: person.state?.trim() ?? '',
      zip: person.zip?.trim() ?? '',
      address: oneLineAddress(person),
      phone: person.phone ? formatPhone(person.phone) : '',
      email: person.email?.trim() ?? '',
    } : emailVisible && person ? { ...emptyContact(), email: person.email?.trim() ?? '' } : null;
    return {
      enrollmentId: enrollment.id,
      personId,
      name: person ? personName(person) || '(no name on file)' : '(person record missing)',
      lastFirst: person ? lastFirst(person) || '(no name on file)' : '(person record missing)',
      status: enrollment.status,
      waitlistPosition: enrollment.waitlistPosition,
      contact: emailVisible ? contact ?? emptyContact() : null,
      custom,
      missingPerson: !person,
    };
  });

  const enrolled = rows.filter(r => r.status === 'enrolled').sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : 1));
  const waitlisted = rows.filter(r => r.status === 'waitlisted').sort((a, b) =>
    (a.waitlistPosition ?? Number.MAX_SAFE_INTEGER) - (b.waitlistPosition ?? Number.MAX_SAFE_INTEGER)
    || (sortKey(a) < sortKey(b) ? -1 : 1));
  return { offeringId: input.offeringId, enrolled, waitlisted, columns, contactVisible: input.canViewContact, emailVisible };
}

function emptyContact(): RosterContact {
  return { street: '', city: '', state: '', zip: '', address: '', phone: '', email: '' };
}

export interface RosterTableOptions {
  includeWaitlist?: boolean;
  /** Blank columns added for printing (e.g. "Paid", "Lunch"). */
  extraColumns?: readonly string[];
}

/**
 * The roster as a plain table (header row first), for CSV export. Contact
 * columns appear only when the roster carries contact details (only the
 * email column for viewers who may see email addresses only).
 */
export function rosterTable(roster: Roster, opts: RosterTableOptions = {}): string[][] {
  const extra = (opts.extraColumns ?? []).map(c => c.trim()).filter(Boolean);
  const header = [
    'No.', 'Last name, first name', 'Status',
    ...(roster.contactVisible ? ['Street', 'City', 'State', 'ZIP', 'Phone', 'Email'] : roster.emailVisible ? ['Email'] : []),
    ...roster.columns.map(c => c.label),
    ...extra,
  ];
  const line = (r: RosterRow, n: string, status: string): string[] => [
    n, r.lastFirst, status,
    ...(roster.contactVisible && r.contact
      ? [r.contact.street, r.contact.city, r.contact.state, r.contact.zip, r.contact.phone, r.contact.email]
      : roster.contactVisible ? ['', '', '', '', '', '']
      : roster.emailVisible ? [r.contact?.email ?? ''] : []),
    ...roster.columns.map(c => r.custom[c.key] ?? ''),
    ...extra.map(() => ''),
  ];
  const out = [header, ...roster.enrolled.map((r, i) => line(r, String(i + 1), 'Enrolled'))];
  if (opts.includeWaitlist) {
    roster.waitlisted.forEach((r, i) => out.push(line(r, '', `Waitlisted (${r.waitlistPosition ?? i + 1})`)));
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Counting attendance
// ─────────────────────────────────────────────────────────────────────────────

export interface MeetingAttendance {
  offeringId: ID;
  date: ISODate;
  /** From the SessionLog; null when no log was saved for the meeting. */
  held: boolean | null;
  present: number;
  absent: number;
  /** present ÷ (present + absent); null when nobody was marked or the meeting was not held. */
  rate: number | null;
  walkIns: number;
  /** Anything at all was saved for this meeting. */
  recorded: boolean;
}

/** Who came to one meeting, from the saved records. */
export function meetingAttendance(
  offeringId: ID, date: ISODate, sessions: readonly SessionLog[], attendance: readonly Attendance[],
): MeetingAttendance {
  const log = sessions.find(s => s.offeringId === offeringId && s.date === date);
  const marks = latestMarks(attendance.filter(a => a.offeringId === offeringId && a.date === date));
  const held = log ? log.held : null;
  const present = held === false ? 0 : marks.filter(a => a.present).length;
  const absent = held === false ? 0 : marks.filter(a => !a.present).length;
  return {
    offeringId,
    date,
    held,
    present,
    absent,
    rate: present + absent > 0 ? present / (present + absent) : null,
    walkIns: held === false ? 0 : Math.max(0, log?.walkInCount ?? 0),
    recorded: !!log || marks.length > 0,
  };
}

/** One mark per person (the most recently updated wins if a duplicate slipped in). */
function latestMarks(records: readonly Attendance[]): Attendance[] {
  const byPerson = new Map<ID, Attendance>();
  for (const a of records) {
    const prev = byPerson.get(a.personId);
    if (!prev || a.updatedAt > prev.updatedAt) byPerson.set(a.personId, a);
  }
  return [...byPerson.values()];
}

export interface OfferingAttendance {
  offeringId: ID;
  /** Meetings in the offering's schedule. */
  scheduledMeetings: number;
  /** Meetings with attendance or a "held" log saved. */
  meetingsRecorded: number;
  /** Meetings logged as not held (cancelled). */
  meetingsCancelled: number;
  present: number;
  /** Marks saved (present + absent) at meetings that were held. */
  marked: number;
  /** present ÷ marked over all held meetings; null when nothing was marked. */
  rate: number | null;
  walkIns: number;
  /** Every meeting that has something saved, by date. */
  meetings: MeetingAttendance[];
}

/** Attendance totals for one offering over every meeting that has a record. */
export function offeringAttendance(
  offering: Pick<Offering, 'id' | 'schedule'>, sessions: readonly SessionLog[], attendance: readonly Attendance[],
): OfferingAttendance {
  const dates = new Set<ISODate>();
  for (const s of sessions) if (s.offeringId === offering.id) dates.add(s.date);
  for (const a of attendance) if (a.offeringId === offering.id) dates.add(a.date);
  const meetings = [...dates].sort().map(d => meetingAttendance(offering.id, d, sessions, attendance));
  const held = meetings.filter(m => m.held !== false);
  const present = held.reduce((n, m) => n + m.present, 0);
  const marked = held.reduce((n, m) => n + m.present + m.absent, 0);
  return {
    offeringId: offering.id,
    scheduledMeetings: sessionDates(offering.schedule).length,
    meetingsRecorded: held.filter(m => m.recorded).length,
    meetingsCancelled: meetings.filter(m => m.held === false).length,
    present,
    marked,
    rate: marked > 0 ? present / marked : null,
    walkIns: held.reduce((n, m) => n + m.walkIns, 0),
    meetings,
  };
}

/** People who came without registering, over the logs given (optionally limited). */
export function walkInTotal(
  sessions: readonly SessionLog[],
  filter: { offeringIds?: ReadonlySet<ID>; from?: ISODate; to?: ISODate } = {},
): number {
  let total = 0;
  for (const s of sessions) {
    if (!s.held) continue;
    if (filter.offeringIds && !filter.offeringIds.has(s.offeringId)) continue;
    if (filter.from && s.date < filter.from) continue;
    if (filter.to && s.date > filter.to) continue;
    total += Math.max(0, s.walkInCount || 0);
  }
  return total;
}

/** "83%" or "No marks yet". */
export function formatRate(rate: number | null, empty = 'No marks yet'): string {
  return rate === null ? empty : `${Math.round(rate * 100)}%`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Saving a checklist
// ─────────────────────────────────────────────────────────────────────────────

export interface AttendanceChanges {
  inserts: NewRecord<Attendance>[];
  updates: { id: ID; present: boolean; expectedVersion: number }[];
  /** People whose saved mark already matches the checklist. */
  unchanged: number;
}

/**
 * The writes that make the saved marks for one meeting match `marks`
 * (person id → present). Records for people not in `marks` are left alone,
 * so somebody who has left the class keeps the mark they were given.
 */
export function attendanceChanges(
  offeringId: ID, date: ISODate, marks: ReadonlyMap<ID, boolean>, existing: readonly Attendance[],
): AttendanceChanges {
  const saved = new Map(latestMarks(existing.filter(a => a.offeringId === offeringId && a.date === date))
    .map(a => [a.personId, a]));
  const out: AttendanceChanges = { inserts: [], updates: [], unchanged: 0 };
  for (const [personId, present] of marks) {
    const cur = saved.get(personId);
    if (!cur) out.inserts.push({ offeringId, date, personId, present });
    else if (cur.present !== present) out.updates.push({ id: cur.id, present, expectedVersion: cur.version });
    else out.unchanged += 1;
  }
  return out;
}

/**
 * The meeting date to open first: today if the offering meets today, else
 * the next meeting, else the last one. null for "dates to be announced".
 */
export function defaultMeetingDate(dates: readonly ISODate[], today: ISODate): ISODate | null {
  if (dates.length === 0) return null;
  return dates.find(d => d >= today) ?? dates[dates.length - 1];
}
