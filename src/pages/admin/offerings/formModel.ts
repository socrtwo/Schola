/**
 * The offering form's working copy (everything as typed) and its conversion
 * to a stored Offering. Pure, so the rules can be tested without a screen.
 */
import type {
  CustomFieldDef, ID, MeetingTopic, NewRecord, Offering, OfferingStatus, RecordPatch, Schedule,
} from '../../../core/model';
import type { CatalogDetailField, CatalogOfferingField } from '../../../core/roles';
import { centsToDecimal, formatCents, parseMoney } from '../../../core/money';
import { numberTaken } from '../../../core/numbering';
import { sessionDates } from '../../../core/schedule';
import { isISODate } from '../../../core/text';
import { customDraft, customFromDraft, type CustomDraft } from './customFields';
import {
  draftFromSchedule, emptyScheduleDraft, scheduleFromDraft, type ScheduleDraft, type ScheduleErrors,
} from './scheduleDraft';
import { isWebAddress, parseWhole } from './shared';

export type ClosesMode = 'follow' | 'date' | 'none';

export interface OfferingDraft {
  /** '' = not in a term. */
  termId: string;
  number: string;
  title: string;
  subtitle: string;
  description: string;
  catalogBlurb: string;
  kind: string;
  category: string;
  status: OfferingStatus;
  presenterIds: ID[];
  hostId: string;
  venueId: string;
  locationNote: string;
  schedule: ScheduleDraft;
  topics: MeetingTopic[];
  capacity: string;
  minimum: string;
  fee: string;
  memberFee: string;
  doorPrice: string;
  presenterFee: string;
  otherCost: string;
  closesMode: ClosesMode;
  closesOn: string;
  imageUrl: string;
  imageCredit: string;
  catalogOrder: string;
  featured: boolean;
  custom: CustomDraft;
}

export type OfferingField =
  | 'termId' | 'number' | 'title' | 'kind' | 'capacity' | 'minimum' | 'fee' | 'memberFee' | 'doorPrice' | 'presenterFee'
  | 'otherCost' | 'closesOn' | 'imageUrl' | 'catalogOrder';
export type OfferingErrors = Partial<Record<OfferingField, string>>;

const money = (c: number | null | undefined) => (c === null || c === undefined ? '' : centsToDecimal(c));

export function draftFromOffering(o: Offering, customDefs: readonly CustomFieldDef[]): OfferingDraft {
  return {
    termId: o.termId ?? '',
    number: o.number,
    title: o.title,
    subtitle: o.subtitle ?? '',
    description: o.description,
    catalogBlurb: o.catalogBlurb ?? '',
    kind: o.kind,
    category: o.category,
    status: o.status,
    presenterIds: [...o.presenterIds],
    hostId: o.hostId ?? '',
    venueId: o.venueId ?? '',
    locationNote: o.locationNote ?? '',
    schedule: draftFromSchedule(o.schedule),
    topics: (o.topics ?? []).map(t => ({ ...t })),
    capacity: o.capacity === null ? '' : String(o.capacity),
    minimum: o.minimum ? String(o.minimum) : '',
    fee: money(o.feeCents),
    memberFee: money(o.memberFeeCents),
    doorPrice: money(o.doorPriceCents),
    presenterFee: money(o.presenterFeeCents),
    otherCost: money(o.otherCostCents),
    closesMode: o.registrationCloses === undefined ? 'follow' : o.registrationCloses === null ? 'none' : 'date',
    closesOn: o.registrationCloses ?? '',
    imageUrl: o.imageUrl ?? '',
    imageCredit: o.imageCredit ?? '',
    catalogOrder: o.catalogOrder === undefined || o.catalogOrder === null ? '' : String(o.catalogOrder),
    featured: !!o.featured,
    custom: customDraft(customDefs, o.custom),
  };
}

