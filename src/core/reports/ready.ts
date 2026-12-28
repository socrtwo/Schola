/**
 * The ready-made reports. Each is one or more definitions, the same as people
 * build themselves, so any of them can be opened in the builder and changed.
 */
import { reportingThresholdCents } from '../ledger';
import { formatCents, formatPrice } from '../money';
import { COLLECTION_NAMES } from './access';
import type { ReportCollection, ReportContext } from './context';
import { chosenTerms } from './choose';
import { EMPTY } from './definition';
import { subjectOf, type FieldCatalog } from './subjects';
import { definitionProblems, recordsNeeded, runReport, suggestTitle } from './run';
import { TERM_NONE, type Figure, type Period, type ReportDefinition, type ReportDoc, type SubjectKey, type TermChoice, type Viewer } from './types';

export const READY_GROUPS = ['For the council', 'Registration', 'People', 'Attendance', 'Money', 'Program', 'Office'] as const;
export type ReadyGroup = typeof READY_GROUPS[number];

export interface ReadyReport {
  key: string;
  group: ReadyGroup;
  title: string;
  about: string;
  parts: ReportDefinition[];
  /** Figures at the top, before the parts. */
  figures?: (cx: ReportContext, terms: TermChoice) => Figure[];
  /** The records those are worked out from. */
  figureNeeds?: readonly ReportCollection[];
  notes?: (cx: ReportContext) => string[];
}

type Part = Partial<ReportDefinition> & { subject: SubjectKey };
const part = (title: string, p: Part): ReportDefinition => ({ ...EMPTY, ...p, title });
const list = (title: string, subject: SubjectKey, columns: string[], more: Partial<ReportDefinition> = {}) => part(title, { subject, layout: 'list', columns, ...more });
const totals = (title: string, subject: SubjectKey, groups: ReportDefinition['groups'], measures: ReportDefinition['measures'], more: Partial<ReportDefinition> = {}) =>
  part(title, { subject, layout: 'totals', groups, measures, ...more });

const CURRENT: TermChoice = { mode: 'current' };
/** For what happens at the meetings: a term that is still to come has none. */
const BEGUN: TermChoice = { mode: 'begun' };
const TWO: TermChoice = { mode: 'current-previous' };
const LATEST: TermChoice = { mode: 'latest', count: 4 };
const count = { op: 'count' } as const;
const live = [{ field: 'registration.status', op: 'is-not' as const, values: ['cancelled'] }];
const enrolled = [{ field: 'place.status', op: 'is' as const, values: ['enrolled'] }];
const people = { op: 'distinct' as const, field: 'place.personId' };
const high = (by = 'm0') => ({ by, dir: 'desc' as const });
const fiscal = (field: string): Period => ({ field, preset: 'this-fiscal-year' });

const TERM_COLUMNS = ['term.name', 'term.offerings', 'term.registrations', 'term.places', 'term.waitlisted', 'term.people'];

/** The columns of the offerings grid, in the school's order and with its headings. */
export const GRID_HEADINGS: Record<string, string> = {
  'offering.number': 'Offering number', 'offering.title': 'Title', 'offering.description': 'Description', 'offering.presenters': 'Presenter name',
  'offering.presenterBios': 'Presenter biography', 'host.name': 'Host', 'offering.imageUrl': 'Image link', 'offering.feeCents': 'Cost',
  'offering.presenterPay': 'Presenter’s remuneration', 'offering.enrolled': 'Number registered', 'offering.capacity': 'Enrollment maximum',
  'offering.doorPayers': 'Number paying at the door', 'offering.doorPriceCents': 'Door price', 'offering.totalAttending': 'Total attending',
  'offering.profit': 'Profit or loss',
};

