/** Draws the front and back cover from their items. */
import type { Settings, Term } from '../model';
import { mosaic } from '../page/mosaic';
import { qrRows } from '../page/qr';
import { breakLines, drawLine, parseRuns } from '../page/text';
import { LETTER, pictureKey, placeMarks, type Mark, type Measure, type Page, type PictureRef, type PictureSizes, type Typeface } from '../page/types';
import { standsAt } from '../page/write';
import type { Offering } from '../model';
import { pictureOf, type CatalogRecords } from './layout';
import { sortOfferings } from './sections';
import type { CoverDesign, CoverItem, CoverPage, CoverText } from './types';
import { termWords, wordCloud } from './wordCloud';

/** What can stand in curly brackets on a cover, so that next term's cover is right by itself. */
export const TOKENS: readonly { token: string; about: string }[] = [
  { token: '{school}', about: 'Name of the school' },
  { token: '{term}', about: 'Name of the term, e.g. Spring 2027' },
  { token: '{season}', about: 'The term without its year, e.g. Spring' },
  { token: '{year}', about: 'Year of the term' },
  { token: '{tagline}', about: 'The line under the school’s name' },
  { token: '{address}', about: 'Address of the school' },
  { token: '{city}', about: 'City and state' },
  { token: '{phone}', about: 'Phone number' },
  { token: '{email}', about: 'Email address' },
  { token: '{website}', about: 'Web address' },
  { token: '{count}', about: 'How many offerings there are' },
];

export interface CoverRecords extends Pick<CatalogRecords, 'settings' | 'term' | 'offerings'> {
  /** Where people register, for the QR code. */
  registerUrl: string;
}