export function newOfferingDraft(opts: {
  termId: ID | null;
  kind: string;
  recurring: boolean;
  number: string;
  customDefs: readonly CustomFieldDef[];
}): OfferingDraft {
  return {
    termId: opts.termId ?? '', number: opts.number, title: '', subtitle: '', description: '', catalogBlurb: '',
    kind: opts.kind, category: '', status: 'draft', presenterIds: [], hostId: '', venueId: '', locationNote: '',
    schedule: emptyScheduleDraft(opts.recurring ? 'weekly' : 'single'),
    topics: [], capacity: '', minimum: '', fee: '', memberFee: '', doorPrice: '', presenterFee: '', otherCost: '',
    closesMode: 'follow', closesOn: '', imageUrl: '', imageCredit: '', catalogOrder: '', featured: false,
    custom: customDraft(opts.customDefs, {}),
  };
}

export interface DraftContext {
  customDefs: readonly CustomFieldDef[];
  /** All offerings, for the number clash check. */
  offerings: readonly Offering[];
  /** The record being edited (null when adding). */
  existing: Offering | null;
}

export interface DraftResult {
  record: NewRecord<Offering> | null;
  errors: OfferingErrors;
  scheduleErrors: ScheduleErrors;
  customErrors: Record<string, string>;
}

function moneyBox(text: string, opts: { required?: string; label: string }, errors: OfferingErrors, field: OfferingField): number | null | undefined {
  const t = text.trim();
  if (!t) {
    if (opts.required) errors[field] = opts.required;
    return null;
  }
  const cents = parseMoney(t);
  if (cents === null) {
    errors[field] = `That is not an amount of money. Enter the ${opts.label} like 85 or 85.00.`;
    return undefined;
  }
  return cents;
}

/** The topics worth keeping: of meetings that take place, with something written down. */
export function topicsFrom(topics: readonly MeetingTopic[], schedule: Schedule): MeetingTopic[] {
  const dates = new Set(sessionDates(schedule));
  return topics.flatMap(t => {
    const [title, text, speaker] = [t.title.trim(), t.text?.trim(), t.speaker?.trim()];
    return dates.has(t.date) && (title || text || speaker) ? [{ date: t.date, title, ...(text ? { text } : {}), ...(speaker ? { speaker } : {}) }] : [];
  }).sort((a, b) => a.date.localeCompare(b.date));
}

/** The boxes for the number, meeting dates, class size and prices (CATALOG_DETAIL_FIELDS). */
export type DetailsDraft = Pick<OfferingDraft, 'number' | 'schedule' | 'capacity' | 'minimum' | 'fee' | 'memberFee' | 'doorPrice'>;

interface DetailsResult {
  number: string;
  schedule: Schedule | null;
  capacity: number | null;
  minimum: number | null;
  /** undefined = there is a problem with the box (see errors); the same for the two below. */
  fee: number | null | undefined;
  memberFee: number | null | undefined;
  doorPrice: number | null | undefined;
  errors: OfferingErrors;
  scheduleErrors: ScheduleErrors;
}

