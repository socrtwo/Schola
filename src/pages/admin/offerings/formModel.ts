/**
 * The offering form's working copy (everything as typed) and its conversion
 * to a stored Offering. Pure, so the rules can be tested without a screen.
 */
import type {
  CustomFieldDef, ID, NewRecord, Offering, OfferingStatus, RecordPatch,
} from '../../../core/model';
import type { CatalogOfferingField } from '../../../core/roles';
import { centsToDecimal, parseMoney } from '../../../core/money';
import { numberTaken } from '../../../core/numbering';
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
  capacity: string;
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
  | 'termId' | 'number' | 'title' | 'kind' | 'capacity' | 'fee' | 'memberFee' | 'doorPrice' | 'presenterFee'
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
    capacity: o.capacity === null ? '' : String(o.capacity),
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
    capacity: '', fee: '', memberFee: '', doorPrice: '', presenterFee: '', otherCost: '',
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

/** The record to save, or the problems to show beside each box. */
export function offeringFromDraft(d: OfferingDraft, ctx: DraftContext): DraftResult {
  const errors: OfferingErrors = {};
  const termId = d.termId || null;
  const title = d.title.trim();
  if (!title) errors.title = 'Enter a title for the offering.';
  if (!d.kind) errors.kind = 'Choose what kind of offering this is.';

  const number = d.number.trim();
  if (number && numberTaken(number, termId, ctx.offerings, ctx.existing?.id)) {
    const other = ctx.offerings.find(o => o.id !== ctx.existing?.id && o.termId === termId && o.status !== 'archived' && o.number.trim() === number);
    errors.number = `Number ${number} is already used${other ? ` by “${other.title}”` : ''} in this term. Choose another number.`;
  }

  let capacity: number | null = null;
  if (d.capacity.trim()) {
    const n = parseWhole(d.capacity);
    if (n === null || n < 1) errors.capacity = 'Enter the most people who can enroll, a whole number such as 20, or leave it blank for no limit.';
    else capacity = n;
  }

  const fee = moneyBox(d.fee, { required: 'Enter the fee. Enter 0 if it is free.', label: 'fee' }, errors, 'fee');
  const memberFee = moneyBox(d.memberFee, { label: 'member fee' }, errors, 'memberFee');
  const doorPrice = moneyBox(d.doorPrice, { label: 'door price' }, errors, 'doorPrice');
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

  const { schedule, errors: scheduleErrors } = scheduleFromDraft(d.schedule);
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
  if (ctx.existing && ctx.existing.imageAttachmentId !== undefined) record.imageAttachmentId = ctx.existing.imageAttachmentId;
  return { record, errors, scheduleErrors, customErrors };
}

/** True when the draft differs from where it started (to ask before throwing changes away). */
export function draftChanged(a: OfferingDraft, b: OfferingDraft): boolean {
  return JSON.stringify(a) !== JSON.stringify(b);
}

/** The catalog boxes of the form: what a catalog editor may change (CATALOG_OFFERING_FIELDS). */
export type CatalogDraft = Pick<OfferingDraft, 'title' | 'subtitle' | 'description' | 'catalogBlurb' | 'imageUrl' | 'imageCredit' | 'catalogOrder' | 'featured'>;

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
export function catalogPatchFromDraft(d: CatalogDraft, existing: Offering): CatalogResult {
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
  return { patch: patch as RecordPatch<Offering>, errors };
}
