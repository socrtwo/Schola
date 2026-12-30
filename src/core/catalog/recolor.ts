/**
 * Last term's cover in new colors. The brightness of every color stays, and
 * with it all contrast: what could be read before can be read afterwards.
 */
import { fromHsl, isColor, light, toHsl, toRgb } from '../page/color';
import type { Palette } from './templates';
import type { CoverDesign, CoverItem, CoverPage } from './types';

/** How colorful, 0 (gray) to 1. */
const chroma = (c: string) => { const rgb = toRgb(c); return (Math.max(...rgb) - Math.min(...rgb)) / 255; };
/** Between two hues, 0–180. */
const apart = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
/** Hues this near to each other are shades of one color. */
const NEAR = 32;

/** The color with this hue that is exactly as bright. */
function asBright(hue: number, strength: number, brightness: number): string {
  let [low, high] = [0, 1];
  for (let i = 0; i < 24; i += 1) {
    const mid = (low + high) / 2;
    if (light(fromHsl(hue, strength, mid)) < brightness) low = mid; else high = mid;
  }
  return fromHsl(hue, strength, (low + high) / 2);
}

/** Every color on the page and roughly how much of it is seen. */
function used(page: CoverPage): [string, number][] {
  return [[page.background, 612 * 792], ...page.items.flatMap((i): [string | null, number][] => {
    const area = i.w * i.h;
    switch (i.kind) {
      case 'text': return [[i.color, area * 0.2]];
      case 'shape': return [[i.fill, area], [i.stroke, (i.w + i.h) * 2 * i.strokeWidth]];
      case 'words': return i.colors.map(c => [c, (area * 0.4) / i.colors.length]);
      case 'code': return [[i.color, area * 0.4]];
      default: return [];
    }
  })].filter((x): x is [string, number] => isColor(x[0]));
}

/** What each color of the cover becomes. White, black and gray stay. */
export function newColors(design: CoverDesign, to: Palette): Map<string, string> {
  const seen = new Map<string, number>();
  for (const p of [design.front, design.back]) for (const [c, area] of p ? used(p) : []) seen.set(c.toLowerCase(), (seen.get(c.toLowerCase()) ?? 0) + area);
  const strong = [...seen].filter(([c]) => chroma(c) >= 0.12).sort((a, b) => b[1] - a[1]);
  const families: { hue: number; area: number }[] = [];
  for (const [c, area] of strong) {
    const hue = toHsl(c)[0];
    const mine = families.find(f => apart(f.hue, hue) <= NEAR);
    if (mine) mine.area += area; else families.push({ hue, area });
  }
  families.sort((a, b) => b.area - a.area);
  const [main, accent, pale] = [to.main, to.accent, to.light].map(toHsl);
  const out = new Map<string, string>();
  for (const [c] of seen) {
    const [hue, strength] = toHsl(c);
    if (chroma(c) < 0.12) {
      // Paper with a touch of color, but not white, black or gray.
      if (chroma(c) >= 0.015 && light(c) > 0.6) out.set(c, asBright(pale[0], pale[1], light(c)));
      continue;
    }
    const n = families.findIndex(f => apart(f.hue, hue) <= NEAR);
    // Pale shades of a strong color stay soft.
    const soft = (goal: number) => (light(c) > 0.6 ? Math.min(goal, Math.max(0.35, strength)) : goal);
    if (n === 0) out.set(c, asBright(main[0], soft(main[1]), light(c)));
    else if (n === 1) out.set(c, asBright(accent[0], soft(accent[1]), light(c)));
    else out.set(c, asBright((hue - families[0].hue + main[0] + 360) % 360, strength, light(c)));
  }
  return out;
}

/** The whole cover, front and back. Pictures keep their own colors. */
export function recolored(design: CoverDesign, to: Palette): CoverDesign {
  const map = newColors(design, to);
  const next = <T extends string | null>(c: T): T => (c === null ? c : (map.get(c.toLowerCase()) ?? c) as T);
  const item = (i: CoverItem): CoverItem => {
    switch (i.kind) {
      case 'text': case 'code': return { ...i, color: next(i.color) };
      case 'shape': return { ...i, fill: next(i.fill), stroke: next(i.stroke) };
      case 'words': return { ...i, colors: i.colors.map(next) };
      default: return i;
    }
  };
  const side = (p: CoverPage): CoverPage => ({ background: next(p.background), items: p.items.map(item) });
  return { front: side(design.front), back: design.back && side(design.back) };
}
