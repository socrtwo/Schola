/**
 * One field table per collection: how each field of a Schola record is kept
 * in its Supabase (PostgreSQL) table. src/storage/supabase/mapping.ts turns
 * records into rows and back from these tables only, and
 * tests/supabase/schema.test.ts checks that supabase/migrations creates
 * exactly these columns.
 *
 * Every table also has the columns id, version, created_at, updated_at and
 * extra (see mapping.ts for what `extra` holds).
 *
 * The types below make the compiler check that every field of every model
 * type is listed, with the right optional / nullable flags: a field added to
 * src/core/model.ts without a column here is a type error.
 */
import type {
  AppUser, Attendance, AttachmentMeta, AuditEntry, Award, BaseRecord, Booking, Catalog, CollectionName, CouncilDocument,
  DepositBatch, Enrollment, Expense, Host, Message, NumberingSeries, Offering, Payment, Person, Presenter, RecordTypes,
  Registration, SavedReport, SessionLog, Settings, Term, Venue, Video,
} from '../../core/model';

export type ColumnType = 'uuid' | 'text' | 'int' | 'bigint' | 'bool' | 'date' | 'timestamptz' | 'jsonb';

export interface ColumnSpec {
  /** Field name in the Schola record (camelCase). */
  field: string;
  /** Column name in the table (snake_case). */
  column: string;
  type: ColumnType;
  /** The field may be missing (`field?:`). A NULL column then reads back as a missing field. */
  optional: boolean;
  /** The field may be null (`X | null`). A NULL column then reads back as null (unless optional). */
  nullable: boolean;
}

export interface TableSpec {
  collection: CollectionName;
  /** Table written to. */
  table: string;
  /** Table or view read from (people are read through a view that hides contact details). */
  readFrom: string;
  /** 'uuid' for every table except settings, whose only row has the id 'settings'. */
  idType: 'uuid' | 'text';
  columns: ColumnSpec[];
}

// ── Compile-time completeness ────────────────────────────────────────────────

type ModelField<T> = Exclude<keyof T, keyof BaseRecord>;
type IsOptional<T, K extends keyof T> = {} extends Pick<T, K> ? true : false;
type IsNullable<T, K extends keyof T> = null extends T[K] ? true : false;
type TypeFor<V> = [V] extends [string] ? 'uuid' | 'text' | 'date' | 'timestamptz'
  : [V] extends [number] ? 'int' | 'bigint'
    : [V] extends [boolean] ? 'bool'
      : 'jsonb';
type Spec<T, K extends keyof T> = {
  type: TypeFor<Exclude<T[K], null | undefined>>;
  optional: IsOptional<T, K>;
  nullable: IsNullable<T, K>;
  column?: string;
};
type FieldTable<T> = { [K in ModelField<T>]-?: Spec<T, K> };

const REQ = { optional: false, nullable: false } as const;
const OPT = { optional: true, nullable: false } as const;
const NUL = { optional: false, nullable: true } as const;
const OPT_NUL = { optional: true, nullable: true } as const;

function c<T extends ColumnType, F extends { optional: boolean; nullable: boolean }>(type: T, flags: F, column?: string) {
  return column === undefined ? { type, ...flags } : { type, column, ...flags };
}

// ── The tables ───────────────────────────────────────────────────────────────

const settings: FieldTable<Settings> = {
  schemaVersion: c('int', REQ),
  org: c('jsonb', REQ),
  termSystem: c('text', REQ),
  currentTermId: c('uuid', NUL),
  offeringKinds: c('jsonb', REQ),
  categories: c('jsonb', REQ),
  customFields: c('jsonb', REQ),
  policies: c('jsonb', REQ),
  registration: c('jsonb', REQ),
  membership: c('jsonb', REQ),
  communications: c('jsonb', REQ),
  timezone: c('text', REQ),
  currency: c('text', REQ),
  weekStartsOn: c('int', REQ),
  setupMode: c('text', NUL),
  setupCompletedAt: c('timestamptz', NUL),
  sitePages: c('jsonb', OPT),
  positions: c('jsonb', OPT),
  finance: c('jsonb', OPT),
  awardsProgram: c('jsonb', OPT),
  home: c('jsonb', OPT),
  directory: c('jsonb', OPT),
  daysOff: c('jsonb', OPT),
};

const users: FieldTable<AppUser> = {
  email: c('text', REQ),
  displayName: c('text', REQ),
  roles: c('jsonb', REQ),
  active: c('bool', REQ),
  presenterId: c('uuid', NUL),
  lastSignInAt: c('timestamptz', NUL),
  accessApproval: c('jsonb', OPT_NUL),
  catalogLimits: c('jsonb', OPT_NUL),
};

