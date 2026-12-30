/** Writes paragraphs, headings and lists as blocks, around a picture if there is one. */
import type { Block } from './flow';
import { parseBlocks } from './markdown';
import { breakLines, drawLine, parseRuns, type Align, type Run } from './text';
import type { Mark, Measure, TextStyle } from './types';

/** Room taken by something in a corner of the block, with the text running around it. */
export interface Float { side: 'left' | 'right'; width: number; height: number }

export interface Paragraph {
  style: TextStyle;
  width: number;
  align?: Align;
  before?: number;
  /** Height of a line as a multiple of the size of the letters. */
  leading?: number;
  /** All lines, or all but the first (`hang`), begin this far in. */
  indent?: number;
  hang?: number;
}

export const LEADING = 1.27;
/** From the top of a line to where its letters stand. */
export const standsAt = (size: number, leading = LEADING): number => size * ((leading - 1.1) / 2 + 0.89);

export class Writer {
  private readonly marks: Mark[] = [];
  private readonly breaks: number[] = [];
  private y = 0;

  constructor(private readonly measure: Measure, private readonly width: number, private readonly float: Float | null = null) {}

  get height() { return this.y; }
  gap(h: number) { if (this.y > 0) this.y += h; return this; }
  moveTo(y: number) { this.y = y; return this; }
  /** The page may be turned here. */
  mayBreak() { if (this.y > 0 && (!this.float || this.y >= this.float.height)) this.breaks.push(this.y); return this; }
  add(marks: readonly Mark[]) { this.marks.push(...marks); return this; }

  runs(runs: readonly Run[], style: TextStyle, opts: Omit<Paragraph, 'style' | 'width'> = {}) {
    const lh = style.size * (opts.leading ?? LEADING);
    const { indent = 0, hang = 0, align = 'left' } = opts;
    this.gap(opts.before ?? 0);
    const top = this.y;
    const beside = (n: number) => (this.float && top + n * lh < this.float.height ? this.float : null);
    const lines = breakLines(runs, style, this.measure, n => {
      const f = beside(n);
      const left = indent + (n > 0 ? hang : 0);
      return { x: left + (f?.side === 'left' ? f.width : 0), width: Math.max(40, this.width - left - (f?.width ?? 0)) };
    });
    lines.forEach((line, i) => {
      this.marks.push(...drawLine(line, this.y + standsAt(style.size, opts.leading), align, this.measure));
      this.y += lh;
      // No single line alone at the foot or on top of a page.
      if (i >= 1 && i < lines.length - 2 && (!this.float || this.y >= this.float.height)) this.breaks.push(this.y);
    });
    return this;
  }

  text(text: string, style: TextStyle, opts: Omit<Paragraph, 'style' | 'width'> = {}) {
    text.split('\n').forEach((line, i) => this.runs(parseRuns(line), style, i ? { ...opts, before: 0 } : opts));
    return this;
  }

  /** Simple Markdown. */
  body(source: string, style: TextStyle, opts: { align?: Align; gap?: number; headings?: Partial<TextStyle>; before?: number } = {}) {
    const gap = opts.gap ?? style.size * 0.55;
    const align = opts.align ?? 'left';
    // Only running text gets two straight edges.
    const plain = align === 'justify' ? 'left' : align;
    parseBlocks(source, { keepLines: true }).forEach((b, i) => {
      const before = i === 0 ? opts.before ?? 0 : gap;
      if (b.kind === 'h') {
        const size = style.size * ([1.45, 1.25, 1.1][b.level - 1] ?? 1.05);
        this.mayBreak().text(b.text, { ...style, bold: true, ...opts.headings, size }, { align: plain, before: i ? size * 0.7 : before });
        return;
      }
      if (b.kind === 'p') { this.mayBreak().text(b.text, style, { align, before }); return; }
      const indent = style.size * (b.kind === 'ul' ? 1.1 : 1.6);
      this.mayBreak();
      b.items.forEach((item, n) => {
        this.gap(n ? gap * 0.35 : before);
        const f = this.float && this.y < this.float.height && this.float.side === 'left' ? this.float.width : 0;
        const sign = b.kind === 'ul' ? '•' : `${n + 1}.`;
        this.marks.push({ kind: 'text', x: f + indent - this.measure(sign, style) - style.size * 0.35, y: this.y + standsAt(style.size), text: sign, ...style });
        this.runs(parseRuns(item), style, { indent, align: plain }).mayBreak();
      });
    });
    return this;
  }

  /** Nothing of this may go below something in the corner. */
  clear() { if (this.float) this.y = Math.max(this.y, this.float.height); return this; }

  block(extra: Partial<Block> = {}): Block {
    const height = Math.max(this.y, this.float?.height ?? 0);
    return { marks: this.marks, height, breaks: this.breaks.filter(b => b < height - 0.01), ...extra };
  }
}

/** The widest text that fits, with "…" where something had to go. */
export function shorten(text: string, style: TextStyle, width: number, measure: Measure): string {
  if (measure(text, style) <= width) return text;
  let n = text.length;
  while (n > 0 && measure(`${text.slice(0, n).trimEnd()}…`, style) > width) n -= 1;
  return `${text.slice(0, n).trimEnd()}…`;
}
