import type { CSSProperties, ReactNode } from 'react';
import { CalendarDays, Clock, DollarSign, MapPin } from 'lucide-react';
import type { Offering, OrgProfile, Presenter, Venue } from '../../../core/model';
import { formatPrice } from '../../../core/money';
import { describeSchedule, formatTime, noMeetings, sessionDates } from '../../../core/schedule';
import { formatPhone } from '../../../core/text';
import type { RegisterAddress } from './registerAddress';
import { longPosterDate } from './select';
import { useImage } from './useImage';

export type PosterTheme = 'plain' | 'navy';

export const POSTER_THEMES: Record<PosterTheme, { label: string; band: string; bandText: string; accent: string }> = {
  plain: { label: 'Black and white (uses the least ink)', band: '#ffffff', bandText: '#000000', accent: '#000000' },
  navy: { label: 'Navy and gold', band: '#1e3a5f', bandText: '#ffffff', accent: '#92400e' },
};

/** "$15 · Members $10 · $20 at the door", or "Free". */
export function feeText(o: Pick<Offering, 'feeCents' | 'memberFeeCents' | 'doorPriceCents'>): string {
  const door = o.doorPriceCents !== null && o.doorPriceCents > 0 ? `${formatPrice(o.doorPriceCents)} at the door` : '';
  if (o.feeCents <= 0) return door ? `Free when you register · ${door}` : 'Free';
  const member = o.memberFeeCents !== null && o.memberFeeCents !== o.feeCents
    ? (o.memberFeeCents === 0 ? 'Free for members' : `Members ${formatPrice(o.memberFeeCents)}`) : '';
  return [formatPrice(o.feeCents), member, door].filter(Boolean).join(' · ');
}

export function posterDates(o: Offering): string {
  const dates = sessionDates(o.schedule);
  if (dates.length === 0) return noMeetings(o.schedule) ? '' : 'Date to be announced';
  if (dates.length === 1) return longPosterDate(dates[0]);
  if (dates.length <= 3) return dates.map(longPosterDate).join('; ');
  return describeSchedule(o.schedule);
}

export function posterTime(o: Offering): string {
  if (o.schedule.kind === 'tba' || !o.schedule.start) return '';
  return o.schedule.end ? `${formatTime(o.schedule.start)} to ${formatTime(o.schedule.end)}` : formatTime(o.schedule.start);
}

export function posterPlace(o: Offering, venue: Venue | undefined): string[] {
  const lines: string[] = [];
  if (venue) {
    lines.push([venue.name, venue.room].filter(Boolean).join(', '));
    const stateZip = [venue.state, venue.zip].filter(Boolean).join(' ');
    const street = [venue.street, venue.city, stateZip].filter(Boolean).join(', ');
    if (street) lines.push(street);
  }
  if (o.locationNote?.trim()) lines.push(o.locationNote.trim());
  return lines;
}

interface Props {
  offering: Offering;
  org: OrgProfile;
  kindLabel: string;
  presenters: Presenter[];
  venue: Venue | undefined;
  register: RegisterAddress;
  theme: PosterTheme;
}

/**
 * A US Letter poster for one offering. It is drawn in em units that follow
 * the poster's own width (1em = 1/51 of the width, 16px on paper), so the
 * preview on screen and the printed page are the same drawing.
 */
