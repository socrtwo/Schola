/** The page engine: letters, lines, booklets, pictures side by side and QR codes. */
import { beforeAll, describe, expect, it } from 'vitest';
import { booklet, bookletOrder, pagesMissing } from '../../src/core/page/booklet';
import { contrast, inkOn, readable } from '../../src/core/page/color';
import { parseBlocks } from '../../src/core/page/markdown';
import { mosaic } from '../../src/core/page/mosaic';
import { qrRows } from '../../src/core/page/qr';
import { breakLines, parseRuns, withoutMarks } from '../../src/core/page/text';
import { LETTER, pictureBox, printSharpness, type Page, type TextStyle } from '../../src/core/page/types';
import { shorten } from '../../src/core/page/write';
import { pagesToPdf } from '../../src/files/pagePdf';
import { lettersFor, loadTypefaces, measure, missingLetters } from '../../src/files/typefaces';

const serif: TextStyle = { face: 'serif', size: 11 };
beforeAll(() => loadTypefaces());

describe('letters', () => {
  it('measures with the widths in the typeface files', () => {
    expect(measure('iiii', serif)).toBeLessThan(measure('MMMM', serif));
    expect(measure('Canal', { ...serif, size: 22 })).toBeCloseTo(2 * measure('Canal', serif), 5);
    expect(measure('', serif)).toBe(0);
  });
  it('falls back to upright letters where a typeface has no slanted ones', () => {
    expect(lettersFor({ face: 'elegant', italic: true }).name).toBe('schola-elegant-regular');
    expect(lettersFor({ face: 'serif', italic: true, bold: true }).name).toBe('schola-serif-boldItalic');
  });
  it('knows which characters cannot be printed', () => {
    expect(missingLetters('Dvořák, São Paulo – “hello” $5', serif)).toEqual([]);
    expect(missingLetters('A 漢 B', serif)).toEqual(['漢']);
  });
});

describe('lines', () => {
  const text = 'The canal brought barges, locks, warehouses and whole new towns to a valley that had only known farms and a mill.';
  it('breaks between words, loses none and stays inside the width', () => {
    const lines = breakLines([{ text }], serif, measure, () => ({ x: 0, width: 160 }));
    expect(lines.length).toBeGreaterThan(2);
    for (const l of lines) expect(l.width).toBeLessThanOrEqual(160.01);
    expect(lines.map(l => l.pieces.map(p => p.text).join('').trim()).join(' ')).toBe(text);
  });
  it('breaks a word that is longer than the line instead of running off the page', () => {
    const lines = breakLines([{ text: 'x'.repeat(200) }], serif, measure, () => ({ x: 0, width: 100 }));
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(l.width).toBeLessThanOrEqual(100.01);
    expect(lines.flatMap(l => l.pieces.map(p => p.text)).join('')).toHaveLength(200);
  });
  it('reads stars as bold and slanted, and leaves other stars alone', () => {
    expect(parseRuns('Come **early** and *stay*').filter(r => r.bold || r.italic).map(r => r.text)).toEqual(['early', 'stay']);
    expect(withoutMarks('**A** 5 * 3')).toBe('A 5 * 3');
    expect(parseBlocks('# Hours\n\n- One\n- Two').map(b => b.kind)).toEqual(['h', 'ul']);
  });
  it('shortens with three dots', () => {
    const s = shorten('A long line that does not fit', serif, 60, measure);
    expect(s.endsWith('…')).toBe(true);
    expect(measure(s, serif)).toBeLessThanOrEqual(60);
    expect(shorten('Short', serif, 600, measure)).toBe('Short');
  });
});

