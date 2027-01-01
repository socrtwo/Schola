/**
 * Every field a report can use, for each kind of record: all that is kept, and
 * figures worked out from it. See OwnFields for how completeness is enforced.
 */
import { meetingAttendance } from '../attendance';
import { accountOfPayment, financeRules, isMoveWithinBooks } from '../finance';
import type {
  Attendance, AppUser, AuditEntry, Award, Booking, CouncilDocument, DepositBatch, Enrollment, Expense, Host, ID, ISODate, Message, Offering, Payment,
  Person, Presenter, Registration, SessionLog, Term, Venue, Video,
} from '../model';
import { personName, personSortKey } from '../people';
import { ROLE_INFO, type Permission } from '../roles';
import { LAYOUT_LABELS, SETUP_STATUS_LABELS } from '../rooms';
import { describeSchedule, firstSessionDate, lastSessionDate, noMeetings, sessionDates, toDayNumber, weekdayOf } from '../schedule';
import { formatDate, formatPhone } from '../text';
import { localDay, type ReportContext } from './context';
import { entity, words, type Choice, type FieldDef, type FieldMap } from './field';
import type { TermFigures } from './figures';
import {
  ACTION_WORDS, AWARD_WORDS, BOOKING_WORDS, CHANNEL_WORDS, DOCUMENT_WORDS, EXPENSE_WORDS, KIND_WORDS, MEMBER_WORDS, MESSAGE_STATUS_WORDS, METHOD_WORDS,
  OFFERING_STATUS_WORDS, PLACE_WORDS, PURPOSE_WORDS, REGISTRATION_WORDS, SCHEDULE_WORDS, SOURCE_WORDS, TERM_STATUS_WORDS,
} from './words';

/** Private details of people: the same rule as people_visible in the database. */
const CONTACT: readonly Permission[] = ['people.viewContact'];
const EMAIL: readonly Permission[] = ['people.viewContact', 'people.viewEmail'];
/** Details of presenters: for those who look after them, pay them, or may see contact details. */
const PRESENTER_CONTACT: readonly Permission[] = ['presenters.edit', 'expenses.edit', 'people.viewContact'];
const HOST_CONTACT: readonly Permission[] = ['hosts.edit', 'people.viewContact'];

const INTERNAL = 'An internal number; what it points to has fields of its own.';
const IN_PARTS = 'Offered in parts, below.';

const phone = (p: string | undefined) => (p?.trim() ? formatPhone(p) : null);
const days = (from: ISODate | null, to: ISODate | null) => (from && to ? toDayNumber(to) - toDayNumber(from) : null);
const share = (part: number, whole: number) => (whole > 0 ? part / whole : null);
const list = (items: readonly (string | null | undefined)[]) => items.map(x => x?.trim()).filter(Boolean).join('; ') || null;
/** An old copied value may not be a real choice any more; it is then shown as it is. */
const kinds = (cx: ReportContext): Choice[] => (cx.settings?.offeringKinds ?? []).map(k => ({ value: k.key, label: k.label }));
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const weekdayWords = words(Object.fromEntries(WEEKDAYS.map((d, i) => [`${i}`, d])));
/** For counting people: a record merged into another counts as that one. */
const personCount = <T extends { personId: ID | null }>(label: string, otherwise?: (r: T, cx: ReportContext) => ID | null | undefined) => ({
  label, type: 'text' as const, countOnly: 'people',
  get: (r: T, cx: ReportContext) => { const id = r.personId ?? otherwise?.(r, cx); return id ? cx.personId(id) : null; },
});
const offeringCount: Pick<FieldDef<never>, 'label' | 'type' | 'countOnly'> = { label: 'Offering', type: 'text', countOnly: 'offerings' };

// ── People ──────────────────────────────────────────────────────────────────

const AGE_GROUPS = ['Under 18', '18 to 54', '55 to 64', '65 to 74', '75 to 84', '85 and over'];
export function ageOn(birth: ISODate | null | undefined, day: ISODate): number | null {
  if (!birth || birth > day) return null;
  const years = Number(day.slice(0, 4)) - Number(birth.slice(0, 4));
  return day.slice(5) >= birth.slice(5) ? years : years - 1;
}
const ageGroup = (age: number | null) => (age === null ? null
  : AGE_GROUPS[age < 18 ? 0 : age < 55 ? 1 : age < 65 ? 2 : age < 75 ? 3 : age < 85 ? 4 : 5]);
const PLACES = ['enrollments', 'offerings', 'terms'] as const;
const MARKS = ['attendance', 'sessions', 'offerings'] as const;
const PAID = ['payments', 'registrations'] as const;

