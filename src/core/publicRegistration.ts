/**
 * What the public pages (#/ and #/register) can see and do. The public is not
 * signed in, so it never touches the collections directly:
 *  - browser / file modes: a local implementation over the DataStore
 *    (src/core/registration.ts), only on the device where Schola runs;
 *  - Supabase: a view of published offerings and a server function that
 *    applies the registration rules (docs/ARCHITECTURE.md).
 */
import type {
  Cents, CustomFieldDef, CustomValues, DirectoryRules, ID, ISODate, MeetingTopic, OfferingKind, OrgProfile, PolicyPage,
  RegistrationRules, Schedule,
} from './model';
import type { WindowStatus } from './deadlines';
import type { PublicSite } from './site';

/** Only what the public may see about an offering. */
export interface PublicOffering {
  id: ID;
  termId: ID | null;
  termName: string | null;
  number: string;
  title: string;
  subtitle?: string;
  description: string;
  catalogBlurb?: string;
  kind: string;
  category: string;
  presenterNames: string[];
  presenterBios: { name: string; bio: string; photoUrl?: string; /** A kept file, see openFile(). */ photoKey?: string }[];
  hostName: string | null;
  venueName: string | null;
  venueAddress: string | null;
  schedule: Schedule;
  feeCents: Cents;
  memberFeeCents: Cents | null;
  doorPriceCents: Cents | null;
  /** null = no limit. */
  spotsLeft: number | null;
  waitlistAvailable: boolean;
  window: { status: WindowStatus; canRegister: boolean; closesOn: ISODate | null; lateFeeCents: Cents; message: string };
  imageUrl?: string;
  /** A kept file, see openFile(). */
  imageKey?: string;
  /** What each meeting is about. */
  topics?: MeetingTopic[];
  featured?: boolean;
}

/** A printed catalog the school offers for download. */
export interface PublicCatalogFile {
  name: string;
  termId: ID | null;
  termName: string | null;
  key: string;
  fileName: string;
  size: number;
}

/** Registering by finding yourself in the school's list (DirectoryRules without what only staff need). */
export type PublicDirectory = Omit<DirectoryRules, 'enabled' | 'studentNumberPattern'>;

export interface PublicSchoolInfo {
  org: OrgProfile;
  offeringKinds: OfferingKind[];
  registration: RegistrationRules;
  /** Only fields with onRegistrationForm, and never sensitive ones unless asked on the form. */
  formFields: CustomFieldDef[];
  policies: PolicyPage[];
  membershipLabel: string | null;
  currentTermId: ID | null;
  /** For calendar files; null = not known (older tables). */
  timezone: string | null;
  /** null = everyone fills in the ordinary form. */
  directory: PublicDirectory | null;
  /** The school's logo, a kept file. */
  logoKey?: string | null;
  /** The newest first. */
  catalogs?: PublicCatalogFile[];
  /** The server emails everybody who registers. */
  emailsConfirmations?: boolean;
}

/** `email` is partly hidden. */
export interface LeftList { left: boolean; email: string }

/** First and last name, or building and unit (or all four). */
export interface FindPersonQuery {
  firstName?: string;
  lastName?: string;
  building?: string;
  unit?: string;
}

/**
 * Someone found in the school's list, as far as anybody may see it: enough to
 * recognise yourself, not enough to learn somebody else's address or number.
 */
export interface FoundPerson {
  personId: ID;
  name: string;
  studentNumber: string | null;
  /** Partly hidden, e.g. "p•••@e•••.org". */
  email: string | null;
  /** Partly hidden, e.g. "•••-•••-••42". */
  phone: string | null;
  cellPhone: string | null;
  building: string | null;
  /** Partly hidden, except to someone who searched by it. */
  unit: string | null;
}

/** A place this person already has, in a term that is not archived. */
export interface HeldPlace {
  offeringId: ID;
  number: string;
  title: string;
  termId: ID | null;
  schedule: Schedule;
  status: 'enrolled' | 'waitlisted';
  /** Place in the queue, when waitlisted. */
  position: number | null;
}

export interface PersonPlaces {
  /** Pays the members' price. */
  isMember: boolean;
  places: HeldPlace[];
}

export interface PublicRegistrationInput {
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  /** Where they live inside the community, for a school that has a list of buildings. */
  building?: string;
  unit?: string;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  birthDate?: ISODate | null;
  isMember?: boolean;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  accessibilityNeeds?: string;
  contactPrefs?: { email: boolean; sms: boolean; mail: boolean };
  offeringIds: ID[];
  /** Join the waitlist for any offering that is full. */
  acceptWaitlist: boolean;
  custom?: CustomValues;
  howHeard?: string;
  /** Someone found with findPeople(): their details come from the school's list and nothing else above is used. */
  personId?: ID;
  /** Last four digits of their phone, when the school asks for them. */
  phoneCheck?: string;
}

export type OfferingOutcome =
  | { offeringId: ID; result: 'enrolled'; priceCents: Cents }
  | { offeringId: ID; result: 'waitlisted'; position: number }
  | { offeringId: ID; result: 'refused'; reason: string };

export interface PublicRegistrationResult {
  confirmationCode: string;
  registrationId: ID;
  outcomes: OfferingOutcome[];
  /** Enrolled prices plus any late fee. */
  totalCents: Cents;
  lateFeeCents: Cents;
}

export interface PublicRegistrationApi {
  /** A picture or catalog that visitors may see, by its key; null = not there (any more). */
  openFile?(key: string): Promise<Blob | null>;
  schoolInfo(): Promise<PublicSchoolInfo>;
  listOfferings(): Promise<PublicOffering[]>;
  /** The website's own pages, places, recordings and classes called off. */
  site(): Promise<PublicSite>;
  /** Throws ValidationError (nothing to search for) or DomainError ('lookup-off', 'too-many'). */
  findPeople(query: FindPersonQuery): Promise<FoundPerson[]>;
  /** Throws DomainError ('lookup-off', 'too-many', 'person-not-found', 'phone-check'). */
  personPlaces(personId: ID, phoneCheck?: string): Promise<PersonPlaces>;
  /** Throws ValidationError (field messages) or DomainError (e.g. nothing could be enrolled). */
  submit(input: PublicRegistrationInput): Promise<PublicRegistrationResult>;
  /** Leaves the mailing list with the code from an email, or joins it again; null = the code is not known (any more). */
  leaveList?(code: string, leave: boolean): Promise<LeftList | null>;
}
