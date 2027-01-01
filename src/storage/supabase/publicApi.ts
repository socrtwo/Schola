/**
 * The public pages (#/ and #/register) in Supabase mode. The public is not
 * signed in and cannot read any table; it calls a few database functions that
 * are open to the anon key (supabase/migrations/*_public_api.sql and later):
 *   public_school_info()            what the catalog and form need from Settings
 *   public_list_offerings()         published offerings with presenters, venue,
 *                                   host, term and the number enrolled
 *   submit_public_registration(j)   the registration rules, in one transaction
 *   public_find_people(q),
 *   public_person_places(id, digits)  finding yourself in the school's list
 * The registration window of each offering is worked out here with the same
 * registrationWindow() code as everywhere else, using the school's date from
 * the database.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { listedForVisitors, registrationWindow } from '../../core/deadlines';
import { DomainError, ValidationError } from '../../core/errors';
import type {
  CustomFieldDef, ID, ISODate, MeetingTopic, Offering, OfferingKind, OrgProfile, PolicyPage, RegistrationRules, Schedule,
  Settings, Term,
} from '../../core/model';
import { sortPlaces } from '../../core/directory';
import type {
  FindPersonQuery, FoundPerson, LeftList, OfferingOutcome, PersonPlaces, PublicCatalogFile, PublicDirectory, PublicOffering, PublicRegistrationApi,
  PublicRegistrationInput, PublicRegistrationResult, PublicSchoolInfo,
} from '../../core/publicRegistration';
import { EMPTY_SITE, type PublicSite } from '../../core/site';
import { byTermTime } from '../../core/termOrder';
import { ATTACHMENTS_BUCKET, blobObjectName } from './store';
import { fromThrown, toScholaError, type SupabaseErrorLike } from './errors';

export const NOT_SET_UP_MESSAGE = 'Registration is not available yet: the school has not been set up.';

/** What public_list_offerings() returns for one offering. */
export interface ListedOffering {
  offering: {
    id: ID; termId: ID | null; number: string; title: string; subtitle?: string; description: string;
    catalogBlurb?: string; kind: string; category: string; status: Offering['status']; schedule: Schedule;
    capacity: number | null; feeCents: number; memberFeeCents: number | null; doorPriceCents: number | null;
    imageUrl?: string; imageKey?: string | null; topics?: MeetingTopic[] | null; featured?: boolean; catalogOrder?: number; registrationCloses?: ISODate | null;
  };
  term: { id: ID; name: string; sequence: number; status: Term['status']; registrationOpens: ISODate | null; registrationCloses: ISODate | null } | null;
  presenters: { name: string; bio: string; photoUrl?: string; photoKey?: string | null }[];
  host: { name: string } | null;
  venue: { name?: string; room?: string; street?: string; city?: string; state?: string; zip?: string } | null;
  enrolled: number;
}

export interface ListedCatalog {
  today: ISODate;
  registration: RegistrationRules;
  currentTermId: ID | null;
  offerings: ListedOffering[];
}