export const PERSON = entity<Person>({
  firstName: { label: 'First name', type: 'text' },
  lastName: { label: 'Last name', type: 'text' },
  studentNumber: { label: 'Student ID', type: 'text' },
  email: { label: 'Email', type: 'text', any: EMAIL },
  phone: { label: 'Phone', type: 'text', any: CONTACT, get: p => phone(p.phone) },
  cellPhone: { label: 'Cell phone', type: 'text', any: CONTACT, get: p => phone(p.cellPhone) },
  building: { label: 'Building', type: 'text', any: CONTACT },
  unit: { label: 'Apartment or room', type: 'text', any: CONTACT },
  unlisted: { label: 'Left out of the online list', type: 'yesno', get: p => !!p.unlisted },
  street: { label: 'Street', type: 'text', any: CONTACT },
  city: { label: 'City', type: 'text', any: CONTACT },
  state: { label: 'State', type: 'text', any: CONTACT },
  zip: { label: 'ZIP code', type: 'text', any: CONTACT },
  birthDate: { label: 'Birth date', type: 'date', any: CONTACT },
  memberStatus: { label: 'Membership', type: 'choice', choices: words(MEMBER_WORDS) },
  memberSince: { label: 'Member since', type: 'date' },
  emergencyContactName: { label: 'Emergency contact', type: 'text', any: CONTACT },
  emergencyContactPhone: { label: 'Emergency contact’s phone', type: 'text', any: CONTACT, get: p => phone(p.emergencyContactPhone) },
  accessibilityNeeds: { label: 'Accessibility needs', type: 'longtext', any: CONTACT },
  contactPrefs: IN_PARTS,
  howHeard: { label: 'How they heard of the school', type: 'text' },
  notes: { label: 'Notes about the person', type: 'longtext', any: CONTACT },
  mergedIntoId: 'Merged records are left out; what belonged to them counts for the record they were merged into.',
  notDuplicateOfIds: INTERNAL,
  custom: 'Each custom field of the school is offered by itself.',
}, {
  name: {
    label: 'Name', type: 'text', get: p => personName(p) || '(no name)', order: personSortKey, same: p => p.id,
    tell: p => (p.studentNumber ? `student ID ${p.studentNumber}` : `added ${formatDate(p.createdAt.slice(0, 10))}`),
  },
  lastFirst: {
    label: 'Name, last name first', type: 'text', get: p => [p.lastName, p.firstName].map(x => x.trim()).filter(Boolean).join(', ') || '(no name)',
    order: personSortKey, same: p => p.id,
    tell: p => (p.studentNumber ? `student ID ${p.studentNumber}` : `added ${formatDate(p.createdAt.slice(0, 10))}`),
  },
  home: { label: 'Building and apartment', type: 'text', any: CONTACT, get: p => [p.building, p.unit].map(x => x?.trim()).filter(Boolean).join(' ') || null },
  address: {
    label: 'Full address', type: 'text', any: CONTACT,
    get: p => [p.street, p.city, [p.state, p.zip].filter(Boolean).join(' ')].map(x => x?.trim()).filter(Boolean).join(', ') || null,
  },
  age: { label: 'Age today', type: 'number', any: CONTACT, get: (p, cx) => ageOn(p.birthDate, cx.today) },
  ageGroup: {
    label: 'Age group', type: 'choice', any: CONTACT, choices: () => AGE_GROUPS.map(value => ({ value, label: value })),
    get: (p, cx) => ageGroup(ageOn(p.birthDate, cx.today)),
  },
  wantsEmail: { label: 'May be emailed', type: 'yesno', get: p => p.contactPrefs.email },
  wantsNews: { label: 'Gets the weekly email', type: 'yesno', get: p => p.contactPrefs.email && p.contactPrefs.weekly !== false },
  wantsTexts: { label: 'May be sent text messages', type: 'yesno', get: p => p.contactPrefs.sms },
  wantsMail: { label: 'May be sent letters', type: 'yesno', get: p => p.contactPrefs.mail },
  hasEmail: { label: 'Has an email address', type: 'yesno', any: EMAIL, get: p => !!p.email?.trim() },
  places: { label: 'Places held, all terms', type: 'count', adds: true, needs: ['enrollments'], get: (p, cx) => cx.facts(p.id).places },
  registrations: { label: 'Registrations, all terms', type: 'count', adds: true, needs: ['registrations'], get: (p, cx) => cx.facts(p.id).registrations },
  termCount: { label: 'Terms taken part in', type: 'count', needs: PLACES, get: (p, cx) => cx.facts(p.id).terms.length },
  firstTerm: {
    label: 'First term', type: 'text', needs: PLACES, get: (p, cx) => cx.facts(p.id).terms[0]?.name ?? null,
    order: (p, cx) => cx.termRank(cx.facts(p.id).terms[0]),
  },
  latestTerm: {
    label: 'Latest term', type: 'text', needs: PLACES, get: (p, cx) => cx.facts(p.id).terms.slice(-1)[0]?.name ?? null,
    order: (p, cx) => cx.termRank(cx.facts(p.id).terms.at(-1)),
  },
  hasPlaceNow: {
    label: 'Has a place in the current term', type: 'yesno', needs: PLACES,
    get: (p, cx) => { const now = cx.currentTerm(); return !!now && cx.facts(p.id).terms.some(t => t.id === now.id); },
  },
  attended: { label: 'Meetings attended, all terms', type: 'count', adds: true, needs: MARKS, get: (p, cx) => cx.facts(p.id).present },
  attendanceRate: { label: 'Attendance rate, all terms', type: 'percent', needs: MARKS, get: (p, cx) => share(cx.facts(p.id).present, cx.facts(p.id).marked) },
  paid: { label: 'Paid, all terms', type: 'money', adds: true, needs: PAID, get: (p, cx) => cx.facts(p.id).paidCents },
  donated: { label: 'Donated, all terms', type: 'money', adds: true, needs: PAID, get: (p, cx) => cx.facts(p.id).donatedCents },
});

// ── Terms ───────────────────────────────────────────────────────────────────

const figure = (label: string, key: keyof TermFigures, type: FieldDef<Term>['type'], needs: FieldDef<Term>['needs'], adds = true): FieldDef<Term> =>
  ({ label, type, adds, needs, get: (t, cx) => cx.termFigures(t.id)[key] });

export const TERM = entity<Term>({
  name: { label: 'Term', type: 'text', order: (t, cx) => cx.termRank(t), same: t => t.id, tell: t => t.code },
  code: { label: 'Term code', type: 'text' },
  sequence: { label: 'Term number', type: 'number' },
  startDate: { label: 'Term starts', type: 'date' },
  endDate: { label: 'Term ends', type: 'date' },
  registrationOpens: { label: 'Registration opens', type: 'date' },
  registrationCloses: { label: 'Registration closes', type: 'date', blank: 'No deadline' },
  status: { label: 'Term status', type: 'choice', choices: words(TERM_STATUS_WORDS) },
  notes: { label: 'Notes about the term', type: 'longtext' },
}, {
  year: { label: 'Year the term starts', type: 'text', get: t => t.startDate?.slice(0, 4) ?? null },
});