/** Those boxes checked and converted: one set of rules for the offering form and the catalog editor's form. */
function detailsFromDraft(d: DetailsDraft, ctx: { termId: ID | null; offerings: readonly Offering[]; existingId?: ID }): DetailsResult {
  const errors: OfferingErrors = {};
  const number = d.number.trim();
  if (number && numberTaken(number, ctx.termId, ctx.offerings, ctx.existingId)) {
    const other = ctx.offerings.find(o => o.id !== ctx.existingId && o.termId === ctx.termId && o.status !== 'archived' && o.number.trim() === number);
    errors.number = `Number ${number} is already used${other ? ` by “${other.title}”` : ''} in this term. Choose another number.`;
  }

  let capacity: number | null = null;
  if (d.capacity.trim()) {
    const n = parseWhole(d.capacity);
    if (n === null || n < 1) errors.capacity = 'Enter the most people who can enroll, a whole number such as 20, or leave it blank for no limit.';
    else capacity = n;
  }
  let minimum: number | null = null;
  if (d.minimum.trim()) {
    const n = parseWhole(d.minimum);
    if (n === null || n < 1) errors.minimum = 'Enter the fewest people it is held for, a whole number such as 5, or leave it blank.';
    else if (capacity !== null && n > capacity) errors.minimum = `That is more than the ${capacity} who can enroll.`;
    else minimum = n;
  }

  const fee = moneyBox(d.fee, { required: 'Enter the fee. Enter 0 if it is free.', label: 'fee' }, errors, 'fee');
  const memberFee = moneyBox(d.memberFee, { label: 'member fee' }, errors, 'memberFee');
  const doorPrice = moneyBox(d.doorPrice, { label: 'door price' }, errors, 'doorPrice');
  const { schedule, errors: scheduleErrors } = scheduleFromDraft(d.schedule);
  return { number, schedule, capacity, minimum, fee, memberFee, doorPrice, errors, scheduleErrors };
}

/** The record to save, or the problems to show beside each box. */
export function offeringFromDraft(d: OfferingDraft, ctx: DraftContext): DraftResult {
  const termId = d.termId || null;
  const { number, schedule, capacity, minimum, fee, memberFee, doorPrice, errors, scheduleErrors } = detailsFromDraft(
    d, { termId, offerings: ctx.offerings, existingId: ctx.existing?.id },
  );
  const title = d.title.trim();
  if (!title) errors.title = 'Enter a title for the offering.';
  if (!d.kind) errors.kind = 'Choose what kind of offering this is.';

  const presenterFee = moneyBox(d.presenterFee, { label: 'presenter fee' }, errors, 'presenterFee');
  const otherCost = moneyBox(d.otherCost, { label: 'other cost' }, errors, 'otherCost');

  let registrationCloses: string | null | undefined;
  if (d.closesMode === 'none') registrationCloses = null;
  else if (d.closesMode === 'date') {
    if (!isISODate(d.closesOn)) errors.closesOn = 'Enter the last day people can register, or choose another option.';
    else registrationCloses = d.closesOn;
  } else registrationCloses = undefined;

  if (!isWebAddress(d.imageUrl)) {
    errors.imageUrl = 'The picture address must be a web address starting with https:// — or leave it blank.';
  }

  let catalogOrder: number | undefined;
  if (d.catalogOrder.trim()) {
    const n = parseWhole(d.catalogOrder);
    if (n === null) errors.catalogOrder = 'Enter a whole number such as 1, 2, 3, or leave it blank.';
    else catalogOrder = n;
  }

  const { values: custom, errors: customErrors } = customFromDraft(ctx.customDefs, d.custom, ctx.existing?.custom);

  const failed = Object.keys(errors).length > 0 || Object.keys(scheduleErrors).length > 0
    || Object.keys(customErrors).length > 0 || !schedule || fee === undefined || fee === null
    || memberFee === undefined || doorPrice === undefined || presenterFee === undefined || otherCost === undefined;
  if (failed) return { record: null, errors, scheduleErrors, customErrors };

  const record: NewRecord<Offering> = {
    termId,
    number,
    title,
    subtitle: d.subtitle.trim(),
    description: d.description.trim(),
    catalogBlurb: d.catalogBlurb.trim(),
    kind: d.kind,
    category: d.category.trim(),
    status: d.status,
    presenterIds: [...new Set(d.presenterIds)],
    hostId: d.hostId || null,
    venueId: d.venueId || null,
    locationNote: d.locationNote.trim(),
    schedule: schedule!,
    capacity,
    feeCents: fee,
    memberFeeCents: memberFee ?? null,
    doorPriceCents: doorPrice ?? null,
    presenterFeeCents: presenterFee ?? 0,
    otherCostCents: otherCost ?? 0,
    registrationCloses,
    imageUrl: d.imageUrl.trim(),
    imageCredit: d.imageCredit.trim(),
    catalogOrder,
    featured: d.featured,
    custom,
  };
  // Written only when there is something to write, or something to take away.
  const topics = topicsFrom(d.topics, schedule!);
  if (topics.length || ctx.existing?.topics?.length) record.topics = topics;
  if (minimum !== null || ctx.existing?.minimum) record.minimum = minimum;
  if (ctx.existing && ctx.existing.imageAttachmentId !== undefined) record.imageAttachmentId = ctx.existing.imageAttachmentId;
  return { record, errors, scheduleErrors, customErrors };
}

