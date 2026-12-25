/**
 * The school's public website: its own pages, the list of officers and
 * committees, directions, videos and classes called off. Pure functions; the
 * same content is put together in SQL for Supabase (public_site()).
 */
import type {
  AwardsProgram, ID, ISODate, ISOTime, Offering, Position, SessionLog, Settings, SitePage, Term, Venue, Video,
} from './model';
import { sessionDates } from './schedule';

/** Slug of the page that greets visitors. */
export const HOME_SLUG = 'home';

export interface PublicPage { slug: string; title: string; body: string; inMenu: boolean }
export interface PublicPosition { title: string; group: string; holder?: string; email?: string; duties: string }
export interface PublicVenue { name: string; address: string | null; directions?: string; accessibilityNotes?: string }
export interface PublicVideo {
  id: ID; title: string; presenterName?: string; description?: string; url: string; recordedOn: ISODate | null; termName: string | null;
}
export interface CalledOffMeeting {
  offeringId: ID; number: string; title: string; date: ISODate; start: ISOTime | null; reason?: string;
}

/** Everything the public website shows besides the offerings. */
export interface PublicSite {
  /** In menu order; only published pages. The home page is among them, with slug 'home'. */
  pages: PublicPage[];
  positions: PublicPosition[];
  venues: PublicVenue[];
  videos: PublicVideo[];
  /** Meetings called off from today on. */
  calledOff: CalledOffMeeting[];
  awards: AwardsProgram | null;
}

export const EMPTY_SITE: PublicSite = { pages: [], positions: [], venues: [], videos: [], calledOff: [], awards: null };

export function sitePages(s: Pick<Settings, 'sitePages'> | null | undefined): SitePage[] {
  return [...(s?.sitePages ?? [])].sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}

export function positions(s: Pick<Settings, 'positions'> | null | undefined): Position[] {
  return [...(s?.positions ?? [])].sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}

/** Positions under their headings, headings in the order of their first position. */
export function groupPositions<P extends { group: string }>(list: readonly P[]): { group: string; positions: P[] }[] {
  const out: { group: string; positions: P[] }[] = [];
  for (const p of list) {
    const group = p.group.trim() || 'Officers';
    const at = out.find(g => g.group === group);
    if (at) at.positions.push(p); else out.push({ group, positions: [p] });
  }
  return out;
}

/** "How to apply" → "how-to-apply". */
export function slugFor(title: string): string {
  return title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
}

export function pageProblems(page: Pick<SitePage, 'id' | 'slug' | 'title' | 'body'>, others: readonly SitePage[]): Partial<Record<'title' | 'slug' | 'body', string>> {
  const e: Partial<Record<'title' | 'slug' | 'body', string>> = {};
  if (!page.title.trim()) e.title = 'Enter a title, for example About us.';
  if (!page.body.trim()) e.body = 'Enter the text of the page.';
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(page.slug)) e.slug = 'Use small letters, numbers and dashes only, for example about-us.';
  else if (others.some(p => p.id !== page.id && p.slug === page.slug)) e.slug = 'Another page already has this address.';
  return e;
}