/** Figures of a whole term, for reports with one line per term. */
export const TERM_FIGURES: FieldMap<Term> = {
  offerings: figure('Offerings', 'offerings', 'count', ['offerings']),
  registrations: figure('Registrations', 'registrations', 'count', ['registrations', 'enrollments', 'offerings']),
  places: figure('Places taken', 'placesTaken', 'count', ['enrollments', 'offerings']),
  waitlisted: figure('Waitlisted', 'waitlisted', 'count', ['enrollments', 'offerings']),
  people: figure('Different people', 'people', 'count', ['enrollments', 'offerings'], false),
  meetingsHeld: figure('Meetings held', 'meetingsHeld', 'count', MARKS),
  attendanceRate: figure('Attendance rate', 'attendanceRate', 'percent', MARKS, false),
  walkIns: figure('Walk-ins', 'walkIns', 'count', MARKS),
  received: figure('Money received', 'receivedCents', 'money', ['payments', 'registrations', 'enrollments', 'offerings']),
  owed: figure('Still owed', 'owedCents', 'money', ['payments', 'registrations', 'enrollments', 'offerings']),
  spent: {
    label: 'Expenses', type: 'money', adds: true, needs: ['expenses', 'offerings'],
    get: (t, cx) => cx.all('expenses').filter(e => cx.expenseTermId(e) === t.id).reduce((n, e) => n + e.amountCents, 0),
  },
};

// ── Offerings ───────────────────────────────────────────────────────────────

const GRID = ['enrollments', 'presenters', 'hosts'] as const;
const DOOR = [...GRID, 'sessions'] as const;
const dayOf = (o: Offering) => { const d = firstSessionDate(o.schedule); return d ? weekdayOf(d) : null; };
const at = (o: Offering, which: 'start' | 'end') => (o.schedule.kind === 'tba' ? null : o.schedule[which]);

