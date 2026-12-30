/** The sections of a catalog: what there is, how one is begun, and which offerings belong where. */
import { newId, stableId } from '../ids';
import type { Catalog, ID, NewRecord, Offering, OfferingKind, Position, Settings, Term } from '../model';
import { compareOfferingNumbers } from '../registration';
import { firstSessionDate } from '../schedule';
import { fileSlug } from '../text';
import type { CatalogLook, CatalogSection, OfferingParts, OfferingsSection, OfficersSection, SectionType, TextSection } from './types';

/** The same event on several evenings, each with its own number: everything but the number and the date agrees. */
function sameEvent(a: Offering, b: Offering): boolean {
  const facts = (o: Offering) => JSON.stringify([
    o.title.trim().toLowerCase(), o.subtitle?.trim() ?? '', o.catalogBlurb?.trim() || o.description.trim(), o.kind, o.presenterIds, o.hostId, o.venueId, o.locationNote?.trim() ?? '',
    o.schedule.kind === 'single' && [o.schedule.start, o.schedule.end], o.capacity, o.minimum ?? null, o.feeCents, o.memberFeeCents, o.doorPriceCents, o.imageAttachmentId ?? '', o.imageUrl ?? '',
  ]);
  return a.schedule.kind === 'single' && b.schedule.kind === 'single' && !!a.number.trim() && !!b.number.trim() && !a.topics?.length && !b.topics?.length && facts(a) === facts(b);
}
/** Neighbours that are the same event are printed once, as "124/125". */
export function togetherAsPrinted(list: readonly Offering[]): Offering[][] {
  const out: Offering[][] = [];
  for (const o of list) {
    const last = out[out.length - 1];
    if (last && sameEvent(last[0], o)) last.push(o); else out.push([o]);
  }
  return out;
}

export const SECTION_INFO: Record<SectionType, { label: string; about: string; once?: boolean }> = {
  title: { label: 'Title page', about: 'The school’s name, the term and a few lines of your own.', once: true },
  text: { label: 'Page of text', about: 'A welcome, a notice, the credo, a policy: any text, with a picture and a frame if you like.' },
  contents: { label: 'Contents', about: 'Which section is on which page. It writes itself.', once: true },
  officers: { label: 'Officers and committees', about: 'Who does what this term.', once: true },
  offerings: { label: 'Offerings', about: 'Classes or events of the kinds you choose, with their texts and pictures.' },
  dates: { label: 'Dates at a glance', about: 'Every meeting of the term, in order of its date.', once: true },
  presenters: { label: 'About the presenters', about: 'The presenters from A to Z.', once: true },
  directions: { label: 'Directions to the rooms', about: 'How to find each room. It can leave out rooms that are not used this term.', once: true },
  form: { label: 'Registration form', about: 'To cut out and send in, made from the same records as the texts.', once: true },
  pictures: { label: 'Page of pictures', about: 'All the pictures of the offerings, on one page.', once: true },
};
export const SECTION_TYPES = Object.keys(SECTION_INFO) as SectionType[];

export const DEFAULT_LOOK: CatalogLook = { face: 'serif', size: 11, color: '#1e3a5f', justify: false, numbering: 'offerings' };
/** Everything a catalog shows about an offering, unless somebody turns it off. */
export const ALL_PARTS: OfferingParts = { picture: true, bio: true, host: true, size: true, fee: true };

/** What a section is called in lists: its heading, or what it is. */
export const sectionName = (s: Pick<CatalogSection, 'heading' | 'type'>): string => s.heading.trim() || SECTION_INFO[s.type].label;

/** A key no other section of this catalog has. */
export function newKey(base: string, sections: readonly Pick<CatalogSection, 'key'>[]): string {
  const key = fileSlug(base, 'section');
  const taken = new Set(sections.map(s => s.key));
  for (let n = 1; ; n += 1) { const k = n === 1 ? key : `${key}-${n}`; if (!taken.has(k)) return k; }
}