const terms: FieldTable<Term> = {
  name: c('text', REQ),
  code: c('text', REQ),
  sequence: c('int', REQ),
  startDate: c('date', NUL),
  endDate: c('date', NUL),
  registrationOpens: c('date', NUL),
  registrationCloses: c('date', NUL),
  status: c('text', REQ),
  notes: c('text', OPT),
};

const series: FieldTable<NumberingSeries> = {
  name: c('text', REQ),
  pattern: c('text', REQ),
  start: c('int', REQ, 'start_number'),
  end: c('int', NUL, 'end_number'),
  kinds: c('jsonb', REQ),
  perTerm: c('bool', REQ),
  active: c('bool', REQ),
};

const presenters: FieldTable<Presenter> = {
  name: c('text', REQ),
  sortName: c('text', OPT),
  bio: c('text', REQ),
  photoUrl: c('text', OPT),
  photoAttachmentId: c('uuid', OPT_NUL),
  email: c('text', OPT),
  phone: c('text', OPT),
  street: c('text', OPT),
  city: c('text', OPT),
  state: c('text', OPT),
  zip: c('text', OPT),
  website: c('text', OPT),
  defaultFeeCents: c('bigint', REQ),
  taxFormOnFile: c('bool', REQ),
  notes: c('text', OPT),
  active: c('bool', REQ),
  custom: c('jsonb', REQ),
};

const hosts: FieldTable<Host> = {
  name: c('text', REQ),
  kind: c('text', REQ),
  contactName: c('text', OPT),
  email: c('text', OPT),
  phone: c('text', OPT),
  notes: c('text', OPT),
  active: c('bool', REQ),
};

const venues: FieldTable<Venue> = {
  name: c('text', REQ),
  room: c('text', OPT),
  street: c('text', OPT),
  city: c('text', OPT),
  state: c('text', OPT),
  zip: c('text', OPT),
  capacity: c('int', NUL),
  accessibilityNotes: c('text', OPT),
  directions: c('text', OPT),
  active: c('bool', REQ),
};

const attachments: FieldTable<AttachmentMeta> = {
  name: c('text', REQ),
  mimeType: c('text', REQ),
  size: c('bigint', REQ),
  purpose: c('text', REQ),
  offeringId: c('uuid', NUL),
  presenterId: c('uuid', NUL),
  blobKey: c('text', REQ),
};

const offerings: FieldTable<Offering> = {
  termId: c('uuid', NUL),
  number: c('text', REQ),
  title: c('text', REQ),
  subtitle: c('text', OPT),
  description: c('text', REQ),
  catalogBlurb: c('text', OPT),
  kind: c('text', REQ),
  category: c('text', REQ),
  status: c('text', REQ),
  presenterIds: c('jsonb', REQ),
  hostId: c('uuid', NUL),
  venueId: c('uuid', NUL),
  locationNote: c('text', OPT),
  schedule: c('jsonb', REQ),
  topics: c('jsonb', OPT),
  capacity: c('int', NUL),
  minimum: c('int', OPT_NUL),
  feeCents: c('bigint', REQ),
  memberFeeCents: c('bigint', NUL),
  doorPriceCents: c('bigint', NUL),
  presenterFeeCents: c('bigint', REQ),
  otherCostCents: c('bigint', REQ),
  registrationCloses: c('date', OPT_NUL),
  imageUrl: c('text', OPT),
  imageAttachmentId: c('uuid', OPT_NUL),
  imageCredit: c('text', OPT),
  catalogOrder: c('int', OPT),
  featured: c('bool', OPT),
  setup: c('jsonb', OPT_NUL),
  poster: c('jsonb', OPT_NUL),
  custom: c('jsonb', REQ),
};

const people: FieldTable<Person> = {
  firstName: c('text', REQ),
  lastName: c('text', REQ),
  studentNumber: c('text', OPT),
  email: c('text', OPT),
  phone: c('text', OPT),
  cellPhone: c('text', OPT),
  building: c('text', OPT),
  unit: c('text', OPT),
  unlisted: c('bool', OPT),
  street: c('text', OPT),
  city: c('text', OPT),
  state: c('text', OPT),
  zip: c('text', OPT),
  birthDate: c('date', NUL),
  memberStatus: c('text', REQ),
  memberSince: c('date', NUL),
  emergencyContactName: c('text', OPT),
  emergencyContactPhone: c('text', OPT),
  accessibilityNeeds: c('text', OPT),
  contactPrefs: c('jsonb', REQ),
  howHeard: c('text', OPT),
  notes: c('text', OPT),
  mergedIntoId: c('uuid', NUL),
  notDuplicateOfIds: c('jsonb', OPT),
  custom: c('jsonb', REQ),
};

