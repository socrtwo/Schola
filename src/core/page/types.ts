/**
 * A page as data: text, pictures and shapes with their places, in points
 * (1/72 inch) from the top left corner. The catalog, its cover and the posters
 * are made of these. src/ui/PageView.tsx shows a page on the screen and
 * src/files/pagePdf.ts writes it into a PDF, so both are the same drawing.
 */
import type { ID } from '../model';

export const LETTER = { w: 612, h: 792 } as const;

/** The typefaces that come with Schola (src/files/typefaces.ts). */
export const TYPEFACES = ['serif', 'sans', 'elegant', 'narrow', 'handwriting'] as const;
export type Typeface = typeof TYPEFACES[number];

export interface TextStyle {
  face: Typeface;
  size: number;
  bold?: boolean;
  italic?: boolean;
  color?: string;
}

/** Where a picture is kept: a stored file, or else a web address. */
export interface PictureRef {
  attachmentId?: ID | null;
  url?: string;
}

export interface TextMark extends TextStyle {
  kind: 'text';
  x: number;
  /** The line the letters stand on. */
  y: number;
  text: string;
  /** Turned this many degrees, counter-clockwise, around x and y. */
  angle?: number;
  opacity?: number;
  /** A web or email address to open. */
  link?: string;
}

export interface BoxMark {
  kind: 'box';
  x: number; y: number; w: number; h: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  /** Rounded corners. */
  radius?: number;
  opacity?: number;
}

export interface EllipseMark extends Omit<BoxMark, 'kind' | 'radius'> { kind: 'ellipse' }

export interface LineMark {
  kind: 'line';
  x1: number; y1: number; x2: number; y2: number;
  stroke: string;
  strokeWidth: number;
  opacity?: number;
}

export interface PictureMark {
  kind: 'picture';
  x: number; y: number; w: number; h: number;
  /** pictureKey() of where it is kept. */
  picture: string;
  /** 'cover' fills the box and cuts off what sticks out; 'contain' shows all of it. */
  fit: 'cover' | 'contain';
  /** Which part stays in sight with 'cover': 0 = left or top, 1 = right or bottom. */
  focusX?: number;
  focusY?: number;
  radius?: number;
  opacity?: number;
  /** What it shows, for people who cannot see it. */
  alt?: string;
}

/** Many small squares of one color: a QR code. */
export interface SquaresMark {
  kind: 'squares';
  x: number; y: number;
  /** Width of one square. */
  size: number;
  /** One string per row, '1' = filled. */
  rows: string[];
  fill: string;
  alt?: string;
}

export type Mark = TextMark | BoxMark | EllipseMark | LineMark | PictureMark | SquaresMark;

export interface Page {
  w: number;
  h: number;
  background?: string;
  marks: Mark[];
}

export const pictureKey = (p: PictureRef | null | undefined): string | null =>
  (p?.attachmentId ? `file:${p.attachmentId}` : p?.url?.trim() ? `web:${p.url.trim()}` : null);

/** Width and height of the pictures, by pictureKey(). A picture that is missing here is left out of the page. */
export type PictureSizes = ReadonlyMap<string, { w: number; h: number }>;

/** The width of a text in points. */
export type Measure = (text: string, style: TextStyle) => number;

/** The same marks, moved and made smaller or larger. */
export function placeMarks(marks: readonly Mark[], dx: number, dy: number, scale = 1): Mark[] {
  const s = (n: number) => n * scale;
  return marks.map((m): Mark => {
    if (m.kind === 'line') return { ...m, x1: dx + s(m.x1), x2: dx + s(m.x2), y1: dy + s(m.y1), y2: dy + s(m.y2), strokeWidth: s(m.strokeWidth) };
    const at = { x: dx + s(m.x), y: dy + s(m.y) };
    if (m.kind === 'text') return { ...m, ...at, size: s(m.size) };
    if (m.kind === 'squares') return { ...m, ...at, size: s(m.size) };
    const box = { ...at, w: s(m.w), h: s(m.h) };
    if (m.kind === 'picture') return { ...m, ...box, ...(m.radius ? { radius: s(m.radius) } : {}) };
    if (m.kind === 'ellipse') return { ...m, ...box, ...(m.strokeWidth ? { strokeWidth: s(m.strokeWidth) } : {}) };
    return { ...m, ...box, ...(m.strokeWidth ? { strokeWidth: s(m.strokeWidth) } : {}), ...(m.radius ? { radius: s(m.radius) } : {}) };
  });
}

/** Where a picture goes inside its box, and what is cut off. */
export function pictureBox(m: Pick<PictureMark, 'x' | 'y' | 'w' | 'h' | 'fit' | 'focusX' | 'focusY'>, size: { w: number; h: number }) {
  const k = m.fit === 'cover' ? Math.max(m.w / size.w, m.h / size.h) : Math.min(m.w / size.w, m.h / size.h);
  const w = size.w * k;
  const h = size.h * k;
  const fx = m.fit === 'cover' ? m.focusX ?? 0.5 : 0.5;
  const fy = m.fit === 'cover' ? m.focusY ?? 0.5 : 0.5;
  return { x: m.x + (m.w - w) * fx, y: m.y + (m.h - h) * fy, w, h, cut: w > m.w + 0.01 || h > m.h + 0.01 };
}

/** Points per inch on paper: under about 150 pixels to an inch, a picture looks rough. */
export function printSharpness(m: Pick<PictureMark, 'x' | 'y' | 'w' | 'h' | 'fit' | 'focusX' | 'focusY'>, size: { w: number; h: number }): number {
  return size.w / (pictureBox(m, size).w / 72);
}