/** The list of officers and committees as the website has it: one name to a line. */
export function officersFrom(positions: readonly Position[]): OfficersSection['groups'] {
  const groups: OfficersSection['groups'] = [];
  const names = (p: Position) => (p.holder ?? '').split(/\s*[;\n]\s*/).map(x => x.trim()).filter(Boolean);
  const officers = new Map<string, string[]>();
  for (const p of [...positions].sort((a, b) => a.order - b.order)) {
    if (!names(p).length) continue;
    // A committee is a list of its own; single offices share the list of their group.
    if (/committee/i.test(p.title)) groups.push({ id: newId(), title: p.title, lines: names(p).join('\n') });
    else officers.set(p.group, [...(officers.get(p.group) ?? []), ...names(p).map(n => `${n}, ${p.title}`)]);
  }
  return [...[...officers].map(([title, lines]) => ({ id: newId(), title, lines: lines.join('\n') })), ...groups];
}

export function newSection(type: SectionType, sections: readonly Pick<CatalogSection, 'key'>[], extra: { heading?: string; key?: string } = {}): CatalogSection {
  const heading = extra.heading ?? (type === 'title' ? '' : type === 'pictures' ? 'In pictures' : SECTION_INFO[type].label);
  const base = { id: newId(), key: extra.key ?? newKey(type === 'text' || type === 'offerings' ? heading : type, sections), heading, include: true, newPage: true, checked: null };
  switch (type) {
    case 'title': return { ...base, type, body: '' };
    case 'text': return { ...base, type, body: '', frame: 'none', align: 'left', picture: null };
    case 'officers': return { ...base, type, groups: [] };
    case 'offerings': return { ...base, type, kinds: [], intro: '', order: 'number', show: { ...ALL_PARTS }, perPage: 0, split: false };
    case 'directions': return { ...base, type, onlyUsed: true };
    case 'form': return { ...base, type, copies: 1, keepCopy: true, notice: '' };
    default: return { ...base, type };
  }
}

/** A text section with the words of a policy page, as they are now. */
export function sectionFromPolicy(p: Settings['policies'][number], sections: readonly Pick<CatalogSection, 'key'>[]): TextSection {
  return { ...(newSection('text', sections, { heading: p.title }) as TextSection), body: p.body, policyId: p.id };
}

/** What a school's first catalog starts with. */
export function standardSections(settings: Pick<Settings, 'offeringKinds' | 'policies' | 'positions'>, offerings: readonly Pick<Offering, 'kind'>[]): CatalogSection[] {
  const out: CatalogSection[] = [];
  const add = (s: CatalogSection) => { out.push(s); return s; };
  add(newSection('title', out));
  const officers = officersFrom(settings.positions ?? []);
  if (officers.length) add({ ...(newSection('officers', out) as OfficersSection), groups: officers });
  add(newSection('contents', out));
  const used = settings.offeringKinds.filter(k => offerings.some(o => o.kind === k.key));
  const kinds = used.length ? used : settings.offeringKinds;
  const events = kinds.filter(k => !k.recurring).map(k => k.key);
  const classes = kinds.filter(k => k.recurring).map(k => k.key);
  if (events.length) add({ ...(newSection('offerings', out, { heading: 'Events', key: 'events' }) as OfferingsSection), kinds: events, order: 'date' });
  if (classes.length) add({ ...(newSection('offerings', out, { heading: 'Classes', key: 'classes' }) as OfferingsSection), kinds: classes });
  add(newSection('directions', out));
  for (const p of [...settings.policies].sort((a, b) => a.order - b.order)) if (p.includeInCatalog) add({ ...sectionFromPolicy(p, out), newPage: false });
  add(newSection('form', out));
  add({ ...newSection('pictures', out), include: false });
  return out;
}

/** The sections of an earlier catalog, for a new one: the same words and order, to be read again. */
export function sectionsAgain(before: readonly CatalogSection[], settings: Pick<Settings, 'positions'>): CatalogSection[] {
  return before.map(s => {
    const next = { ...structuredClone(s), id: newId(), checked: null };
    // Officers change from term to term: the website's list is the newer one.
    if (next.type === 'officers') { const now = officersFrom(settings.positions ?? []); if (now.length) next.groups = now; }
    return next;
  });
}