function termComparison(cx: ReportContext, terms: TermChoice): Figure[] {
  const chosen = (chosenTerms(terms, cx) ?? cx.termsInOrder()).filter(t => t !== null);
  const now = chosen[chosen.length - 1];
  if (!now) return [];
  const before = chosen.length > 1 ? chosen[chosen.length - 2] : null;
  const f = cx.termFigures(now.id);
  const old = before && cx.termFigures(before.id);
  const hint = (n: string) => (before ? `${n} in ${before.name}` : undefined);
  const out: Figure[] = [
    { label: 'Registrations', value: f.registrations, type: 'count', hint: old ? hint(String(old.registrations)) : undefined },
    { label: 'Places taken', value: f.placesTaken, type: 'count', hint: old ? hint(String(old.placesTaken)) : undefined },
    { label: 'Different people', value: f.people, type: 'count', hint: old ? hint(String(old.people)) : undefined },
    { label: 'Offerings', value: f.offerings, type: 'count', hint: old ? hint(String(old.offerings)) : undefined },
  ];
  if (cx.has('sessions', 'attendance') && f.attendanceRate !== null) {
    out.push({ label: 'Attendance rate', value: f.attendanceRate, type: 'percent', hint: old && old.attendanceRate !== null ? hint(`${Math.round(old.attendanceRate * 100)}%`) : undefined });
  }
  if (cx.has('payments')) out.push({ label: 'Money received', value: f.receivedCents, type: 'money', hint: old ? hint(formatCents(old.receivedCents)) : undefined });
  return out;
}

