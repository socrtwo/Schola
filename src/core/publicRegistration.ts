/**
 * What the public pages (#/ and #/register) can see and do. The public is not
 * signed in, so it never touches the collections directly:
 *  - browser / file modes: a local implementation over the DataStore
 *    (src/core/registration.ts), only on the device where Schola runs;
 *  - Supabase: a view of published offerings and a server function that
 *    applies the registration rules (docs/ARCHITECTURE.md).
 */
import type {
  Cents, CustomFieldDef, CustomValues, ID, ISODate, OfferingKind, OrgProfile, PolicyPage,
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
  presenterBios: { name: string; bio: string; photoUrl?: string }[];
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
  featured?: boolean;
}

export interface PublicSchoolInfo {
  org: OrgProfile;
  offeringKinds: OfferingKind[];
  registration: RegistrationRules;
  /** Only fields with onRegistrationForm, and never sensitive ones unless asked on the form. */
  formFields: CustomFieldDef[];
  policies: PolicyPage[];
  membershipLabel: string | null;
}

export interface PublicRegistrationInput {
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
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
  schoolInfo(): Promise<PublicSchoolInfo>;
  listOfferings(): Promise<PublicOffering[]>;
  /** The website's own pages, places, recordings and classes called off. */
  site(): Promise<PublicSite>;
  /** Throws ValidationError (field messages) or DomainError (e.g. nothing could be enrolled). */
  submit(input: PublicRegistrationInput): Promise<PublicRegistrationResult>;
}
