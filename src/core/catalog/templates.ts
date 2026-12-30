/** Finished arrangements for a cover. Every part of them can be changed afterwards. */
import { newId } from '../ids';
import { contrast, fromHsl, inkOn, mix, readable, toHsl } from '../page/color';
import type { PictureRef, Typeface } from '../page/types';
import type { CoverCode, CoverDesign, CoverItem, CoverMosaic, CoverPage, CoverPicture, CoverShape, CoverText, CoverWords } from './types';

export interface Palette { name: string; dark: string; main: string; light: string; accent: string }

export const PALETTES: readonly Palette[] = [
  { name: 'Navy and gold', dark: '#14284a', main: '#1e3a5f', light: '#f3efe4', accent: '#c8952c' },
  { name: 'Forest', dark: '#183a2c', main: '#2f6b4f', light: '#eef4ec', accent: '#d08a2e' },
  { name: 'Burgundy', dark: '#4a1524', main: '#7a2238', light: '#f8efea', accent: '#c79a4b' },
  { name: 'Teal', dark: '#0f3b45', main: '#1a6673', light: '#e9f4f4', accent: '#d9683c' },
  { name: 'Plum', dark: '#33204d', main: '#5b3a82', light: '#f3eff8', accent: '#d8963a' },
  { name: 'Brick', dark: '#4b2314', main: '#a4472a', light: '#fbf1ea', accent: '#2f6f7a' },
  { name: 'Slate', dark: '#1f2a36', main: '#46586b', light: '#eef1f4', accent: '#bf4b32' },
  { name: 'Spring', dark: '#1f4a3a', main: '#3f8f5f', light: '#f1f8ec', accent: '#c94f7c' },
];

/** Four colors that go with one: from a picture, or the school's own color. */
export function paletteFrom(color: string, name = 'From the picture'): Palette {
  const [h, s] = toHsl(color);
  const strong = Math.max(0.25, Math.min(0.75, s));
  const main = readable(fromHsl(h, strong, 0.32), '#ffffff', 5.5);
  return { name, main, dark: fromHsl(h, strong, 0.18), light: fromHsl(h, Math.min(0.45, strong), 0.95), accent: readable(fromHsl((h + 150) % 360, 0.6, 0.45), '#ffffff', 3) };
}

export interface Lettering { title: Typeface; text: Typeface }
export const LETTERINGS: readonly (Lettering & { name: string })[] = [
  { name: 'Elegant', title: 'elegant', text: 'sans' },
  { name: 'Classic', title: 'serif', text: 'serif' },
  { name: 'Plain', title: 'sans', text: 'sans' },
  { name: 'Tall', title: 'narrow', text: 'sans' },
  { name: 'Friendly', title: 'handwriting', text: 'sans' },
];

/** What a cover is mainly made of. */
export type Motif = 'words' | 'picture' | 'mosaic' | 'plain';

export interface CoverPlan {
  motif: Motif;
  palette: Palette;
  letters: Lettering;
  /** For 'picture'. */
  picture: PictureRef | null;
  hasLogo: boolean;
  /** Lines under the title, as the person wrote them; may hold tokens. */
  title: string;
  extra: string;
  cloud: CoverWords['shape'];
  seed: number;
}

const W = 612;
const H = 792;
type At = [x: number, y: number, w: number, h: number];
const at = ([x, y, w, h]: At) => ({ id: newId(), x, y, w, h });