export const READY: readonly ReadyReport[] = [
  // ── For the council
  {
    key: 'term-report', group: 'For the council', title: 'Term report',
    about: 'The whole term on a few pages: registrations, places, how full the offerings are, attendance and money, next to the term before.',
    figures: termComparison,
    figureNeeds: ['terms', 'offerings', 'registrations', 'enrollments', 'people', 'sessions', 'attendance', 'payments'],
    parts: [
      totals('How registrations came in', 'registrations', [{ field: 'registration.source' }], [count], { terms: TWO, compare: 'terms', filters: live, chart: 'bar' }),
      totals('Places taken by category', 'places', [{ field: 'offering.category' }], [count], { terms: TWO, compare: 'terms', filters: enrolled, chart: 'bar' }),
      totals('New and returning people', 'places', [{ field: 'place.newness' }], [people], { terms: TWO, compare: 'terms', filters: enrolled }),
      list('How full the offerings are', 'offerings', ['offering.name', 'offering.enrolled', 'offering.capacity', 'offering.fillRate', 'offering.waitlisted'], {
        terms: CURRENT, filters: [{ field: 'offering.status', op: 'is-not', values: ['draft', 'cancelled'] }],
      }),
      totals('Attendance by offering', 'attendance', [{ field: 'offering.name' }], [{ op: 'share-yes', field: 'mark.present', label: 'Attendance rate' }], { terms: BEGUN }),
      totals('Money received', 'payments', [{ field: 'payment.kind' }], [{ op: 'sum', field: 'payment.amountCents', label: 'Received' }], { terms: TWO, compare: 'terms', chart: 'bar' }),
      totals('Money spent', 'expenses', [{ field: 'expense.kind' }], [{ op: 'sum', field: 'expense.amountCents', label: 'Spent' }], { terms: TWO, compare: 'terms' }),
    ],
  },
  {
    key: 'terms', group: 'For the council', title: 'The terms side by side', about: 'Offerings, registrations, places, people and attendance of the latest terms.',
    parts: [
      list('Registrations and places', 'terms', [...TERM_COLUMNS, 'term.attendanceRate', 'term.walkIns'], { terms: LATEST, chart: 'column', chartOf: 'term.registrations', totalLine: false }),
      list('Money', 'terms', ['term.name', 'term.received', 'term.spent', 'term.owed'], { terms: LATEST, chart: 'column', chartOf: 'term.received', totalLine: false }),
    ],
  },
  // ── Registration
  {
    key: 'sources', group: 'Registration', title: 'How registrations came in', about: 'Online, on paper, by phone or at the door, this term and the one before.',
    parts: [totals('', 'registrations', [{ field: 'registration.source' }], [count], { terms: TWO, compare: 'terms', filters: live, chart: 'bar' })],
  },
  {
    key: 'pace', group: 'Registration', title: 'How fast registrations come in', about: 'Registrations so far, week by week since registration opened, against earlier terms.',
    parts: [totals('', 'registrations', [{ field: 'registration.week' }], [count], { terms: { mode: 'latest', count: 3 }, compare: 'terms', running: true, filters: live, chart: 'line' })],
  },
  {
    key: 'by-month', group: 'Registration', title: 'Registrations by month', about: 'Each month of the year, one year next to another.',
    parts: [totals('', 'registrations', [{ field: 'registration.submittedAt', by: 'month-of-year' }], [count], { compare: 'years', filters: live, chart: 'column' })],
  },
  {
    key: 'categories', group: 'Registration', title: 'Places taken by category', about: 'Which subjects draw people, this term and the one before.',
    parts: [totals('', 'places', [{ field: 'offering.category' }], [count], { terms: TWO, compare: 'terms', filters: enrolled, chart: 'bar', sort: high() })],
  },
  {
    key: 'full', group: 'Registration', title: 'How full the offerings are', about: 'Places taken, places left and the waitlist of every offering.',
    parts: [list('', 'offerings', ['offering.name', 'offering.enrolled', 'offering.capacity', 'offering.placesLeft', 'offering.fillRate', 'offering.waitlisted'], {
      terms: CURRENT, sort: { by: 'offering.fillRate', dir: 'desc' }, chart: 'bar', chartOf: 'offering.fillRate', filters: [{ field: 'offering.status', op: 'is-not', values: ['draft', 'cancelled'] }],
    })],
  },
  {
    key: 'waitlist', group: 'Registration', title: 'Waitlists', about: 'Who is waiting for a place, in the order they asked.',
    parts: [list('', 'places', ['offering.name', 'place.waitlistPosition', 'person.name', 'person.phone', 'person.email', 'registration.submittedAt'], { terms: CURRENT, filters: [{ field: 'place.status', op: 'is', values: ['waitlisted'] }] })],
  },
  {
    key: 'given-up', group: 'Registration', title: 'Places given up', about: 'Places that were cancelled, by offering.',
    parts: [totals('', 'places', [{ field: 'offering.name' }], [count, { op: 'sum', field: 'place.priceCents', label: 'Their prices' }], { terms: CURRENT, sort: high(), chart: 'bar', filters: [{ field: 'place.status', op: 'is', values: ['cancelled'] }] })],
  },
  // ── People
  {
    key: 'newness', group: 'People', title: 'New and returning people', about: 'How many people are here for the first time, in the latest terms.',
    parts: [
      totals('', 'places', [{ field: 'term.name' }, { field: 'place.newness' }], [people], { terms: LATEST, filters: enrolled, chart: 'stacked', totalLine: false }),
    ],
  },
  {
    key: 'not-back', group: 'People', title: 'Past students without a place this term', about: 'People to write to: they came in an earlier term and have not registered for this one.',
    parts: [list('', 'people', ['person.name', 'person.latestTerm', 'person.places', 'person.email', 'person.phone'], { totalLine: false, filters: [{ field: 'person.hasPlaceNow', op: 'no' }, { field: 'person.places', op: 'more', values: ['0'] }] })],
  },
  {
    key: 'ages', group: 'People', title: 'Age groups', about: 'The ages of the people who hold a place this term.',
    parts: [totals('', 'people', [{ field: 'person.ageGroup' }], [count, { op: 'share-of-all' }], { terms: CURRENT, chart: 'column' })],
  },
  {
    key: 'where', group: 'People', title: 'Where people live', about: 'By building and by town, for the people who hold a place this term.',
    parts: [
      totals('By building', 'people', [{ field: 'person.building' }], [count], { terms: CURRENT, sort: high(), chart: 'bar' }),
      totals('By town', 'people', [{ field: 'person.city' }], [count], { terms: CURRENT, sort: high(), chart: 'bar' }),
    ],
  },
  {
    key: 'members', group: 'People', title: 'Members and others', about: 'Everybody in the list of people, by membership.',
    parts: [totals('', 'people', [{ field: 'person.memberStatus' }], [count, { op: 'share-of-all' }], { chart: 'share' })],
  },
  {
    key: 'heard', group: 'People', title: 'How people heard of the school', about: 'For deciding where to announce the next term.',
    parts: [totals('', 'people', [{ field: 'person.howHeard' }], [count, { op: 'share-of-all' }], { sort: high(), chart: 'bar' })],
  },
  {
    key: 'mailing', group: 'People', title: 'Mailing list', about: 'Names and addresses of the people who may be sent letters.',
    parts: [list('', 'people', ['person.lastFirst', 'person.street', 'person.building', 'person.unit', 'person.city', 'person.state', 'person.zip'], { totalLine: false, filters: [{ field: 'person.wantsMail', op: 'yes' }] })],
  },
  // ── Attendance
  {
    key: 'attendance', group: 'Attendance', title: 'Attendance by offering', about: 'Meetings, attendance rate and walk-ins of every offering.',
    parts: [list('', 'offerings', ['offering.name', 'offering.meetingsHeld', 'offering.present', 'offering.marked', 'offering.attendanceRate', 'offering.walkIns'], {
      terms: BEGUN, chart: 'bar', chartOf: 'offering.attendanceRate', filters: [{ field: 'offering.meetingsHeld', op: 'more', values: ['0'] }],
    })],
  },
  {
    key: 'weekdays', group: 'Attendance', title: 'Attendance by day of the week', about: 'On which days people come most faithfully, term against term.',
    parts: [totals('', 'attendance', [{ field: 'mark.date', by: 'weekday' }], [{ op: 'share-yes', field: 'mark.present', label: 'Attendance rate' }], { terms: TWO, compare: 'terms', chart: 'column' })],
  },
  {
    key: 'never', group: 'Attendance', title: 'People who never came', about: 'They hold a place and were marked absent at every meeting so far.',
    parts: [list('', 'places', ['offering.name', 'person.name', 'place.missed', 'person.phone', 'person.email'], { terms: BEGUN, totalLine: false, filters: [...enrolled, { field: 'place.neverCame', op: 'yes' }] })],
  },
  {
    key: 'called-off', group: 'Attendance', title: 'Meetings called off', about: 'When, which offering, and why.',
    parts: [list('', 'meetings', ['meeting.date', 'offering.name', 'meeting.calledOffReason', 'meeting.notes'], { terms: TWO, totalLine: false, filters: [{ field: 'meeting.held', op: 'no' }] })],
  },
  // ── Money
  {
    key: 'received', group: 'Money', title: 'Money received', about: 'What it was for and how it was paid, this fiscal year.',
    parts: [
      totals('What it was for', 'payments', [{ field: 'payment.kind' }], [{ op: 'sum', field: 'payment.amountCents', label: 'Received' }, count], { period: fiscal('payment.receivedOn'), chart: 'bar' }),
      totals('How it was paid', 'payments', [{ field: 'payment.method' }], [{ op: 'sum', field: 'payment.amountCents', label: 'Received' }, count], { period: fiscal('payment.receivedOn'), chart: 'bar' }),
    ],
  },
  {
    key: 'months', group: 'Money', title: 'Income and expenses by month', about: 'Money received and money paid out in each month of this fiscal year.',
    parts: [
      totals('Money received', 'payments', [{ field: 'payment.receivedOn', by: 'month' }], [{ op: 'sum', field: 'payment.amountCents', label: 'Received' }], { period: fiscal('payment.receivedOn'), chart: 'column' }),
      totals('Money paid out', 'expenses', [{ field: 'expense.paidOn', by: 'month' }], [{ op: 'sum', field: 'expense.amountCents', label: 'Paid out' }], { period: fiscal('expense.paidOn'), chart: 'column' }),
    ],
  },
  {
    key: 'years', group: 'Money', title: 'Income and expenses, year against year', about: 'Every kind of income and expense, one fiscal year next to another.',
    parts: [
      totals('Money received', 'payments', [{ field: 'payment.kind' }], [{ op: 'sum', field: 'payment.amountCents', label: 'Received' }], { compare: 'fiscal-years', chart: 'bar' }),
      totals('Money paid out', 'expenses', [{ field: 'expense.kind' }], [{ op: 'sum', field: 'expense.amountCents', label: 'Paid out' }], { compare: 'fiscal-years', chart: 'bar' }),
    ],
  },
  {
    key: 'profit', group: 'Money', title: 'Profit or loss of each offering', about: 'Income from registrations and at the door, less the presenter and other costs.',
    parts: [list('', 'offerings', ['offering.name', 'offering.registrationIncome', 'offering.doorIncome', 'offering.presenterPay', 'offering.otherCostCents', 'offering.otherExpenses', 'offering.profit'], {
      terms: CURRENT, sort: { by: 'offering.profit', dir: 'desc' }, chart: 'bar', chartOf: 'offering.profit',
    })],
  },
  {
    key: 'owed', group: 'Money', title: 'Money still owed', about: 'Registrations that are not paid in full.',
    parts: [list('', 'registrations', ['person.name', 'registration.submittedAt', 'registration.totalCents', 'registration.paid', 'registration.balance', 'person.phone', 'person.email'], {
      terms: CURRENT, sort: { by: 'registration.balance', dir: 'desc' }, filters: [...live, { field: 'registration.balance', op: 'more', values: ['0'] }],
    })],
  },
  {
    key: 'donations', group: 'Money', title: 'Donations', about: 'Donors, what they gave this fiscal year, and whether they were thanked.',
    parts: [
      totals('By donor', 'payments', [{ field: 'person.name' }], [{ op: 'sum', field: 'payment.amountCents', label: 'Given' }, { op: 'count', label: 'Donations' }], { period: fiscal('payment.receivedOn'), sort: high(), filters: [{ field: 'payment.kind', op: 'is', values: ['donation'] }] }),
      list('Every donation', 'payments', ['payment.receivedOn', 'person.name', 'payment.method', 'payment.fund', 'payment.amountCents', 'payment.thankedOn'], { period: fiscal('payment.receivedOn'), filters: [{ field: 'payment.kind', op: 'is', values: ['donation'] }] }),
    ],
  },
  {
    key: 'funds', group: 'Money', title: 'Money by fund', about: 'Received and paid out in each fund, this fiscal year.',
    parts: [
      totals('Money received', 'payments', [{ field: 'payment.fund' }], [{ op: 'sum', field: 'payment.amountCents', label: 'Received' }], { period: fiscal('payment.receivedOn') }),
      totals('Money paid out', 'expenses', [{ field: 'expense.fund' }], [{ op: 'sum', field: 'expense.amountCents', label: 'Paid out' }], { period: fiscal('expense.paidOn') }),
    ],
  },
  {
    key: 'expenses', group: 'Money', title: 'Expenses by kind', about: 'What the money went to, this term and the one before.',
    parts: [totals('', 'expenses', [{ field: 'expense.kind' }], [{ op: 'sum', field: 'expense.amountCents', label: 'Expenses' }], { terms: TWO, compare: 'terms', chart: 'bar' })],
  },
  {
    key: 'unpaid', group: 'Money', title: 'Bills not paid yet', about: 'Expenses that were recorded and are still to be paid.',
    parts: [list('', 'expenses', ['expense.payee', 'expense.kind', 'offering.name', 'expense.voucherDate', 'expense.voucherNumber', 'expense.amountCents'], { filters: [{ field: 'expense.paid', op: 'no' }] })],
  },
  {
    key: 'presenter-pay', group: 'Money', title: 'Presenter pay by calendar year', about: 'What each presenter was paid in a year, for Form 1099-NEC.',
    notes: cx => {
      const year = Number(cx.today.slice(0, 4));
      return [
        `Schola uses ${formatPrice(reportingThresholdCents(year))} a year as the amount from which a Form 1099-NEC is due for ${year}, and ${formatPrice(reportingThresholdCents(year - 1))} for ${year - 1}. Check it with the school’s tax adviser.`,
        'Counts every payment recorded for a presenter, by the day it was paid.',
      ];
    },
    parts: [totals('', 'expenses', [{ field: 'presenter.name' }], [{ op: 'sum', field: 'expense.amountCents', label: 'Paid' }], {
      compare: 'years', period: null, filters: [{ field: 'expense.paid', op: 'yes' }, { field: 'presenter.name', op: 'not-empty' }],
    })],
  },
  {
    key: 'batches', group: 'Money', title: 'Deposit batches', about: 'Checks and cash taken to the bank, and whether the count agreed.',
    parts: [list('', 'batches', ['batch.preparedAt', 'batch.label', 'batch.preparedByName', 'batch.depositedOn', 'batch.payments', 'batch.checks', 'batch.cash', 'batch.total', 'batch.countedCents', 'batch.difference'], { sort: { by: 'batch.preparedAt', dir: 'desc' } })],
  },
  // ── Program
  {
    key: 'grid', group: 'Program', title: 'Offerings grid', about: 'The school’s spreadsheet of offerings: fifteen columns, from number and title to profit or loss.',
    parts: [list('', 'offerings', Object.keys(GRID_HEADINGS), { terms: CURRENT, sort: { by: 'offering.number', dir: 'asc' }, headings: GRID_HEADINGS })],
  },
  {
    key: 'by-category', group: 'Program', title: 'Offerings by category', about: 'How many offerings of each kind there are in each category.',
    parts: [totals('', 'offerings', [{ field: 'offering.category' }, { field: 'offering.kind' }], [count, { op: 'sum', field: 'offering.enrolled', label: 'Enrolled' }], { terms: CURRENT, chart: 'stacked' })],
  },
  {
    key: 'presenters', group: 'Program', title: 'Presenters', about: 'Each presenter’s offerings and how many people came to them.',
    parts: [list('', 'presenters', ['presenter.name', 'presenter.offerings', 'presenter.enrolled', 'presenter.email', 'presenter.phone', 'presenter.taxFormOnFile', 'presenter.active'], {})],
  },
  {
    key: 'rooms', group: 'Program', title: 'Room use', about: 'How many offerings and meetings each room holds.',
    parts: [totals('', 'offerings', [{ field: 'venue.place' }], [count, { op: 'sum', field: 'offering.meetings', label: 'Meetings planned' }, { op: 'sum', field: 'offering.enrolled', label: 'Enrolled' }], { terms: CURRENT, sort: high('m1'), chart: 'bar', chartOf: 'm1' })],
  },
  {
    key: 'bookings', group: 'Program', title: 'Bookings for the coming program', about: 'Presenters and dates being arranged, and where each stands.',
    parts: [
      totals('Where they stand', 'bookings', [{ field: 'booking.status' }], [count, { op: 'sum', field: 'booking.honorariumCents', label: 'Honorariums asked' }], {}),
      list('Every booking', 'bookings', ['booking.date', 'booking.title', 'booking.presenterName', 'term.name', 'booking.status', 'booking.honorariumCents'], {}),
    ],
  },
  // ── Office
  {
    key: 'messages', group: 'Office', title: 'Messages sent', about: 'Weekly emails, confirmations and other messages.',
    parts: [list('', 'messages', ['message.sentAt', 'message.purpose', 'message.subject', 'message.recipientCount', 'message.status'], { sort: { by: 'message.sentAt', dir: 'desc' } })],
  },
  {
    key: 'awards', group: 'Office', title: 'Awards by year', about: 'Applications, amounts awarded and what was paid out.',
    parts: [totals('', 'awards', [{ field: 'award.year' }], [{ op: 'count', label: 'Applications' }, { op: 'sum', field: 'award.amountCents', label: 'Awarded' }, { op: 'sum', field: 'award.paid', label: 'Paid out' }], { chart: 'column', chartOf: 'm1' })],
  },
];