export const OFFERING = entity<Offering>({
  termId: INTERNAL,
  number: { label: 'Offering number', type: 'text' },
  title: { label: 'Title', type: 'text', same: o => o.id, tell: o => (o.number.trim() ? `number ${o.number.trim()}` : 'no number') },
  subtitle: { label: 'Subtitle', type: 'text' },
  description: { label: 'Description', type: 'longtext' },
  catalogBlurb: { label: 'Short text for the catalog', type: 'longtext' },
  kind: { label: 'Kind of offering', type: 'choice', choices: kinds },
  category: { label: 'Category', type: 'text' },
  status: { label: 'Offering status', type: 'choice', choices: words(OFFERING_STATUS_WORDS) },
  presenterIds: 'Offered as the presenters’ names and biographies, below.',
  hostId: INTERNAL,
  venueId: INTERNAL,
  locationNote: { label: 'Note about the place', type: 'text' },
  schedule: IN_PARTS,
  topics: { label: 'Subjects of the meetings', type: 'longtext', get: o => o.topics?.map(t => [formatDate(t.date), t.title, t.speaker].filter(Boolean).join(' · ')).join('\n') || null },
  capacity: { label: 'Enrollment maximum', type: 'count', adds: true, blank: 'No limit' },
  minimum: { label: 'Enrollment minimum', type: 'count', adds: true, blank: 'Not decided', get: o => o.minimum ?? null },
  feeCents: { label: 'Price', type: 'money' },
  memberFeeCents: { label: 'Member price', type: 'money', get: o => o.memberFeeCents ?? o.feeCents },
  doorPriceCents: { label: 'Door price', type: 'money', blank: 'No door admission' },
  presenterFeeCents: { label: 'Planned presenter pay', type: 'money', adds: true },
  otherCostCents: { label: 'Other planned costs', type: 'money', adds: true },
  registrationCloses: { label: 'Own registration deadline', type: 'date' },
  imageUrl: { label: 'Picture link', type: 'text' },
  imageAttachmentId: INTERNAL,
  imageCredit: { label: 'Picture credit', type: 'text' },
  catalogOrder: { label: 'Place in the catalog', type: 'number' },
  featured: { label: 'Featured', type: 'yesno', get: o => !!o.featured },
  setup: IN_PARTS,
  poster: IN_PARTS,
  custom: 'Each custom field of the school is offered by itself.',
}, {
  name: {
    label: 'Number and title', type: 'text', get: o => (o.number.trim() ? `${o.number.trim()} · ${o.title}` : o.title), same: o => o.id,
    tell: (o, cx) => cx.find('terms', o.termId)?.name ?? 'no term', order: o => `${o.number.trim() || '\uffff'} ${o.title}`,
  },
  presenters: { label: 'Presenters', type: 'text', needs: ['presenters'], get: (o, cx) => list(o.presenterIds.map(id => cx.find('presenters', id)?.name)) },
  presenterBios: { label: 'Presenters’ biographies', type: 'longtext', needs: GRID, get: (o, cx) => cx.grid(o.id)?.presenterBios || null },
  schedule: { label: 'When it meets', type: 'text', get: o => describeSchedule(o.schedule) },
  scheduleKind: { label: 'How often it meets', type: 'choice', choices: words(SCHEDULE_WORDS), get: o => (noMeetings(o.schedule) ? 'none' : o.schedule.kind) },
  firstMeeting: { label: 'First meeting', type: 'date', get: o => firstSessionDate(o.schedule) },
  lastMeeting: { label: 'Last meeting', type: 'date', get: o => lastSessionDate(o.schedule) },
  meetings: { label: 'Meetings planned', type: 'count', adds: true, get: o => sessionDates(o.schedule).length },
  weekday: {
    label: 'Day of the week', type: 'choice', choices: weekdayWords, get: o => { const d = dayOf(o); return d === null ? null : `${d}`; },
    help: 'The weekday of the first meeting.',
  },
  startTime: { label: 'Starts at', type: 'time', get: o => at(o, 'start') },
  endTime: { label: 'Ends at', type: 'time', get: o => at(o, 'end') },

  enrolled: { label: 'Enrolled', type: 'count', adds: true, needs: ['enrollments'], get: (o, cx) => cx.countPlaces(o.id, 'enrolled') },
  waitlisted: { label: 'Waitlisted', type: 'count', adds: true, needs: ['enrollments'], get: (o, cx) => cx.countPlaces(o.id, 'waitlisted') },
  cancelledPlaces: { label: 'Places given up', type: 'count', adds: true, needs: ['enrollments'], get: (o, cx) => cx.countPlaces(o.id, 'cancelled') },
  placesLeft: {
    label: 'Places left', type: 'count', adds: true, needs: ['enrollments'], blank: 'No limit',
    get: (o, cx) => (o.capacity === null ? null : Math.max(0, o.capacity - cx.countPlaces(o.id, 'enrolled'))),
  },
  fillRate: {
    label: 'How full', type: 'percent', needs: ['enrollments'], blank: 'No limit',
    get: (o, cx) => (o.capacity ? cx.countPlaces(o.id, 'enrolled') / o.capacity : null),
  },
  full: { label: 'Full', type: 'yesno', needs: ['enrollments'], get: (o, cx) => o.capacity !== null && cx.countPlaces(o.id, 'enrolled') >= o.capacity },

  meetingsHeld: { label: 'Meetings recorded', type: 'count', adds: true, needs: ['sessions', 'attendance'], get: (o, cx) => cx.attendanceOf(o).meetingsRecorded },
  meetingsCalledOff: { label: 'Meetings called off', type: 'count', adds: true, needs: ['sessions', 'attendance'], get: (o, cx) => cx.attendanceOf(o).meetingsCancelled },
  present: { label: 'Attendances', type: 'count', adds: true, needs: ['sessions', 'attendance'], get: (o, cx) => cx.attendanceOf(o).present, help: 'Registered people marked present, added up over the meetings.' },
  marked: { label: 'Attendance marks', type: 'count', adds: true, needs: ['sessions', 'attendance'], get: (o, cx) => cx.attendanceOf(o).marked, help: 'Marked present or absent, added up over the meetings.' },
  attendanceRate: { label: 'Attendance rate', type: 'percent', needs: ['sessions', 'attendance'], blank: 'No marks yet', get: (o, cx) => cx.attendanceOf(o).rate },
  walkIns: { label: 'Walk-ins', type: 'count', adds: true, needs: DOOR, get: (o, cx) => cx.grid(o.id)?.walkIns ?? null },
  doorPayers: { label: 'Number paying at the door', type: 'count', adds: true, needs: DOOR, get: (o, cx) => cx.grid(o.id)?.doorPayers ?? null },
  totalAttending: { label: 'Total attending', type: 'count', adds: true, needs: [...DOOR, 'attendance'], get: (o, cx) => cx.grid(o.id)?.totalAttending ?? null, help: 'Attendances and walk-ins, added up over the meetings.' },

  registrationIncome: { label: 'Registration income', type: 'money', adds: true, needs: GRID, get: (o, cx) => cx.grid(o.id)?.registrationIncomeCents ?? null, help: 'What the people enrolled were charged.' },
  doorIncome: { label: 'Door income', type: 'money', adds: true, needs: DOOR, get: (o, cx) => cx.grid(o.id)?.doorIncomeCents ?? null, help: 'Number paying at the door times the door price.' },
  income: {
    label: 'Income', type: 'money', adds: true, needs: DOOR,
    get: (o, cx) => { const g = cx.grid(o.id); return g && g.doorIncomeCents !== null ? g.registrationIncomeCents + g.doorIncomeCents : null; },
  },
  presenterPay: { label: 'Presenter’s remuneration', type: 'money', adds: true, needs: [...GRID, 'expenses'], get: (o, cx) => cx.grid(o.id)?.presenterPayCents ?? null, help: 'What was recorded as presenter fees; until then, the planned pay.' },
  otherExpenses: { label: 'Other expenses recorded', type: 'money', adds: true, needs: [...GRID, 'expenses'], get: (o, cx) => cx.grid(o.id)?.expensesCents ?? null },
  costs: {
    label: 'Costs', type: 'money', adds: true, needs: [...GRID, 'expenses'],
    get: (o, cx) => { const g = cx.grid(o.id); return g && g.expensesCents !== null ? g.presenterPayCents + g.otherCostCents + g.expensesCents : null; },
  },
  profit: { label: 'Profit or loss', type: 'money', adds: true, needs: [...DOOR, 'expenses'], get: (o, cx) => cx.grid(o.id)?.profitCents ?? null },

  roomLayout: { label: 'Room layout', type: 'choice', choices: words(LAYOUT_LABELS), get: o => o.setup?.layout ?? null },
  chairs: { label: 'Chairs', type: 'count', adds: true, get: o => o.setup?.chairs ?? null },
  tables: { label: 'Tables', type: 'count', adds: true, get: o => o.setup?.tables ?? null },
  equipment: { label: 'Equipment', type: 'text', get: o => list(o.setup?.equipment ?? []) },
  setupInstructions: { label: 'Instructions for the room', type: 'longtext', get: o => o.setup?.instructions?.trim() || null },
  readyBy: { label: 'Room ready by', type: 'time', get: o => o.setup?.readyBy ?? null },
  setupStatus: { label: 'Room setup status', type: 'choice', choices: words(SETUP_STATUS_LABELS), get: o => o.setup?.status ?? null },
  posterStatus: { label: 'Poster', type: 'choice', choices: words({ asked: 'Waiting for approval', approved: 'Approved', changes: 'Changes asked for' }), get: o => o.poster?.status ?? null },
  posterBy: { label: 'Poster decided by', type: 'text', get: o => o.poster?.byName?.trim() || null },
  posterOn: { label: 'Poster decided on', type: 'date', get: o => o.poster?.on ?? null },
  posterNote: { label: 'Note about the poster', type: 'longtext', get: o => o.poster?.note?.trim() || null },
});