const registrations: FieldTable<Registration> = {
  personId: c('uuid', REQ),
  termId: c('uuid', NUL),
  source: c('text', REQ),
  status: c('text', REQ),
  confirmationCode: c('text', REQ),
  submittedAt: c('timestamptz', REQ),
  enteredByUserId: c('uuid', NUL),
  totalCents: c('bigint', REQ),
  confirmation: c('jsonb', REQ),
  notes: c('text', OPT),
  custom: c('jsonb', REQ),
};

const enrollments: FieldTable<Enrollment> = {
  registrationId: c('uuid', NUL),
  personId: c('uuid', REQ),
  offeringId: c('uuid', REQ),
  priceCents: c('bigint', REQ),
  status: c('text', REQ),
  waitlistPosition: c('int', NUL),
  custom: c('jsonb', REQ),
};

const batches: FieldTable<DepositBatch> = {
  label: c('text', REQ),
  preparedByName: c('text', REQ),
  preparedAt: c('timestamptz', REQ),
  depositedOn: c('date', NUL),
  notes: c('text', OPT),
  countedCents: c('bigint', OPT_NUL),
};

const payments: FieldTable<Payment> = {
  personId: c('uuid', NUL),
  registrationId: c('uuid', NUL),
  offeringId: c('uuid', NUL),
  termId: c('uuid', NUL),
  kind: c('text', REQ),
  method: c('text', REQ),
  amountCents: c('bigint', REQ),
  receivedOn: c('date', REQ),
  checkNumber: c('text', OPT),
  reference: c('text', OPT),
  batchId: c('uuid', NUL),
  recordedByUserId: c('uuid', NUL),
  notes: c('text', OPT),
  reversesPaymentId: c('uuid', OPT_NUL),
  fund: c('text', OPT),
  thankedOn: c('date', OPT_NUL),
  thankedBy: c('text', OPT),
};

const expenses: FieldTable<Expense> = {
  offeringId: c('uuid', NUL),
  termId: c('uuid', NUL),
  presenterId: c('uuid', NUL),
  kind: c('text', REQ),
  payee: c('text', REQ),
  amountCents: c('bigint', REQ),
  paidOn: c('date', NUL),
  checkNumber: c('text', OPT),
  notes: c('text', OPT),
  method: c('text', OPT_NUL),
  fund: c('text', OPT),
  voucherDate: c('date', OPT_NUL),
  voucherNumber: c('text', OPT),
};

const sessions: FieldTable<SessionLog> = {
  offeringId: c('uuid', REQ),
  date: c('date', REQ, 'session_date'),
  held: c('bool', REQ),
  walkInCount: c('int', REQ),
  notes: c('text', OPT),
  calledOffReason: c('text', OPT),
  recordedByUserId: c('uuid', NUL),
};

const attendance: FieldTable<Attendance> = {
  offeringId: c('uuid', REQ),
  date: c('date', REQ, 'session_date'),
  personId: c('uuid', REQ),
  present: c('bool', REQ),
};

const bookings: FieldTable<Booking> = {
  termId: c('uuid', NUL),
  title: c('text', REQ),
  kind: c('text', REQ),
  category: c('text', REQ),
  // Column names that are not SQL words, as in sessions.
  date: c('date', NUL, 'booking_date'),
  start: c('text', NUL, 'start_time'),
  end: c('text', NUL, 'end_time'),
  venueId: c('uuid', NUL),
  presenterId: c('uuid', NUL),
  presenterName: c('text', REQ),
  presenterEmail: c('text', OPT),
  presenterPhone: c('text', OPT),
  abstract: c('text', REQ),
  bio: c('text', REQ),
  honorariumCents: c('bigint', REQ),
  honorariumAuthorizedOn: c('date', NUL),
  honorariumAuthorizedBy: c('text', OPT),
  hostId: c('uuid', NUL),
  notes: c('text', OPT),
  bookedByUserId: c('uuid', NUL),
  bookedByName: c('text', REQ),
  status: c('text', REQ),
  decidedOn: c('date', NUL),
  decidedBy: c('text', OPT),
  decisionNote: c('text', OPT),
  offeringId: c('uuid', NUL),
};

const documents: FieldTable<CouncilDocument> = {
  title: c('text', REQ),
  kind: c('text', REQ),
  date: c('date', NUL, 'document_date'),
  body: c('text', REQ),
  link: c('text', OPT),
  keptAt: c('text', OPT),
  status: c('text', REQ),
};

