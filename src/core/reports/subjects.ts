/**
 * What a report can be about: one line per record of some kind, together with
 * the records it belongs to, so that a report on places can use every field of
 * the person, the offering, the term, the host… And the catalog of all fields
 * a given person may use for it.
 */
import type { CustomFieldDef, CustomFieldEntity, CustomValues, ID, Settings } from '../model';
import type { Permission } from '../roles';
import { COLLECTION_NAMES } from './access';
import type { ReportCollection, ReportContext } from './context';
import type { FieldDef, FieldMap } from './field';
import {
  ACCOUNT, AWARD, BATCH, BOOKING, DOCUMENT, ENTRY, EXPENSE, HOST, MARK, MEETING, MESSAGE, OFFERING, PAYMENT, PERSON, PLACE, PRESENTER, REGISTRATION,
  TERM, TERM_FIGURES, VENUE, VIDEO,
} from './fields';
import type { CellValue, Filter, SubjectKey, ValueType, Viewer } from './types';

type Rec = any;

interface Link {
  key: string;
  /** Heading its fields are listed under. */
  label: string;
  fields: FieldMap<Rec>;
  to: (r: Rec, cx: ReportContext) => Rec | null;
  needs: readonly ReportCollection[];
  custom?: CustomFieldEntity;
}

export interface Subject {
  key: SubjectKey;
  /** "Places in offerings". */
  label: string;
  /** What one line is, for the builder. */
  oneLine: string;
  one: string;
  many: string;
  collection: ReportCollection;
  own: { key: string; label: string; fields: FieldMap<Rec>; custom?: CustomFieldEntity };
  links: readonly Link[];
  /** The terms a record belongs to (null = to none). Absent: this subject has nothing to do with terms. */
  terms?: (r: Rec, cx: ReportContext) => (ID | null)[];
  termNeeds?: readonly ReportCollection[];
  /** The date used for periods and for comparing years, unless another is chosen. */
  mainDate?: string;
  /** Records that are always left out. */
  hide?: (r: Rec, cx: ReportContext) => boolean;
  /** Records left out unless the report uses this field, and what is then said about it. */
  usually?: { without: (r: Rec, cx: ReportContext) => boolean; unless: string; note: string; needs?: readonly ReportCollection[] };
  /** What a new report starts with. */
  start: { columns: string[]; filters: Filter[] };
}

const off = (r: { offeringId?: ID | null }, cx: ReportContext) => cx.find('offerings', r.offeringId);
const isDraft = (r: { offeringId?: ID | null }, cx: ReportContext) => off(r, cx)?.status === 'draft';

const personLink = (to: Link['to'], label = 'Person', needs: Link['needs'] = ['people']): Link => ({ key: 'person', label, fields: PERSON, to, needs, custom: 'person' });
const offeringLinks = (offering: Link['to'], label = 'Offering', withTerm = true): Link[] => {
  const via = (f: (o: Rec, cx: ReportContext) => Rec | null): Link['to'] => (r, cx) => { const o = offering(r, cx); return o ? f(o, cx) : null; };
  return [
    { key: 'offering', label, fields: OFFERING, to: offering, needs: ['offerings'], custom: 'offering' },
    ...(withTerm ? [{ key: 'term', label: 'Term', fields: TERM, to: via((o, cx) => cx.find('terms', o.termId)), needs: ['offerings', 'terms'] as const }] : []),
    { key: 'presenter', label: 'First presenter', fields: PRESENTER, to: via((o, cx) => cx.find('presenters', o.presenterIds[0])), needs: ['offerings', 'presenters'], custom: 'presenter' },
    { key: 'host', label: 'Host', fields: HOST, to: via((o, cx) => cx.find('hosts', o.hostId)), needs: ['offerings', 'hosts'] },
    { key: 'venue', label: 'Venue', fields: VENUE, to: via((o, cx) => cx.find('venues', o.venueId)), needs: ['offerings', 'venues'] },
  ];
};
const registrationLink = (needs: Link['needs'] = ['registrations']): Link => ({
  key: 'registration', label: 'Registration', fields: REGISTRATION, to: (r, cx) => cx.find('registrations', r.registrationId), needs, custom: 'registration',
});
const termLink = (id: (r: Rec, cx: ReportContext) => ID | null, needs: Link['needs'] = ['terms']): Link =>
  ({ key: 'term', label: 'Term', fields: TERM, to: (r, cx) => cx.find('terms', id(r, cx)), needs });