// ── Registrations and places ────────────────────────────────────────────────

const NEW_WORDS = { new: 'New this term', returning: 'Has been here before' };
function newness(personId: ID, termId: ID | null, cx: ReportContext): string | null {
  const first = cx.facts(personId).terms[0];
  if (!termId || !first) return null;
  return first.id === termId ? 'new' : 'returning';
}
const REG_ACCOUNT = ['payments'] as const;

export const REGISTRATION = entity<Registration>({
  personId: personCount<Registration>('Person who registered'),
  termId: INTERNAL,
  source: { label: 'How it came in', type: 'choice', choices: words(SOURCE_WORDS) },
  status: { label: 'Registration status', type: 'choice', choices: words(REGISTRATION_WORDS) },
  confirmationCode: { label: 'Confirmation code', type: 'text' },
  submittedAt: { label: 'Registered on', type: 'moment' },
  enteredByUserId: { label: 'Entered by', type: 'text', needs: ['users'], get: (r, cx) => cx.find('users', r.enteredByUserId)?.displayName ?? null },
  totalCents: { label: 'Total charged', type: 'money', adds: true },
  confirmation: IN_PARTS,
  notes: { label: 'Notes about the registration', type: 'longtext' },
  custom: 'Each custom field of the school is offered by itself.',
}, {
  places: { label: 'Offerings chosen', type: 'count', adds: true, needs: ['enrollments'], get: (r, cx) => cx.placesOf(r.id).filter(e => e.status !== 'cancelled').length },
  choices: {
    label: 'Titles chosen', type: 'text', needs: ['enrollments', 'offerings'],
    get: (r, cx) => list(cx.placesOf(r.id).filter(e => e.status !== 'cancelled').map(e => cx.find('offerings', e.offeringId)?.title)),
  },
  paid: { label: 'Paid', type: 'money', adds: true, needs: REG_ACCOUNT, get: (r, cx) => cx.account(r.id)?.netPaidCents ?? null, help: 'Registration and late fees received, less refunds.' },
  balance: { label: 'Balance', type: 'money', adds: true, needs: REG_ACCOUNT, get: (r, cx) => cx.account(r.id)?.balanceCents ?? null, help: 'Above zero: still owed. Below zero: a credit.' },
  owes: { label: 'Money still owed', type: 'yesno', needs: REG_ACCOUNT, get: (r, cx) => (cx.account(r.id)?.balanceCents ?? 0) > 0 },
  newness: {
    label: 'New or returning', type: 'choice', needs: PLACES, choices: words(NEW_WORDS), get: (r, cx) => newness(r.personId, cx.registrationTermId(r), cx),
    help: 'New: no place in an earlier term that Schola knows of.',
  },
  week: {
    label: 'Week of registration', type: 'number', fill: true, needs: ['terms', 'enrollments', 'offerings'],
    get: (r, cx) => { const d = days(cx.registrationOpened(cx.registrationTermId(r)), localDay(r.submittedAt)); return d === null ? null : Math.max(0, Math.floor(d / 7)) + 1; },
    help: 'Week 1 starts the day registration opens for the term; without that date, the day of the first registration.',
  },
  daysBeforeStart: {
    label: 'Days before the term starts', type: 'number', needs: ['terms', 'enrollments', 'offerings'],
    get: (r, cx) => days(localDay(r.submittedAt), cx.find('terms', cx.registrationTermId(r))?.startDate ?? null),
  },
  emailedAt: { label: 'Confirmation emailed', type: 'moment', get: r => r.confirmation.emailedAt },
  textedAt: { label: 'Confirmation sent by text message', type: 'moment', get: r => r.confirmation.textedAt },
  mailedAt: { label: 'Confirmation mailed', type: 'moment', get: r => r.confirmation.mailedAt },
  printedAt: { label: 'Confirmation printed', type: 'moment', get: r => r.confirmation.printedAt },
  confirmed: { label: 'Any confirmation sent', type: 'yesno', get: r => Object.values(r.confirmation).some(Boolean) },
});

const marksOfPlace = (e: Enrollment, cx: ReportContext) => {
  const off = new Set(cx.meetingsOf(e.offeringId).filter(m => !m.held).map(m => m.date));
  const mine = cx.marksOf(e.offeringId).filter(a => !off.has(a.date) && cx.personId(a.personId) === cx.personId(e.personId));
  return { marked: mine.length, present: mine.filter(a => a.present).length };
};

export const PLACE = entity<Enrollment>({
  registrationId: INTERNAL,
  personId: personCount<Enrollment>('Person holding the place'),
  offeringId: offeringCount,
  priceCents: { label: 'Price charged', type: 'money', adds: true },
  status: { label: 'Place', type: 'choice', choices: words(PLACE_WORDS) },
  waitlistPosition: { label: 'Position on the waitlist', type: 'number' },
  custom: 'Each custom field of the school is offered by itself.',
}, {
  newness: {
    label: 'New or returning', type: 'choice', needs: PLACES, choices: words(NEW_WORDS), get: (e, cx) => newness(e.personId, cx.offeringTermId(e.offeringId), cx),
    help: 'New: no place in an earlier term that Schola knows of.',
  },
  attended: { label: 'Meetings attended', type: 'count', adds: true, needs: ['attendance', 'sessions'], get: (e, cx) => marksOfPlace(e, cx).present },
  missed: { label: 'Meetings missed', type: 'count', adds: true, needs: ['attendance', 'sessions'], get: (e, cx) => { const m = marksOfPlace(e, cx); return m.marked - m.present; } },
  attendanceRate: { label: 'Attendance rate', type: 'percent', needs: ['attendance', 'sessions'], get: (e, cx) => { const m = marksOfPlace(e, cx); return share(m.present, m.marked); } },
  neverCame: {
    label: 'Never came', type: 'yesno', needs: ['attendance', 'sessions'], get: (e, cx) => { const m = marksOfPlace(e, cx); return m.marked > 0 && m.present === 0; },
    help: 'Marked absent at every meeting for which attendance was taken.',
  },
});

