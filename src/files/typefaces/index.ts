/**
 * The typefaces of catalogs, covers and posters. They come with Schola and are
 * loaded when a page needs them. The screen and the PDF use the same files
 * and the same widths, so that lines end at the same word in both.
 */
import { readLetterWidths, type LetterWidths } from '../../core/page/ttf';
import { TYPEFACES, type Measure, type Page, type TextStyle, type Typeface } from '../../core/page/types';

type Variant = 'regular' | 'bold' | 'italic' | 'boldItalic';
type Family = { regular: string } & Partial<Record<Variant, string>>;

const FAMILIES: Record<Typeface, () => Promise<{ default: Family }>> = {
  serif: () => import('./serif'),
  sans: () => import('./sans'),
  elegant: () => import('./elegant'),
  narrow: () => import('./narrow'),
  handwriting: () => import('./handwriting'),
};
export const TYPEFACE_NAMES: Record<Typeface, string> = {
  serif: 'Classic (like Times)', sans: 'Plain (like Arial)', elegant: 'Elegant', narrow: 'Tall and narrow', handwriting: 'Handwriting',
};

export interface Letters {
  /** Name of this typeface in the page and in the PDF. */
  name: string;
  base64: string;
  widths: LetterWidths;
}

const loaded = new Map<string, Letters>();
const families = new Map<Typeface, Promise<void>>();

function bytesOf(base64: string): Uint8Array {
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i);
  return bytes;
}

async function load(face: Typeface): Promise<void> {
  const family = (await FAMILIES[face]()).default;
  for (const [variant, address] of Object.entries(family) as [Variant, string][]) {
    const base64 = address.slice(address.indexOf(',') + 1);
    const bytes = bytesOf(base64);
    const letters: Letters = { name: `schola-${face}-${variant}`, base64, widths: readLetterWidths(bytes) };
    if (typeof FontFace !== 'undefined' && document.fonts) {
      const font = new FontFace(letters.name, bytes.buffer as ArrayBuffer);
      await font.load();
      document.fonts.add(font);
    }
    loaded.set(`${face}-${variant}`, letters);
  }
}

/** Resolves when these typefaces can be used. A failed download is tried again the next time. */
export async function loadTypefaces(faces: Iterable<Typeface> = TYPEFACES): Promise<void> {
  await Promise.all([...new Set(faces)].map(face => {
    let p = families.get(face);
    if (!p) { p = load(face); families.set(face, p); p.catch(() => families.delete(face)); }
    return p;
  }));
}

/** The letters for a style; a typeface without italics uses its upright ones, on the screen as on paper. */
export function lettersFor(style: Pick<TextStyle, 'face' | 'bold' | 'italic'>): Letters {
  const want: Variant[] = style.bold && style.italic ? ['boldItalic', 'bold', 'regular'] : style.bold ? ['bold', 'regular'] : style.italic ? ['italic', 'regular'] : ['regular'];
  for (const v of want) { const l = loaded.get(`${style.face}-${v}`); if (l) return l; }
  throw new Error(`The typeface ${style.face} has not been loaded.`);
}

export const measure: Measure = (text, style) => {
  const { widths } = lettersFor(style);
  let sum = 0;
  for (const ch of text) sum += widths.width(ch.codePointAt(0)!);
  return sum * style.size;
};

/** Characters of a text that the typeface does not have: they would come out as empty boxes on paper. */
export function missingLetters(text: string, style: Pick<TextStyle, 'face' | 'bold' | 'italic'>): string[] {
  const { widths } = lettersFor(style);
  return [...new Set([...text].filter(ch => ch > ' ' && !widths.has(ch.codePointAt(0)!)))];
}

export const facesOf = (pages: readonly Page[]): Set<Typeface> => new Set(pages.flatMap(p => p.marks.flatMap(m => (m.kind === 'text' ? [m.face] : []))));