/**
 * The terms and period a person chose for a ready-made report, put into each
 * of its parts. A part about one term, among others that compare terms, stays
 * about one: the latest of the terms chosen.
 */
export function withChoices(parts: readonly ReportDefinition[], terms: TermChoice | null, period: Omit<Period, 'field'> | null, cx: ReportContext): ReportDefinition[] {
  const chosen = terms && chosenTerms(terms, cx);
  const latest: TermChoice | null = chosen && chosen.length > 1 ? { mode: 'chosen', ids: [chosen[chosen.length - 1]?.id ?? TERM_NONE] } : terms;
  const mixed = parts.some(p => p.compare === 'terms');
  return parts.map(p => ({
    ...p,
    terms: !terms || p.terms.mode === 'all' ? p.terms : mixed && p.compare === 'none' ? latest! : terms,
    period: p.period && period ? { ...period, field: p.period.field } : p.period,
  }));
}

/** Why a part cannot be made for this person, as something to say about it; null = it can. */
export function partProblem(p: ReportDefinition, catalogOf: (s: SubjectKey) => FieldCatalog, viewer: Viewer): string | null {
  const { collection } = subjectOf(p.subject);
  if (!viewer.reads(collection)) return `Your account does not show ${COLLECTION_NAMES[collection]}.`;
  return definitionProblems(p, catalogOf(p.subject))[0] ?? null;
}