export const textItem = (where: At, text: string, look: Partial<CoverText> = {}): CoverText => ({
  ...at(where), kind: 'text', text, face: 'sans', size: 24, bold: false, italic: false, color: '#16202c', align: 'center', shrink: true, ...look,
});
export const shapeItem = (where: At, look: Partial<CoverShape> = {}): CoverShape => ({ ...at(where), kind: 'shape', shape: 'box', fill: '#1e3a5f', stroke: null, strokeWidth: 0, radius: 0, ...look });
export const pictureItem = (where: At, picture: PictureRef | null, look: Partial<CoverPicture> = {}): CoverPicture => ({ ...at(where), kind: 'picture', picture, fit: picture ? 'cover' : 'contain', focusX: 0.5, focusY: 0.5, radius: 0, alt: '', ...look });
export const wordsItem = (where: At, look: Partial<CoverWords> = {}): CoverWords => ({ ...at(where), kind: 'words', words: '', shape: 'apple', colors: ['#1e3a5f'], face: 'narrow', seed: 1, ...look });
export const mosaicItem = (where: At, look: Partial<CoverMosaic> = {}): CoverMosaic => ({ ...at(where), kind: 'mosaic', pictures: null, gap: 6, ...look });
export const codeItem = (where: At, look: Partial<CoverCode> = {}): CoverCode => ({ ...at(where), kind: 'code', url: '', color: '#16202c', ...look });

interface Maker { key: string; name: string; motifs: Motif[]; make: (p: CoverPlan) => CoverPage }

/** The main thing of the cover in a box: words, a picture, or many. */
function motif(p: CoverPlan, where: At, background: string, look: { radius?: number } = {}): CoverItem[] {
  switch (p.motif) {
    case 'words': return [wordsItem(where, { shape: p.cloud, seed: p.seed, colors: cloudColors(p.palette, background), face: p.letters.title === 'handwriting' ? 'sans' : p.letters.title })];
    case 'picture': return p.picture ? [pictureItem(where, p.picture, look)] : [];
    case 'mosaic': return [mosaicItem(where)];
    case 'plain': return [];
  }
}
const cloudColors = (p: Palette, background: string) => (inkOn(background) === '#ffffff'
  ? ['#ffffff', mix(p.accent, '#ffffff', 0.45), p.light, mix(p.main, '#ffffff', 0.65)]
  : [p.main, p.dark, readable(p.accent, background, 3), mix(p.main, p.accent, 0.4)].map(c => readable(c, background, 3)));