const unique = <T,>(items: T[]) => [...new Set(items)];
const PERSON_TERMS = ['enrollments', 'offerings', 'terms'] as const;

export const SUBJECTS: readonly Subject[] = [
  {
    key: 'places', label: 'Places in offerings', oneLine: 'One line for each person in each offering.', one: 'place', many: 'places',
    collection: 'enrollments', own: { key: 'place', label: 'Place', fields: PLACE, custom: 'enrollment' },
    links: [personLink((e, cx) => cx.person(e.personId)), ...offeringLinks(off), registrationLink()],
    terms: (e, cx) => [cx.offeringTermId(e.offeringId)], termNeeds: ['offerings'], mainDate: 'registration.submittedAt',
    usually: { without: isDraft, unless: 'offering.status', note: 'Places in draft offerings are left out.', needs: ['offerings'] },
    start: { columns: ['offering.name', 'person.name', 'place.status', 'place.priceCents'], filters: [{ field: 'place.status', op: 'is', values: ['enrolled'] }] },
  },
  {
    key: 'registrations', label: 'Registrations', oneLine: 'One line for each registration, which may cover several offerings.', one: 'registration', many: 'registrations',
    collection: 'registrations', own: { key: 'registration', label: 'Registration', fields: REGISTRATION, custom: 'registration' },
    links: [personLink((r, cx) => cx.person(r.personId)), termLink((r, cx) => cx.registrationTermId(r), ['terms', 'enrollments', 'offerings'])],
    terms: (r, cx) => unique([cx.registrationTermId(r), ...cx.placesOf(r.id).map((e: Rec) => cx.offeringTermId(e.offeringId)).filter((t: ID | null) => t !== null)]),
    termNeeds: ['enrollments', 'offerings'], mainDate: 'registration.submittedAt',
    start: {
      columns: ['person.name', 'registration.submittedAt', 'registration.source', 'registration.places', 'registration.totalCents'],
      filters: [{ field: 'registration.status', op: 'is-not', values: ['cancelled'] }],
    },
  },
  {
    key: 'people', label: 'People', oneLine: 'One line for each person.', one: 'person', many: 'people',
    collection: 'people', own: { key: 'person', label: 'Person', fields: PERSON, custom: 'person' }, links: [],
    terms: (p, cx) => cx.facts(p.id).terms.map(t => t.id), termNeeds: PERSON_TERMS, mainDate: 'person.createdAt',
    hide: p => !!p.mergedIntoId,
    start: { columns: ['person.name', 'person.studentNumber', 'person.memberStatus', 'person.places', 'person.latestTerm'], filters: [] },
  },
  {
    key: 'offerings', label: 'Offerings', oneLine: 'One line for each offering.', one: 'offering', many: 'offerings',
    collection: 'offerings', own: { key: 'offering', label: 'Offering', fields: OFFERING, custom: 'offering' },
    links: offeringLinks(o => o).slice(1),
    terms: o => [o.termId], mainDate: 'offering.firstMeeting',
    usually: { without: o => o.status === 'draft', unless: 'offering.status', note: 'Draft offerings are left out.' },
    start: { columns: ['offering.number', 'offering.title', 'offering.category', 'offering.firstMeeting', 'offering.enrolled', 'offering.capacity', 'offering.fillRate'], filters: [] },
  },
  {
    key: 'terms', label: 'Terms', oneLine: 'One line for each term, with its figures.', one: 'term', many: 'terms',
    collection: 'terms', own: { key: 'term', label: 'Term', fields: { ...TERM, ...TERM_FIGURES } }, links: [],
    terms: t => [t.id], mainDate: 'term.startDate',
    start: { columns: ['term.name', 'term.offerings', 'term.registrations', 'term.places', 'term.people', 'term.attendanceRate'], filters: [] },
  },
  {
    key: 'attendance', label: 'Attendance', oneLine: 'One line for each person marked present or absent at a meeting.', one: 'attendance mark', many: 'attendance marks',
    collection: 'attendance', own: { key: 'mark', label: 'Attendance', fields: MARK },
    links: [
      personLink((a, cx) => cx.person(a.personId)), ...offeringLinks(off),
      { key: 'meeting', label: 'Meeting', fields: MEETING, to: (a, cx) => cx.meeting(a.offeringId, a.date), needs: ['sessions'] },
    ],
    terms: (a, cx) => [cx.offeringTermId(a.offeringId)], termNeeds: ['offerings'], mainDate: 'mark.date',
    usually: {
      without: (a, cx) => isDraft(a, cx) || cx.meeting(a.offeringId, a.date)?.held === false, unless: 'meeting.held',
      note: 'Marks for meetings that were called off are left out.', needs: ['offerings', 'sessions'],
    },
    start: { columns: ['mark.date', 'offering.name', 'person.name', 'mark.present'], filters: [] },
  },
  {
    key: 'meetings', label: 'Meetings', oneLine: 'One line for each meeting for which something was recorded.', one: 'meeting', many: 'meetings',
    collection: 'sessions', own: { key: 'meeting', label: 'Meeting', fields: MEETING }, links: offeringLinks(off),
    terms: (s, cx) => [cx.offeringTermId(s.offeringId)], termNeeds: ['offerings'], mainDate: 'meeting.date',
    start: { columns: ['meeting.date', 'offering.name', 'meeting.held', 'meeting.present', 'meeting.absent', 'meeting.walkInCount'], filters: [] },
  },
  {
    key: 'payments', label: 'Payments', oneLine: 'One line for each payment; refunds count as less than zero.', one: 'payment', many: 'payments',
    collection: 'payments', own: { key: 'payment', label: 'Payment', fields: PAYMENT },
    links: [
      personLink((p, cx) => cx.person(p.personId ?? cx.find('registrations', p.registrationId)?.personId), 'Person who paid', ['people', 'registrations']),
      termLink((p, cx) => cx.paymentTermId(p), ['terms', 'registrations', 'enrollments', 'offerings']),
      ...offeringLinks(off, 'Offering it was for', false), registrationLink(),
      { key: 'batch', label: 'Deposit batch', fields: BATCH, to: (p, cx) => cx.find('batches', p.batchId), needs: ['batches'] },
    ],
    terms: (p, cx) => [cx.paymentTermId(p)], termNeeds: ['registrations', 'enrollments', 'offerings'], mainDate: 'payment.receivedOn',
    start: { columns: ['payment.receivedOn', 'person.name', 'payment.kind', 'payment.method', 'payment.amountCents'], filters: [] },
  },
  {
    key: 'expenses', label: 'Expenses', oneLine: 'One line for each expense, paid or not.', one: 'expense', many: 'expenses',
    collection: 'expenses', own: { key: 'expense', label: 'Expense', fields: EXPENSE },
    links: [
      termLink((e, cx) => cx.expenseTermId(e), ['terms', 'offerings']), ...offeringLinks(off, 'Offering it was for', false)
        .map(l => (l.key === 'presenter' ? { ...l, label: 'Presenter', to: (e: Rec, cx: ReportContext) => cx.find('presenters', e.presenterId), needs: ['presenters'] as const } : l)),
    ],
    terms: (e, cx) => [cx.expenseTermId(e)], termNeeds: ['offerings'], mainDate: 'expense.paidOn',
    start: { columns: ['expense.paidOn', 'expense.payee', 'expense.kind', 'offering.name', 'expense.amountCents'], filters: [] },
  },
  {
    key: 'batches', label: 'Deposit batches', oneLine: 'One line for each batch of checks and cash taken to the bank.', one: 'deposit batch', many: 'deposit batches',
    collection: 'batches', own: { key: 'batch', label: 'Deposit batch', fields: BATCH }, links: [], mainDate: 'batch.preparedAt',
    start: { columns: ['batch.label', 'batch.preparedAt', 'batch.depositedOn', 'batch.payments', 'batch.total', 'batch.countedCents'], filters: [] },
  },
  {
    key: 'presenters', label: 'Presenters', oneLine: 'One line for each presenter.', one: 'presenter', many: 'presenters',
    collection: 'presenters', own: { key: 'presenter', label: 'Presenter', fields: PRESENTER, custom: 'presenter' }, links: [],
    terms: (p, cx) => unique(cx.offeringsOfPresenter(p.id).filter(o => o.status !== 'draft').map(o => o.termId)), termNeeds: ['offerings'],
    start: { columns: ['presenter.name', 'presenter.offerings', 'presenter.enrolled', 'presenter.active'], filters: [] },
  },
  {
    key: 'hosts', label: 'Hosts', oneLine: 'One line for each host.', one: 'host', many: 'hosts',
    collection: 'hosts', own: { key: 'host', label: 'Host', fields: HOST }, links: [],
    terms: (h, cx) => unique(cx.offeringsAt('hostId', h.id).filter(o => o.status !== 'draft').map(o => o.termId)), termNeeds: ['offerings'],
    start: { columns: ['host.name', 'host.kind', 'host.offerings', 'host.active'], filters: [] },
  },
  {
    key: 'venues', label: 'Venues', oneLine: 'One line for each venue or room.', one: 'venue', many: 'venues',
    collection: 'venues', own: { key: 'venue', label: 'Venue', fields: VENUE }, links: [],
    terms: (v, cx) => unique(cx.offeringsAt('venueId', v.id).filter(o => o.status !== 'draft').map(o => o.termId)), termNeeds: ['offerings'],
    start: { columns: ['venue.place', 'venue.capacity', 'venue.offerings', 'venue.meetings'], filters: [] },
  },
  {
    key: 'bookings', label: 'Bookings', oneLine: 'One line for each presenter and date being arranged.', one: 'booking', many: 'bookings',
    collection: 'bookings', own: { key: 'booking', label: 'Booking', fields: BOOKING },
    links: [termLink(b => b.termId), ...offeringLinks(off, 'Offering made from it', false).filter(l => l.key === 'offering'),
      { key: 'presenter', label: 'Presenter’s record', fields: PRESENTER, to: (b, cx) => cx.find('presenters', b.presenterId), needs: ['presenters'], custom: 'presenter' },
      { key: 'host', label: 'Host', fields: HOST, to: (b, cx) => cx.find('hosts', b.hostId), needs: ['hosts'] },
      { key: 'venue', label: 'Venue', fields: VENUE, to: (b, cx) => cx.find('venues', b.venueId), needs: ['venues'] }],
    terms: b => [b.termId], mainDate: 'booking.date',
    start: { columns: ['booking.date', 'booking.title', 'booking.presenterName', 'booking.status', 'booking.honorariumCents'], filters: [] },
  },
  {
    key: 'awards', label: 'Award applications', oneLine: 'One line for each application.', one: 'application', many: 'applications',
    collection: 'awards', own: { key: 'award', label: 'Application', fields: AWARD }, links: [], mainDate: 'award.approvedOn',
    start: { columns: ['award.year', 'award.applicantName', 'award.college', 'award.status', 'award.amountCents', 'award.paid'], filters: [] },
  },
  {
    key: 'documents', label: 'Council records', oneLine: 'One line for each record of the council.', one: 'record', many: 'records',
    collection: 'documents', own: { key: 'document', label: 'Record', fields: DOCUMENT }, links: [], mainDate: 'document.date',
    start: { columns: ['document.date', 'document.title', 'document.kind', 'document.status'], filters: [] },
  },
  {
    key: 'messages', label: 'Messages sent', oneLine: 'One line for each message or mailing.', one: 'message', many: 'messages',
    collection: 'messages', own: { key: 'message', label: 'Message', fields: MESSAGE }, links: [termLink(m => m.termId)],
    terms: m => [m.termId], mainDate: 'message.sentAt',
    start: { columns: ['message.sentAt', 'message.purpose', 'message.subject', 'message.recipientCount', 'message.status'], filters: [] },
  },
  {
    key: 'videos', label: 'Recordings', oneLine: 'One line for each recording.', one: 'recording', many: 'recordings',
    collection: 'videos', own: { key: 'video', label: 'Recording', fields: VIDEO },
    links: [termLink((v, cx) => v.termId ?? cx.offeringTermId(v.offeringId), ['terms', 'offerings']), ...offeringLinks(off, 'Offering recorded', false)],
    terms: (v, cx) => [v.termId ?? cx.offeringTermId(v.offeringId)], termNeeds: ['offerings'], mainDate: 'video.recordedOn',
    start: { columns: ['video.recordedOn', 'video.title', 'video.presenterName', 'video.published'], filters: [] },
  },
  {
    key: 'accounts', label: 'User accounts', oneLine: 'One line for each person who may sign in.', one: 'account', many: 'accounts',
    collection: 'users', own: { key: 'account', label: 'Account', fields: ACCOUNT }, links: [], mainDate: 'account.lastSignInAt',
    start: { columns: ['account.displayName', 'account.roles', 'account.active', 'account.lastSignInAt'], filters: [] },
  },
  {
    key: 'audit', label: 'Audit trail', oneLine: 'One line for each change that was made.', one: 'change', many: 'changes',
    collection: 'audit', own: { key: 'entry', label: 'Change', fields: ENTRY }, links: [], mainDate: 'entry.at',
    start: { columns: ['entry.at', 'entry.userName', 'entry.action', 'entry.summary'], filters: [] },
  },
];