export function tokenValues(r: { settings: Pick<Settings, 'org'>; term: Pick<Term, 'name' | 'startDate'> | null; offerings: readonly unknown[] }): Record<string, string> {
  const { org } = r.settings;
  const term = r.term?.name.trim() ?? '';
  const year = /\b(?:19|20)\d\d\b/.exec(term)?.[0] ?? r.term?.startDate?.slice(0, 4) ?? '';
  const city = [org.city, org.state].filter(Boolean).join(', ');
  return {
    '{school}': org.name, '{term}': term, '{season}': term.replace(year, '').replace(/\s+/g, ' ').trim(), '{year}': year, '{tagline}': org.tagline?.trim() ?? '',
    '{address}': [org.street, city && `${city}${org.zip ? ` ${org.zip}` : ''}`].filter(Boolean).join(', '), '{city}': city, '{phone}': org.phone ?? '', '{email}': org.email ?? '',
    '{website}': (org.website ?? '').replace(/^https?:\/\//, '').replace(/\/$/, ''), '{count}': `${r.offerings.length}`,
  };
}

/** Fills in the values. A line that held nothing but empty values goes away. */
export function fillTokens(text: string, values: Record<string, string>): string {
  return text.split('\n').flatMap(line => {
    let had = false;
    const filled = line.replace(/\{[a-z]+\}/g, t => { if (!(t in values)) return t; had = true; return values[t]; });
    return had && !filled.replace(/[\s·,|–—-]/g, '') ? [] : [filled.replace(/^\s*·\s*|\s*·\s*$/g, '')];
  }).join('\n');
}

export const mosaicPictures = (offerings: readonly Offering[]): PictureRef[] => {
  const seen = new Set<string>();
  return sortOfferings(offerings, 'number').flatMap(o => { const p = pictureOf(o); const k = pictureKey(p); return p && k && !seen.has(k) && seen.add(k) ? [p] : []; });
};

export function coverPictures(design: CoverDesign | null, r: Pick<CoverRecords, 'settings' | 'offerings'>): string[] {
  const items = design ? [...design.front.items, ...(design.back?.items ?? [])] : [];
  const refs = items.flatMap(i => (i.kind === 'picture' ? [i.picture ?? { attachmentId: r.settings.org.logoAttachmentId }] : i.kind === 'mosaic' ? i.pictures ?? mosaicPictures(r.offerings) : []));
  return [...new Set(refs.map(pictureKey).filter((k): k is string => !!k))];
}
export function coverFaces(design: CoverDesign | null): Typeface[] {
  const items = design ? [...design.front.items, ...(design.back?.items ?? [])] : [];
  return [...new Set(items.flatMap(i => (i.kind === 'text' || i.kind === 'words' ? [i.face] : [])))];
}

/** The size at which the words fit their box, and their height. */
export function fitText(item: Pick<CoverText, 'text' | 'face' | 'size' | 'bold' | 'italic' | 'align' | 'color' | 'w' | 'h' | 'shrink'>, text: string, measure: Measure): { marks: Mark[]; size: number; height: number } {
  const leading = 1.16;
  for (let size = item.size; ; size *= 0.94) {
    const style = { face: item.face, size, bold: item.bold, italic: item.italic, color: item.color };
    const paragraphs = text.split('\n').map(line => breakLines(parseRuns(line), style, measure, () => ({ x: 0, width: item.w })));
    const count = paragraphs.reduce((n, p) => n + p.length, 0);
    const height = count * size * leading;
    const widest = Math.max(0, ...text.split(/\s+/).map(word => measure(word, style)));
    if (!item.shrink || size < 6 || (height <= item.h + 0.5 && widest <= item.w + 0.5)) {
      let n = 0;
      const marks = paragraphs.flatMap(p => p.flatMap(line => { const y = n * size * leading + standsAt(size, leading); n += 1; return drawLine(line, y, item.align, measure); }));
      return { marks, size, height };
    }
  }
}

function drawItem(item: CoverItem, r: CoverRecords, measure: Measure, sizes: PictureSizes): Mark[] {
  switch (item.kind) {
    case 'text': return fitText(item, fillTokens(item.text, tokenValues(r)), measure).marks;
    case 'shape': return [{ kind: item.shape, x: 0, y: 0, w: item.w, h: item.h, ...(item.fill ? { fill: item.fill } : {}), ...(item.stroke && item.strokeWidth ? { stroke: item.stroke, strokeWidth: item.strokeWidth } : {}), ...(item.shape === 'box' && item.radius ? { radius: item.radius } : {}) } as Mark];
    case 'picture': {
      const key = pictureKey(item.picture ?? { attachmentId: r.settings.org.logoAttachmentId });
      if (!key) return [];
      const alt = item.alt || (item.picture ? '' : `Logo of ${r.settings.org.name}`);
      return [{ kind: 'picture', x: 0, y: 0, w: item.w, h: item.h, picture: key, fit: item.fit, focusX: item.focusX, focusY: item.focusY, ...(item.radius ? { radius: item.radius } : {}), ...(alt ? { alt } : {}) }];
    }
    case 'words': {
      const own = item.words.split('\n').map(w => w.trim()).filter(Boolean);
      return wordCloud({ words: own.length ? own : termWords(r.offerings), shape: item.shape, w: item.w, h: item.h, colors: item.colors, face: item.face, seed: item.seed }, measure);
    }
    case 'mosaic': {
      const keys = (item.pictures ?? mosaicPictures(r.offerings)).map(pictureKey).filter((k): k is string => !!k && sizes.has(k));
      return mosaic(keys.map(k => { const s = sizes.get(k)!; return s.w / s.h; }), item.w, item.h, item.gap)
        .map(t => ({ kind: 'picture' as const, x: t.x, y: t.y, w: t.w, h: t.h, picture: keys[t.index], fit: 'cover' as const }));
    }
    case 'code': {
      const url = item.url.trim() || r.registerUrl;
      const rows = qrRows(url);
      if (!rows) return [];
      // The white rim belongs to the code: without it, phones do not find it on a dark cover.
      const side = Math.min(item.w, item.h);
      const size = side / (rows.length + 8);
      return [{ kind: 'box', x: 0, y: 0, w: side, h: side, fill: '#ffffff' }, { kind: 'squares', x: size * 4, y: size * 4, size, rows, fill: item.color, alt: `QR code for ${url}` }];
    }
  }
}

/** Drawings are kept while the item and what it shows are the same: a word cloud takes a moment. */
const drawn = new WeakMap<CoverItem, { r: unknown[]; marks: Mark[] }>();

export function itemMarks(item: CoverItem, r: CoverRecords, measure: Measure, sizes: PictureSizes): Mark[] {
  const depends = [r.settings.org, r.term, r.offerings, r.registerUrl, item.kind === 'mosaic' ? sizes : null];
  const before = drawn.get(item);
  let marks = before && before.r.every((v, i) => v === depends[i]) ? before.marks : null;
  if (!marks) {
    const opacity = item.opacity ?? 1;
    marks = placeMarks(drawItem(item, r, measure, sizes), item.x, item.y).map(m => (opacity < 1 ? { ...m, opacity: ((m as { opacity?: number }).opacity ?? 1) * opacity } as Mark : m));
    drawn.set(item, { r: depends, marks });
  }
  return marks;
}

export function drawCover(page: CoverPage, r: CoverRecords, measure: Measure, sizes: PictureSizes): Page {
  return { ...LETTER, background: page.background, marks: page.items.flatMap(i => itemMarks(i, r, measure, sizes)) };
}