/** The parts this person's account can make; empty = the report is not for them. */
export function possibleParts(parts: readonly ReportDefinition[], catalogOf: (s: SubjectKey) => FieldCatalog, viewer: Viewer): ReportDefinition[] {
  return parts.filter(p => partProblem(p, catalogOf, viewer) === null);
}

/** What is said about the parts that were left out. */
export function leftOut(parts: readonly ReportDefinition[], catalogOf: (s: SubjectKey) => FieldCatalog, viewer: Viewer): string[] {
  return parts.flatMap(p => {
    const why = partProblem(p, catalogOf, viewer);
    return why ? [`“${p.title.trim() || suggestTitle(p, catalogOf(p.subject))}” is not in this report. ${why}`] : [];
  });
}

/** All the records the parts and the figures at the top are made from. */
export function recordsForParts(parts: readonly ReportDefinition[], catalogOf: (s: SubjectKey) => FieldCatalog, viewer: Viewer, more: readonly ReportCollection[] = []): ReportCollection[] {
  return [...new Set([...parts.flatMap(p => recordsNeeded(p, catalogOf(p.subject), viewer.reads)), ...more.filter(viewer.reads)])];
}

/** Puts the parts of a report together in one document. */
export function runParts(
  title: string, parts: readonly ReportDefinition[], catalogOf: (s: SubjectKey) => FieldCatalog, cx: ReportContext,
  extra: { figures?: Figure[]; notes?: string[] } = {}, madeAt = new Date().toISOString(),
): ReportDoc {
  const docs = parts.map(p => runReport(p, catalogOf(p.subject), cx, madeAt).doc);
  const same = (key: 'covers' | 'notes') => docs[0]?.[key].filter(c => docs.every(d => d[key].includes(c))) ?? [];
  const covers = parts.length > 1 ? same('covers') : docs[0]?.covers ?? [];
  const notes = same('notes');
  return {
    title,
    school: docs[0]?.school ?? '',
    covers,
    figures: extra.figures?.length ? extra.figures : undefined,
    sections: docs.map((d, i) => ({
      ...d.sections[0],
      title: parts[i].title,
      note: parts.length > 1 ? [...d.covers.filter(c => !covers.includes(c)), ...d.notes.filter(n => !notes.includes(n))].join(' · ') || undefined : undefined,
    })),
    notes: [...notes, ...extra.notes ?? []],
    madeAt,
  };
}