export function Poster({ offering: o, org, kindLabel, presenters, venue, register, theme }: Props) {
  const colors = POSTER_THEMES[theme];
  const image = useImage(o.imageAttachmentId, o.imageUrl);
  const lead = presenters[0];
  const photo = useImage(lead?.photoAttachmentId, lead?.photoUrl);
  const blurb = (o.catalogBlurb?.trim() || o.description?.trim() || '').slice(0, 600);
  const phone = org.phone?.trim() ? formatPhone(org.phone) : '';
  const time = posterTime(o);
  const place = posterPlace(o, venue);
  const titleSize = o.title.length <= 28 ? '4.2em' : o.title.length <= 56 ? '3.3em' : '2.6em';
  const exact: CSSProperties = { printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' };

  return (
    <article
      className={`schola-poster relative flex h-full w-full flex-col overflow-hidden bg-white text-black`}
      aria-label={`Poster for ${o.title}`}
      style={{ ...exact, boxShadow: theme === 'plain' ? 'inset 0 0 0 0.35em #000' : undefined }}
    >
      <header className="px-[2.5em] pt-[2em] pb-[1.2em]" style={{ background: colors.band, color: colors.bandText, ...exact }}>
        {org.name && <p className="text-[1.6em] font-bold leading-tight">{org.name}</p>}
        {org.tagline && <p className="text-[1.05em] leading-snug">{org.tagline}</p>}
      </header>

      <div className="px-[2.5em] pt-[1.4em]">
        <p className="text-[1.05em] font-bold uppercase tracking-[0.2em]" style={{ color: colors.accent }}>{kindLabel}</p>
        <h3 className="font-extrabold leading-[1.05] tracking-tight mt-[0.2em] break-words" style={{ fontSize: titleSize }}>{o.title}</h3>
        {o.subtitle && <p className="text-[1.5em] mt-[0.3em] leading-snug">{o.subtitle}</p>}
      </div>

      {image && (
        <img src={image} alt="" className="mx-[2.5em] mt-[1.2em] h-[24%] shrink-0 rounded-[0.6em] object-cover" />
      )}

      {lead && (
        <div className="px-[2.5em] mt-[1.2em] flex items-center gap-[1em]">
          {photo && <img src={photo} alt="" className="h-[5em] w-[5em] shrink-0 rounded-full object-cover border-[0.12em] border-black" />}
          <p className="text-[1.5em] leading-snug">with <span className="font-bold">{presenters.map(p => p.name).join(' and ')}</span></p>
        </div>
      )}

      {blurb && (
        <p className={`px-[2.5em] mt-[1em] text-[1.2em] leading-[1.45] min-h-0 ${image ? 'line-clamp-4' : 'line-clamp-[8]'}`}>{blurb}</p>
      )}

      <div className="flex-1" />

      <dl className="mx-[2.5em] mt-[1em] grid grid-cols-1 gap-y-[0.6em] rounded-[0.6em] border-[0.15em] border-black p-[1.1em] text-[1.35em] leading-snug">
        {posterDates(o) && <Fact icon={<CalendarDays style={ICON} aria-hidden="true" />} label="Date">{posterDates(o)}</Fact>}
        {time && <Fact icon={<Clock style={ICON} aria-hidden="true" />} label="Time">{time}</Fact>}
        {place.length > 0 && (
          <Fact icon={<MapPin style={ICON} aria-hidden="true" />} label="Place">
            {place.map((l, i) => <span key={i} className={i === 0 ? 'block font-semibold' : 'block'}>{l}</span>)}
          </Fact>
        )}
        <Fact icon={<DollarSign style={ICON} aria-hidden="true" />} label="Fee">{feeText(o)}</Fact>
      </dl>

      <footer className="px-[2.5em] pt-[1em] pb-[2em] flex items-end justify-between gap-[1.5em]">
        <div className="text-[1.25em] leading-snug min-w-0">
          <p className="text-[1.15em] font-bold">How to register</p>
          {register.url && <p className="break-all">Online: <span className="font-semibold">{register.url}</span></p>}
          {phone && <p>{register.url ? 'Or call' : 'Call'} <span className="font-semibold">{phone}</span></p>}
          {!register.url && !phone && <p>Ask at the front desk{org.name ? ` of ${org.name}` : ''}.</p>}
        </div>
        {o.number && (
          <div className="shrink-0 text-right">
            <p className="text-[0.9em] font-semibold uppercase tracking-wide">Offering</p>
            <p className="text-[1.8em] font-extrabold leading-none">{o.number}</p>
          </div>
        )}
      </footer>
    </article>
  );
}

const ICON: CSSProperties = { width: '1.2em', height: '1.2em', flexShrink: 0, marginTop: '0.1em' };

function Fact({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-[0.6em]">
      {icon}
      <div className="min-w-0">
        <dt className="sr-only">{label}</dt>
        <dd className="break-words">{children}</dd>
      </div>
    </div>
  );
}

/** Styles for the poster frame: on screen a scaled preview, on paper exactly one US Letter page. */
export function PosterFrameStyles() {
  return (
    <style>{`
.schola-poster-frame { container-type: inline-size; aspect-ratio: 8.5 / 11; width: 100%; max-width: 8.5in; }
.schola-poster { font-size: 16px; font-size: calc(100cqw / 51); }
@media print {
  .schola-poster-frame { width: 8.5in !important; max-width: none !important; height: 10.98in !important; aspect-ratio: auto !important;
    margin: 0 !important; box-shadow: none !important; border: 0 !important; overflow: hidden !important; break-inside: avoid; }
  .schola-poster-frame + .schola-poster-frame { break-before: page; page-break-before: always; }
}
`}</style>
  );
}
