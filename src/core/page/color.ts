/** Colors as #rrggbb: contrast, lighter and darker ones. */
export type Rgb = [number, number, number];

export const isColor = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
export const toRgb = (hex: string): Rgb => (isColor(hex) ? [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as Rgb : [0, 0, 0]);
export const toHex = (rgb: readonly number[]): string => `#${rgb.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

/** Brightness as the eye sees it, 0–1. */
export function light(hex: string): number {
  const [r, g, b] = toRgb(hex).map(v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** From 1 (the same) to 21 (black on white). Text needs 4.5, large text 3. */
export function contrast(a: string, b: string): number {
  const [x, y] = [light(a), light(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** Part of the way from one color to another. */
export const mix = (a: string, b: string, part: number): string => { const [x, y] = [toRgb(a), toRgb(b)]; return toHex(x.map((v, i) => v + (y[i] - v) * part)); };
/** White or nearly black, whichever is easier to read on this color. */
export const inkOn = (background: string): string => (contrast('#ffffff', background) >= contrast('#16202c', background) ? '#ffffff' : '#16202c');
/** The color itself, made darker or lighter until it can be read on the background. */
export function readable(color: string, background: string, least = 4.5): string {
  const goal = inkOn(background);
  for (let i = 0; i <= 10; i += 1) { const c = mix(color, goal, i / 10); if (contrast(c, background) >= least) return c; }
  return goal;
}
/** 0–360, 0–1, 0–1 */
export function toHsl(hex: string): [number, number, number] {
  const [r, g, b] = toRgb(hex).map(v => v / 255);
  const [hi, lo] = [Math.max(r, g, b), Math.min(r, g, b)];
  const l = (hi + lo) / 2;
  if (hi === lo) return [0, 0, l];
  const d = hi - lo;
  const s = l > 0.5 ? d / (2 - hi - lo) : d / (hi + lo);
  const h = hi === r ? (g - b) / d + (g < b ? 6 : 0) : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
export function fromHsl(h: number, s: number, l: number): string {
  const f = (n: number) => { const k = (n + h / 30) % 12; return (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255; };
  return toHex([f(0), f(8), f(4)]);
}