function venueAddress(v: ListedOffering['venue']): string | null {
  if (!v) return null;
  const cityLine = [v.city, [v.state, v.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const parts = [v.street, cityLine].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

function compareOfferingNumbers(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/** One listed offering in the shape the public pages use (as toPublicOffering() makes it in other modes). */
export function toPublicOffering(item: ListedOffering, catalog: Pick<ListedCatalog, 'today' | 'registration'>): PublicOffering {
  const o = item.offering;
  const term = item.term ? { registrationOpens: item.term.registrationOpens, registrationCloses: item.term.registrationCloses } : null;
  const w = registrationWindow(o as unknown as Offering, term as unknown as Term | null,
    { registration: catalog.registration } as Settings, catalog.today);
  const left = o.capacity === null || o.capacity === undefined ? null : Math.max(0, o.capacity - (item.enrolled ?? 0));
  const venue = item.venue;
  return {
    id: o.id,
    termId: o.termId,
    termName: item.term?.name ?? null,
    number: o.number,
    title: o.title,
    subtitle: o.subtitle,
    description: o.description,
    catalogBlurb: o.catalogBlurb,
    kind: o.kind,
    category: o.category,
    presenterNames: item.presenters.map(p => p.name),
    presenterBios: item.presenters.map(p => ({ name: p.name, bio: p.bio, ...(p.photoUrl ? { photoUrl: p.photoUrl } : {}), ...(p.photoKey ? { photoKey: p.photoKey } : {}) })),
    hostName: item.host?.name ?? null,
    venueName: venue ? [venue.name, venue.room].filter(Boolean).join(', ') : null,
    venueAddress: venueAddress(venue),
    schedule: o.schedule,
    feeCents: o.feeCents,
    memberFeeCents: o.memberFeeCents,
    doorPriceCents: o.doorPriceCents,
    spotsLeft: left,
    waitlistAvailable: Boolean(catalog.registration?.waitlistEnabled) && left === 0,
    window: { status: w.status, canRegister: w.canRegister, closesOn: w.closesOn, lateFeeCents: w.lateFeeCents, message: w.message },
    ...(o.imageUrl ? { imageUrl: o.imageUrl } : {}),
    ...(o.imageKey ? { imageKey: o.imageKey } : {}),
    ...(o.topics?.length ? { topics: o.topics } : {}),
    ...(o.featured ? { featured: true } : {}),
  };
}

/** The catalog as the public sees it: offerings that can still be shown, in catalog order. */
export function assembleCatalog(catalog: ListedCatalog): PublicOffering[] {
  const max = Number.MAX_SAFE_INTEGER;
  const byTerm = byTermTime(catalog.offerings.flatMap(item => (item.term ? [item.term] : [])));
  return listedForVisitors(catalog.offerings
    .filter(item => item.term?.status !== 'archived' && item.offering.status === 'published')
    .map(item => ({ item, p: toPublicOffering(item, catalog) }))
    .sort((a, b) => byTerm(a.item.term?.id ?? null, b.item.term?.id ?? null)
      || (a.item.offering.catalogOrder ?? max) - (b.item.offering.catalogOrder ?? max)
      || compareOfferingNumbers(a.item.offering.number, b.item.offering.number)
      || a.item.offering.title.localeCompare(b.item.offering.title))
    .map(({ p }) => p));
}

interface SchoolInfoRow {
  org: OrgProfile; offeringKinds: OfferingKind[]; registration: RegistrationRules;
  formFields: CustomFieldDef[]; policies: PolicyPage[]; membershipLabel: string | null;
  /** These are missing while the project still has older tables. */
  currentTermId?: ID | null;
  timezone?: string | null;
  directory?: PublicDirectory | null;
  logoKey?: string | null;
  catalogs?: PublicCatalogFile[] | null;
  emailsConfirmations?: boolean;
}

type Refused =
  | { ok: false; kind: 'validation'; message: string; fields: Record<string, string> }
  | { ok: false; kind: 'domain'; code: string; message: string; details?: unknown };
type SubmitResponse =
  | { ok: true; confirmationCode: string; registrationId: ID; outcomes: OfferingOutcome[]; totalCents: number; lateFeeCents: number }
  | Refused;

function refusal(r: Refused): DomainError | ValidationError {
  return r.kind === 'validation' ? new ValidationError(r.message, r.fields ?? {}) : new DomainError(r.code, r.message, r.details);
}

/** Only the fields the public may send. */
function publicInput(input: PublicRegistrationInput): Record<string, unknown> {
  const keys: (keyof PublicRegistrationInput)[] = [
    'firstName', 'lastName', 'email', 'phone', 'building', 'unit', 'street', 'city', 'state', 'zip', 'birthDate', 'isMember',
    'emergencyContactName', 'emergencyContactPhone', 'accessibilityNeeds', 'contactPrefs', 'offeringIds',
    'acceptWaitlist', 'custom', 'howHeard', 'personId', 'phoneCheck',
  ];
  const out: Record<string, unknown> = {};
  for (const k of keys) if (input[k] !== undefined) out[k] = input[k];
  return out;
}

export class SupabasePublicApi implements PublicRegistrationApi {
  constructor(private readonly client: SupabaseClient) {}

  private async call<T>(fn: string, args?: Record<string, unknown>): Promise<T | null> {
    let res: { data: unknown; error: SupabaseErrorLike | null; status: number };
    try {
      res = await this.client.rpc(fn, args) as typeof res;
    } catch (err) {
      throw fromThrown(err, { action: 'read' });
    }
    if (res.error) throw toScholaError(res.error, res.status, { action: fn === 'submit_public_registration' ? 'write' : 'read' });
    return (res.data ?? null) as T | null;
  }

  async schoolInfo(): Promise<PublicSchoolInfo> {
    const info = await this.call<SchoolInfoRow>('public_school_info');
    if (!info) throw new DomainError('not-set-up', NOT_SET_UP_MESSAGE);
    return {
      org: info.org,
      offeringKinds: info.offeringKinds ?? [],
      registration: info.registration,
      formFields: info.formFields ?? [],
      policies: info.policies ?? [],
      membershipLabel: info.membershipLabel ?? null,
      currentTermId: info.currentTermId ?? null,
      timezone: info.timezone || null,
      directory: info.directory ?? null,
      logoKey: info.logoKey ?? null,
      catalogs: info.catalogs ?? [],
      emailsConfirmations: info.emailsConfirmations === true,
    };
  }

  /** The storage rule lets visitors open only what a published offering, the website or a catalog shows. */
  async openFile(key: string): Promise<Blob | null> {
    const { data, error } = await this.client.storage.from(ATTACHMENTS_BUCKET).download(blobObjectName(key));
    return error ? null : data;
  }

  async listOfferings(): Promise<PublicOffering[]> {
    const catalog = await this.call<ListedCatalog>('public_list_offerings');
    if (!catalog) throw new DomainError('not-set-up', NOT_SET_UP_MESSAGE);
    return assembleCatalog(catalog);
  }

  /** Nothing but the offerings while the project still has older tables without public_site(). */
  async site(): Promise<PublicSite> {
    let res: { data: unknown; error: SupabaseErrorLike | null; status: number };
    try {
      res = await this.client.rpc('public_site') as typeof res;
    } catch (err) {
      throw fromThrown(err, { action: 'read' });
    }
    if (res.error?.code === 'PGRST202' || res.error?.code === '42883') return EMPTY_SITE;
    if (res.error) throw toScholaError(res.error, res.status, { action: 'read' });
    if (!res.data) throw new DomainError('not-set-up', NOT_SET_UP_MESSAGE);
    return { ...EMPTY_SITE, ...(res.data as Partial<PublicSite>) };
  }

  async submit(input: PublicRegistrationInput): Promise<PublicRegistrationResult> {
    const r = await this.call<SubmitResponse>('submit_public_registration', { input: publicInput(input) });
    if (!r) throw new DomainError('not-set-up', NOT_SET_UP_MESSAGE);
    if (r.ok) {
      return {
        confirmationCode: r.confirmationCode,
        registrationId: r.registrationId,
        outcomes: r.outcomes,
        totalCents: r.totalCents,
        lateFeeCents: r.lateFeeCents,
      };
    }
    throw refusal(r);
  }

  async findPeople(query: FindPersonQuery): Promise<FoundPerson[]> {
    const { firstName = '', lastName = '', building = '', unit = '' } = query;
    const r = await this.call<{ ok: true; people: FoundPerson[] } | Refused>('public_find_people', { query: { firstName, lastName, building, unit } });
    if (!r) throw new DomainError('not-set-up', NOT_SET_UP_MESSAGE);
    if (!r.ok) throw refusal(r);
    return r.people;
  }

  async personPlaces(personId: ID, phoneCheck?: string): Promise<PersonPlaces> {
    const r = await this.call<({ ok: true } & PersonPlaces) | Refused>('public_person_places', { person_id: personId, phone_check: phoneCheck ?? null });
    if (!r) throw new DomainError('not-set-up', NOT_SET_UP_MESSAGE);
    if (!r.ok) throw refusal(r);
    return { isMember: r.isMember, places: sortPlaces(r.places) };
  }

  leaveList(code: string, leave: boolean): Promise<LeftList | null> {
    return this.call<LeftList | null>('public_leave_list', { token: code, leave });
  }
}