/** A web address safe to use as a link: http(s) only, so a stored "javascript:" can never run. */
export function safeWebAddress(url: string | undefined): string | null {
  try {
    const u = new URL((url ?? '').trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

/** Venue address in one line, or null when none was entered. */
function addressLine(v: Venue): string | null {
  const line = [v.street, v.city, [v.state, v.zip].filter(Boolean).join(' ')].map(x => x?.trim()).filter(Boolean).join(', ');
  return line || null;
}

export function toPublicSite(input: {
  settings: Settings; terms: readonly Term[]; venues: readonly Venue[]; videos: readonly Video[];
  offerings: readonly Offering[]; sessions: readonly SessionLog[]; today: ISODate;
}): PublicSite {
  const { settings, today } = input;
  const offeringById = new Map(input.offerings.map(o => [o.id, o]));
  const termName = new Map(input.terms.map(t => [t.id, t.name]));
  const calledOff = input.sessions
    .filter(s => !s.held && s.date >= today)
    .flatMap(s => {
      const o = offeringById.get(s.offeringId);
      if (!o || o.status !== 'published') return [];
      const start = 'start' in o.schedule ? o.schedule.start : null;
      return [{ offeringId: o.id, number: o.number, title: o.title, date: s.date, start, ...(s.calledOffReason ? { reason: s.calledOffReason } : {}) }];
    })
    .sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? '').localeCompare(b.start ?? '') || a.title.localeCompare(b.title));
  return {
    pages: sitePages(settings).filter(p => p.published).map(p => ({ slug: p.slug, title: p.title, body: p.body, inMenu: p.inMenu })),
    positions: positions(settings).filter(p => p.published).map(p => ({
      title: p.title, group: p.group, duties: p.duties,
      ...(p.holder ? { holder: p.holder } : {}), ...(p.email ? { email: p.email } : {}),
    })),
    venues: input.venues.filter(v => v.active)
      .map(v => ({
        name: [v.name, v.room].filter(Boolean).join(', '), address: addressLine(v),
        ...(v.directions ? { directions: v.directions } : {}), ...(v.accessibilityNotes ? { accessibilityNotes: v.accessibilityNotes } : {}),
      }))
      .filter(v => v.address || v.directions)
      .sort((a, b) => a.name.localeCompare(b.name)),
    videos: input.videos.filter(v => v.published)
      .sort((a, b) => (b.recordedOn ?? '').localeCompare(a.recordedOn ?? '') || a.title.localeCompare(b.title))
      .map(v => ({
        id: v.id, title: v.title, url: v.url, recordedOn: v.recordedOn, termName: v.termId ? termName.get(v.termId) ?? null : null,
        ...(v.presenterName ? { presenterName: v.presenterName } : {}), ...(v.description ? { description: v.description } : {}),
      })),
    calledOff,
    awards: settings.awardsProgram?.published ? settings.awardsProgram : null,
  };
}

/** Offerings with a meeting on a day, e.g. to call them off, in order of time. */
export function meetingsOn(offerings: readonly Offering[], date: ISODate): Offering[] {
  const start = (o: Offering) => ('start' in o.schedule ? o.schedule.start ?? '' : '');
  return offerings
    .filter(o => o.status === 'published' && sessionDates(o.schedule, { from: date, to: date }).includes(date))
    .sort((a, b) => start(a).localeCompare(start(b)) || a.title.localeCompare(b.title));
}

// ─────────────────────────────────────────────────────────────────────────────
// Starting points. Everything is added unpublished, for the school to change.
// ─────────────────────────────────────────────────────────────────────────────

export const STARTER_PAGES: readonly Omit<SitePage, 'id' | 'order'>[] = [
  {
    slug: HOME_SLUG, title: 'Welcome', inMenu: false, published: false,
    body: 'Write one or two sentences here about your school: who it is for, and what people can learn or enjoy.\n\nThe buttons below this text lead to the classes, registration and the other pages.',
  },
  {
    slug: 'about', title: 'About us', inMenu: true, published: false,
    body: '# Who we are\nWhen the school began, who runs it, and who may attend.\n\n# How we are organized\nThe council, its officers and its committees.',
  },
  {
    slug: 'bylaws', title: 'Bylaws', inMenu: true, published: false,
    body: 'Copy the text of your bylaws here. A line starting with # becomes a heading; a line starting with - becomes a bullet point.',
  },
];

type StarterPosition = Pick<Position, 'title' | 'group' | 'duties'>;
const OFFICERS = 'Officers';
const COMMITTEES = 'Committees';

/** Offices and committees many schools have, each with one line to build on. */
export const STARTER_POSITIONS: readonly StarterPosition[] = [
  { title: 'President', group: OFFICERS, duties: 'Leads the council, and decides whether a class is called off in an emergency.' },
  { title: 'Vice President', group: OFFICERS, duties: 'Helps the president, and stands in when needed.' },
  { title: 'Dean', group: OFFICERS, duties: 'Oversees each term’s program and leads the curriculum committee.' },
  { title: 'Assistant Dean', group: OFFICERS, duties: 'Helps the dean, for example with rooms and equipment.' },
  { title: 'Secretary', group: OFFICERS, duties: 'Keeps the minutes, bylaws, job descriptions and other records.' },
  { title: 'Assistant Secretary', group: OFFICERS, duties: 'Helps the secretary, and stands in when needed.' },
  { title: 'Treasurer', group: OFFICERS, duties: 'Keeps the accounts and reports on them to the council.' },
  { title: 'Assistant Treasurer', group: OFFICERS, duties: 'Helps the treasurer, and stands in when needed.' },
  { title: 'Registrar', group: OFFICERS, duties: 'Looks after registration, online and on paper, and answers questions about it.' },
  { title: 'Assistant Registrar', group: OFFICERS, duties: 'Enters paper registrations and checks.' },
  { title: 'Information Manager', group: OFFICERS, duties: 'Looks after the website, the registration system and the production of the catalog.' },
  { title: 'Curriculum Committee', group: COMMITTEES, duties: 'Finds and books speakers, performers and instructors.' },
  { title: 'Catalog Editors', group: COMMITTEES, duties: 'Edit and proofread the catalog.' },
  { title: 'Publicity Committee', group: COMMITTEES, duties: 'Tells people about the program.' },
  { title: 'Attendance Committee', group: COMMITTEES, duties: 'Greets people at events, checks registrations and takes payments at the door.' },
  { title: 'Awards Committee', group: COMMITTEES, duties: 'Runs the yearly awards, from applications to the ceremony.' },
];
