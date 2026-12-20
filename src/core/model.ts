/**
 * Schola data model, version 2.
 *
 * One model for every storage mode (this browser, a Schola database file,
 * Supabase, Google Sheets, MySQL/MariaDB, PostgreSQL, Microsoft Access).
 * Every connector stores exactly these records, so a full backup made in one
 * mode can be restored into any other (see docs/ARCHITECTURE.md).
 *
 * Conventions (all connectors must keep them):
 *  - ids are UUID strings made on the client (newId), never database sequences,
 *    so records keep their id when they move between storage modes;
 *  - money is integer cents (Cents), never floating-point dollars;
 *  - calendar dates are 'YYYY-MM-DD' strings in the school's local calendar
 *    (ISODate), clock times are 'HH:MM' 24-hour (ISOTime), and moments in time
 *    are ISO-8601 UTC strings (Timestamp);
 *  - `version` starts at 1 and goes up by one on every update; an update that
 *    names an older version is refused (ConflictError) instead of overwriting
 *    someone else's change;
 *  - optional text is `undefined` or a string, never null; fields typed
 *    `X | null` use null to mean an explicit "none" (e.g. no deadline).
 */

export type ID = string;
/** 'YYYY-MM-DD', a calendar day in the school's local time zone. */
export type ISODate = string;
/** 'HH:MM', 24-hour clock. */
export type ISOTime = string;
/** ISO 8601 UTC, e.g. '2026-12-20T17:05:00.000Z'. */
export type Timestamp = string;
/** Integer number of cents. */
export type Cents = number;

export interface BaseRecord {
  id: ID;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  version: number;
}

export type CustomValue = string | number | boolean | null;
/** Values of the custom fields defined in Settings.customFields, by field key. */
export type CustomValues = Record<string, CustomValue>;

// ─────────────────────────────────────────────────────────────────────────────
// Settings (a single record whose id is SETTINGS_ID)
// ─────────────────────────────────────────────────────────────────────────────

export const SETTINGS_ID = 'settings';

/** How the school year is divided. 'none' = offerings are not grouped into terms. */
export type TermSystem = 'semesters-2' | 'semesters-3' | 'semesters-4' | 'quarters' | 'custom' | 'none';

export interface OrgProfile {
  name: string;
  shortName?: string;
  tagline?: string;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  phone?: string;
  email?: string;
  website?: string;
  /** Printed on the mail-in form: "Make checks payable to …". */
  checksPayableTo?: string;
  /** Postal address registrations are mailed to, if different from the main address. */
  mailRegistrationsTo?: string;
  logoAttachmentId?: ID | null;
}

/** A kind of offering (course, lecture, workshop…). `recurring` = meets more than once. */
export interface OfferingKind {
  key: string;
  label: string;
  recurring: boolean;
}

export type CustomFieldEntity = 'person' | 'offering' | 'registration' | 'enrollment' | 'presenter';
export type CustomFieldType = 'text' | 'longtext' | 'number' | 'yesno' | 'date' | 'choice';

export interface CustomFieldDef {
  /** Stable key used in CustomValues; letters, digits and '_' only. */
  key: string;
  label: string;
  entity: CustomFieldEntity;
  type: CustomFieldType;
  /** For type 'choice'. */
  options?: string[];
  required?: boolean;
  /** Ask for it on the public registration form. */
  onRegistrationForm?: boolean;
  /** Print it as a column on attendance sheets. */
  onAttendanceSheet?: boolean;
  /** Visible only to roles with 'people.viewContact' (e.g. medical notes). */
  sensitive?: boolean;
  order: number;
}

/** A page of policy text for the catalog (refunds, weather, accessibility, privacy…). */
export interface PolicyPage {
  id: ID;
  title: string;
  /** Markdown. */
  body: string;
  includeInCatalog: boolean;
  order: number;
}

/**
 * Registration deadlines.
 *  - 'none': registration never closes on its own;
 *  - 'term': each term's registrationCloses date applies (null on a term = no deadline);
 *  - 'per-offering': each offering closes `daysBeforeFirstSession` days before it first
 *    meets, unless the offering sets its own registrationCloses.
 * An offering's own registrationCloses (a date, or null for "no deadline") always wins.
 */
export interface RegistrationRules {
  deadlineMode: 'none' | 'term' | 'per-offering';
  daysBeforeFirstSession: number;
  allowLateRegistration: boolean;
  lateFeeCents: Cents;
  waitlistEnabled: boolean;
  /** People may pay at the door without registering. */
  walkInsAllowed: boolean;
  publicFormEnabled: boolean;
  requireBirthDate: boolean;
  requireAddress: boolean;
}

export interface MembershipRules {
  enabled: boolean;
  feeCents: Cents;
  label: string;
}

