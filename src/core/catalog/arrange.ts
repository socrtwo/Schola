/** Moving, sizing and ordering what stands on a cover. Every function returns something new. */
import { newId } from '../ids';
import { LETTER, pictureKey, printSharpness, type Measure, type PictureSizes } from '../page/types';
import { fillTokens, fitText, tokenValues, type CoverRecords } from './cover';
import { hardToRead } from './templates';
import type { CoverDesign, CoverItem, CoverPage } from './types';

export interface Box { x: number; y: number; w: number; h: number }
/** Which edges are pulled: n, s, e, w and the corners. */
export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
export const HANDLES: readonly Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

export const SMALLEST = 8;
const round = (n: number) => Math.round(n * 100) / 100;
const between = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));

/** The box inside the page, not smaller than can be taken hold of. */
export function withinPage(b: Box): Box {
  const w = between(b.w, SMALLEST, LETTER.w);
  const h = between(b.h, SMALLEST, LETTER.h);
  return { x: round(between(b.x, 0, LETTER.w - w)), y: round(between(b.y, 0, LETTER.h - h)), w: round(w), h: round(h) };
}

/** Pulls an edge or a corner. `keep`: width and height keep their relation (corners only). */
export function resized(b: Box, handle: Handle, dx: number, dy: number, keep = false): Box {
  let [left, top, right, bottom] = [b.x, b.y, b.x + b.w, b.y + b.h];
  if (handle.includes('w')) left = between(left + dx, 0, right - SMALLEST);
  if (handle.includes('e')) right = between(right + dx, left + SMALLEST, LETTER.w);
  if (handle.includes('n')) top = between(top + dy, 0, bottom - SMALLEST);
  if (handle.includes('s')) bottom = between(bottom + dy, top + SMALLEST, LETTER.h);
  if (keep && handle.length === 2) {
    const roomX = handle.includes('w') ? b.x + b.w : LETTER.w - b.x;
    const roomY = handle.includes('n') ? b.y + b.h : LETTER.h - b.y;
    const k = Math.min(Math.max((right - left) / b.w, (bottom - top) / b.h), roomX / b.w, roomY / b.h);
    const [w, h] = [b.w * k, b.h * k];
    if (handle.includes('w')) left = right - w; else right = left + w;
    if (handle.includes('n')) top = bottom - h; else bottom = top + h;
  }
  return { x: round(left), y: round(top), w: round(right - left), h: round(bottom - top) };
}

export interface Guides { x: number[]; y: number[] }
/** Half an inch from the edge: printers at home leave about a quarter inch white. */
const MARGIN = 36;

/** Lines that a moved item keeps to: the middle and edges of the page, its margin, and the other items. */
export function guidesOf(others: readonly Box[]): Guides {
  const x = [0, MARGIN, LETTER.w / 2, LETTER.w - MARGIN, LETTER.w];
  const y = [0, MARGIN, LETTER.h / 2, LETTER.h - MARGIN, LETTER.h];
  for (const b of others) { x.push(b.x, b.x + b.w / 2, b.x + b.w); y.push(b.y, b.y + b.h / 2, b.y + b.h); }
  return { x: [...new Set(x)], y: [...new Set(y)] };
}

function nearest(edges: readonly number[], lines: readonly number[], reach: number): { by: number; line: number } | null {
  let best: { by: number; line: number } | null = null;
  for (const e of edges) for (const line of lines) if (Math.abs(line - e) <= reach && (!best || Math.abs(line - e) < Math.abs(best.by))) best = { by: line - e, line };
  return best;
}

/** Moves the box the last bit onto a line that is near, and says which lines those are. */
export function snapped(b: Box, guides: Guides, reach: number): { box: Box; lines: Guides } {
  const x = nearest([b.x, b.x + b.w / 2, b.x + b.w], guides.x, reach);
  const y = nearest([b.y, b.y + b.h / 2, b.y + b.h], guides.y, reach);
  return { box: withinPage({ ...b, x: b.x + (x?.by ?? 0), y: b.y + (y?.by ?? 0) }), lines: { x: x ? [x.line] : [], y: y ? [y.line] : [] } };
}

/** The same for an edge or a corner that is being pulled. */
export function snappedSize(b: Box, handle: Handle, guides: Guides, reach: number): { box: Box; lines: Guides } {
  const x = handle.includes('w') ? nearest([b.x], guides.x, reach) : handle.includes('e') ? nearest([b.x + b.w], guides.x, reach) : null;
  const y = handle.includes('n') ? nearest([b.y], guides.y, reach) : handle.includes('s') ? nearest([b.y + b.h], guides.y, reach) : null;
  return { box: resized(b, handle, x?.by ?? 0, y?.by ?? 0), lines: { x: x ? [x.line] : [], y: y ? [y.line] : [] } };
}