// ── Meetings ────────────────────────────────────────────────────────────────

export const MARK = entity<Attendance>({
  offeringId: offeringCount,
  date: { label: 'Date of the meeting', type: 'date' },
  personId: personCount<Attendance>('Person marked'),
  present: { label: 'Present', type: 'yesno' },
});

const meetingFigures = (s: SessionLog, cx: ReportContext) => meetingAttendance(s.offeringId, s.date, cx.meetingsOf(s.offeringId), cx.marksOf(s.offeringId));
export const MEETING = entity<SessionLog>({
  offeringId: offeringCount,
  date: { label: 'Date of the meeting', type: 'date' },
  held: { label: 'Held', type: 'yesno' },
  walkInCount: { label: 'Walk-ins', type: 'count', adds: true, get: s => (s.held ? s.walkInCount : 0) },
  notes: { label: 'Notes about the meeting', type: 'longtext' },
  calledOffReason: { label: 'Why it was called off', type: 'text' },
  recordedByUserId: { label: 'Recorded by', type: 'text', needs: ['users'], get: (s, cx) => cx.find('users', s.recordedByUserId)?.displayName ?? null },
}, {
  present: { label: 'Present', type: 'count', adds: true, needs: ['attendance'], get: (s, cx) => meetingFigures(s, cx).present },
  absent: { label: 'Absent', type: 'count', adds: true, needs: ['attendance'], get: (s, cx) => meetingFigures(s, cx).absent },
  rate: { label: 'Attendance rate', type: 'percent', needs: ['attendance'], blank: 'No marks', get: (s, cx) => meetingFigures(s, cx).rate },
});

// ── Money ───────────────────────────────────────────────────────────────────

const isCorrection = (p: Payment) => !!p.reversesPaymentId || isMoveWithinBooks(p);
export const PAYMENT = entity<Payment>({
  personId: { ...personCount<Payment>('Person who paid', (p, cx) => cx.find('registrations', p.registrationId)?.personId), needs: ['registrations'] },
  registrationId: INTERNAL,
  offeringId: offeringCount,
  termId: INTERNAL,
  kind: { label: 'What it was for', type: 'choice', choices: words(KIND_WORDS) },
  method: { label: 'Way of paying', type: 'choice', choices: words(METHOD_WORDS) },
  amountCents: { label: 'Amount', type: 'money', adds: true },
  receivedOn: { label: 'Received on', type: 'date' },
  checkNumber: { label: 'Check number', type: 'text' },
  reference: { label: 'Reference', type: 'text' },
  batchId: INTERNAL,
  recordedByUserId: { label: 'Recorded by', type: 'text', needs: ['users'], get: (p, cx) => cx.find('users', p.recordedByUserId)?.displayName ?? null },
  notes: { label: 'Notes about the payment', type: 'longtext' },
  reversesPaymentId: { label: 'Correcting entry', type: 'yesno', get: isCorrection, help: 'Cancels out another entry, or moves money within the books.' },
  fund: { label: 'Fund', type: 'text', get: (p, cx) => cx.paymentFund(p) },
  thankedOn: { label: 'Donor thanked on', type: 'date' },
  thankedBy: { label: 'Donor thanked by', type: 'text' },
}, {
  account: { label: 'Bank account', type: 'text', get: (p, cx) => accountOfPayment(p, financeRules(cx.settings)) },
});

export const EXPENSE = entity<Expense>({
  offeringId: INTERNAL,
  termId: INTERNAL,
  presenterId: INTERNAL,
  kind: { label: 'Kind of expense', type: 'choice', choices: words(EXPENSE_WORDS) },
  payee: { label: 'Paid to', type: 'text' },
  amountCents: { label: 'Amount', type: 'money', adds: true },
  paidOn: { label: 'Paid on', type: 'date', blank: 'Not paid yet' },
  method: { label: 'Way of paying', type: 'choice', choices: words(METHOD_WORDS) },
  checkNumber: { label: 'Check number', type: 'text' },
  notes: { label: 'Notes about the expense', type: 'longtext' },
  fund: { label: 'Fund', type: 'text', get: (e, cx) => cx.expenseFund(e) },
  voucherDate: { label: 'Date of the invoice', type: 'date' },
  voucherNumber: { label: 'Number of the invoice', type: 'text' },
}, {
  paid: { label: 'Paid', type: 'yesno', get: e => !!e.paidOn },
});

const inBatch = (b: DepositBatch, cx: ReportContext, only?: 'check' | 'cash') => cx.paymentsInBatch(b.id).filter(p => !only || p.method === only);
const add = (payments: readonly Payment[]) => payments.reduce((n, p) => n + p.amountCents, 0);
export const BATCH = entity<DepositBatch>({
  label: { label: 'Batch', type: 'text', same: b => b.id, tell: b => formatDate(b.preparedAt.slice(0, 10)) },
  preparedByName: { label: 'Prepared by', type: 'text' },
  preparedAt: { label: 'Prepared on', type: 'moment' },
  depositedOn: { label: 'Deposited on', type: 'date', blank: 'Not deposited yet' },
  countedCents: { label: 'Counted', type: 'money', adds: true },
  notes: { label: 'Notes about the batch', type: 'longtext' },
}, {
  payments: { label: 'Payments in it', type: 'count', adds: true, needs: ['payments'], get: (b, cx) => inBatch(b, cx).length },
  total: { label: 'Total of its payments', type: 'money', adds: true, needs: ['payments'], get: (b, cx) => add(inBatch(b, cx)) },
  checks: { label: 'In checks', type: 'money', adds: true, needs: ['payments'], get: (b, cx) => add(inBatch(b, cx, 'check')) },
  cash: { label: 'In cash', type: 'money', adds: true, needs: ['payments'], get: (b, cx) => add(inBatch(b, cx, 'cash')) },
  difference: {
    label: 'Counted less total', type: 'money', adds: true, needs: ['payments'],
    get: (b, cx) => (b.countedCents === null || b.countedCents === undefined ? null : b.countedCents - add(inBatch(b, cx))),
  },
});

