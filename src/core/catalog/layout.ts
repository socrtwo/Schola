/**
 * Makes the pages of a catalog from its sections and the records of the term.
 * The result is the same on the screen and in the PDF.
 */
import { directoryRules, passTitle } from '../directory';
import type { Catalog, Host, ID, Offering, Presenter, Settings, Term, Venue } from '../model';
import { formatPrice } from '../money';
import { mailingAddress, payableTo } from '../org';
import { Pages, stack, type Block, type Frame } from '../page/flow';
import { mosaic } from '../page/mosaic';
import { breakLines, plainSpaces, withoutMarks } from '../page/text';
import { LETTER, pictureKey, type Mark, type Measure, type Page, type PictureRef, type PictureSizes, type TextStyle } from '../page/types';
import { shorten, standsAt, Writer } from '../page/write';
import { firstSessionDate, sessionDates, sessionsBetween } from '../schedule';
import { offeringsOf, sortOfferings, togetherAsPrinted } from './sections';
import type {
  CatalogLook, CatalogSection, DirectionsSection, FormSection, OfferingParts, OfferingsSection, OfficersSection, PrintedOffering, TextSection, TitleSection,
} from './types';
import { datesInShort, MONTHS, printedDay, printedEvenings, printedPlace, printedTimes, printedWhen, shortDay } from './when';

/** The records of the term the pages are made from. */
export interface CatalogRecords {
  settings: Settings;
  term: Term | null;
  /** The offerings to print. */
  offerings: readonly Offering[];
  presenters: ReadonlyMap<ID, Presenter>;
  hosts: ReadonlyMap<ID, Host>;
  venues: ReadonlyMap<ID, Venue>;
}

export interface LayoutTools { measure: Measure; sizes: PictureSizes }

export interface PlacedSection {
  id: ID;
  heading: string;
  type: CatalogSection['type'];
  /** Index of its first and last page. */
  first: number;
  last: number;
}

export interface CatalogPages {
  pages: Page[];
  /** What is printed at the foot of each page; '' = no number. */
  numbers: string[];
  sections: PlacedSection[];
  /** The page on which each offering begins. */
  offeringPages: Map<ID, number>;
  /** Pictures that were wanted but cannot be drawn. */
  missingPictures: Set<string>;
}

const INK = '#111111';
const SOFT = '#4b5563';
const RULE = '#c3c9d2';
const FRAME: Frame = { ...LETTER, left: 58, right: 58, top: 60, bottom: 60 };
const price = (cents: number) => (cents === 0 ? 'Free' : formatPrice(cents));

export function pictureOf(o: Pick<Offering, 'imageAttachmentId' | 'imageUrl'>): PictureRef | null {
  return pictureKey({ attachmentId: o.imageAttachmentId, url: o.imageUrl }) ? { attachmentId: o.imageAttachmentId, url: o.imageUrl } : null;
}
export function photoOf(p: Pick<Presenter, 'photoAttachmentId' | 'photoUrl'>): PictureRef | null {
  return pictureKey({ attachmentId: p.photoAttachmentId, url: p.photoUrl }) ? { attachmentId: p.photoAttachmentId, url: p.photoUrl } : null;
}

/** Every picture the pages of this catalog may need (the cover has its own). */
export function catalogPictures(sections: readonly CatalogSection[], r: Pick<CatalogRecords, 'offerings' | 'settings' | 'presenters'>): string[] {
  const keys = [
    pictureKey({ attachmentId: r.settings.org.logoAttachmentId }),
    ...sections.filter(s => s.include).flatMap(s => (s.type === 'text' ? [pictureKey(s.picture)] : [])),
    ...r.offerings.map(o => pictureKey(pictureOf(o))),
    ...(sections.some(s => s.type === 'presenters' && s.include) ? [...presentersOf(r).map(p => pictureKey(photoOf(p)))] : []),
  ];
  return [...new Set(keys.filter((k): k is string => !!k))];
}

export function presentersOf(r: Pick<CatalogRecords, 'offerings' | 'presenters'>): Presenter[] {
  const ids = new Set(r.offerings.flatMap(o => o.presenterIds));
  const key = (p: Presenter) => p.sortName?.trim() || p.name.trim().split(/\s+/).slice(-1)[0] || p.name;
  return [...ids].map(id => r.presenters.get(id)).filter((p): p is Presenter => !!p).sort((a, b) => key(a).localeCompare(key(b)) || a.name.localeCompare(b.name));
}

export function venuesUsed(r: Pick<CatalogRecords, 'offerings' | 'venues'>, onlyUsed: boolean): Venue[] {
  const used = new Set(r.offerings.map(o => o.venueId));
  return [...r.venues.values()].filter(v => (onlyUsed ? used.has(v.id) : v.active)).sort((a, b) => a.name.localeCompare(b.name) || (a.room ?? '').localeCompare(b.room ?? ''));
}

export const sizeText = (o: Pick<Offering, 'minimum' | 'capacity'>): string => (
  o.minimum && o.capacity !== null ? `Minimum/Maximum: ${o.minimum}/${o.capacity}` : o.minimum ? `Minimum: ${o.minimum}` : o.capacity !== null ? `Maximum: ${o.capacity}` : '');