export const COVERS: readonly Maker[] = [
  {
    key: 'band', name: 'Colored band at the foot', motifs: ['words', 'picture', 'mosaic'],
    make: p => ({
      background: '#ffffff',
      items: [
        ...motif(p, p.motif === 'words' ? [96, 188, 420, 440] : [54, 196, 504, 408], '#ffffff'),
        shapeItem([0, 648, W, 144], { fill: p.palette.main }),
        textItem([48, 40, 516, 84], p.title, { face: p.letters.title, size: 40, bold: true, color: p.palette.main }),
        textItem([96, 130, 420, 40], '{term}', { face: p.letters.text, size: 25, bold: true, color: readable(p.palette.accent, '#ffffff') }),
        textItem([48, 676, 516, 88], p.extra, { face: p.letters.text, size: 19, color: inkOn(p.palette.main) }),
      ],
    }),
  },
  {
    key: 'full', name: 'Picture over the whole page', motifs: ['picture', 'mosaic'],
    make: p => ({
      background: p.palette.dark,
      items: [
        ...motif(p, [0, 0, W, H], p.palette.dark),
        shapeItem([0, 500, W, 292], { fill: p.palette.dark, opacity: 0.86 }),
        textItem([48, 528, 516, 110], p.title, { face: p.letters.title, size: 44, bold: true, color: '#ffffff', align: 'left' }),
        shapeItem([48, 648, 90, 4], { fill: mix(p.palette.accent, '#ffffff', 0.2) }),
        textItem([48, 664, 516, 40], '{term}', { face: p.letters.text, size: 27, bold: true, color: '#ffffff', align: 'left' }),
        textItem([48, 710, 516, 56], p.extra, { face: p.letters.text, size: 15, color: '#ffffff', align: 'left' }),
      ],
    }),
  },
  {
    key: 'frame', name: 'In a frame', motifs: ['words', 'picture', 'mosaic', 'plain'],
    make: p => ({
      background: p.palette.light,
      items: [
        shapeItem([26, 26, 560, 740], { fill: null, stroke: p.palette.main, strokeWidth: 3 }),
        shapeItem([34, 34, 544, 724], { fill: null, stroke: p.palette.accent, strokeWidth: 1 }),
        textItem([66, 66, 480, p.motif === 'plain' ? 170 : 96], p.title, { face: p.letters.title, size: p.motif === 'plain' ? 54 : 38, bold: true, color: readable(p.palette.dark, p.palette.light) }),
        ...(p.motif === 'plain' ? [
          ...(p.hasLogo ? [pictureItem([231, 300, 150, 150], null)] : []),
          shapeItem([256, 262, 100, 3], { fill: p.palette.accent }),
          textItem([66, 480, 480, 70], '{term}', { face: p.letters.title, size: 44, color: readable(p.palette.main, p.palette.light) }),
        ] : [
          ...motif(p, [76, 218, 460, 392], p.palette.light),
          textItem([66, 168, 480, 38], '{term}', { face: p.letters.text, size: 25, color: readable(p.palette.main, p.palette.light) }),
        ]),
        textItem([76, 640, 460, 96], p.extra, { face: p.letters.text, size: 17, color: readable(p.palette.dark, p.palette.light) }),
      ],
    }),
  },
  {
    key: 'column', name: 'Colored column at the side', motifs: ['words', 'picture', 'mosaic', 'plain'],
    make: p => ({
      background: '#ffffff',
      items: [
        shapeItem([0, 0, 176, H], { fill: p.palette.main }),
        ...(p.hasLogo ? [shapeItem([24, 36, 128, 128], { fill: '#ffffff', radius: 8 }), pictureItem([32, 44, 112, 112], null)] : []),
        textItem([20, 300, 136, 60], '{season}', { face: p.letters.title, size: 40, bold: true, color: inkOn(p.palette.main) }),
        textItem([20, 356, 136, 60], '{year}', { face: p.letters.title, size: 48, bold: true, color: inkOn(p.palette.main) }),
        textItem([20, 650, 136, 116], p.extra, { face: p.letters.text, size: 13, color: inkOn(p.palette.main) }),
        textItem([204, 48, 376, p.motif === 'plain' ? 300 : 130], p.title, { face: p.letters.title, size: p.motif === 'plain' ? 60 : 42, bold: true, color: p.palette.dark, align: 'left' }),
        shapeItem([204, p.motif === 'plain' ? 370 : 194, 90, 5], { fill: p.palette.accent }),
        ...motif(p, [204, 226, 376, 520], '#ffffff', { radius: 6 }),
      ],
    }),
  },
  {
    key: 'night', name: 'Light letters on a dark page', motifs: ['words', 'picture', 'mosaic', 'plain'],
    make: p => ({
      background: p.palette.dark,
      items: [
        textItem([48, 54, 516, 48], '{term}', { face: p.letters.text, size: 27, color: mix(p.palette.accent, '#ffffff', 0.35) }),
        textItem([48, 104, 516, p.motif === 'plain' ? 260 : 104], p.title, { face: p.letters.title, size: p.motif === 'plain' ? 66 : 46, bold: true, color: '#ffffff' }),
        ...(p.motif === 'plain' ? [shapeItem([231, 400, 150, 4], { fill: p.palette.accent }), ...(p.hasLogo ? [shapeItem([226, 440, 160, 160], { fill: '#ffffff', radius: 80 }), pictureItem([252, 466, 108, 108], null)] : [])]
          : motif(p, p.motif === 'words' ? [90, 232, 432, 432] : [60, 236, 492, 420], p.palette.dark, { radius: 8 })),
        textItem([60, 690, 492, 72], p.extra, { face: p.letters.text, size: 17, color: '#ffffff' }),
      ],
    }),
  },
  {
    key: 'top', name: 'Picture above, words below', motifs: ['picture', 'mosaic', 'words'],
    make: p => ({
      background: '#ffffff',
      items: [
        ...(p.motif === 'words' ? [shapeItem([0, 0, W, 430], { fill: p.palette.main }), ...motif(p, [76, 24, 460, 382], p.palette.main)] : motif(p, [0, 0, W, 430], '#ffffff')),
        shapeItem([0, 430, W, 10], { fill: p.palette.accent }),
        textItem([48, 474, 516, 116], p.title, { face: p.letters.title, size: 46, bold: true, color: p.palette.dark }),
        textItem([48, 598, 516, 44], '{term}', { face: p.letters.text, size: 29, bold: true, color: p.palette.main }),
        textItem([72, 662, 468, 92], p.extra, { face: p.letters.text, size: 17, color: '#374151' }),
      ],
    }),
  },
];

