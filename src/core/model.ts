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
  /** Shown in color in the registration list, e.g. performances among lectures. */
  highlight?: boolean;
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
  /** Put on top of the weekly email about this week, when Schola sends it by itself. */
  weeklyNote?: { week: ISODate; text: string };
  /**
   * What Schola sends by itself once an administrator has switched sending on
   * (src/core/mail). The switch is kept by the server, not here, so that a
   * restored backup never starts sending.
   */
  /** An email to everyone who registers, also on paper or by phone. Absent = yes. */
  confirmations?: boolean;
  /** With the confirmation, a file that puts the classes into a calendar. Absent = yes. */
  confirmationCalendar?: boolean;
  /** The school's own words under the list of classes, in emails and letters. */
  confirmationNote?: string;
  /** Under the letters, e.g. "Ana Rivera, Registrar". */
  signedBy?: string;
  /** Remind people this many days before a class; absent or 0 = no reminders. */
  remindDaysBefore?: number;
  /** The most emails a day; absent = DAILY_LIMIT. */
  dailyLimit?: number;
  /** Who prints the posters and the catalog. */
  printerName?: string;
  printerEmail?: string;
}

/**
 * A page of the school's public website (#/page/<slug>): about the school,
 * bylaws, how to apply for an award… The page whose slug is 'home', once
 * published, is what visitors see first.
 */
export interface SitePage {
  id: ID;
  /** Part of the page's address: small letters, digits and '-'. Unique. */
  slug: string;
  title: string;
  /** Simple Markdown, like policy pages. */
  body: string;
  published: boolean;
  /** Listed in the public menu. */
  inMenu: boolean;
  order: number;
}

/** One line of news on the first page of the website. */
export interface NewsLine {
  id: ID;
  text: string;
  published: boolean;
  order: number;
}

/** An entry in the website's menu that leads somewhere else, e.g. a document (PDF). */
export interface MenuLink {
  id: ID;
  label: string;
  /** http(s) only. */
  url: string;
  order: number;
}

/** The sets of colors a school can choose from for its public pages (src/index.css). */
export const SITE_COLORS = ['navy', 'plum', 'forest', 'wine'] as const;
export type SiteColors = typeof SITE_COLORS[number];

/** The first page and the frame of the public website. */
export interface HomeContent {
  /** Show the name of the current term under the menu, e.g. "Spring 2027". */
  showTerm: boolean;
  news: NewsLine[];
  links: MenuLink[];
  pictureUrl?: string;
  /** The picture as a file the school keeps, e.g. the cover of the catalog. Comes before pictureUrl. */
  pictureAttachmentId?: ID | null;
  /** What the picture shows, for people who cannot see it. */
  pictureAlt?: string;
  /** Colors of the public pages. Absent = navy. */
  colors?: SiteColors;
  /** Small print at the bottom of every page. */
  footer?: string;
  /** The page on giving to the school (#/donate). */
  donate: { published: boolean; label: string; body: string; url?: string };
}

/**
 * A line at the top of the registration list that ticks every offering of
 * some kinds at once, e.g. "001 All evening lectures". It costs what the
 * offerings cost together.
 */
export interface RegistrationPass {
  id: ID;
  number: string;
  title: string;
  /** Offering kind keys. */
  kinds: string[];
}

/**
 * Registering by finding yourself in the school's own list of people, for a
 * school whose students all live in one community: name, or building and unit.
 */
export interface DirectoryRules {
  enabled: boolean;
  /** Someone who is not on the list may fill in the ordinary form. */
  allowNew: boolean;
  /** What the school calls the people on the list, e.g. "Resident". */
  personLabel: string;
  buildings: string[];
  /** Ask for the last four digits of the phone on file before showing or adding registrations. */
  phoneCheck: boolean;
  /** How new student IDs look: literal text with {n} or {n:0000}; '' = numbers are typed by hand. */
  studentNumberPattern: string;
  /** Read by pressing "Instructions". Simple Markdown. */
  instructions?: string;
  passes: RegistrationPass[];
  /** Heading and note above the offerings that meet more than once. */
  classesHeading?: string;
  classesNote?: string;
}