export function feeText(o: Pick<Offering, 'feeCents' | 'memberFeeCents' | 'doorPriceCents'>, s: Pick<Settings, 'membership'>): string {
  const parts = [`Registration: ${price(o.feeCents)}`];
  if (s.membership.enabled && o.memberFeeCents !== null && o.memberFeeCents !== o.feeCents) parts.push(`${s.membership.label || 'Members'}: ${price(o.memberFeeCents)}`);
  if (o.doorPriceCents !== null) parts.push(`At the door: ${price(o.doorPriceCents)}`);
  return parts.join(' · ');
}

/** What is kept about each offering when the catalog is finished. */
export function printedOffering(o: Offering, r: Pick<CatalogRecords, 'presenters' | 'venues'>): PrintedOffering {
  const when = printedWhen(o.schedule);
  return {
    id: o.id, number: o.number.trim(), title: o.title, when: [when.line, when.dates].filter(Boolean).join(': '), where: printedPlace(o, r.venues),
    who: o.presenterIds.map(id => r.presenters.get(id)?.name).filter(Boolean).join(', '), feeCents: o.feeCents,
  };
}

/** "201–214" of the offerings that begin on a page. */
function numberRange(list: readonly Offering[]): string {
  const n = list.map(o => o.number.trim()).filter(Boolean);
  return n.length === 0 ? '' : n.length === 1 || n[0] === n[n.length - 1] ? n[0] : `${n[0]}–${n[n.length - 1]}`;
}

class Printer {
  readonly k: number;
  readonly text: TextStyle;
  readonly pages = new Pages(FRAME);
  readonly missing = new Set<string>();
  readonly begins = new Map<ID, number>();
  readonly placed: PlacedSection[] = [];

  constructor(
    private readonly look: CatalogLook, private readonly sections: readonly CatalogSection[], private readonly r: CatalogRecords, private readonly tools: LayoutTools,
    /** Page numbers of an earlier run, for the contents. */
    private readonly known: { pageOf: (page: number) => string; sections: PlacedSection[]; begins: Map<ID, number> } | null,
  ) {
    this.k = look.size / 11;
    this.text = { face: look.face, size: look.size, color: INK };
  }

  private get inner() { return this.pages.inner; }
  private style(size: number, more: Partial<TextStyle> = {}): TextStyle { return { ...this.text, size: size * this.k, ...more }; }
  private writer(width = this.inner, float: ConstructorParameters<typeof Writer>[2] = null) { return new Writer(this.tools.measure, width, float); }
  private get align() { return this.look.justify ? 'justify' as const : 'left' as const; }
  private size(p: PictureRef | null | undefined): { key: string; w: number; h: number } | null {
    const key = pictureKey(p);
    if (!key) return null;
    const size = this.tools.sizes.get(key);
    if (!size) { this.missing.add(key); return null; }
    return { key, ...size };
  }

  private heading(text: string, extra: Partial<Block> = {}): Block {
    const w = this.writer().text(text, this.style(20, { bold: true, color: this.look.color }), { leading: 1.15 }).gap(3 * this.k);
    w.add([{ kind: 'line', x1: 0, x2: this.inner, y1: w.height, y2: w.height, stroke: this.look.color, strokeWidth: 1.2 }]).gap(9 * this.k);
    return w.block({ withNext: true, before: 24 * this.k, breaks: [], ...extra });
  }

  run(): void {
    for (const s of this.sections) {
      if (!s.include) continue;
      const blocks = this.blocks(s);
      if (!blocks.length) continue;
      if (s.newPage || !this.pages.pages.length) blocks[0] = { ...blocks[0], newPage: true };
      const before = this.pages.pages.length;
      const marks = before ? this.pages.pages[before - 1].marks.length : 0;
      if (s.type === 'offerings') this.offerings(s, blocks); else this.pages.add(blocks);
      // A section that does not begin a page may still have stayed on the last one.
      const first = before && this.pages.pages[before - 1].marks.length > marks ? before - 1 : before;
      this.placed.push({ id: s.id, heading: s.heading, type: s.type, first, last: this.pages.pages.length - 1 });
    }
  }

  private blocks(s: CatalogSection): Block[] {
    switch (s.type) {
      case 'title': return this.title(s);
      case 'text': return this.passage(s);
      case 'contents': return this.contents(s.heading);
      case 'officers': return this.officers(s);
      case 'offerings': return this.offeringHead(s);
      case 'dates': return this.dates(s.heading);
      case 'presenters': return this.presenters(s.heading);
      case 'directions': return this.directions(s);
      case 'form': return this.forms(s);
      case 'pictures': return this.pictures(s.heading);
    }
  }

  // ── Title page ─────────────────────────────────────────────────────────────