const BY_KEY = new Map(SUBJECTS.map(s => [s.key, s]));
export const isSubject = (key: unknown): key is SubjectKey => BY_KEY.has(key as SubjectKey);
export function subjectOf(key: SubjectKey): Subject {
  const s = BY_KEY.get(key);
  if (!s) throw new Error(`Unknown report subject: ${key}`);
  return s;
}

/** The subjects a person may report on. */
export const subjectsFor = (viewer: Viewer): Subject[] => SUBJECTS.filter(s => viewer.reads(s.collection));

// ── The catalog of fields ───────────────────────────────────────────────────

/** A field of a subject, ready to be read from one of its records. */
export interface ReportField {
  /** 'person.lastName': the link, then the field. */
  key: string;
  label: string;
  /** Heading it is listed under ("Person"). */
  group: string;
  type: ValueType;
  def: FieldDef<Rec>;
  /** The linked record, or null. */
  of: (r: Rec, cx: ReportContext) => Rec | null;
  read: (r: Rec, cx: ReportContext) => CellValue;
  needs: readonly ReportCollection[];
}

export interface FieldCatalog {
  subject: Subject;
  fields: ReadonlyMap<string, ReportField>;
  /** Fields this person may not see, with the reason. */
  hidden: ReadonlyMap<string, { label: string; why: string }>;
}