const awards: FieldTable<Award> = {
  year: c('int', REQ, 'award_year'),
  applicantName: c('text', REQ),
  email: c('text', OPT),
  phone: c('text', OPT),
  affiliation: c('text', OPT),
  college: c('text', REQ),
  program: c('text', OPT),
  statement: c('text', OPT),
  interviewNotes: c('text', OPT),
  status: c('text', REQ),
  amountCents: c('bigint', NUL),
  approvedOn: c('date', NUL),
  payouts: c('jsonb', REQ),
};

const videos: FieldTable<Video> = {
  title: c('text', REQ),
  presenterName: c('text', OPT),
  description: c('text', OPT),
  url: c('text', REQ),
  recordedOn: c('date', NUL),
  offeringId: c('uuid', NUL),
  termId: c('uuid', NUL),
  permissionOnFile: c('bool', REQ),
  published: c('bool', REQ),
};

const savedReports: FieldTable<SavedReport> = {
  name: c('text', REQ),
  description: c('text', OPT),
  parts: c('jsonb', REQ),
  ownerUserId: c('uuid', NUL),
  ownerName: c('text', OPT),
  shared: c('bool', REQ),
};

const catalogs: FieldTable<Catalog> = {
  termId: c('uuid', NUL),
  name: c('text', REQ),
  status: c('text', REQ),
  look: c('jsonb', REQ),
  sections: c('jsonb', REQ),
  cover: c('jsonb', NUL),
  printed: c('jsonb', NUL),
};

const messages: FieldTable<Message> = {
  channel: c('text', REQ),
  purpose: c('text', REQ),
  subject: c('text', OPT),
  recipientCount: c('int', REQ),
  termId: c('uuid', NUL),
  offeringIds: c('jsonb', REQ),
  status: c('text', REQ),
  sentAt: c('timestamptz', NUL),
  sentByUserId: c('uuid', NUL),
  error: c('text', OPT),
};

const audit: FieldTable<AuditEntry> = {
  at: c('timestamptz', REQ),
  userId: c('uuid', NUL),
  userName: c('text', OPT),
  action: c('text', REQ),
  collection: c('text', OPT),
  // Text, not uuid: the settings record's id is 'settings'.
  recordId: c('text', OPT),
  summary: c('text', REQ),
};

type AllTables = { [K in CollectionName]: FieldTable<RecordTypes[K]> };
const FIELD_TABLES: AllTables = {
  settings, users, terms, series, presenters, hosts, venues, attachments, offerings, people,
  registrations, enrollments, batches, payments, expenses, sessions, attendance, bookings, documents, awards, videos,
  savedReports, catalogs, messages, audit,
};

/** Table names: the collection name, except users (app_users, beside Supabase's auth.users) and savedReports. */
export const TABLE_NAMES: Record<CollectionName, string> = {
  settings: 'settings', users: 'app_users', terms: 'terms', series: 'series', presenters: 'presenters',
  hosts: 'hosts', venues: 'venues', attachments: 'attachments', offerings: 'offerings', people: 'people',
  registrations: 'registrations', enrollments: 'enrollments', batches: 'batches', payments: 'payments',
  expenses: 'expenses', sessions: 'sessions', attendance: 'attendance',
  bookings: 'bookings', documents: 'documents', awards: 'awards', videos: 'videos', savedReports: 'saved_reports', catalogs: 'catalogs',
  messages: 'messages', audit: 'audit',
};

/** People are read through people_visible, which blanks contact details for roles without people.viewContact. */
const READ_FROM: Partial<Record<CollectionName, string>> = { people: 'people_visible' };

export function snakeCase(field: string): string {
  return field.replace(/[A-Z]/g, ch => `_${ch.toLowerCase()}`);
}

function buildSpec(collection: CollectionName): TableSpec {
  const table = FIELD_TABLES[collection] as unknown as Record<string, { type: ColumnType; optional: boolean; nullable: boolean; column?: string }>;
  return {
    collection,
    table: TABLE_NAMES[collection],
    readFrom: READ_FROM[collection] ?? TABLE_NAMES[collection],
    idType: collection === 'settings' ? 'text' : 'uuid',
    columns: Object.entries(table).map(([field, s]) => ({
      field, column: s.column ?? snakeCase(field), type: s.type, optional: s.optional, nullable: s.nullable,
    })),
  };
}

export const TABLE_SPECS: Record<CollectionName, TableSpec> = Object.fromEntries(
  (Object.keys(FIELD_TABLES) as CollectionName[]).map(name => [name, buildSpec(name)]),
) as Record<CollectionName, TableSpec>;

/** Columns every table has besides the model fields. */
export const BASE_COLUMNS = ['id', 'version', 'created_at', 'updated_at', 'extra'] as const;

/** The column list to select for a collection (never auth_user_id or other server-only columns). */
export function selectList(spec: TableSpec): string {
  return [...BASE_COLUMNS, ...spec.columns.map(c => c.column)].join(',');
}