export type Order = 'front' | 'forward' | 'backward' | 'back';

export function reordered(items: readonly CoverItem[], id: string, to: Order): CoverItem[] {
  const i = items.findIndex(x => x.id === id);
  if (i < 0) return [...items];
  const rest = items.filter(x => x.id !== id);
  const place = to === 'front' ? rest.length : to === 'back' ? 0 : between(i + (to === 'forward' ? 1 : -1), 0, rest.length);
  return [...rest.slice(0, place), items[i], ...rest.slice(place)];
}

export const copyOf = (item: CoverItem): CoverItem => ({ ...item, ...withinPage({ ...item, x: item.x + 12, y: item.y + 12 }), id: newId(), locked: false });

/** What the item is called in the list of items. */
export function itemName(item: CoverItem): string {
  switch (item.kind) {
    case 'text': { const t = item.text.replace(/\s+/g, ' ').trim(); return t ? `Text: ${t.length > 40 ? `${t.slice(0, 39)}…` : t}` : 'Text, still empty'; }
    case 'picture': return item.alt.trim() ? `Picture: ${item.alt.trim()}` : item.picture ? 'Picture' : 'Logo';
    case 'shape': return item.shape === 'ellipse' ? 'Round shape' : item.fill === null ? 'Frame' : item.h <= 8 || item.w <= 8 ? 'Line' : 'Colored box';
    case 'words': return 'Cloud of words';
    case 'mosaic': return 'Many pictures';
    case 'code': return 'QR code';
  }
}

export interface CoverProblem { key: string; side: 'front' | 'back'; id: string | null; problem: string }

/** What would look wrong on paper. */
export function coverProblems(design: CoverDesign, r: CoverRecords, measure: Measure, sizes: PictureSizes): CoverProblem[] {
  const out: CoverProblem[] = [];
  const look = (page: CoverPage, side: 'front' | 'back') => {
    const say = (item: CoverItem, problem: string) => out.push({ key: `${item.id}:${problem}`, side, id: item.id, problem });
    const faint = new Set(hardToRead(page).map(t => t.id));
    const values = tokenValues(r);
    for (const item of page.items) {
      if (item.kind === 'text') {
        const text = fillTokens(item.text, values);
        if (!text.trim()) { say(item, item.text.trim() ? 'Nothing is printed here: what it stands for is empty in Settings.' : 'This text is empty.'); continue; }
        if (faint.has(item.id)) say(item, 'Hard to read: the letters and what is behind them have nearly the same brightness.');
        const fit = fitText(item, text, measure);
        if (!item.shrink && fit.height > item.h + 1) say(item, 'The words are longer than their box.');
        else if (fit.size < 9) say(item, 'The letters have become very small to fit the box. Make the box larger or the text shorter.');
      }
      if (item.kind === 'picture') {
        const key = pictureKey(item.picture ?? { attachmentId: r.settings.org.logoAttachmentId });
        const size = key ? sizes.get(key) : undefined;
        if (!key) say(item, 'There is no logo in Settings yet, so nothing is printed here.');
        else if (!size) say(item, 'The picture cannot be found. Choose it again.');
        else if (printSharpness(item, size) < 110) say(item, 'The picture is too small for this size and will look rough on paper. Make it smaller, or use a larger picture.');
      }
      if (item.kind === 'code' && !item.url.trim() && !r.registerUrl) say(item, 'There is no web address for the QR code yet. Write one, or give the website in Settings.');
      if (item.kind === 'mosaic' && !item.pictures && !r.offerings.some(o => o.imageAttachmentId || o.imageUrl)) say(item, 'The offerings of this term have no pictures yet.');
    }
  };
  look(design.front, 'front');
  if (design.back) look(design.back, 'back');
  return out;
}

/** Every stored file the cover shows. */
export function filesOf(design: CoverDesign | null): Set<string> {
  const items = design ? [...design.front.items, ...(design.back?.items ?? [])] : [];
  return new Set(items.flatMap(i => (i.kind === 'picture' ? [i.picture] : i.kind === 'mosaic' ? i.pictures ?? [] : [])).flatMap(p => (p?.attachmentId ? [p.attachmentId] : [])));
}
