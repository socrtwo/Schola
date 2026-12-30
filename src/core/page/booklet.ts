/**
 * Puts the pages of a booklet two to a side, in the order in which they lie on
 * folded sheets: print on both sides, flip on the short edge, fold and staple.
 */
import { placeMarks, type Page } from './types';

const EMPTY = (w: number, h: number): Page => ({ w, h, marks: [] });

/** Pages needed so that the number can be divided by four. */
export const pagesMissing = (count: number): number => (4 - (count % 4)) % 4;

/** The page numbers (from 0) of each side, left and right; null = left empty. */
export function bookletOrder(count: number): [number | null, number | null][] {
  const total = count + pagesMissing(count);
  const real = (n: number) => (n < count ? n : null);
  const sides: [number | null, number | null][] = [];
  for (let i = 0; i < total / 2; i += 1) {
    const [low, high] = [i, total - 1 - i];
    sides.push(i % 2 === 0 ? [real(high), real(low)] : [real(low), real(high)]);
  }
  return sides;
}

/** `lastStays`: empty pages go before the last page, so that a back cover stays at the back. */
export function booklet(pages: readonly Page[], lastStays: boolean): Page[] {
  if (!pages.length) return [];
  const { w, h } = pages[0];
  const missing = pagesMissing(pages.length);
  const all = lastStays && pages.length > 1 ? [...pages.slice(0, -1), ...Array.from({ length: missing }, () => EMPTY(w, h)), pages[pages.length - 1]] : [...pages];
  // Two letter pages side by side on a letter sheet turned on its side.
  const sheet = { w: h, h: w };
  const scale = Math.min(sheet.w / 2 / w, sheet.h / h);
  const dy = (sheet.h - h * scale) / 2;
  const slot = (n: number | null, left: number) => {
    const page = n === null ? undefined : all[n];
    if (!page) return [];
    const x = left + (sheet.w / 2 - w * scale) / 2;
    return [
      ...(page.background && page.background.toLowerCase() !== '#ffffff' ? [{ kind: 'box' as const, x, y: dy, w: w * scale, h: h * scale, fill: page.background }] : []),
      ...placeMarks(page.marks, x, dy, scale),
    ];
  };
  return bookletOrder(all.length).map(([a, b]) => ({ ...sheet, marks: [...slot(a, 0), ...slot(b, sheet.w / 2)] }));
}