/** An office or committee of the school, for the list of who does what. */
export interface Position {
  id: ID;
  title: string;
  /** Heading it is listed under, e.g. "Officers" or "Committees". */
  group: string;
  /** Who holds it now, as it should be shown; several names are fine. */
  holder?: string;
  /** Shown on the website when published, so use a school address. */
  email?: string;
  /** The job description, in simple Markdown. */
  duties: string;
  published: boolean;
  order: number;
}

/** A purse kept apart in the books, e.g. the program, an awards fund, an endowment. */
export interface Fund {
  key: string;
  label: string;
  /** Where its money is kept, if not where the way of paying decides. */
  account?: string;
  /** What was in it at the start of `openingOn`, before anything recorded here. */
  openingCents?: Cents;
  openingOn?: ISODate | null;
}

/** Money moved from one fund to another, e.g. a surplus given to the awards. */
export interface FundTransfer {
  id: ID;
  on: ISODate;
  from: string;
  to: string;
  amountCents: Cents;
  note?: string;
}

/** One line of a year's budget. */
export interface BudgetLine {
  id: ID;
  /** The calendar year in which the fiscal year starts. */
  year: number;
  fund: string;
  direction: 'income' | 'expense';
  /** The kind of payment or expense it plans for, e.g. 'registration' or 'presenter-fee'. */
  kind: string;
  amountCents: Cents;
}

export interface FinanceRules {
  /** 1 = January … 12 = December. */
  fiscalYearStartMonth: number;
  /** Always at least one. The first is used when nothing else decides. */
  funds: Fund[];
  /** Fund that donations go to unless a payment says otherwise. */
  donationFund: string;
  /** Names of the bank accounts, by way of paying ("Checks go to…"). */
  accountByMethod: Partial<Record<PaymentMethod, string>>;
  budget: BudgetLine[];
  transfers: FundTransfer[];
  /** Donations of this much or more are listed for a personal thank-you; null = none. */
  thankFromCents: Cents | null;
  /** Ask for the date of the invoice or voucher before an expense can be marked paid. */
  requireVoucher: boolean;
}

/** The school's yearly awards (scholarships): what it is called and its dates. */
export interface AwardsProgram {
  name: string;
  campaignFrom: ISODate | null;
  campaignTo: ISODate | null;
  applicationsClose: ISODate | null;
  selectionOn: ISODate | null;
  ceremonyOn: ISODate | null;
  /** The usual amount of one award. */
  amountCents: Cents | null;
  /** Who may apply, and how. Simple Markdown. */
  qualifications: string;
  /** Show it on the website. */
  published: boolean;
}

