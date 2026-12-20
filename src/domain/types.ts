/**
 * Schola data model (schema version 2, introduced in v1.4.0).
 *
 * Rules that the rest of the code relies on:
 *  - Every record has a stable string `id`. People are never identified by
 *    name: two students called "Pat Smith" are two records with two ids.
 *  - Every amount of money is an integer number of cents (`...Cents`).
 *  - The ledger (`payments`) is the single source of truth for money received.
 *    Reports are derived from it and must reconcile with it to the cent.
 */

/** Bump when the stored shape changes; add a migration in store/migrate.ts. */
export const SCHEMA_VERSION = 2;

/** Integer number of cents. Never a fractional dollar amount. */
export type Cents = number;

export type OfferingFormat = 'course' | 'lecture' | 'workshop' | 'performance';
export const OFFERING_FORMATS: OfferingFormat[] = ['course', 'lecture', 'workshop', 'performance'];

export type RecordSource = 'demo' | 'manual' | 'registration' | 'import' | 'migration';

export interface Student {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  /** ISO date YYYY-MM-DD when known. */
  dob?: string;
  gender?: string;
  education?: string;
  notes?: string;
  /** True for records that belong to the built-in demonstration data set. */
  demo?: boolean;
  /** Fingerprint of the imported row this record came from, so importing a file twice adds nothing. */
  importKey?: string;
  source: RecordSource;
  createdAt: number;
  updatedAt: number;
}