const CUSTOM_TYPES: Record<CustomFieldDef['type'], ValueType> = {
  text: 'text', longtext: 'longtext', number: 'number', yesno: 'yesno', date: 'date', choice: 'choice',
};

function customValue(def: CustomFieldDef, values: CustomValues | undefined): CellValue {
  const v = values?.[def.key];
  if (v === null || v === undefined || v === '') return null;
  if (def.type === 'number') { const n = typeof v === 'number' ? v : Number(String(v).replace(/,/g, '')); return Number.isFinite(n) ? n : String(v); }
  if (def.type === 'yesno') return typeof v === 'boolean' ? v : /^(yes|y|true|1)$/i.test(String(v).trim());
  if (def.type === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : null;
  return String(v);
}

function customFields(settings: Settings | null, entity: CustomFieldEntity | undefined): FieldMap<Rec> {
  const out: FieldMap<Rec> = {};
  if (!entity) return out;
  for (const d of [...settings?.customFields ?? []].filter(f => f.entity === entity).sort((a, b) => a.order - b.order)) {
    out[`custom:${d.key}`] = {
      label: d.label, type: CUSTOM_TYPES[d.type], get: r => customValue(d, r.custom), adds: d.type === 'number' || undefined,
      any: d.sensitive ? ['people.viewContact'] : undefined,
      choices: d.type === 'choice' ? () => (d.options ?? []).map(value => ({ value, label: value })) : undefined,
    };
  }
  return out;
}

const PRIVATE_WORDS: Partial<Record<Permission, string>> = {
  'people.viewContact': 'private details', 'people.viewEmail': 'private details', 'presenters.edit': 'private details', 'hosts.edit': 'private details',
};

export function fieldCatalog(key: SubjectKey, settings: Settings | null, viewer: Viewer): FieldCatalog {
  const subject = subjectOf(key);
  const fields = new Map<string, ReportField>();
  const hidden = new Map<string, { label: string; why: string }>();
  const parts: Link[] = [
    { ...subject.own, to: r => r, needs: [] },
    ...subject.links,
  ];
  for (const part of parts) {
    for (const [name, def] of Object.entries({ ...part.fields, ...customFields(settings, part.custom) })) {
      const id = `${part.key}.${name}`;
      const needs = [...new Set([...part.needs, ...def.needs ?? []])].filter(c => c !== subject.collection);
      const missing = needs.find(c => !viewer.reads(c));
      const secret = def.any && !def.any.some(p => viewer.can(p));
      const label = part.key === subject.own.key ? def.label : `${def.label} (${part.label.toLowerCase()})`;
      if (missing || secret) {
        hidden.set(id, { label, why: missing ? `your account does not show ${COLLECTION_NAMES[missing]}` : `your account does not show ${PRIVATE_WORDS[def.any![0]] ?? 'it'}` });
        continue;
      }
      fields.set(id, {
        key: id, label: def.label, group: part.label, type: def.type, def, needs, of: part.to,
        read: (r, cx) => { const x = part.to(r, cx); return x ? def.get(x, cx) : null; },
      });
    }
  }
  return { subject, fields, hidden };
}