/** A day, or several in a row, on which the school does not meet. */
export interface DayOff {
  id: ID;
  name: string;
  from: ISODate;
  /** null = one day. */
  to: ISODate | null;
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
  /**
   * The next six are optional: absent on a school set up before they existed.
   * Read them through src/core/site.ts, directory.ts, finance.ts and awards.ts,
   * which fill in what is missing.
   */
  sitePages?: SitePage[];
  home?: HomeContent;
  directory?: DirectoryRules;
  positions?: Position[];
  finance?: FinanceRules;
  awardsProgram?: AwardsProgram;
  /** Days on which the school does not meet. Public holidays are known without it (src/core/holidays.ts). */
  daysOff?: DayOff[];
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
  /**
   * The term's own number; offering numbers can begin with it ({term.seq}). It may be the same every
   * year (1 for each fall, 2 for each spring), so src/core/termOrder.ts orders terms by their dates.
   */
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
 *   {term.seq}           the term's own number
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
  /** Dates to be announced; `never`: there is nothing to come to, e.g. a textbook that is ordered with the form. */
  | { kind: 'tba'; never?: boolean };

/** What one meeting of a course is about, and who speaks. */
export interface MeetingTopic {
  date: ISODate;
  title: string;
  text?: string;
  speaker?: string;
}

export type OfferingStatus = 'draft' | 'published' | 'cancelled' | 'archived';

export type RoomLayout = 'rows' | 'classroom' | 'tables' | 'u-shape' | 'circle' | 'open' | 'other';

/** How the room should be made ready for an offering, and what is needed in it. */
export interface RoomSetup {
  layout: RoomLayout;
  chairs: number | null;
  tables: number | null;
  /** e.g. "Projector and screen", "Microphone", "Piano". */
  equipment: string[];
  /** Anything the people who set up the room should know. */
  instructions?: string;
  /** When the room must be ready; null = not decided. */
  readyBy: ISOTime | null;
  /** 'planned' = written down; 'asked' = housekeeping was asked; 'confirmed' = they agreed. */
  status: 'planned' | 'asked' | 'confirmed';
}

/** Whether the poster for an offering may be handed out. */
export interface PosterApproval {
  status: 'asked' | 'approved' | 'changes';
  byName: string;
  on: ISODate;
  note?: string;
}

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
  /** For courses with another subject at each meeting. */
  topics?: MeetingTopic[];
  /** null = no enrollment limit. */
  capacity: number | null;
  /** The fewest people it is held for; absent or null = not decided. */
  minimum?: number | null;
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
  /** Absent = nobody has said how the room should be set up. */
  setup?: RoomSetup | null;
  /** Absent = approval of the poster was never asked for. */
  poster?: PosterApproval | null;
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
  /** false = no weekly email and news, though emails about their own registrations. Absent = as `email`. */
  weekly?: boolean;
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
  /** The school's own number for this person ("Student ID"). */
  studentNumber?: string;
  email?: string;
  phone?: string;
  cellPhone?: string;
  /** Where they live inside the community, for a school whose students all live in one. */
  building?: string;
  unit?: string;
  /** Asked to be left out of the online registration list: no visitor can find them or register them from it. */
  unlisted?: boolean;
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
  /** Fund.key. Absent: donations go to the donation fund, the rest to the first fund. */
  fund?: string;
  /** For donations: when somebody from the school thanked the donor, and who. */
  thankedOn?: ISODate | null;
  thankedBy?: string;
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
  /** Fund.key. Absent = the first fund. */
  fund?: string;
  /** Date and number of the invoice or voucher the payment is based on. */
  voucherDate?: ISODate | null;
  voucherNumber?: string;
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
  /**
   * Set when the meeting was called off, e.g. for snow. Unlike `notes`, which
   * are for staff, this is shown to the public with the cancellation.
   */
  calledOffReason?: string;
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
// Planning, council records, awards, recordings
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 'proposed' = somebody found a presenter; 'tentative' = the program chair
 * reserved the date; 'accepted' = the material is ready for the catalog and
 * the offering was made from it.
 */
export type BookingStatus = 'proposed' | 'tentative' | 'accepted' | 'declined' | 'withdrawn';

/** A presenter and date being arranged for a coming term: one line of the booking grid. */
export interface Booking extends BaseRecord {
  termId: ID | null;
  title: string;
  /** OfferingKind.key */
  kind: string;
  category: string;
  /** null = no date agreed yet. */
  date: ISODate | null;
  start: ISOTime | null;
  end: ISOTime | null;
  venueId: ID | null;
  /** The presenter's record, once there is one; the name is kept either way. */
  presenterId: ID | null;
  presenterName: string;
  presenterEmail?: string;
  presenterPhone?: string;
  /** Description for the catalog. */
  abstract: string;
  /** About the presenter, for the catalog. */
  bio: string;
  /** What the presenter asks to be paid; 0 = nothing. */
  honorariumCents: Cents;
  /** null = not authorized. Changing the amount takes the authorization away. */
  honorariumAuthorizedOn: ISODate | null;
  honorariumAuthorizedBy?: string;
  hostId: ID | null;
  /** Equipment, travel, dinner with the presenter… */
  notes?: string;
  bookedByUserId: ID | null;
  bookedByName: string;
  status: BookingStatus;
  decidedOn: ISODate | null;
  decidedBy?: string;
  /** Why it was declined, or what is still needed. */
  decisionNote?: string;
  /** The offering made when the booking was accepted. */
  offeringId: ID | null;
}

export type DocumentKind =
  | 'minutes' | 'agenda' | 'notice' | 'decision' | 'bylaws' | 'job-description'
  | 'report' | 'correspondence' | 'catalog' | 'other';

/** A record of the school's council: minutes, agendas, bylaws, old catalogs… For staff only. */
export interface CouncilDocument extends BaseRecord {
  title: string;
  kind: DocumentKind;
  /** The day of the meeting, or the date on the document. */
  date: ISODate | null;
  /** Simple Markdown; may be empty when `link` or `keptAt` says where it is. */
  body: string;
  /** Web address of the file, if it is kept elsewhere. */
  link?: string;
  /** Where the paper original is, e.g. "Office, blue binder". */
  keptAt?: string;
  status: 'draft' | 'final';
}

export type AwardStatus = 'applied' | 'interviewed' | 'nominated' | 'approved' | 'declined';

export interface AwardPayout {
  id: ID;
  on: ISODate;
  amountCents: Cents;
  /** Usually the college. */
  paidTo: string;
  reference?: string;
}

/** One application for the school's award, and what became of it. Private. */
export interface Award extends BaseRecord {
  /** The year of the ceremony. */
  year: number;
  applicantName: string;
  email?: string;
  phone?: string;
  /** Where the applicant works or belongs, e.g. a dining room. */
  affiliation?: string;
  college: string;
  program?: string;
  statement?: string;
  interviewNotes?: string;
  status: AwardStatus;
  /** Amount awarded; null until decided. */
  amountCents: Cents | null;
  /** When the council approved the amount. */
  approvedOn: ISODate | null;
  payouts: AwardPayout[];
}

/** A recording for the public video library. The video itself stays where it is hosted. */
export interface Video extends BaseRecord {
  title: string;
  presenterName?: string;
  description?: string;
  url: string;
  recordedOn: ISODate | null;
  offeringId: ID | null;
  termId: ID | null;
  /** The presenter agreed to be recorded and shown. */
  permissionOnFile: boolean;
  published: boolean;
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

/** The catalog of one term: its sections, its cover, and the copy that was printed. */
export interface Catalog extends BaseRecord {
  termId: ID | null;
  /** e.g. "Spring 2027 catalog". */
  name: string;
  /** 'final' = finished and printed; opened again before anything is changed. */
  status: 'draft' | 'final';
  look: import('./catalog/types').CatalogLook;
  /** In the order of the pages. Empty = only the cover was begun. Read them with readSections (catalog/sections.ts). */
  sections: import('./catalog/types').CatalogSection[];
  /** null = nobody has made one: a plain one is printed. */
  cover: import('./catalog/types').CoverDesign | null;
  printed: import('./catalog/types').PrintedCopy | null;
}

/** The council's approval of what an account may do. Counts only for the roles it lists. */
export interface AccessApproval {
  roles: import('./roles').Role[];
  on: ISODate;
  by: string;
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
  /** Absent = the council has not approved this account's access yet. */
  accessApproval?: AccessApproval | null;
  /** For the 'catalog-editor' role: the parts of the catalog they may change. Absent or null = all of it. */
  catalogLimits?: import('./catalog/types').CatalogLimits | null;
}

/** A report somebody made and kept. */
export interface SavedReport extends BaseRecord {
  name: string;
  description?: string;
  /** One report or several on one document, as in src/core/reports/types.ts. Read them with readDefinition: they may be older than this app. */
  parts: import('./reports/types').ReportDefinition[];
  /** The account that made it; null on a device without accounts. */
  ownerUserId: ID | null;
  ownerName?: string;
  /** Everybody who sees reports may open it. What each of them sees in it still depends on their own account. */
  shared: boolean;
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
  purpose: 'image' | 'material' | 'cover' | 'logo' | 'catalog' | 'other';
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
  bookings: Booking;
  documents: CouncilDocument;
  awards: Award;
  videos: Video;
  savedReports: SavedReport;
  catalogs: Catalog;
}

export type CollectionName = keyof RecordTypes;

/** In dependency order: a record only points at collections listed before it. */
export const COLLECTIONS: readonly CollectionName[] = [
  'settings', 'users', 'terms', 'series', 'presenters', 'hosts', 'venues', 'attachments',
  'offerings', 'people', 'registrations', 'enrollments', 'batches', 'payments', 'expenses',
  'sessions', 'attendance', 'bookings', 'documents', 'awards', 'videos', 'savedReports', 'catalogs', 'messages', 'audit',
] as const;

/** What a caller supplies to create a record; the store fills in the rest. */
export type NewRecord<T extends BaseRecord> = Omit<T, keyof BaseRecord> & { id?: ID };
/** What a caller may change on an existing record. */
export type RecordPatch<T extends BaseRecord> = Partial<Omit<T, keyof BaseRecord>>;