export interface Course {
  id: string;
  /** Short catalog code shown to staff, e.g. "GD-01". Editable; not an identifier. */
  code: string;
  title: string;
  instructor: string;
  day: string;
  time: string;
  location: string;
  capacity: number;
  term: string;
  category: string;
  feeCents: Cents;
  doorPriceCents: Cents;
  description: string;
  imageUrl?: string;
  format: OfferingFormat;
  weeks: number;
  /** ISO date of the first meeting. */
  startDate: string;
  /** Archived offerings keep their history but accept no new registrations. */
  archived?: boolean;
  demo?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Enrollment {
  id: string;
  studentId: string;
  courseId: string;
  status: 'enrolled' | 'cancelled';
  /** Fee owed for this enrollment, fixed when the person enrolled. */
  feeCents: Cents;
  registrationId?: string;
  enrolledAt: number;
  cancelledAt?: number;
  demo?: boolean;
}

export const PAYMENT_CATEGORIES = [
  'Course Fee', 'Membership', 'Materials', 'Donation', 'Fee', 'Door', 'Other',
] as const;
export type PaymentCategory = typeof PAYMENT_CATEGORIES[number];

export const PAYMENT_METHODS = ['Cash', 'Check', 'Credit Card', 'Other'] as const;
export type PaymentMethod = typeof PAYMENT_METHODS[number];

export interface PaymentAllocation {
  courseId: string;
  amountCents: Cents;
}

/** One line of the ledger: one physical tender (a check, a cash amount, a card charge). */
export interface Payment {
  id: string;
  /** ISO date (local calendar day) the money was received. */
  date: string;
  /** Positive = money received. Negative = refund. Never zero. */
  amountCents: Cents;
  category: PaymentCategory;
  method: PaymentMethod;
  description: string;
  /** Payer, when the payment has been tied to a directory record. */
  studentId?: string;
  /** Name as written on the check/receipt. Kept even when `studentId` is set. */
  payerName: string;
  /** Offering a single-course payment belongs to (door money, materials, one course fee). */
  courseId?: string;
  /** How a course-fee payment that covers several offerings is divided between them. */
  allocations?: PaymentAllocation[];
  checkNumber?: string;
  /** Registration that produced this payment. */
  registrationId?: string;
  /** Attendance session that produced this payment (door money / session donations). */
  sessionId?: string;
  /** Check batch this payment was deposited with. A payment is in at most one batch. */
  batchId?: string;
  /** Identifier from another system (e.g. Square transaction id); blocks duplicate imports. */
  externalId?: string;
  /** Voided payments stay in the ledger for the audit trail but count as $0. */
  voided?: boolean;
  voidReason?: string;
  voidedAt?: number;
  /** How the payer was linked: 'name-unique' links came from an import and deserve a second look. */
  matchBasis?: 'manual' | 'registration' | 'name-unique';
  demo?: boolean;
  createdAt: number;
  updatedAt: number;
}

export type RegistrationPaymentMethod = 'cash' | 'check' | 'card' | 'none';

export interface Registration {
  id: string;
  mode: 'online' | 'paper';
  /** Directory record this registration belongs to. */
  studentId: string;
  /** What was typed on the form, kept verbatim as the record of the submission. */
  studentName: string;
  email: string;
  phone: string;
  dob?: string;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  /** Offerings the person was newly enrolled in by this registration. */
  courseIds: string[];
  /** Offerings on the form that were skipped because the person was already enrolled. */
  alreadyEnrolledCourseIds?: string[];
  expectedCents: Cents;
  amountEnclosedCents: Cents;
  paymentMethod: RegistrationPaymentMethod;
  checkNumber?: string;
  /** Ledger entries created from the money enclosed with this registration. */
  paymentIds: string[];
  confirmationCode: string;
  confirmationSent: boolean;
  /** How the directory record was chosen. */
  studentMatch: 'new' | 'email' | 'phone' | 'dob' | 'manual';
  cancelledAt?: number;
  recordedAt: number;
}

export interface AttendanceSession {
  id: string;
  courseId: string;
  /** ISO date of the meeting. One record per offering per date. */
  sessionDate: string;
  /**
   * False only for records migrated from v1.3 and earlier, which stored totals
   * but not who attended. They show `legacyPresentCount` until re-saved.
   */
  individualsRecorded: boolean;
  /** Students marked present. */
  presentStudentIds: string[];
  /** Roster at the time the record was saved (so absences stay visible later). */
  rosterStudentIds: string[];
  legacyPresentCount?: number;
  legacyRosterCount?: number;
  /** Walk-ins who paid at the door. */
  doorCount: number;
  doorRevenueCents: Cents;
  donationsCents: Cents;
  notes?: string;
  recordedAt: number;
  updatedAt: number;
}

export interface CheckBatch {
  id: string;
  label: string;
  preparedBy: string;
  preparedAt: number;
  notes?: string;
  /** Ledger payments handed to the treasurer in this batch, in report order. */
  paymentIds: string[];
  status: 'open' | 'reconciled';
  /** Filled in by the treasurer when the deposit is confirmed against the bank. */
  depositDate?: string;
  depositAmountCents?: Cents;
  reconciledBy?: string;
  reconciledAt?: number;
  reconcileNotes?: string;
}

/** A "walk-in / pay at the door" contact kept only for reminders. */
export interface Contact {
  id: string;
  name: string;
  email: string;
  phone: string;
  notes?: string;
}

export interface ReminderLog {
  id: string;
  weekStart: string;
  courseIds: string[];
  recipientCount: number;
  sentAt: number;
  channel: 'email' | 'sms' | 'both';
}

export type TextScale = 'normal' | 'large' | 'xlarge';

export interface Settings {
  orgName: string;
  orgTagline: string;
  helpPhone: string;
  termLabel: string;
  mailingAddress: string;
  /** Default state on the registration form. */
  defaultState: string;
  preparerName: string;
  reminderCadenceDays: number;
  textScale: TextScale;
}

export interface Meta {
  schemaVersion: number;
  /** 'demo' = built-in demonstration data (plus anything entered on top of it). 'own' = the school's own data. */
  dataset: 'demo' | 'own';
  initializedAt: number;
  appVersionAtInit: string;
  /** Set when records from v1.0–v1.3 were converted. The old keys are left in place. */
  migratedFromLegacyAt?: number;
  /** How many records of each kind the upgrade converted (and how many it had to skip). */
  migrationSummary?: Record<string, number>;
  /** Set when staff dismiss the "your records were brought forward" notice. */
  migrationAcknowledgedAt?: number;
  lastBackupAt?: number;
  /** Time of the most recent change to any record. */
  lastChangeAt?: number;
}

/** Everything the application stores, as one value. */
export interface Db {
  meta: Meta;
  settings: Settings;
  students: Student[];
  courses: Course[];
  enrollments: Enrollment[];
  payments: Payment[];
  registrations: Registration[];
  attendance: AttendanceSession[];
  batches: CheckBatch[];
  contacts: Contact[];
  reminderLog: ReminderLog[];
}

/** Names of the record collections in a Db (everything except meta/settings). */
export const COLLECTIONS = [
  'students', 'courses', 'enrollments', 'payments', 'registrations',
  'attendance', 'batches', 'contacts', 'reminderLog',
] as const;
export type CollectionName = typeof COLLECTIONS[number];

/** Metadata for a file attached to an offering (the bytes live in IndexedDB). */
export interface Attachment {
  id: string;
  courseId: string;
  name: string;
  type: string;
  size: number;
  createdAt: number;
}

export const DEFAULT_SETTINGS: Settings = {
  orgName: '',
  orgTagline: 'Continuing Education',
  helpPhone: '',
  termLabel: '',
  mailingAddress: '',
  defaultState: '',
  preparerName: '',
  reminderCadenceDays: 7,
  textScale: 'normal',
};