export type BackKind = 'address' | 'pictures' | 'none';

export function backCover(kind: BackKind, p: Pick<CoverPlan, 'palette' | 'letters' | 'hasLogo'>): CoverPage | null {
  if (kind === 'none') return null;
  const ink = inkOn(p.palette.main);
  const foot = [
    shapeItem([0, 612, W, 180], { fill: p.palette.main }),
    textItem([48, 634, 370, 40], '{school}', { face: p.letters.title, size: 24, bold: true, color: ink, align: 'left' }),
    textItem([48, 678, 370, 90], '{address}\n{phone} · {email}\n{website}', { face: p.letters.text, size: 13.5, color: ink, align: 'left' }),
    codeItem([456, 630, 108, 108]),
    textItem([436, 744, 148, 34], 'Register here', { face: p.letters.text, size: 12, color: ink }),
  ];
  if (kind === 'pictures') return { background: '#ffffff', items: [mosaicItem([48, 48, 516, 530]), ...foot] };
  return {
    background: '#ffffff',
    items: [...(p.hasLogo ? [pictureItem([216, 190, 180, 180], null)] : []), textItem([72, p.hasLogo ? 390 : 270, 468, 70], '{tagline}', { face: p.letters.title, size: 24, italic: true, color: p.palette.dark }), ...foot],
  };
}

export const DEFAULT_TITLE = '{school}';
export const DEFAULT_EXTRA = '{tagline}\n{website}';

/** Covers that suit the plan, each a little different: "Show others" asks for the next ones. */
export function proposals(p: CoverPlan, back: BackKind, round: number, count = 6): { name: string; design: CoverDesign }[] {
  const makers = COVERS.filter(c => c.motifs.includes(p.motif));
  return Array.from({ length: count }, (_, i) => {
    const n = round * count + i;
    const maker = makers[n % makers.length];
    const turn = Math.floor(n / makers.length);
    // The first ones keep the chosen colors and letters; later ones try their neighbours.
    const plan: CoverPlan = {
      ...p, seed: p.seed + n,
      ...(turn > 0 ? { letters: LETTERINGS[(LETTERINGS.findIndex(l => l.title === p.letters.title && l.text === p.letters.text) + turn + LETTERINGS.length) % LETTERINGS.length] } : {}),
      ...(turn > 1 ? { palette: PALETTES[(Math.max(0, PALETTES.findIndex(q => q.name === p.palette.name)) + turn - 1) % PALETTES.length] } : {}),
      ...(p.motif === 'words' && turn > 0 ? { cloud: (['apple', 'circle', 'box'] as const)[((['apple', 'circle', 'box'] as const).indexOf(p.cloud) + turn) % 3] } : {}),
    };
    return { name: maker.name, design: { front: maker.make(plan), back: backCover(back, plan) } };
  });
}

/** Text that is hard to read on what lies behind it, going by the shapes and the background. */
export function hardToRead(page: CoverPage): CoverText[] {
  return page.items.filter((t, i): t is CoverText => {
    if (t.kind !== 'text' || !t.text.trim()) return false;
    const behind = [...page.items.slice(0, i)].reverse().find(b => b.x <= t.x + t.w / 2 && b.x + b.w >= t.x + t.w / 2 && b.y <= t.y + t.h / 2 && b.y + b.h >= t.y + t.h / 2 && (b.kind !== 'shape' || !!b.fill) && b.kind !== 'text');
    if (behind && behind.kind !== 'shape') return false; // On a picture nobody can tell without looking.
    const color = behind ? mix(page.background, behind.fill!, behind.opacity ?? 1) : page.background;
    return contrast(t.color, color) < (t.size >= 18 ? 3 : 4.5);
  });
}