// ── Presenters, hosts, venues ───────────────────────────────────────────────

const real = (offerings: readonly Offering[]) => offerings.filter(o => o.status === 'published' || o.status === 'archived');
export const PRESENTER = entity<Presenter>({
  name: { label: 'Presenter', type: 'text', same: p => p.id, tell: p => p.email ?? `added ${formatDate(p.createdAt.slice(0, 10))}`, order: p => (p.sortName?.trim() || p.name).toLowerCase() },
  sortName: { label: 'Name for alphabetical lists', type: 'text' },
  bio: { label: 'Biography', type: 'longtext' },
  photoUrl: { label: 'Photo link', type: 'text' },
  photoAttachmentId: INTERNAL,
  email: { label: 'Email', type: 'text', any: PRESENTER_CONTACT },
  phone: { label: 'Phone', type: 'text', any: PRESENTER_CONTACT, get: p => phone(p.phone) },
  street: { label: 'Street', type: 'text', any: PRESENTER_CONTACT },
  city: { label: 'City', type: 'text', any: PRESENTER_CONTACT },
  state: { label: 'State', type: 'text', any: PRESENTER_CONTACT },
  zip: { label: 'ZIP code', type: 'text', any: PRESENTER_CONTACT },
  website: { label: 'Website', type: 'text' },
  defaultFeeCents: { label: 'Usual fee', type: 'money' },
  taxFormOnFile: { label: 'Tax form on file', type: 'yesno' },
  notes: { label: 'Notes about the presenter', type: 'longtext', any: PRESENTER_CONTACT },
  active: { label: 'Active', type: 'yesno' },
  custom: 'Each custom field of the school is offered by itself.',
}, {
  offerings: { label: 'Offerings, all terms', type: 'count', adds: true, needs: ['offerings'], get: (p, cx) => real(cx.offeringsOfPresenter(p.id)).length },
  enrolled: {
    label: 'People enrolled with them, all terms', type: 'count', adds: true, needs: ['offerings', 'enrollments'],
    get: (p, cx) => real(cx.offeringsOfPresenter(p.id)).reduce((n, o) => n + cx.countPlaces(o.id, 'enrolled'), 0),
  },
  paid: {
    label: 'Paid to them, all years', type: 'money', adds: true, needs: ['expenses'],
    get: (p, cx) => cx.all('expenses').filter(e => e.presenterId === p.id && e.paidOn).reduce((n, e) => n + e.amountCents, 0),
  },
});

export const HOST = entity<Host>({
  name: { label: 'Host', type: 'text', same: h => h.id },
  kind: { label: 'Kind of host', type: 'choice', choices: words({ organization: 'Organization', person: 'Person' }) },
  contactName: { label: 'Contact person', type: 'text', any: HOST_CONTACT },
  email: { label: 'Email', type: 'text', any: HOST_CONTACT },
  phone: { label: 'Phone', type: 'text', any: HOST_CONTACT, get: h => phone(h.phone) },
  notes: { label: 'Notes about the host', type: 'longtext', any: HOST_CONTACT },
  active: { label: 'Active', type: 'yesno' },
}, {
  offerings: { label: 'Offerings, all terms', type: 'count', adds: true, needs: ['offerings'], get: (h, cx) => real(cx.offeringsAt('hostId', h.id)).length },
});

export const VENUE = entity<Venue>({
  name: { label: 'Venue', type: 'text' },
  room: { label: 'Room', type: 'text' },
  street: { label: 'Street', type: 'text' },
  city: { label: 'City', type: 'text' },
  state: { label: 'State', type: 'text' },
  zip: { label: 'ZIP code', type: 'text' },
  capacity: { label: 'Seats', type: 'count' },
  accessibilityNotes: { label: 'Accessibility', type: 'longtext' },
  directions: { label: 'Directions', type: 'longtext' },
  active: { label: 'Active', type: 'yesno' },
}, {
  place: { label: 'Venue and room', type: 'text', same: v => v.id, get: v => [v.name, v.room].map(x => x?.trim()).filter(Boolean).join(', ') || null },
  offerings: { label: 'Offerings, all terms', type: 'count', adds: true, needs: ['offerings'], get: (v, cx) => real(cx.offeringsAt('venueId', v.id)).length },
  meetings: {
    label: 'Meetings planned, all terms', type: 'count', adds: true, needs: ['offerings'],
    get: (v, cx) => real(cx.offeringsAt('venueId', v.id)).reduce((n, o) => n + sessionDates(o.schedule).length, 0),
  },
});

// ── Planning, council, awards, recordings ───────────────────────────────────

export const BOOKING = entity<Booking>({
  termId: INTERNAL,
  title: { label: 'Title', type: 'text' },
  kind: { label: 'Kind of offering', type: 'choice', choices: kinds },
  category: { label: 'Category', type: 'text' },
  date: { label: 'Date', type: 'date', blank: 'No date yet' },
  start: { label: 'Starts at', type: 'time' },
  end: { label: 'Ends at', type: 'time' },
  venueId: INTERNAL,
  presenterId: INTERNAL,
  presenterName: { label: 'Presenter', type: 'text' },
  presenterEmail: { label: 'Presenter’s email', type: 'text' },
  presenterPhone: { label: 'Presenter’s phone', type: 'text', get: b => phone(b.presenterPhone) },
  abstract: { label: 'Description', type: 'longtext' },
  bio: { label: 'About the presenter', type: 'longtext' },
  honorariumCents: { label: 'Honorarium asked', type: 'money', adds: true },
  honorariumAuthorizedOn: { label: 'Honorarium authorized on', type: 'date', blank: 'Not authorized' },
  honorariumAuthorizedBy: { label: 'Honorarium authorized by', type: 'text' },
  hostId: INTERNAL,
  notes: { label: 'Notes', type: 'longtext' },
  bookedByUserId: INTERNAL,
  bookedByName: { label: 'Booked by', type: 'text' },
  status: { label: 'Booking status', type: 'choice', choices: words(BOOKING_WORDS) },
  decidedOn: { label: 'Decided on', type: 'date' },
  decidedBy: { label: 'Decided by', type: 'text' },
  decisionNote: { label: 'Note about the decision', type: 'longtext' },
  offeringId: INTERNAL,
});

