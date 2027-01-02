/**
 * Reads, turns and shrinks pictures in the browser. A picture is drawn anew
 * before it is kept, which also leaves behind what phones write into photos:
 * where and when they were taken.
 */
import type { Page } from '../core/page/types';
import { pictureBox } from '../core/page/types';
import type { PdfPicture } from './pagePdf';

/** Enough for a whole page at 200 dots to an inch. */
export const KEEP_PIXELS = 2200;
const PRINT_DPI = 240;
export const UNREADABLE = 'This file cannot be read as a picture. Use a JPEG or PNG picture; on an iPhone, take a screenshot of it and use that.';

export interface OpenPicture { image: HTMLImageElement; w: number; h: number; src: string }

export function openPicture(src: string, crossOrigin = false): Promise<OpenPicture> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    if (crossOrigin) image.crossOrigin = 'anonymous';
    image.onload = () => (image.naturalWidth ? resolve({ image, w: image.naturalWidth, h: image.naturalHeight, src }) : reject(new Error(UNREADABLE)));
    image.onerror = () => reject(new Error(UNREADABLE));
    image.src = src;
  });
}

function draw(p: OpenPicture, w: number, h: number): { canvas: HTMLCanvasElement; clear: boolean } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const cx = canvas.getContext('2d', { willReadFrequently: true });
  if (!cx) throw new Error('This device has too little memory for the picture. Try a smaller one.');
  cx.imageSmoothingQuality = 'high';
  cx.drawImage(p.image, 0, 0, canvas.width, canvas.height);
  // Look for see-through parts on a small copy.
  const small = document.createElement('canvas');
  small.width = Math.min(120, canvas.width);
  small.height = Math.min(120, canvas.height);
  const sx = small.getContext('2d', { willReadFrequently: true })!;
  sx.drawImage(canvas, 0, 0, small.width, small.height);
  const { data } = sx.getImageData(0, 0, small.width, small.height);
  let clear = false;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) { clear = true; break; }
  return { canvas, clear };
}

export const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) => new Promise<Blob>((resolve, reject) => {
  canvas.toBlob(b => (b ? resolve(b) : reject(new Error('The picture could not be saved. Try a smaller one.'))), type, quality);
});

/** Makes a picture somebody chose ready to be kept: upright, not larger than needed, without hidden details. */
export async function preparePicture(file: Blob): Promise<{ blob: Blob; w: number; h: number }> {
  if (file.type === 'image/svg+xml') throw new Error('Drawings in the SVG format cannot be used. Save it as a PNG picture first.');
  const src = URL.createObjectURL(file);
  try {
    const p = await openPicture(src);
    const k = Math.min(1, KEEP_PIXELS / Math.max(p.w, p.h));
    const { canvas, clear } = draw(p, p.w * k, p.h * k);
    const blob = clear ? await toBlob(canvas, 'image/png') : await toBlob(canvas, 'image/jpeg', 0.88);
    return { blob, w: canvas.width, h: canvas.height };
  } finally {
    URL.revokeObjectURL(src);
  }
}

/** The pictures of some pages, as large as print needs and no larger: a catalog has to go by email. */
export async function picturesForPdf(pages: readonly Page[], open: ReadonlyMap<string, { src: string; w: number; h: number; printable: boolean }>): Promise<Map<string, PdfPicture>> {
  const wide = new Map<string, number>();
  for (const m of pages.flatMap(p => p.marks)) {
    const p = m.kind === 'picture' ? open.get(m.picture) : undefined;
    if (m.kind === 'picture' && p) wide.set(m.picture, Math.max(wide.get(m.picture) ?? 0, pictureBox(m, p).w));
  }
  const out = new Map<string, PdfPicture>();
  for (const [key, points] of wide) {
    const found = open.get(key)!;
    if (!found.printable) continue;
    const p = await openPicture(found.src);
    const k = Math.min(1, ((points / 72) * PRINT_DPI) / p.w);
    const { canvas, clear } = draw(p, p.w * k, p.h * k);
    const blob = clear ? await toBlob(canvas, 'image/png') : await toBlob(canvas, 'image/jpeg', 0.85);
    out.set(key, { bytes: new Uint8Array(await blob.arrayBuffer()), format: clear ? 'PNG' : 'JPEG', w: canvas.width, h: canvas.height });
  }
  return out;
}

/** The colors that stand out in a picture, the most frequent first. */
export async function colorsIn(src: string, most = 5): Promise<string[]> {
  const p = await openPicture(src);
  const { canvas } = draw(p, 80, Math.max(1, (80 * p.h) / p.w));
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  const bins = new Map<string, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 200) continue;
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const strong = Math.max(r, g, b) - Math.min(r, g, b);
    // Grey, white and black parts say little about a picture.
    if (strong < 28) continue;
    const key = `${r >> 5},${g >> 5},${b >> 5}`;
    const bin = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    const weight = 1 + strong / 90;
    bin.n += weight; bin.r += r * weight; bin.g += g * weight; bin.b += b * weight;
    bins.set(key, bin);
  }
  const { toHex, toRgb } = await import('../core/page/color');
  const all = [...bins.values()].sort((a, b) => b.n - a.n).map(b => toHex([b.r / b.n, b.g / b.n, b.b / b.n]));
  const out: string[] = [];
  for (const c of all) {
    const far = out.every(o => { const [x, y] = [toRgb(o), toRgb(c)]; return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) > 60; });
    if (far) out.push(c);
    if (out.length >= most) break;
  }
  return out;
}