/** True when the draft differs from where it started (to ask before throwing changes away). */
export function draftChanged(a: OfferingDraft, b: OfferingDraft): boolean {
  return JSON.stringify(a) !== JSON.stringify(b);
}

/** The catalog boxes of the form: what a catalog editor may change (CATALOG_OFFERING_FIELDS). */
export type CatalogDraft = Pick<OfferingDraft, 'title' | 'subtitle' | 'description' | 'catalogBlurb' | 'imageUrl' | 'imageCredit' | 'catalogOrder' | 'featured' | 'topics'>;

export interface CatalogResult {
  /** Only the catalog fields that changed; null when a box has a problem. */
  patch: RecordPatch<Offering> | null;
  errors: OfferingErrors;
}

const blankToUndefined = (v: string | undefined) => (v === undefined || v === '' ? undefined : v);

/**
 * The catalog-only change (catalog editor): the catalog fields that differ
 * from the stored offering, and nothing else, so that prices, places, dates,
 * numbering, status, venue and host are never written.
 */
export function catalogPatchFromDraft(d: CatalogDraft, existing: Offering, schedule: Schedule = existing.schedule): CatalogResult {
  const errors: OfferingErrors = {};
  const title = d.title.trim();
  if (!title) errors.title = 'Enter a title for the offering.';
  if (!isWebAddress(d.imageUrl)) {
    errors.imageUrl = 'The picture address must be a web address starting with https:// — or leave it blank.';
  }
  let catalogOrder: number | undefined;
  if (d.catalogOrder.trim()) {
    const n = parseWhole(d.catalogOrder);
    if (n === null) errors.catalogOrder = 'Enter a whole number such as 1, 2, 3, or leave it blank.';
    else catalogOrder = n;
  }
  if (Object.keys(errors).length > 0) return { patch: null, errors };

  const patch: Partial<Record<CatalogOfferingField, unknown>> = {};
  const text = (key: 'title' | 'description', value: string) => {
    if (value !== existing[key]) patch[key] = value;
  };
  const optionalText = (key: 'subtitle' | 'catalogBlurb' | 'imageUrl' | 'imageCredit', value: string) => {
    if (blankToUndefined(value) !== blankToUndefined(existing[key])) patch[key] = value;
  };
  text('title', title);
  optionalText('subtitle', d.subtitle.trim());
  text('description', d.description.trim());
  optionalText('catalogBlurb', d.catalogBlurb.trim());
  optionalText('imageUrl', d.imageUrl.trim());
  optionalText('imageCredit', d.imageCredit.trim());
  if (catalogOrder !== (existing.catalogOrder ?? undefined)) patch.catalogOrder = catalogOrder;
  if (d.featured !== !!existing.featured) patch.featured = d.featured;
  const topics = topicsFrom(d.topics, schedule);
  if (JSON.stringify(topics) !== JSON.stringify(topicsFrom(existing.topics ?? [], schedule))) patch.topics = topics;
  return { patch: patch as RecordPatch<Offering>, errors };
}

/** The boxes a catalog editor with catalog.details.edit may change as well, as they start out. */
export function detailsDraft(o: Offering): DetailsDraft {
  return {
    number: o.number,
    schedule: draftFromSchedule(o.schedule),
    capacity: o.capacity === null ? '' : String(o.capacity),
    minimum: o.minimum ? String(o.minimum) : '',
    fee: money(o.feeCents),
    memberFee: money(o.memberFeeCents),
    doorPrice: money(o.doorPriceCents),
  };
}

