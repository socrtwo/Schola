/**
 * Text with **bold** and *italic* words, broken into lines. The width may
 * change from line to line, so text can run around a picture.
 */
import { safeWebAddress } from '../site';
import type { Mark, Measure, TextStyle } from './types';

export interface Run { text: string; bold?: boolean; italic?: boolean; link?: string }

/** Spaces of odd widths become plain ones, and marks nobody can see are dropped: the typefaces do not have them. */
export const plainSpaces = (s: string) => s.replace(/[\u2000-\u200a\u202f\u00a0\t]/g, ' ').replace(/[\u200b-\u200d\ufeff]/g, '');

const ADDRESS = /(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]])/;

/** **bold**, *italic* and web addresses, as in the school's policies (PolicyText). */
export function parseRuns(text: string): Run[] {
  const runs: Run[] = [];
  const add = (t: string, look: Omit<Run, 'text' | 'link'>) => {
    plainSpaces(t).split(ADDRESS).forEach((part, i) => {
      if (!part) return;
      const link = i % 2 ? safeWebAddress(part) : null;
      runs.push({ text: part, ...look, ...(link ? { link } : {}) });
    });
  };
  let last = 0;
  for (const m of text.matchAll(/(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g)) {
    add(text.slice(last, m.index), {});
    const t = m[0];
    if (t.startsWith('***')) add(t.slice(3, -3), { bold: true, italic: true });
    else if (t.startsWith('**')) add(t.slice(2, -2), { bold: true });
    else add(t.slice(1, -1), { italic: true });
    last = m.index! + t.length;
  }
  add(text.slice(last), {});
  return runs;
}

/** The words without the marks for bold and italic. */
export const withoutMarks = (text: string) => parseRuns(text).map(r => r.text).join('');

export interface Piece { text: string; style: TextStyle; width: number; link?: string }
/** One line: the pieces in order. `spaces` = how many gaps between words could be widened. */
export interface Line { pieces: Piece[]; width: number; x: number; room: number; last: boolean }

export interface LineRoom { x: number; width: number }

interface Atom { pieces: Piece[]; width: number; space: boolean }

/** A line may also end inside a word, after a hyphen, a dash or a slash that has letters on both sides. */
function parts(word: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (let i = 1; i < word.length - 1; i += 1) {
    if (/[-–—/]/.test(word[i]) && !/[-–—/\d]/.test(word[i + 1])) { out.push(word.slice(from, i + 1)); from = i + 1; }
  }
  return [...out, word.slice(from)];
}

/** Words and the spaces between them; a word may change its style in the middle. */
function atoms(runs: readonly Run[], base: TextStyle, measure: Measure): Atom[] {
  const list: Atom[] = [];
  let word: Piece[] = [];
  const end = () => { if (word.length) { list.push({ pieces: word, width: word.reduce((n, p) => n + p.width, 0), space: false }); word = []; } };
  for (const run of runs) {
    const style: TextStyle = { ...base, ...(run.bold ? { bold: true } : {}), ...(run.italic ? { italic: true } : {}) };
    const link = run.link ? { link: run.link } : {};
    for (const bit of run.text.match(/ +|[^ ]+/g) ?? []) {
      if (bit[0] === ' ') {
        end();
        const width = measure(' ', style);
        list.push({ pieces: [{ text: ' ', style, width, ...link }], width, space: true });
        continue;
      }
      const pieces = run.link ? [bit] : parts(bit);
      pieces.forEach((text, i) => { word.push({ text, style, width: measure(text, style), ...link }); if (i < pieces.length - 1) end(); });
    }
  }
  end();
  return list;
}

/** Splits a word that is wider than a whole line. */
function cut(atom: Atom, width: number, measure: Measure): Atom[] {
  const out: Atom[] = [];
  let pieces: Piece[] = [];
  let wide = 0;
  for (const p of atom.pieces) {
    let text = '';
    for (const ch of p.text) {
      const next = measure(text + ch, p.style);
      if (wide + next > width && (text || pieces.length)) {
        if (text) pieces.push({ ...p, text, width: measure(text, p.style) });
        out.push({ pieces, width: pieces.reduce((n, x) => n + x.width, 0), space: false });
        pieces = []; wide = 0; text = ch;
      } else text += ch;
    }
    if (text) { const w = measure(text, p.style); pieces.push({ ...p, text, width: w }); wide += w; }
  }
  if (pieces.length) out.push({ pieces, width: pieces.reduce((n, x) => n + x.width, 0), space: false });
  return out;
}

/** Fills lines. `room(n)` = where line n begins and how wide it is. */
export function breakLines(runs: readonly Run[], base: TextStyle, measure: Measure, room: (line: number) => LineRoom): Line[] {
  const lines: Line[] = [];
  let line: Atom[] = [];
  let at = room(0);
  const width = (list: readonly Atom[]) => list.reduce((n, a) => n + a.width, 0);
  const finish = (last: boolean) => {
    while (line.length && line[line.length - 1].space) line.pop();
    lines.push({ pieces: merge(line.flatMap(a => a.pieces), measure), width: width(line), x: at.x, room: at.width, last });
    line = [];
    at = room(lines.length);
  };
  const queue = atoms(runs, base, measure);
  while (queue.length) {
    const a = queue.shift()!;
    if (a.space) { if (line.length && !line[line.length - 1].space) line.push(a); continue; }
    if (width(line) + a.width <= at.width + 0.01) { line.push(a); continue; }
    if (line.length) { queue.unshift(a); finish(false); continue; }
    const parts = cut(a, at.width, measure);
    if (parts.length < 2) { line.push(a); continue; }
    queue.unshift(...parts);
    line.push(queue.shift()!);
    finish(false);
  }
  if (line.length || lines.length === 0) finish(true);
  else lines[lines.length - 1].last = true;
  return lines;
}

const sameLook = (a: Piece, b: Piece) => a.style.bold === b.style.bold && a.style.italic === b.style.italic && a.link === b.link;

/** Neighbouring words in the same style become one piece, so a PDF can be searched for whole sentences. */
function merge(pieces: readonly Piece[], measure: Measure): Piece[] {
  const out: Piece[] = [];
  for (const p of pieces) {
    const before = out[out.length - 1];
    if (before && sameLook(before, p)) { before.text += p.text; before.width = measure(before.text, before.style); } else out.push({ ...p });
  }
  return out;
}

export type Align = 'left' | 'center' | 'right' | 'justify';

/** The marks of a line whose letters stand on `y`. Justified lines are widened between their words. */
export function drawLine(line: Line, y: number, align: Align, measure: Measure): Mark[] {
  const spare = line.room - line.width;
  const gaps = line.pieces.reduce((n, p) => n + (p.text.match(/ /g)?.length ?? 0), 0);
  // A line that is nearly empty is left as it is rather than pulled apart.
  const widen = align === 'justify' && !line.last && gaps > 0 && spare > 0 && spare < line.room * 0.35 ? spare / gaps : 0;
  let x = line.x + (align === 'center' ? spare / 2 : align === 'right' ? spare : 0);
  const marks: Mark[] = [];
  for (const p of line.pieces) {
    const extra = p.link ? { link: p.link } : {};
    if (!widen) { marks.push({ kind: 'text', x, y, text: p.text, ...p.style, ...extra }); x += p.width; continue; }
    // Each word keeps the space behind it, so that words stay apart when the PDF is searched or read aloud.
    for (const word of p.text.match(/ |[^ ]+ ?/g) ?? []) {
      marks.push({ kind: 'text', x, y, text: word, ...p.style, ...extra });
      x += measure(word, p.style) + (word.endsWith(' ') ? widen : 0);
    }
  }
  return marks;
}