describe('booklet', () => {
  it('puts the pages in the order in which folded sheets lie', () => {
    expect(bookletOrder(8)).toEqual([[7, 0], [1, 6], [5, 2], [3, 4]]);
    expect(bookletOrder(6)).toEqual([[null, 0], [1, null], [5, 2], [3, 4]]);
    expect([4, 5, 6, 7].map(pagesMissing)).toEqual([0, 3, 2, 1]);
  });
  it('keeps the back cover at the back when empty pages are needed', () => {
    const page = (text: string): Page => ({ ...LETTER, marks: [{ kind: 'text', x: 10, y: 20, text, face: 'serif', size: 10 }] });
    const sides = booklet(['front', 'a', 'b', 'c', 'back'].map(page), true);
    expect(sides).toHaveLength(4);
    const words = (p: Page) => p.marks.flatMap(m => (m.kind === 'text' ? [m.text] : []));
    expect(words(sides[0])).toEqual(['back', 'front']);
    expect(sides[0]).toMatchObject({ w: 792, h: 612 });
    for (const m of sides[0].marks) if (m.kind === 'text') expect(m.size).toBeLessThan(10);
  });
});

describe('pictures', () => {
  it('fills the box without gaps or overlaps', () => {
    const tiles = mosaic([1.5, 0.7, 1, 1.8, 1.3, 0.8, 1], 400, 300, 6);
    expect(tiles.map(t => t.index).sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    for (const t of tiles) {
      expect(t.x + t.w).toBeLessThanOrEqual(400.01);
      expect(t.y + t.h).toBeLessThanOrEqual(300.01);
      for (const u of tiles) if (u !== t) expect(t.x + t.w <= u.x + 0.01 || u.x + u.w <= t.x + 0.01 || t.y + t.h <= u.y + 0.01 || u.y + u.h <= t.y + 0.01).toBe(true);
    }
    expect(Math.max(...tiles.map(t => t.y + t.h))).toBeCloseTo(300, 1);
    expect(mosaic([], 400, 300, 6)).toEqual([]);
  });
  it('cuts evenly to fill, or shows all of it', () => {
    const cover = pictureBox({ x: 0, y: 0, w: 100, h: 100, fit: 'cover' }, { w: 400, h: 200 });
    expect(cover).toMatchObject({ x: -50, y: 0, w: 200, h: 100 });
    const contain = pictureBox({ x: 0, y: 0, w: 100, h: 100, fit: 'contain' }, { w: 400, h: 200 });
    expect(contain).toMatchObject({ x: 0, y: 25, w: 100, h: 50 });
    expect(printSharpness({ x: 0, y: 0, w: 72, h: 36, fit: 'contain' }, { w: 200, h: 100 })).toBeCloseTo(200, 0);
  });
});

describe('colors and codes', () => {
  it('chooses letters that can be read', () => {
    expect(inkOn('#1e3a5f')).toBe('#ffffff');
    expect(inkOn('#ffffff')).toBe('#16202c');
    expect(contrast(readable('#f5e663', '#ffffff'), '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });
  it('makes a square QR code with its three corner marks', () => {
    const rows = qrRows('https://www.example.org/#/register')!;
    expect(rows.every(r => r.length === rows.length && /^[01]+$/.test(r))).toBe(true);
    const n = rows.length;
    for (const [r, c] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
      expect(rows[r].slice(c, c + 7)).toBe('1111111');
      expect(rows[r + 3].slice(c, c + 7)).toBe('1011101');
    }
    expect(qrRows('  ')).toBeNull();
    expect(qrRows('x'.repeat(9000))).toBeNull();
  });
});

describe('PDF files', () => {
  it('has a page for each page, with its size', () => {
    const page: Page = { ...LETTER, marks: [{ kind: 'text', x: 72, y: 72, text: 'Café', face: 'serif', size: 12 }] };
    const text = new TextDecoder('latin1').decode(pagesToPdf([page, page, { ...page, w: 792, h: 612 }], new Map(), { title: 'Test' }));
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text.match(/\/Type \/Page\b/g)).toHaveLength(3);
    expect(text).toMatch(/MediaBox \[0 0 792\.? ?0* 612/);
  });
});