export interface DetailsPatchResult {
  /** Only the details that changed; null when a changed box has a problem. */
  patch: RecordPatch<Offering> | null;
  errors: OfferingErrors;
  scheduleErrors: ScheduleErrors;
}

/**
 * The change to an offering's number, dates and times, class size and prices
 * made by a catalog editor who may change them (CATALOG_DETAIL_FIELDS). Only
 * boxes that were changed are checked and saved, so an older problem in a box
 * nobody touched does not stop a typo from being corrected.
 */
export function detailsPatchFromDraft(d: DetailsDraft, existing: Offering, offerings: readonly Offering[]): DetailsPatchResult {
  const start = detailsDraft(existing);
  const touched = (key: keyof DetailsDraft) => JSON.stringify(d[key]) !== JSON.stringify(start[key]);
  const r = detailsFromDraft(d, { termId: existing.termId, offerings, existingId: existing.id });

  const errors: OfferingErrors = {};
  for (const key of ['number', 'capacity', 'minimum', 'fee', 'memberFee', 'doorPrice'] as const) {
    if (touched(key) && r.errors[key]) errors[key] = r.errors[key];
  }
  const scheduleErrors = touched('schedule') ? r.scheduleErrors : {};
  if (Object.keys(errors).length > 0 || Object.keys(scheduleErrors).length > 0) return { patch: null, errors, scheduleErrors };

  const patch: Partial<Record<CatalogDetailField, unknown>> = {};
  if (touched('number') && r.number !== existing.number) patch.number = r.number;
  if (touched('schedule') && r.schedule && JSON.stringify(draftFromSchedule(r.schedule)) !== JSON.stringify(start.schedule)) {
    patch.schedule = r.schedule;
  }
  if (touched('capacity') && r.capacity !== existing.capacity) patch.capacity = r.capacity;
  if (touched('minimum') && r.minimum !== (existing.minimum ?? null)) patch.minimum = r.minimum;
  if (touched('fee') && r.fee !== existing.feeCents) patch.feeCents = r.fee;
  if (touched('memberFee') && r.memberFee !== (existing.memberFeeCents ?? null)) patch.memberFeeCents = r.memberFee;
  if (touched('doorPrice') && r.doorPrice !== (existing.doorPriceCents ?? null)) patch.doorPriceCents = r.doorPrice;
  return { patch: patch as RecordPatch<Offering>, errors, scheduleErrors };
}

/** What changed among those details, for the audit trail: "fee from $85.00 to $95.00; dates and times". */
export function detailsChangeText(before: Offering, patch: RecordPatch<Offering>): string {
  const cash = (c: number | null | undefined) => (c === null || c === undefined ? 'none' : formatCents(c));
  const places = (n: number | null | undefined) => (n === null || n === undefined ? 'no limit' : String(n));
  const out: string[] = [];
  if ('number' in patch) out.push(`number from ${before.number || 'none'} to ${patch.number || 'none'}`);
  if ('schedule' in patch) out.push('dates and times');
  if ('capacity' in patch) out.push(`class size from ${places(before.capacity)} to ${places(patch.capacity)}`);
  if ('minimum' in patch) out.push(`fewest people from ${before.minimum ?? 'none'} to ${patch.minimum ?? 'none'}`);
  if ('feeCents' in patch) out.push(`fee from ${cash(before.feeCents)} to ${cash(patch.feeCents)}`);
  if ('memberFeeCents' in patch) out.push(`member fee from ${cash(before.memberFeeCents)} to ${cash(patch.memberFeeCents)}`);
  if ('doorPriceCents' in patch) out.push(`price at the door from ${cash(before.doorPriceCents)} to ${cash(patch.doorPriceCents)}`);
  return out.join('; ');
}
