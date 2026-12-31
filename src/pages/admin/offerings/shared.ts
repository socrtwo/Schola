/** Small helpers shared by the program screens (offerings, schedule, dashboard, presenters). */
import type { SignedInUser } from '../../../core/auth';
import type { ID, Offering, OfferingKind, OfferingStatus, Settings, Term } from '../../../core/model';
import { ROLE_INFO } from '../../../core/roles';
import { firstSessionDate, formatShortDate, lastSessionDate, noMeetings } from '../../../core/schedule';
import { newestTermsFirst } from '../../../core/termOrder';

export const STATUS_LABELS: Record<OfferingStatus, string> = {
  draft: 'Draft (not public)',
  published: 'Published',
  cancelled: 'Cancelled',
  archived: 'Archived',
};

export const STATUS_SHORT: Record<OfferingStatus, string> = {
  draft: 'Draft', published: 'Published', cancelled: 'Cancelled', archived: 'Archived',
};

export const STATUS_BADGE: Record<OfferingStatus, string> = {
  draft: 'bg-gray-100 text-gray-900 border border-gray-400',
  published: 'bg-green-100 text-green-900 border border-green-400',
  cancelled: 'bg-red-100 text-red-900 border border-red-400',
  archived: 'bg-slate-200 text-slate-900 border border-slate-400',
};

/** Where an offering may go next from each status. */
export const STATUS_NEXT: Record<OfferingStatus, OfferingStatus[]> = {
  draft: ['published', 'cancelled', 'archived'],
  published: ['cancelled', 'archived', 'draft'],
  cancelled: ['published', 'archived'],
  archived: ['draft'],
};

/** What each change means, in plain words. */
export const STATUS_ACTION: Record<OfferingStatus, string> = {
  published: 'Publish: show it in the catalog and open it for registration',
  draft: 'Back to draft: hide it from the public while you work on it',
  cancelled: 'Cancel it: it will not take place',
  archived: 'Archive it: put it away; it no longer appears in lists',
};

/**
 * True when the user may only see their own offerings: every role they hold
 * that lets them see offerings is limited to 'own-offerings' (the presenter role).
 */
export function seesOnlyOwnOfferings(user: SignedInUser | null): boolean {
  if (!user) return false;
  const granting = user.roles.filter(r => ROLE_INFO[r]?.permissions.includes('offerings.view'));
  return granting.length > 0 && granting.every(r => ROLE_INFO[r]?.scope === 'own-offerings');
}

/** The offerings this user may see (presenters: only those listing their presenter record). */
export function visibleOfferings(offerings: readonly Offering[], user: SignedInUser | null): Offering[] {
  if (!seesOnlyOwnOfferings(user)) return [...offerings];
  const mine = user?.presenterId;
  return mine ? offerings.filter(o => o.presenterIds.includes(mine)) : [];
}

export function kindLabel(kind: string, kinds: readonly OfferingKind[] | undefined): string {
  return kinds?.find(k => k.key === kind)?.label ?? kind;
}

/** "Sep 8, 2026", "Sep 8 – Oct 13, 2026" or "Dates to be announced". */
export function datesText(o: Pick<Offering, 'schedule'>): string {
  const first = firstSessionDate(o.schedule);
  const last = lastSessionDate(o.schedule);
  if (!first || !last) return noMeetings(o.schedule) ? 'No meetings' : 'Dates to be announced';
  if (first === last) return formatShortDate(first);
  const [fy] = first.split('-');
  const [ly] = last.split('-');
  return fy === ly
    ? `${formatShortDate(first).replace(`, ${fy}`, '')} – ${formatShortDate(last)}`
    : `${formatShortDate(first)} – ${formatShortDate(last)}`;
}

/** The term to show first: the current term when set and present, else the newest. */
export function defaultTermId(settings: Settings | null, terms: readonly Term[]): ID | null {
  const current = settings?.currentTermId;
  if (current && terms.some(t => t.id === current)) return current;
  return newestTermsFirst(terms)[0]?.id ?? null;
}

/** A whole number typed by a person (" 20 "), or null. */
export function parseWhole(text: string): number | null {
  const s = text.trim();
  if (!/^\d{1,7}$/.test(s)) return null;
  return Number(s);
}

/** Names of the given presenters, in order, joined with commas. */
export function presenterNames(ids: readonly ID[], byId: ReadonlyMap<ID, { name: string }>): string {
  return ids.map(id => byId.get(id)?.name).filter(Boolean).join(', ');
}

/** "http(s)://…" with a host, or empty. Anything else is refused. */
export function isWebAddress(text: string): boolean {
  const s = text.trim();
  if (!s) return true;
  try {
    const u = new URL(s);
    return (u.protocol === 'https:' || u.protocol === 'http:') && !!u.hostname;
  } catch {
    return false;
  }
}

export const TERM_NONE = '__none__';
export const TERM_ALL = '__all__';