export const AWARD = entity<Award>({
  year: { label: 'Year of the award', type: 'text', get: a => String(a.year) },
  applicantName: { label: 'Applicant', type: 'text', same: a => a.id, tell: a => a.college },
  email: { label: 'Email', type: 'text' },
  phone: { label: 'Phone', type: 'text', get: a => phone(a.phone) },
  affiliation: { label: 'Works at or belongs to', type: 'text' },
  college: { label: 'College', type: 'text' },
  program: { label: 'Program of study', type: 'text' },
  statement: { label: 'Statement', type: 'longtext' },
  interviewNotes: { label: 'Interview notes', type: 'longtext' },
  status: { label: 'Application status', type: 'choice', choices: words(AWARD_WORDS) },
  amountCents: { label: 'Amount awarded', type: 'money', adds: true },
  approvedOn: { label: 'Amount approved on', type: 'date' },
  payouts: IN_PARTS,
}, {
  paid: { label: 'Paid out', type: 'money', adds: true, get: a => a.payouts.reduce((n, p) => n + p.amountCents, 0) },
  left: { label: 'Left to pay', type: 'money', adds: true, get: a => (a.amountCents === null ? null : a.amountCents - a.payouts.reduce((n, p) => n + p.amountCents, 0)) },
  paidTo: { label: 'Paid to', type: 'text', get: a => list([...new Set(a.payouts.map(p => p.paidTo))]) },
  paidOn: { label: 'Last paid on', type: 'date', get: a => [...a.payouts].map(p => p.on).sort().pop() ?? null },
  paymentReferences: { label: 'Payment references', type: 'text', get: a => list(a.payouts.map(p => p.reference)) },
});

export const DOCUMENT = entity<CouncilDocument>({
  title: { label: 'Title', type: 'text' },
  kind: { label: 'Kind of record', type: 'choice', choices: words(DOCUMENT_WORDS) },
  date: { label: 'Date', type: 'date' },
  body: { label: 'Text', type: 'longtext' },
  link: { label: 'Web address', type: 'text' },
  keptAt: { label: 'Where the paper is kept', type: 'text' },
  status: { label: 'Status', type: 'choice', choices: words({ draft: 'Draft', final: 'Final' }) },
});

export const VIDEO = entity<Video>({
  title: { label: 'Title', type: 'text' },
  presenterName: { label: 'Presenter', type: 'text' },
  description: { label: 'Description', type: 'longtext' },
  url: { label: 'Web address', type: 'text' },
  recordedOn: { label: 'Recorded on', type: 'date' },
  offeringId: INTERNAL,
  termId: INTERNAL,
  permissionOnFile: { label: 'Presenter’s permission on file', type: 'yesno' },
  published: { label: 'On the website', type: 'yesno' },
});

// ── Messages, accounts, audit trail ─────────────────────────────────────────

export const MESSAGE = entity<Message>({
  channel: { label: 'Sent as', type: 'choice', choices: words(CHANNEL_WORDS) },
  purpose: { label: 'Purpose', type: 'choice', choices: words(PURPOSE_WORDS) },
  subject: { label: 'Subject', type: 'text' },
  recipientCount: { label: 'People it went to', type: 'count', adds: true },
  termId: INTERNAL,
  offeringIds: { label: 'Offerings in it', type: 'count', get: m => m.offeringIds.length },
  status: { label: 'Status', type: 'choice', choices: words(MESSAGE_STATUS_WORDS) },
  sentAt: { label: 'Sent on', type: 'moment' },
  sentByUserId: { label: 'Sent by', type: 'text', needs: ['users'], get: (m, cx) => cx.find('users', m.sentByUserId)?.displayName ?? null },
  error: { label: 'What went wrong', type: 'text' },
});

export const ACCOUNT = entity<AppUser>({
  email: { label: 'Email', type: 'text' },
  displayName: { label: 'Name', type: 'text', same: u => u.id, tell: u => u.email },
  roles: { label: 'Roles', type: 'text', get: u => list(u.roles.map(r => ROLE_INFO[r]?.label ?? r)) },
  active: { label: 'May sign in', type: 'yesno' },
  presenterId: { label: 'Presenter record', type: 'text', needs: ['presenters'], get: (u, cx) => cx.find('presenters', u.presenterId)?.name ?? null },
  lastSignInAt: { label: 'Last signed in', type: 'moment' },
  accessApproval: { label: 'Access approved on', type: 'date', get: u => u.accessApproval?.on ?? null },
  catalogLimits: { label: 'Limited to parts of the catalog', type: 'yesno', get: u => !!u.catalogLimits },
}, {
  approvedBy: { label: 'Access approved by', type: 'text', get: u => u.accessApproval?.by ?? null },
});

export const ENTRY = entity<AuditEntry>({
  at: { label: 'When', type: 'moment' },
  userId: INTERNAL,
  userName: { label: 'Who', type: 'text' },
  action: { label: 'What was done', type: 'choice', choices: words(ACTION_WORDS) },
  collection: { label: 'Kind of record', type: 'text' },
  recordId: INTERNAL,
  summary: { label: 'Summary', type: 'longtext' },
});