  private title(s: TitleSection): Block[] {
    const { org } = this.r.settings;
    const w = this.writer();
    const center = { align: 'center' as const };
    const logo = this.size({ attachmentId: org.logoAttachmentId });
    if (logo) {
      const box = Math.min(150, logo.w, (150 * logo.w) / logo.h);
      const h = (box * logo.h) / logo.w;
      w.add([{ kind: 'picture', x: (this.inner - box) / 2, y: 60, w: box, h, picture: logo.key, fit: 'contain', alt: `Logo of ${org.name}` }]);
      w.moveTo(60 + h);
    } else w.moveTo(130);
    w.text(org.name || 'Name of the school', this.style(30, { bold: true, color: this.look.color }), { ...center, before: 26, leading: 1.15 });
    if (org.tagline?.trim()) w.text(org.tagline.trim(), this.style(14, { italic: true, color: SOFT }), { ...center, before: 8 });
    if (s.heading.trim()) w.text(s.heading.trim(), this.style(22, { bold: true }), { ...center, before: 44, leading: 1.2 });
    if (this.r.term) w.text(this.r.term.name, this.style(22, { bold: true }), { ...center, before: s.heading.trim() ? 4 : 44, leading: 1.2 });
    if (s.body.trim()) w.body(s.body, this.style(12), { align: 'center', before: 34 });
    const city = [org.city, [org.state, org.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
    const contact = [[org.street, city].filter(Boolean).join(', '), [org.phone, org.email].filter(Boolean).join(' · '), org.website].filter(Boolean) as string[];
    const foot = this.style(11, { color: SOFT });
    const lines = contact.length * foot.size * 1.27;
    if (w.height + lines + 40 < this.pages.room) w.moveTo(this.pages.room - lines - 6);
    contact.forEach((line, i) => w.text(line, foot, { ...center, before: i ? 0 : 6 }));
    return [w.block()];
  }

  // ── The school's own texts ─────────────────────────────────────────────────

  private passage(s: TextSection): Block[] {
    const center = s.align === 'center';
    const picture = this.size(s.picture);
    const pad = s.frame === 'box' ? 14 : 0;
    const width = this.inner - 2 * pad;
    const heading = s.heading.trim();
    const head: Block[] = [];
    if (heading && s.frame === 'band') {
      const w = this.writer(width - 24).text(heading, this.style(16, { bold: true, color: '#ffffff' }), { align: center ? 'center' : 'left', leading: 1.2 });
      const block = w.block({ withNext: true, before: 20 * this.k, breaks: [] });
      const h = block.height + 14;
      head.push({
        ...block, height: h + 8 * this.k,
        marks: [{ kind: 'box', x: 0, y: 0, w: this.inner, h, fill: this.look.color, radius: 3 }, ...block.marks.map(m => ({ ...m, x: (m as { x: number }).x + 12, y: (m as { y: number }).y + 7 }) as Mark)],
      });
    } else if (heading && s.frame === 'none' && !center) head.push(this.heading(heading));
    const w = this.writer(width, !center && picture ? this.beside(picture, width) : null);
    if (heading && (s.frame === 'box' || (center && s.frame === 'none'))) w.text(heading, this.style(16, { bold: true, color: this.look.color }), { align: center ? 'center' : 'left', leading: 1.2 }).gap(6 * this.k);
    if (picture && center) {
      const h = Math.min(260, (Math.min(width * 0.7, 360) * picture.h) / picture.w);
      const pw = (h * picture.w) / picture.h;
      const y = w.height + (w.height ? 6 : 0);
      w.add([{ kind: 'picture', x: (width - pw) / 2, y, w: pw, h, picture: picture.key, fit: 'contain' }]);
      w.moveTo(y + h + 12 * this.k);
    } else if (picture) w.add([this.pictureAt(picture, width)]);
    w.body(s.body, this.text, { align: center ? 'center' : this.align });
    const block = w.block({ before: head.length ? 0 : 24 * this.k, flows: true });
    if (!block.marks.length) return head;
    if (s.frame !== 'box' || block.height + 2 * pad > this.pages.room) return [...head, block];
    const all = stack([{ ...block, before: 0 }]);
    return [{
      height: all.height + 2 * pad, before: 20 * this.k,
      marks: [{ kind: 'box', x: 0, y: 0, w: this.inner, h: all.height + 2 * pad, stroke: this.look.color, strokeWidth: 1.5, radius: 4 }, ...moved(all.marks, pad, pad)],
    }];
  }

  /** A picture at the right, with the text around it. */
  private beside(p: { w: number; h: number }, width: number) {
    const { w, h } = this.fitted(p, width);
    return { side: 'right' as const, width: w + 14, height: h + 8 };
  }
  private fitted(p: { w: number; h: number }, width: number) {
    const w = Math.min(width * 0.36, (200 * p.w) / p.h);
    return { w, h: (w * p.h) / p.w };
  }
  private pictureAt(p: { key: string; w: number; h: number }, width: number, y = 0, alt?: string): Mark {
    const { w, h } = this.fitted(p, width);
    return { kind: 'picture', x: width - w, y, w, h, picture: p.key, fit: 'cover', ...(alt ? { alt } : {}) };
  }

  // ── Contents ───────────────────────────────────────────────────────────────

  private contents(heading: string): Block[] {
    const style = this.style(12.5);
    const sub = this.style(11, { color: SOFT });
    const blocks = heading.trim() ? [this.heading(heading)] : [];
    for (const s of this.sections) {
      if (!s.include || s.type === 'title' || s.type === 'contents') continue;
      const name = s.heading.trim();
      const list = s.type === 'offerings' ? this.listOf(s) : [];
      if (!name || (s.type === 'offerings' && !list.length)) continue;
      const placed = this.known?.sections.find(p => p.id === s.id);
      const a = placed ? this.known!.pageOf(placed.first) : '';
      const b = placed ? this.known!.pageOf(placed.last) : '';
      const pages = a && b && a !== b ? `${a}–${b}` : a || b;
      const room = 62 * this.k;
      const w = this.writer(this.inner - room);
      w.text(name, style, { hang: 14 });
      const last = w.block().marks.filter(m => m.kind === 'text').slice(-1)[0] as { x: number; y: number; text: string };
      const from = last.x + this.tools.measure(last.text, style) + 6;
      const number = this.tools.measure(pages, style);
      for (let x = this.inner - number - 8; x > from; x -= 6 * this.k) w.add([{ kind: 'text', x, y: last.y, text: '.', ...style, color: SOFT }]);
      if (pages) w.add([{ kind: 'text', x: this.inner - number, y: last.y, text: pages, ...style }]);
      const range = numberRange(sortOfferings(list, 'number'));
      if (range) w.text(`Numbers ${range}`, sub, { indent: 14 });
      blocks.push(w.block({ before: 7 * this.k, breaks: [] }));
    }
    return blocks.length > (heading.trim() ? 1 : 0) ? blocks : [];
  }

  // ── Officers ───────────────────────────────────────────────────────────────

  private officers(s: OfficersSection): Block[] {
    const gap = 26;
    const width = (this.inner - gap) / 2;
    const groups = s.groups.filter(g => g.lines.trim()).map(g => {
      const w = this.writer(width);
      if (g.title.trim()) w.text(g.title.trim(), this.style(12.5, { bold: true, color: this.look.color })).gap(2 * this.k);
      for (const line of g.lines.split('\n')) if (line.trim()) w.text(line.trim(), this.text, { hang: 12 });
      return w.block({ before: 13 * this.k });
    });
    if (!groups.length) return [];
    const head = s.heading.trim() ? [this.heading(s.heading)] : [];
    return [...head, ...columns(groups, width, gap, this.pages.room - (head[0]?.height ?? 0), this.pages.room)];
  }

  // ── Offerings ──────────────────────────────────────────────────────────────

  private listOf(s: OfferingsSection) { return offeringsOf(s, this.sections, this.r.settings.offeringKinds, this.r.offerings); }

  private offeringHead(s: OfferingsSection): Block[] {
    const list = this.listOf(s);
    if (!list.length) return [];
    const head = s.heading.trim() ? [this.heading(s.heading)] : [];
    if (s.intro.trim()) head.push(this.writer().body(s.intro, this.text, { align: this.align }).block({ flows: true }));
    const [first, ...rest] = togetherAsPrinted(list).map(same => this.offering(same, s.show, s.split));
    return [...head, { ...first, before: head.length > 1 ? 14 * this.k : 0 }, ...rest];
  }

  private offerings(s: OfferingsSection, blocks: Block[]) {
    const list = togetherAsPrinted(this.listOf(s));
    const head = blocks.length - list.length;
    let items = blocks.slice(head);
    if (s.perPage > 0) {
      const n = s.perPage;
      const above = head ? stack(blocks.slice(0, head)).height : 0;
      items = items.map((b, i) => {
        const room = (this.pages.room - (i < n ? above : 0)) / n;
        const turn = i % n === 0 && i > 0 ? { newPage: true } : {};
        return { ...b, ...turn, ...(b.height + (b.before ?? 0) <= room && i % n < n - 1 ? { height: room - (i % n ? b.before ?? 0 : 0) } : {}) };
      });
    }
    // Added together, so that a heading stays with the first offering.
    const all = [...blocks.slice(0, head), ...items];
    const starts = this.pages.add(all);
    list.forEach((same, i) => same.forEach(o => this.begins.set(o.id, starts[head + i])));
  }

  /** `same`: one offering, or the same event on several evenings. */
  private offering(same: readonly Offering[], show: OfferingParts, split: boolean): Block {
    const o = same[0];
    const { presenters, hosts, venues, settings } = this.r;
    const title = this.style(14, { bold: true, color: this.look.color });
    const top = this.writer();
    const number = same.map(x => x.number.trim()).join('/');
    const indent = number ? this.tools.measure(`${number}  `, title) : 0;
    if (number) top.add([{ kind: 'text', x: 0, y: standsAt(title.size, 1.18), text: number, ...title }]);
    top.text(o.title.trim() || 'Untitled', title, { indent, leading: 1.18 });
    if (o.subtitle?.trim()) top.text(o.subtitle.trim(), this.style(11.5, { italic: true }), { indent });
    const when = printedEvenings(same) ?? printedWhen(o.schedule);
    const place = printedPlace(o, venues);
    const where = [when.line, place].filter(Boolean).join(', ');
    if (where) top.text(where, this.style(11, { bold: true }), { before: 2 * this.k });
    if (when.dates) top.text(when.dates, this.text);
    const people = o.presenterIds.map(id => presenters.get(id)).filter((p): p is Presenter => !!p);
    if (people.length) top.text(people.map(p => p.name).join(', '), this.style(11.5, { bold: true, italic: true }), { before: 2 * this.k });

    const picture = show.picture ? this.size(pictureOf(o)) : null;
    const credit = this.style(7.5, { color: SOFT });
    let float = picture ? this.beside(picture, this.inner) : null;
    const w0 = picture ? this.fitted(picture, this.inner) : null;
    const small = o.imageCredit?.trim() && w0 ? new Writer(this.tools.measure, w0.w).text(o.imageCredit.trim(), credit, { align: 'right', leading: 1.15 }).block() : null;
    if (float && small) float = { ...float, height: float.height + small.height + 2 };
    const w = this.writer(this.inner, float);
    if (picture && w0) {
      w.add([this.pictureAt(picture, this.inner, 3, `Picture for ${o.title}`)]);
      if (small) w.add(moved(small.marks, this.inner - w0.w, w0.h + 5));
    }
    w.body(o.catalogBlurb?.trim() || o.description.trim(), this.text, { align: this.align });
    for (const t of o.topics ?? []) {
      w.mayBreak().text(`**${shortDay(t.date)}**  ${[t.title.trim(), t.speaker?.trim() && `*${t.speaker.trim()}*`].filter(Boolean).join(' — ')}`, this.text, { before: (t === o.topics![0] ? 6 : 2) * this.k, hang: 14 });
      if (t.text?.trim()) w.body(t.text, this.style(10.5), { align: this.align, before: 1 });
    }
    if (show.bio) {
      for (const p of people) if (p.bio.trim()) w.mayBreak().body(namedBio(p), this.text, { align: this.align, before: 6 * this.k });
    }
    const facts: string[] = [];
    const host = o.hostId ? hosts.get(o.hostId)?.name : '';
    if (show.host && host) facts.push(`**Host:** ${host}`);
    const numbers = [show.size && sizeText(o), show.fee && `${feeText(o, settings)}${same.length > 1 ? ` (${same.length === 2 ? 'each of the two dates' : 'each date'})` : ''}`].filter(Boolean).join(' · ');
    if (numbers) facts.push(numbers);
    facts.forEach((f, i) => w.text(f, this.style(10.5), { before: (i ? 1 : 6) * this.k }));
    return stack([top.block({ withNext: true, breaks: [] }), w.block({ before: 3 * this.k })], { before: 20 * this.k, flows: split });
  }

  // ── Dates at a glance ──────────────────────────────────────────────────────

  private dates(heading: string): Block[] {
    const all = this.r.offerings.flatMap(o => sessionDates(o.schedule));
    if (!all.length) return [];
    const sorted = [...all].sort();
    const style = this.style(10);
    const bold = this.style(10, { bold: true });
    const cols = { day: 46 * this.k, time: 92 * this.k, page: 30 * this.k };
    const x = { time: cols.day, title: cols.day + cols.time, page: this.inner };
    const out: Block[] = heading.trim() ? [this.heading(heading)] : [];
    let month = '';
    let day = '';
    const years = new Set(sorted.map(d => d.slice(0, 4))).size > 1;
    for (const { offering: o, date } of sessionsBetween(this.r.offerings, sorted[0], sorted[sorted.length - 1])) {
      if (date.slice(0, 7) !== month) {
        month = date.slice(0, 7);
        const w = this.writer().text(`${MONTHS[Number(month.slice(5)) - 1]}${years ? ` ${month.slice(0, 4)}` : ''}`, this.style(13, { bold: true, color: this.look.color })).gap(2.5 * this.k);
        out.push(w.block({ withNext: true, before: 12 * this.k, breaks: [] }));
      }
      const w = this.writer(this.inner - x.title - cols.page);
      const time = 'start' in o.schedule ? printedTimes(o.schedule.start, o.schedule.end) : '';
      w.text([o.number.trim() && `**${o.number.trim()}**`, o.title, printedPlace(o, this.r.venues) && `· ${printedPlace(o, this.r.venues)}`].filter(Boolean).join(' '), style, { leading: 1.2 });
      const y = standsAt(style.size, 1.2);
      const page = this.known?.begins.get(o.id);
      const label = page === undefined ? '' : this.known!.pageOf(page);
      const row = w.block({ breaks: [] });
      out.push({
        ...row, height: row.height + 3 * this.k, before: 0,
        marks: [
          ...(date === day ? [] : [{ kind: 'text' as const, x: 0, y, text: `${printedDay(date).slice(0, 3)} ${Number(date.slice(8))}`, ...bold }]),
          ...(time ? [{ kind: 'text' as const, x: x.time, y, text: shorten(time, style, cols.time - 6, this.tools.measure), ...style }] : []),
          ...moved(row.marks, x.title, 0),
          ...(label ? [{ kind: 'text' as const, x: x.page - this.tools.measure(label, style), y, text: label, ...style }] : []),
        ],
      });
      day = date;
    }
    return out;
  }

  // ── Presenters and rooms ───────────────────────────────────────────────────

  private presenters(heading: string): Block[] {
    const out: Block[] = [];
    for (const p of presentersOf(this.r)) {
      const photo = this.size(photoOf(p));
      const box = photo ? { w: 74 * this.k, h: Math.min(110 * this.k, (74 * this.k * photo.h) / photo.w) } : null;
      const w = this.writer(this.inner, box ? { side: 'left', width: box.w + 12, height: box.h + 4 } : null);
      if (photo && box) w.add([{ kind: 'picture', x: 0, y: 3, w: box.w, h: box.h, picture: photo.key, fit: 'cover', focusY: 0.2, alt: p.name }]);
      w.text(p.name, this.style(12.5, { bold: true, color: this.look.color }));
      if (p.bio.trim()) w.body(p.bio, this.text, { align: this.align });
      const taught = sortOfferings(this.r.offerings.filter(o => o.presenterIds.includes(p.id)), 'number');
      w.text(taught.map(o => [o.number.trim(), o.title].filter(Boolean).join(' ')).join('; '), this.style(10, { italic: true }), { before: 2 * this.k });
      out.push(w.block({ before: 13 * this.k }));
    }
    return out.length && heading.trim() ? [this.heading(heading), ...out] : out;
  }

  private directions(s: DirectionsSection): Block[] {
    const { org } = this.r.settings;
    const out: Block[] = [];
    for (const v of venuesUsed(this.r, s.onlyUsed)) {
      const away = v.street?.trim() && v.street.trim() !== org.street?.trim() ? [v.street, v.city, v.state].filter(Boolean).join(', ') : '';
      if (!v.directions?.trim() && !v.accessibilityNotes?.trim() && !away) continue;
      const w = this.writer().text([v.name, v.room].filter(Boolean).join(', '), this.style(12, { bold: true, color: this.look.color }));
      if (away) w.text(away, this.text);
      if (v.directions?.trim()) w.body(v.directions, this.text, { align: this.align });
      if (v.accessibilityNotes?.trim()) w.text(v.accessibilityNotes.trim(), this.style(10.5, { italic: true }), { before: 2 * this.k });
      out.push(w.block({ before: 12 * this.k }));
    }
    return out.length && s.heading.trim() ? [this.heading(s.heading), ...out] : out;
  }

  // ── Registration form ──────────────────────────────────────────────────────

  private forms(s: FormSection): Block[] {
    const words = ['1st', '2nd', '3rd', '4th'];
    const one = (n: number, copy: boolean): Block[] => {
      const blocks = this.form(s, s.copies > 1 ? `${words[n]} person` : '');
      // Every form begins a page: it is cut out.
      blocks[0] = { ...blocks[0], newPage: true };
      if (!copy) return blocks;
      const mark = this.style(150, { bold: true, color: '#9ca3af' });
      const sized = { ...mark, size: 150 };
      const wide = this.tools.measure('COPY', sized);
      return blocks.map((b, i) => (i ? b : {
        ...b, marks: [{ kind: 'text' as const, x: this.inner / 2 - (wide / 2) * 0.7 + 35, y: this.pages.room / 2 + (wide / 2) * 0.7 + 35, text: 'COPY', ...sized, angle: 45, opacity: 0.22 }, ...b.marks],
      }));
    };
    const all = Array.from({ length: s.copies }, (_, n) => one(n, false)).flat();
    return s.keepCopy ? [...all, ...Array.from({ length: s.copies }, (_, n) => one(n, true)).flat()] : all;
  }

  private form(s: FormSection, person: string): Block[] {
    const { settings, term } = this.r;
    const { org } = settings;
    const rules = directoryRules(settings);
    // A form in very large letters would need many pages; it grows only a little.
    const k = Math.min(1.25, Math.max(0.95, this.k));
    const st = (size: number, more: Partial<TextStyle> = {}): TextStyle => ({ ...this.text, size: size * k, ...more });
    const m = this.tools.measure;
    const head = this.writer();
    head.text(s.heading.trim() || 'Registration form', st(17, { bold: true, color: this.look.color }), { leading: 1.15 });
    head.text([org.name, term?.name, person].filter(Boolean).join(' · '), st(11.5, { bold: true }));
    const mail = mailingAddress(org);
    const payee = payableTo(org);
    const how = [
      mail ? `Please mail this form with your check to ${mail}.` : 'Please return this form with your payment.',
      payee && `Make checks payable to ${payee}.`,
      org.phone && `Questions? Call ${org.phone}.`,
    ].filter(Boolean).join(' ');
    head.text(how, st(9.5), { before: 3 });
    const fields: [string, number][][] = [
      [['First name', 3], ['Last name', 3]],
      rules.enabled ? [['Building', 3], ['Unit', 1], ['Student ID, if you know it', 2]] : [['Address', 6]],
      [['Phone', 2], ['Email', 4]],
    ];
    const label = st(8, { color: SOFT });
    for (const row of fields) {
      const y = head.height + 25 * k;
      let x = 0;
      for (const [name, span] of row) {
        const w = (this.inner * span) / 6;
        head.add([{ kind: 'line', x1: x, x2: x + w - (x + w < this.inner - 1 ? 10 : 0), y1: y, y2: y, stroke: INK, strokeWidth: 0.7 }, { kind: 'text', x, y: y + 9 * k, text: name, ...label }]);
        x += w;
      }
      head.moveTo(y + 11 * k);
    }
    head.gap(9 * k);

    interface Row { number: string; date: string; title: string; fee: string; bold?: boolean; heading?: boolean }
    const kind = (o: Offering) => settings.offeringKinds.find(q => q.key === o.kind);
    const list = sortOfferings(this.r.offerings, 'number');
    const row = (o: Offering): Row => ({ number: o.number.trim(), date: datesInShort(o.schedule), title: withoutMarks(plainSpaces(o.title)), fee: price(o.feeCents), bold: !!kind(o)?.highlight });
    const passes: Row[] = (rules.enabled ? rules.passes : []).flatMap(p => {
      const mine = list.filter(o => p.kinds.includes(o.kind));
      return mine.length ? [{ number: p.number, date: '', title: passTitle(p, mine.length), fee: price(mine.reduce((n, o) => n + o.feeCents, 0)), bold: true }] : [];
    });
    const events = list.filter(o => !kind(o)?.recurring);
    const classes = list.filter(o => kind(o)?.recurring);
    const rows: Row[] = [
      ...passes, ...events.map(row),
      ...(classes.length && events.length ? [{ number: '', date: '', title: rules.classesHeading?.trim() || 'Classes', fee: '', heading: true }] : []),
      ...classes.map(row),
    ];
    const foot = this.writer().moveTo(9 * k);
    if (settings.registration.waitlistEnabled) {
      foot.add([{ kind: 'box', x: 1, y: foot.height + 1.5 * k, w: 8.5 * k, h: 8.5 * k, stroke: INK, strokeWidth: 0.8 }]);
      foot.text('If a class is full, please put me on its waitlist.', st(9.5), { indent: 15 * k });
    }
    if (s.notice.trim()) foot.text(s.notice.trim(), st(10.5, { bold: true, color: '#b3261e' }), { before: 4 * k });
    foot.gap(25 * k);
    const y = foot.height;
    const parts: [string, number][] = [['Total enclosed', 0.3], ['Check number', 0.3], ['Date', 0.36]];
    let fx = 0;
    for (const [name, share] of parts) {
      const w = this.inner * share;
      foot.add([{ kind: 'line', x1: fx, x2: fx + w, y1: y, y2: y, stroke: INK, strokeWidth: 0.7 }, { kind: 'text', x: fx, y: y + 9 * k, text: name, ...label }]);
      fx += w + this.inner * 0.02;
    }
    foot.moveTo(y + 11 * k);

    const high = 14.5 * k;
    const top = head.block({ withNext: true, breaks: [] });
    const end = foot.block({ breaks: [] });
    const room = this.pages.room - top.height - end.height - high;
    const cols = rows.length * high > room ? 2 : 1;
    const gap = 16;
    const width = (this.inner - gap * (cols - 1)) / cols;
    const size = cols === 2 ? 8.5 : 9.5;
    const cell = st(size);
    const boldCell = st(size, { bold: true });
    const second = size * 1.12 * k;
    const cw = { tick: 15 * k, no: Math.max(26 * k, ...rows.map(r => m(r.number, boldCell) + 7)), date: Math.max(24 * k, ...rows.map(r => m(r.date, cell) + 8)), fee: Math.max(24 * k, ...rows.map(r => m(r.fee, boldCell) + 4)) };
    const xt = cw.tick + cw.no + cw.date;
    // A long title takes two lines, if there is room for that on one page; otherwise its end is left out.
    const wide = width - xt - cw.fee - 4;
    const titles = rows.map(r => (r.heading ? [r.title] : titleLines(r.title, r.bold ? boldCell : cell, wide, m)));
    const tall = (i: number, lines: string[][]) => high + (lines[i].length - 1) * second;
    const all = rows.reduce((n, _, i) => n + tall(i, titles), 0);
    const lines = all <= cols * room - high * cols ? titles : rows.map((r, i) => (r.heading ? titles[i] : [shorten(r.title, r.bold ? boldCell : cell, wide, m)]));

    const columnsOf: { from: number; to: number; height: number }[] = [];
    const total = rows.reduce((n, _, i) => n + tall(i, lines), 0);
    const goal = Math.min(room, Math.max(total / cols, total - room * (cols - 1)) + high * 0.6);
    for (let i = 0; i < rows.length;) {
      const from = i;
      let height = 0;
      while (i < rows.length && (i === from || height + tall(i, lines) <= goal + 0.01)) { height += tall(i, lines); i += 1; }
      // A heading does not stay behind at the foot of a column.
      if (i < rows.length && i - from > 1 && rows[i - 1].heading) { i -= 1; height -= tall(i, lines); }
      columnsOf.push({ from, to: i, height });
    }
    const table = ({ from, to }: { from: number; to: number }): Mark[] => {
      const marks: Mark[] = [];
      const headStyle = st(7.5, { bold: true, color: SOFT });
      const put = (text: string, x: number, yy: number, style: TextStyle, right = false) => { if (text) marks.push({ kind: 'text', x: right ? x - m(text, style) : x, y: yy, text, ...style }); };
      put('No.', cw.tick, high - 5, headStyle); put('Date', cw.tick + cw.no, high - 5, headStyle); put('Title', xt, high - 5, headStyle); put('Fee', width, high - 5, headStyle, true);
      marks.push({ kind: 'line', x1: 0, x2: width, y1: high, y2: high, stroke: INK, strokeWidth: 0.8 });
      let y0 = high;
      for (let i = from; i < to; i += 1) {
        const r = rows[i];
        const yy = y0 + high - 4.6 * k;
        if (r.heading) put(r.title, 0, yy, st(size + 1, { bold: true, color: this.look.color }));
        else {
          const style = r.bold ? boldCell : cell;
          marks.push({ kind: 'box', x: 1, y: y0 + 3 * k, w: 8.5 * k, h: 8.5 * k, stroke: INK, strokeWidth: 0.8 });
          put(r.number, cw.tick, yy, boldCell); put(r.date, cw.tick + cw.no, yy, style); put(r.fee, width, yy, style, true);
          lines[i].forEach((line, n) => put(line, xt, yy + n * second, style));
        }
        y0 += tall(i, lines);
        marks.push({ kind: 'line', x1: 0, x2: width, y1: y0, y2: y0, stroke: RULE, strokeWidth: 0.4 });
      }
      return marks;
    };
    const out: Block[] = [top];
    for (let at = 0; at < columnsOf.length; at += cols) {
      const now = columnsOf.slice(at, at + cols);
      out.push({ marks: now.flatMap((c, i) => moved(table(c), i * (width + gap), 0)), height: high + Math.max(...now.map(c => c.height)), withNext: at + cols >= columnsOf.length });
    }
    return [...out, end];
  }

  // ── Page of pictures ───────────────────────────────────────────────────────

  private pictures(heading: string): Block[] {
    const list = sortOfferings(this.r.offerings, 'number').flatMap(o => { const p = this.size(pictureOf(o)); return p ? [{ o, ...p }] : []; });
    const seen = new Set<string>();
    const unique = list.filter(p => !seen.has(p.key) && seen.add(p.key));
    if (!unique.length) return [];
    const head = heading.trim() ? [this.heading(heading)] : [];
    const h = this.pages.room - (head[0]?.height ?? 0);
    const ratios = unique.map(p => p.w / p.h);
    // Few pictures are not blown up to a whole page.
    const box = Math.min(h, Math.max(150, unique.length * 95));
    const tiles = mosaic(ratios, this.inner, box, 6);
    return [...head, { height: box, marks: tiles.map(t => ({ kind: 'picture' as const, x: t.x, y: t.y, w: t.w, h: t.h, picture: unique[t.index].key, fit: 'cover' as const, alt: unique[t.index].o.title })) }];
  }
}

const moved = (marks: readonly Mark[], dx: number, dy: number): Mark[] => marks.map((m): Mark => (
  m.kind === 'line' ? { ...m, x1: m.x1 + dx, x2: m.x2 + dx, y1: m.y1 + dy, y2: m.y2 + dy } : { ...m, x: m.x + dx, y: m.y + dy }));

/** A title on one line, or on two with "…" where even that is not enough. */
function titleLines(title: string, style: TextStyle, width: number, measure: Measure): string[] {
  const lines = breakLines([{ text: title }], style, measure, () => ({ x: 0, width })).map(l => l.pieces.map(p => p.text).join(''));
  return lines.length < 2 ? [title] : [lines[0], shorten(lines.slice(1).join(' '), style, width, measure)];
}

/** A biography that does not begin with the name gets it in front. */
function namedBio(p: Pick<Presenter, 'name' | 'bio'>): string {
  const last = p.name.trim().split(/\s+/).slice(-1)[0] ?? '';
  return !last || p.bio.slice(0, 80).includes(last) ? p.bio : `**${p.name.trim()}.** ${p.bio.trimStart()}`;
}

/** Blocks in two columns of about the same height, on as many pages as they need. */
function columns(blocks: readonly Block[], width: number, gap: number, first: number, room: number): Block[] {
  const out: Block[] = [];
  const queue = [...blocks];
  while (queue.length) {
    const most = out.length ? room : first;
    const height = (list: readonly Block[]) => list.reduce((n, b, i) => n + b.height + (i ? b.before ?? 0 : 0), 0);
    const half = Math.min(most, Math.max(height(queue) / 2, ...queue.map(b => Math.min(b.height, most))));
    const take = (goal: number) => { const list: Block[] = []; while (queue.length && (!list.length || height([...list, queue[0]]) <= goal + 0.01)) list.push(queue.shift()!); return list; };
    const a = take(half + 1);
    const b = take(most);
    const [left, right] = [stack(a), stack(b)];
    out.push({ marks: [...left.marks, ...moved(right.marks, width + gap, 0)], height: Math.max(left.height, right.height), before: 0 });
  }
  return out;
}

/** The pages of the catalog, without its cover. */
export function layoutCatalog(catalog: Pick<Catalog, 'look' | 'sections'>, records: CatalogRecords, tools: LayoutTools): CatalogPages {
  let known: ConstructorParameters<typeof Printer>[4] = null;
  // The contents and the dates name pages: they are written once more when the pages are known.
  const twice = catalog.sections.some(s => s.include && (s.type === 'contents' || s.type === 'dates'));
  let printer!: Printer;
  for (let i = 0; i < (twice ? 2 : 1); i += 1) {
    printer = new Printer(catalog.look, catalog.sections, records, tools, known);
    printer.run();
    const { placed, begins } = printer;
    const start = firstNumbered(catalog.look, placed);
    known = { sections: placed, begins, pageOf: page => (page >= start ? `${page - start + 1}` : roman(page + 1)) };
  }
  const { pages } = printer.pages;
  const numbers = pages.map((_, i) => known!.pageOf(i));
  const titles = new Set(printer.placed.filter(p => p.type === 'title').map(p => p.first));
  const foot: TextStyle = { face: catalog.look.face, size: 10, color: SOFT };
  pages.forEach((page, i) => {
    if (titles.has(i)) { numbers[i] = ''; return; }
    const { measure } = tools;
    page.marks.push({ kind: 'text', x: (page.w - measure(numbers[i], foot)) / 2, y: page.h - 32, text: numbers[i], ...foot });
    // Above the text: the section, and the numbers of the offerings on the page, on the outer side.
    const here = [...printer.placed].reverse().find(p => p.first < i && p.last >= i && p.type !== 'form');
    if (!here?.heading.trim()) return;
    const range = here.type === 'offerings' ? numberRange(records.offerings.filter(o => printer.begins.get(o.id) === i).sort((a, b) => sortOfferings([a, b], 'number')[0] === a ? -1 : 1)) : '';
    const head = [here.heading.trim(), range].filter(Boolean).join('  ·  ');
    const right = i % 2 === 0;
    page.marks.push({ kind: 'text', x: right ? page.w - FRAME.right - measure(head, foot) : FRAME.left, y: 38, text: head, ...foot });
  });
  return { pages, numbers, sections: printer.placed, offeringPages: printer.begins, missingPictures: printer.missing };
}

function firstNumbered(look: CatalogLook, placed: readonly PlacedSection[]): number {
  return look.numbering === 'first' ? 0 : placed.find(p => p.type === 'offerings')?.first ?? 0;
}

function roman(n: number): string {
  let out = '';
  for (const [v, s] of [[50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as const) while (n >= v) { out += s; n -= v; }
  return out;
}

/** The term's offerings in the order of their dates, for lists on the cover. */
export const byFirstDate = (list: readonly Offering[]): Offering[] => [...list].sort((a, b) => (firstSessionDate(a.schedule) ?? '9').localeCompare(firstSessionDate(b.schedule) ?? '9'));
