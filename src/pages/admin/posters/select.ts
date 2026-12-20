import type { ISODate, Offering, OfferingKind } from '../../../core/model';
import { firstSessionDate, sessionsBetween, type WeekRange } from '../../../core/schedule';

/**
 * A one-off offering gets a poster of its own: its kind is marked as not
 * recurring in Settings (lectures, workshops, trips…). An offering whose kind
 * is unknown counts as one-off when it meets on a single date.
 */
export function isOneOff(o: Offering, kinds: readonly OfferingKind[]): boolean {
  const kind = kinds.find(k => k.key === o.kind);
  if (kind) return !kind.recurring;
  return o.schedule.kind === 'single';
}

const byFirstDate = (a: Offering, b: Offering) =>
  (firstSessionDate(a.schedule) ?? '9999').localeCompare(firstSessionDate(b.schedule) ?? '9999') || a.title.localeCompare(b.title);

/** Published one-off offerings that meet during the week, in date order. */
export function postersForWeek(offerings: readonly Offering[], kinds: readonly OfferingKind[], week: WeekRange): Offering[] {
  const ids = new Set(sessionsBetween(offerings, week.start, week.end).map(s => s.offering.id));
  return offerings.filter(o => ids.has(o.id) && isOneOff(o, kinds)).sort(byFirstDate);
}

/** Published one-off offerings in a term (inTerm decides membership), in date order. */
export function postersForTerm(offerings: readonly Offering[], kinds: readonly OfferingKind[], inTerm: (o: Offering) => boolean): Offering[] {
  return offerings.filter(o => o.status === 'published' && inTerm(o) && isOneOff(o, kinds)).sort(byFirstDate);
}

/** Picture addresses that are safe to put on a poster: https web addresses and embedded images. */
export function isSafeImageUrl(url: string | undefined | null): url is string {
  if (!url) return false;
  const u = url.trim();
  return /^https:\/\/[^\s]+$/i.test(u) || /^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+$/i.test(u);
}

/** The dates an offering meets on, for a poster: "Tuesday, September 8, 2026". */
export function longPosterDate(d: ISODate): string {
  const [y, m, day] = d.split('-').map(Number);
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const weekday = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
  return `${WEEKDAYS[weekday]}, ${MONTHS[m - 1]} ${day}, ${y}`;
}
