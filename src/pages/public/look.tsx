/** How the public website looks: the calendar leaf, the colors of the kinds, and the line about registration. */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { CalendarDays } from 'lucide-react';
import type { ISODate, OfferingKind, Schedule } from '../../core/model';
import { safeWebAddress } from '../../core/site';
import type { PublicOffering, PublicSchoolInfo } from '../../core/publicRegistration';
import { sessionDates, weekdayOf } from '../../core/schedule';
import { WEEKDAY_NAMES } from '../shared/registration/text';
import { Illustration } from './Illustration';
import { usePictureAddress } from './PublicFiles';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "January 15, 2027" */
export function longDate(d: ISODate): string {
  const [y, m, dd] = d.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${dd}, ${y}`;
}

/** "February 2027", from a date or from "2027-02". */
export const monthName = (d: string): string => `${MONTH_NAMES[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

/** White writing is easy to read on all of them. The kind is always written out as well. */
const TONES = ['bg-blue-800', 'bg-emerald-800', 'bg-amber-800', 'bg-purple-800', 'bg-rose-800', 'bg-teal-800', 'bg-slate-700'];

export function kindTone(kinds: readonly OfferingKind[], key: string): string {
  const i = kinds.findIndex(k => k.key === key);
  return TONES[(i < 0 ? TONES.length - 1 : i) % TONES.length];
}

/** The next meeting from `today` on; once all are over, the first one. */
export function nextDate(s: Schedule, today: ISODate): ISODate | null {
  const all = sessionDates(s);
  return all.find(d => d >= today) ?? all[0] ?? null;
}

/** A leaf of a calendar. Decoration only: the date is always written out beside it. */
export function DateLeaf({ date, tone, small = false }: { date: ISODate | null; tone: string; small?: boolean }) {
  const [, m, d] = (date ?? '--').split('-').map(Number);
  return (
    <div aria-hidden="true" className={`${small ? 'w-14' : 'w-16'} shrink-0 self-start rounded-xl overflow-hidden border border-gray-300 bg-white text-center shadow-sm`}>
      <div className={`${tone} text-white text-sm font-bold uppercase tracking-wide py-0.5`}>{date ? MONTHS[m - 1] : 'Date'}</div>
      {date
        ? <><div className={`${small ? 'text-2xl' : 'text-3xl'} font-extrabold leading-none pt-1.5 text-gray-900`}>{d}</div><div className="text-sm font-semibold text-gray-700 pb-1">{WEEKDAY_NAMES[weekdayOf(date)].slice(0, 3)}</div></>
        : <CalendarDays className="w-7 h-7 mx-auto my-2.5 text-gray-700" />}
    </div>
  );
}

export interface RegistrationNote { state: 'open' | 'soon' | 'closed'; text: string }

/** Whether people can register now, and until or from when: one sentence for the term the school is busy with. */
export function registrationNote(info: PublicSchoolInfo, offerings: readonly PublicOffering[]): RegistrationNote | null {
  if (!info.registration.publicFormEnabled) return { state: 'closed', text: 'Online registration is closed for now.' };
  const current = offerings.filter(o => o.termId !== null && o.termId === info.currentTermId);
  const list = current.length ? current : offerings;
  if (!list.length) return null;
  const names = new Set(list.map(o => o.termName));
  const what = names.size === 1 && list[0].termName ? `Registration for ${list[0].termName}` : 'Registration';
  const can = list.filter(o => o.window.canRegister);
  if (can.length) {
    const closes = new Set(can.map(o => (o.window.status === 'late' ? null : o.window.closesOn)));
    const [until] = closes;
    return { state: 'open', text: closes.size === 1 && until ? `${what} is open until ${longDate(until)}.` : `${what} is open.` };
  }
  const soon = list.find(o => o.window.status === 'not-yet-open');
  if (soon) return { state: 'soon', text: soon.window.message.replace(/^Registration/, what) };
  return { state: 'closed', text: `${what} has closed.` };
}

/** What comes next in the term the school is busy with: each offering at its next meeting, the soonest first. */
export function comingUp(offerings: readonly PublicOffering[], termId: string | null, today: ISODate, calledOff: ReadonlySet<string>, limit: number): { o: PublicOffering; date: ISODate }[] {
  const current = offerings.filter(o => o.termId === termId);
  return (current.length ? current : offerings)
    .flatMap(o => {
      const date = sessionDates(o.schedule).find(d => d >= today && !calledOff.has(`${o.id}|${d}`));
      return date ? [{ o, date }] : [];
    })
    .sort((a, b) => a.date.localeCompare(b.date) || startOf(a.o).localeCompare(startOf(b.o)) || a.o.title.localeCompare(b.o.title))
    .slice(0, limit);
}

export const startOf = (o: PublicOffering): string => ('start' in o.schedule ? o.schedule.start ?? '' : '');

/** True once the element is on the screen or soon will be: pictures far down a long list are fetched only when somebody gets there. */
function useNear(ref: RefObject<Element>): boolean {
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (near || !ref.current) return;
    const watch = new IntersectionObserver(seen => { if (seen.some(x => x.isIntersecting)) setNear(true); }, { rootMargin: '900px 0px' });
    watch.observe(ref.current);
    const now = () => setNear(true);
    window.addEventListener('beforeprint', now);
    return () => { watch.disconnect(); window.removeEventListener('beforeprint', now); };
  }, [near, ref]);
  return near;
}

/**
 * The picture of an offering, or a drawing that fits its subject. A wide
 * picture fills the frame; an upright one, or one with writing to its edges,
 * is shown whole on a blurred copy of itself, so that no head is cut off.
 */
export function Artwork({ o, className = '', alt = '', small = false }: { o: PublicOffering; className?: string; alt?: string; /** A little one beside a title: fills its frame, whatever its shape. */ small?: boolean }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const near = useNear(frameRef);
  const { src, loading } = usePictureAddress(near ? o.imageUrl : undefined, near ? o.imageKey : null);
  const [state, setState] = useState<{ src: string; wide: boolean } | null>(null);
  const [broken, setBroken] = useState<string | null>(null);
  const frame = `relative overflow-hidden bg-[var(--site-tint)] ${className}`;
  if (loading || (!near && (o.imageUrl || o.imageKey))) return <div ref={frameRef} className={frame} aria-hidden="true" />;
  if (!src || broken === src) return <div ref={frameRef} className={frame}><Illustration o={o} className="absolute inset-0 w-full h-full" /></div>;
  const fill = small || (state?.src === src && state.wide);
  return (
    <div ref={frameRef} className={frame}>
      {!fill && <div aria-hidden="true" className="absolute -inset-6 bg-cover bg-center blur-lg brightness-90" style={{ backgroundImage: `url("${src.replace(/["\\\n]/g, encodeURIComponent)}")` }} />}
      <img src={src} alt={alt} loading="lazy" className={`relative w-full h-full ${fill ? 'object-cover' : 'object-contain'} ${small ? 'object-[50%_20%]' : ''}`}
        onLoad={e => { const i = e.currentTarget; const shape = i.naturalWidth / i.naturalHeight; setState({ src, wide: shape > 1.25 && shape < 1.75 }); }}
        onError={() => setBroken(src)} />
    </div>
  );
}

/** The school's large picture. An upright one is taken for a cover and stands there like a printed catalog. */
export function CoverPicture({ picture, className = '' }: { picture: { url: string; key?: string; alt: string }; className?: string }) {
  const { src, loading } = usePictureAddress(safeWebAddress(picture.url) ?? undefined, picture.key);
  const [upright, setUpright] = useState<boolean | null>(null);
  if (loading) return <div className={`aspect-[17/22] w-full max-w-sm mx-auto ${className}`} aria-hidden="true" />;
  if (!src) return null;
  return (
    <img src={src} alt={picture.alt} onLoad={e => setUpright(e.currentTarget.naturalHeight > e.currentTarget.naturalWidth)}
      className={`block mx-auto h-auto w-auto max-w-full ${upright === false ? 'rounded-2xl max-h-[26rem]' : 'rounded-sm max-h-[70vh] lg:max-h-[38rem] shadow-[0_24px_50px_-12px_rgb(0_0_0/.55)] ring-1 ring-black/10'} ${className}`} />
  );
}