export interface CommunicationSettings {
  /** 0 = Sunday … 6 = Saturday. */
  weeklyEmailDay: number;
  weeklyEmailTime: ISOTime;
  weeklyEmailEnabled: boolean;
  fromName?: string;
  replyTo?: string;
}

export interface Settings extends BaseRecord {
  schemaVersion: 2;
  org: OrgProfile;
  termSystem: TermSystem;
  currentTermId: ID | null;
  offeringKinds: OfferingKind[];
  categories: string[];
  customFields: CustomFieldDef[];
  policies: PolicyPage[];
  registration: RegistrationRules;
  membership: MembershipRules;
  communications: CommunicationSettings;
  timezone: string;
  currency: 'USD';
  /** 0 = Sunday, 1 = Monday. */
  weekStartsOn: 0 | 1;
  setupMode: 'wizard' | 'manual' | null;
  setupCompletedAt: Timestamp | null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Terms and numbering
// ─────────────────────────────────────────────────────────────────────────────

export interface Term extends BaseRecord {
  /** e.g. "Fall 2026", "Q2 2027". */
  name: string;
  /** Short code usable in offering numbers, e.g. "1", "F26". */
  code: string;
  /** Position in the sequence of all terms (1, 2, 3 …); used by {term.seq} and for comparisons. */
  sequence: number;
  startDate: ISODate | null;
  endDate: ISODate | null;
  /** null = open as soon as offerings are published. */
  registrationOpens: ISODate | null;
  /** null = no deadline for this term. */
  registrationCloses: ISODate | null;
  status: 'planning' | 'open' | 'closed' | 'archived';
  notes?: string;
}

/**
 * A numbering series for offerings. `pattern` is literal text with tokens:
 *   {n} {n:00} {n:000}   the running number, optionally zero-padded
 *   {term.seq}           the term's sequence number
 *   {term.code}          the term's code
 *   {yyyy} {yy}          the year the term starts
 * Example: pattern "{term.seq}{n:00}" with start 50, end 60 gives 150–160 in
 * term 1 and 250–260 in term 2. Any offering may also be numbered by hand.
 */
export interface NumberingSeries extends BaseRecord {
  name: string;
  pattern: string;
  start: number;
  /** null = no upper limit. */
  end: number | null;
  /** Offering kind keys this series applies to; empty = any kind. */
  kinds: string[];
  /** Numbering restarts in every term. */
  perTerm: boolean;
  active: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// Offerings and the people and places around them
// ─────────────────────────────────────────────────────────────────────────────

export interface TimeRange {
  start: ISOTime | null;
  end: ISOTime | null;
}

/** When an offering meets. Dates are expanded by src/core/schedule.ts. */
export type Schedule =
  | ({ kind: 'single'; date: ISODate } & TimeRange)
  | ({
      kind: 'weekly';
      firstDate: ISODate;
      /** Repeat every N weeks (1 = weekly, 2 = every other week). */
      everyNWeeks: number;
      /** Stop after this many meetings, or on `until`; at least one must be set. */
      count: number | null;
      until: ISODate | null;
      skipDates: ISODate[];
    } & TimeRange)
  | ({
      kind: 'monthly';
      firstDate: ISODate;
      /** Meets on the Nth weekday of the month (weekday of firstDate); -1 = last. */
      ordinal: 1 | 2 | 3 | 4 | -1;
      count: number | null;
      until: ISODate | null;
      skipDates: ISODate[];
    } & TimeRange)
  | ({ kind: 'dates'; dates: ISODate[] } & TimeRange)
  | { kind: 'tba' };

export type OfferingStatus = 'draft' | 'published' | 'cancelled' | 'archived';

export interface Offering extends BaseRecord {
  termId: ID | null;
  /** Catalog number, e.g. "105" or "ART-2"; unique within a term. */
  number: string;
  title: string;
  subtitle?: string;
  description: string;
  /** Short text for the catalog and posters; falls back to description. */
  catalogBlurb?: string;
  /** OfferingKind.key */
  kind: string;
  category: string;
  status: OfferingStatus;
  presenterIds: ID[];
  hostId: ID | null;
  venueId: ID | null;
  locationNote?: string;
  schedule: Schedule;
  /** null = no enrollment limit. */
  capacity: number | null;
  feeCents: Cents;
  /** Member price; null = same as feeCents. */
  memberFeeCents: Cents | null;
  /** Admission at the door; null = no door admission. */
  doorPriceCents: Cents | null;
  /** Planned presenter pay (actual payments are Expense records). */
  presenterFeeCents: Cents;
  /** Other planned costs (room, materials…). */
  otherCostCents: Cents;
  /** undefined = follow Settings.registration; a date = closes then; null = no deadline. */
  registrationCloses?: ISODate | null;
  imageUrl?: string;
  imageAttachmentId?: ID | null;
  imageCredit?: string;
  catalogOrder?: number;
  featured?: boolean;
  custom: CustomValues;
}

export interface Presenter extends BaseRecord {
  name: string;
  /** For alphabetical lists, e.g. "Rivera, Ana". */
  sortName?: string;
  bio: string;
  photoUrl?: string;
  photoAttachmentId?: ID | null;
  email?: string;
  phone?: string;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  website?: string;
  defaultFeeCents: Cents;
  /** e.g. a W-9 has been received. */
  taxFormOnFile: boolean;
  notes?: string;
  active: boolean;
  custom: CustomValues;
}

export interface Host extends BaseRecord {
  name: string;
  kind: 'organization' | 'person';
  contactName?: string;
  email?: string;
  phone?: string;
  notes?: string;
  active: boolean;
}

export interface Venue extends BaseRecord {
  name: string;
  room?: string;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  capacity: number | null;
  accessibilityNotes?: string;
  directions?: string;
  active: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// People and registrations
// ─────────────────────────────────────────────────────────────────────────────

export type MemberStatus = 'member' | 'non-member' | 'honorary' | 'prospect';

export interface ContactPrefs {
  email: boolean;
  sms: boolean;
  mail: boolean;
}

/**
 * Anyone the school deals with as a learner or contact. Two people are never
 * treated as the same person because their names match: see samePerson() in
 * src/core/people.ts (name AND email or phone must match), and merging is
 * always a deliberate staff action that records mergedIntoId.
 */
export interface Person extends BaseRecord {
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  birthDate: ISODate | null;
  memberStatus: MemberStatus;
  memberSince: ISODate | null;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  accessibilityNeeds?: string;
  contactPrefs: ContactPrefs;
  howHeard?: string;
  notes?: string;
  /** Set when a staff member merged this record into another; the record is then hidden. */
  mergedIntoId: ID | null;
  /**
   * People a staff member compared with this one and confirmed are different
   * people, so the pair is not suggested as a possible duplicate again. Kept on
   * both records. Optional: absent means none.
   */
  notDuplicateOfIds?: ID[];
  custom: CustomValues;
}

export type RegistrationSource = 'online' | 'paper' | 'phone' | 'door' | 'staff' | 'import';

export interface ConfirmationLog {
  emailedAt: Timestamp | null;
  textedAt: Timestamp | null;
  mailedAt: Timestamp | null;
  printedAt: Timestamp | null;
}

export interface Registration extends BaseRecord {
  personId: ID;
  termId: ID | null;
  source: RegistrationSource;
  status: 'submitted' | 'confirmed' | 'cancelled';
  /** Short code given to the registrant, e.g. "K7Q-4MD". */
  confirmationCode: string;
  submittedAt: Timestamp;
  enteredByUserId: ID | null;
  /** Total of the enrollment prices at the time of registration. */
  totalCents: Cents;
  confirmation: ConfirmationLog;
  notes?: string;
  custom: CustomValues;
}

/** One person in one offering. Capacity counts 'enrolled' rows only. */
export interface Enrollment extends BaseRecord {
  registrationId: ID | null;
  personId: ID;
  offeringId: ID;
  priceCents: Cents;
  status: 'enrolled' | 'waitlisted' | 'cancelled';
  waitlistPosition: number | null;
  custom: CustomValues;
}

// ─────────────────────────────────────────────────────────────────────────────
// Money
// ─────────────────────────────────────────────────────────────────────────────

export type PaymentKind =
  | 'registration' | 'door' | 'donation' | 'membership' | 'materials' | 'late-fee' | 'refund' | 'other';
export type PaymentMethod = 'check' | 'cash' | 'card' | 'paypal' | 'stripe' | 'bank' | 'other';

/** Money received (or refunded: negative amountCents with kind 'refund'). */
export interface Payment extends BaseRecord {
  personId: ID | null;
  registrationId: ID | null;
  offeringId: ID | null;
  termId: ID | null;
  kind: PaymentKind;
  method: PaymentMethod;
  amountCents: Cents;
  receivedOn: ISODate;
  checkNumber?: string;
  /** Processor or bank reference. */
  reference?: string;
  batchId: ID | null;
  recordedByUserId: ID | null;
  notes?: string;
  /**
   * Set on a correcting entry: the payment it cancels out. Money history is
   * never edited; a mistake is corrected by an offsetting entry that points
   * at the original. Optional: absent means this is not a correction.
   */
  reversesPaymentId?: ID | null;
}

export type ExpenseKind =
  | 'presenter-fee' | 'venue' | 'materials' | 'printing' | 'postage' | 'advertising' | 'other';

/** Money paid out. */
export interface Expense extends BaseRecord {
  offeringId: ID | null;
  termId: ID | null;
  presenterId: ID | null;
  kind: ExpenseKind;
  payee: string;
  amountCents: Cents;
  paidOn: ISODate | null;
  /** How it was paid. Optional: absent on records that never said. */
  method?: PaymentMethod | null;
  checkNumber?: string;
  notes?: string;
}

/** A bank deposit of checks and cash; payments point to it with batchId. */
export interface DepositBatch extends BaseRecord {
  label: string;
  preparedByName: string;
  preparedAt: Timestamp;
  depositedOn: ISODate | null;
  /**
   * What was counted when the batch was closed (compared with the total of its
   * payments). Optional: absent or null while the batch is open.
   */
  countedCents?: Cents | null;
  notes?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Meetings and attendance
// ─────────────────────────────────────────────────────────────────────────────

/** One meeting of an offering, created when attendance is first taken. */
export interface SessionLog extends BaseRecord {
  offeringId: ID;
  date: ISODate;
  /** false = the meeting was cancelled. */
  held: boolean;
  /** People who came without registering. Door money is a Payment of kind 'door'. */
  walkInCount: number;
  notes?: string;
  recordedByUserId: ID | null;
}

/** One registered person at one meeting; unique by (offeringId, date, personId). */
export interface Attendance extends BaseRecord {
  offeringId: ID;
  date: ISODate;
  personId: ID;
  present: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// Communications, accounts, audit, files
// ─────────────────────────────────────────────────────────────────────────────

export interface Message extends BaseRecord {
  channel: 'email' | 'sms' | 'mail' | 'print';
  purpose: 'weekly' | 'confirmation' | 'cancellation' | 'reminder' | 'custom';
  subject?: string;
  recipientCount: number;
  termId: ID | null;
  offeringIds: ID[];
  /**
   * 'handed-off' = opened in the person's own mail or text app (browser mode);
   * whether it was then sent is not known.
   */
  status: 'scheduled' | 'sent' | 'handed-off' | 'failed';
  sentAt: Timestamp | null;
  sentByUserId: ID | null;
  error?: string;
}

/**
 * A person who can sign in to the editors' screens. Passwords are never stored
 * here: the auth provider of the storage mode keeps them (see src/core/auth.ts).
 */
export interface AppUser extends BaseRecord {
  email: string;
  displayName: string;
  roles: import('./roles').Role[];
  active: boolean;
  /** For the 'presenter' role: which presenter record is theirs. */
  presenterId: ID | null;
  lastSignInAt: Timestamp | null;
}

export interface AuditEntry extends BaseRecord {
  at: Timestamp;
  userId: ID | null;
  userName?: string;
  action:
    | 'create' | 'update' | 'delete' | 'import' | 'export' | 'restore'
    | 'switch-storage' | 'sign-in' | 'sign-out' | 'settings';
  collection?: string;
  recordId?: ID;
  summary: string;
}

export interface AttachmentMeta extends BaseRecord {
  name: string;
  mimeType: string;
  size: number;
  purpose: 'image' | 'material' | 'cover' | 'logo' | 'other';
  offeringId: ID | null;
  presenterId: ID | null;
  /** Key of the bytes in the store's BlobStore. */
  blobKey: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// The collections every storage mode provides
// ─────────────────────────────────────────────────────────────────────────────

export interface RecordTypes {
  settings: Settings;
  terms: Term;
  series: NumberingSeries;
  offerings: Offering;
  presenters: Presenter;
  hosts: Host;
  venues: Venue;
  people: Person;
  registrations: Registration;
  enrollments: Enrollment;
  payments: Payment;
  expenses: Expense;
  batches: DepositBatch;
  sessions: SessionLog;
  attendance: Attendance;
  messages: Message;
  users: AppUser;
  audit: AuditEntry;
  attachments: AttachmentMeta;
}

export type CollectionName = keyof RecordTypes;

/** In dependency order: a record only points at collections listed before it. */
export const COLLECTIONS: readonly CollectionName[] = [
  'settings', 'users', 'terms', 'series', 'presenters', 'hosts', 'venues', 'attachments',
  'offerings', 'people', 'registrations', 'enrollments', 'batches', 'payments', 'expenses',
  'sessions', 'attendance', 'messages', 'audit',
] as const;

/** What a caller supplies to create a record; the store fills in the rest. */
export type NewRecord<T extends BaseRecord> = Omit<T, keyof BaseRecord> & { id?: ID };
/** What a caller may change on an existing record. */
export type RecordPatch<T extends BaseRecord> = Partial<Omit<T, keyof BaseRecord>>;