const text = (v: unknown, otherwise = '') => (typeof v === 'string' ? v : otherwise);

/** Reads sections that another version of the app may have written. Kinds it does not know are kept out of the pages, not deleted. */
export function readSections(raw: unknown): CatalogSection[] {
  if (!Array.isArray(raw)) return [];
  const out: CatalogSection[] = [];
  for (const r of raw as Partial<CatalogSection>[]) {
    if (!r || typeof r !== 'object' || !(r.type! in SECTION_INFO)) continue;
    const s = { ...newSection(r.type!, out), ...r } as CatalogSection;
    s.heading = text(r.heading);
    if (s.type === 'offerings') { s.show = { ...ALL_PARTS, ...s.show }; if (!Array.isArray(s.kinds)) s.kinds = []; }
    if (s.type === 'officers' && !Array.isArray(s.groups)) s.groups = [];
    out.push(s);
  }
  return out;
}
export const readLook = (raw: unknown): CatalogLook => ({ ...DEFAULT_LOOK, ...(raw && typeof raw === 'object' ? raw : {}) });

/** One catalog for each term: two people who begin it at the same moment make the same one. */
export const catalogIdFor = (termId: ID | null): ID => stableId('catalog', termId ?? 'no-term');

export function newCatalog(term: Pick<Term, 'id' | 'name'> | null, sections: CatalogSection[], look: CatalogLook = DEFAULT_LOOK): NewRecord<Catalog> {
  return { id: catalogIdFor(term?.id ?? null), termId: term?.id ?? null, name: term ? `${term.name} catalog` : 'Catalog', status: 'draft', look, sections, cover: null, printed: null };
}

// ── Which offerings belong where ─────────────────────────────────────────────

/** Kinds that no section lists by name. */
function otherKinds(sections: readonly CatalogSection[], kinds: readonly OfferingKind[], offerings: readonly Pick<Offering, 'kind'>[]): Set<string> {
  const named = new Set(sections.flatMap(s => (s.type === 'offerings' && s.include ? s.kinds : [])));
  return new Set([...kinds.map(k => k.key), ...offerings.map(o => o.kind)].filter(k => !named.has(k)));
}

const byDate = (a: Offering, b: Offering) => (firstSessionDate(a.schedule) ?? '9999').localeCompare(firstSessionDate(b.schedule) ?? '9999');
const byNumber = (a: Offering, b: Offering) => compareOfferingNumbers(a.number, b.number) || a.title.localeCompare(b.title);

export function sortOfferings<T extends Offering>(list: readonly T[], order: OfferingsSection['order']): T[] {
  const most = Number.MAX_SAFE_INTEGER;
  return [...list].sort((a, b) => (order === 'date' ? byDate(a, b)
    : order === 'title' ? a.title.localeCompare(b.title)
      : order === 'own' ? (a.catalogOrder ?? most) - (b.catalogOrder ?? most) : 0) || byNumber(a, b));
}

/** The offerings of one section, in its order. `offerings` = those of the term that are to be printed. */
export function offeringsOf(section: OfferingsSection, sections: readonly CatalogSection[], kinds: readonly OfferingKind[], offerings: readonly Offering[]): Offering[] {
  const mine = section.kinds.length ? new Set(section.kinds) : otherKinds(sections, kinds, offerings);
  return sortOfferings(offerings.filter(o => mine.has(o.kind)), section.order);
}

/** Offerings of the term that no section prints. */
export function offeringsLeftOut(sections: readonly CatalogSection[], kinds: readonly OfferingKind[], offerings: readonly Offering[]): Offering[] {
  const printed = new Set(sections.flatMap(s => (s.type === 'offerings' && s.include ? offeringsOf(s, sections, kinds, offerings).map(o => o.id) : [])));
  return offerings.filter(o => !printed.has(o.id));
}
