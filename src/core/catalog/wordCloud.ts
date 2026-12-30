/** Words in many sizes, packed into a box, a circle or an apple. The same input always gives the same picture. */
import type { Offering } from '../model';
import { contrast, inkOn } from '../page/color';
import type { Mark, Measure, Typeface } from '../page/types';
import { withoutMarks } from '../page/text';

const DULL = new Set(('a an and are as at be been but by can could did do does for from had has have he her his how i if in into is it its just may me more most my no not of off on one or our out over own part she should so some such than that the their them then there these they this those through to too under up us very was we were what when where which who whom whose why will with within without would you your '
  + 'about after again all also any because before being between both course class classes lecture introduction beyond during each ever every new now only other same still two three four').split(' '));

/** The words of the term, the most telling first: its subjects, then words from the titles. */
export function termWords(offerings: readonly Pick<Offering, 'title' | 'category'>[], most = 60): string[] {
  const count = new Map<string, { word: string; n: number }>();
  const see = (raw: string, weight: number) => {
    const word = raw.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '').replace(/[’']s$/, '');
    if (word.length < 4 || DULL.has(word.toLowerCase())) return;
    const key = word.toLowerCase();
    const had = count.get(key);
    if (had) had.n += weight; else count.set(key, { word: word.charAt(0).toUpperCase() + word.slice(1), n: weight });
  };
  for (const o of offerings) {
    if (o.category.trim()) see(o.category.trim(), 1.5);
    withoutMarks(o.title).split(/[\s/—–:;,()“”"]+/).forEach(w => see(w, 1));
  }
  return [...count.values()].sort((a, b) => b.n - a.n || b.word.length - a.word.length || a.word.localeCompare(b.word)).slice(0, most).map(w => w.word);
}

function random(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export type CloudShape = 'box' | 'circle' | 'apple';
type Part = 'body' | 'leaf' | null;

/** u and v from -1 to 1. */
function partOf(shape: CloudShape, u: number, v: number): Part {
  if (shape === 'box') return 'body';
  if (shape === 'circle') return u * u + v * v <= 1 ? 'body' : null;
  const lobe = ((Math.abs(u) - 0.4) / 0.6) ** 2 + ((v + 0.02) / 0.62) ** 2 <= 1;
  const base = (u / 0.86) ** 2 + ((v - 0.24) / 0.74) ** 2 <= 1;
  const dent = (u / 0.14) ** 2 + ((v - 0.99) / 0.09) ** 2 <= 1;
  if ((lobe || base) && !dent) return 'body';
  // The leaf leans to the right of the stem.
  const [x, y] = [u - 0.36, v + 0.82];
  const [a, b] = [x * 0.9 - y * 0.44, x * 0.44 + y * 0.9];
  return (a / 0.34) ** 2 + (b / 0.14) ** 2 <= 1 ? 'leaf' : null;
}

export interface CloudInput {
  words: readonly string[];
  shape: CloudShape;
  w: number;
  h: number;
  colors: readonly string[];
  face: Typeface;
  seed: number;
}

const CELL = 3;
const TAIL = /[gjpqyQ,;()]/;

export function wordCloud(input: CloudInput, measure: Measure): Mark[] {
  const { shape, w, h, face } = input;
  const words = input.words.map(x => x.trim()).filter(Boolean).slice(0, 120);
  const cols = Math.floor(w / CELL);
  const rows = Math.floor(h / CELL);
  if (!words.length || cols < 8 || rows < 8) return [];
  const rnd = random(input.seed || 1);
  const colors = input.colors.length ? input.colors : ['#1e3a5f'];
  const area: Part[] = Array.from({ length: cols * rows }, (_, i) => partOf(shape, (((i % cols) + 0.5) / cols) * 2 - 1, ((Math.floor(i / cols) + 0.5) / rows) * 2 - 1));
  const taken = new Uint8Array(cols * rows);
  // Sums over rectangles, so that any place can be tested in four steps.
  const sum = new Int32Array((cols + 1) * (rows + 1));
  const recount = (part: Exclude<Part, null>) => {
    for (let r = 0; r < rows; r += 1) for (let c = 0, line = 0; c < cols; c += 1) {
      const i = r * cols + c;
      if (area[i] === part && !taken[i]) line += 1;
      sum[(r + 1) * (cols + 1) + c + 1] = sum[r * (cols + 1) + c + 1] + line;
    }
  };
  const free = (c: number, r: number, cw: number, ch: number) => {
    const n = cols + 1;
    return sum[(r + ch) * n + c + cw] - sum[r * n + c + cw] - sum[(r + ch) * n + c] + sum[r * n + c] === cw * ch;
  };
  const marks: Mark[] = [];
  const middle: Record<Exclude<Part, null>, [number, number]> = { body: [cols / 2, rows * (shape === 'apple' ? 0.6 : 0.5)], leaf: [cols * 0.68, rows * 0.09] };

  const place = (word: string, size: number, part: Exclude<Part, null>, color: string): boolean => {
    const style = { face, size, bold: true, color };
    const wide = measure(word, style) + size * 0.14;
    const up = size * 0.76;
    const down = TAIL.test(word) ? size * 0.22 : size * 0.05;
    const tall = up + down + size * 0.04;
    const turned = part === 'body' && rnd() < 0.28;
    const [cw, ch] = (turned ? [tall, wide] : [wide, tall]).map(v => Math.ceil(v / CELL));
    if (cw > cols || ch > rows) return false;
    recount(part);
    const [mx, my] = middle[part];
    let best = Infinity;
    let at: [number, number] | null = null;
    const lean = rnd() * 0.8 + 0.6;
    for (let r = 0; r + ch <= rows; r += 1) for (let c = 0; c + cw <= cols; c += 1) {
      const far = ((c + cw / 2 - mx) ** 2) * lean + (r + ch / 2 - my) ** 2;
      if (far < best && free(c, r, cw, ch)) { best = far; at = [c, r]; }
    }
    if (!at) return false;
    const [c, r] = at;
    for (let y = r; y < r + ch; y += 1) taken.fill(1, y * cols + c, y * cols + c + cw);
    const [x, y] = [c * CELL + size * 0.07, r * CELL + size * 0.02];
    marks.push(turned
      ? { kind: 'text', text: word, ...style, x: x - size * 0.07 + up + size * 0.02, y: r * CELL + size * 0.07 + measure(word, style), angle: 90 }
      : { kind: 'text', text: word, ...style, x, y: y + up });
    return true;
  };

  // The biggest word fills about two thirds of the width.
  const first = Math.min(h * 0.2, (w * (shape === 'box' ? 0.72 : 0.6)) / Math.max(0.5, measure(words[0], { face, size: 1, bold: true })));
  const smallest = Math.max(5.5, Math.min(w, h) * 0.018);
  words.forEach((word, i) => {
    let size = Math.max(smallest, first * (1 - i / (words.length + 2)) ** 1.7 * (0.85 + rnd() * 0.3));
    const color = colors[Math.floor(rnd() * colors.length)];
    while (!place(word, size, 'body', color) && size > smallest) size = Math.max(smallest, size * 0.82);
  });
  // The gaps are filled with the same words again, smaller.
  for (let size = first * 0.3, miss = 0, n = 0; size >= smallest && n < 160; n += 1) {
    if (place(words[Math.floor(rnd() * words.length)], size, 'body', colors[Math.floor(rnd() * colors.length)])) miss = 0; else miss += 1;
    if (miss > 2) { size *= 0.85; miss = 0; }
  }
  if (shape === 'apple') {
    // Light words stand on a dark cover: leaf and stem have to be light as well.
    const dark = contrast(colors[0], '#ffffff') < 3;
    for (let size = h * 0.045, miss = 0, n = 0; size >= smallest * 0.8 && n < 24; n += 1) {
      if (!place(words[(n * 7) % words.length], size, 'leaf', dark ? '#a5d68b' : '#3f7d3a')) miss += 1;
      if (miss > 2) { size *= 0.8; miss = 0; }
    }
    const at = (u: number, v: number) => [((u + 1) / 2) * w, ((v + 1) / 2) * h];
    const [[x1, y1], [x2, y2], [x3, y3]] = [at(0, -0.46), at(0.015, -0.74), at(0.08, -0.97)];
    const stem = { kind: 'line' as const, stroke: dark ? '#c9a27a' : '#6b4423', strokeWidth: Math.max(3, w * 0.018) };
    marks.push({ ...stem, x1, y1, x2, y2 }, { ...stem, x1: x2, y1: y2, x2: x3, y2: y3 });
  }
  return marks;
}

/** Colors of a cloud that can be seen on the background. */
export const cloudInk = (background: string): string[] => (inkOn(background) === '#ffffff' ? ['#ffffff', '#ffe08a', '#bfe3ff', '#ffd0c2'] : ['#1e3a5f', '#b3261e', '#3f7d3a', '#7a4f9a', '#b5651d']);
