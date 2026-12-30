/**
 * Puts blocks (a heading, a paragraph, an offering with its picture, a line of
 * a table) on pages. A block that does not fit moves to the next page as a
 * whole; one that is taller than a page is parted between two of its lines.
 */
import { placeMarks, type Mark, type Page } from './types';

export interface Block {
  /** Drawn from its own top left corner. */
  marks: Mark[];
  height: number;
  /** Room above it, except at the top of a page. */
  before?: number;
  /** Heights at which it may be parted, from top to bottom. */
  breaks?: number[];
  /** Part it rather than leave the foot of a page empty: paragraphs of a long text. */
  flows?: boolean;
  /** Stays on the same page as the next block: a heading. */
  withNext?: boolean;
  /** Begins a new page. */
  newPage?: boolean;
  /** Repeated on top of the next page while these blocks go on: the heading of a table. */
  repeat?: Block;
}

export interface Frame {
  w: number;
  h: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const GAP = 0.01;

/** The largest height at which the block can be parted within `room`. */
function breakWithin(block: Block, room: number): number | null {
  const fits = (block.breaks ?? []).filter(b => b <= room + GAP && b > 0 && b < block.height - GAP);
  return fits.length ? fits[fits.length - 1] : null;
}

const topOf = (m: Mark): number => (m.kind === 'text' ? m.y : m.kind === 'line' ? Math.min(m.y1, m.y2) : m.y);

/** Parts a block at a height: what is above, and what is below, moved up. */
function part(block: Block, at: number): [Block, Block] {
  const above = (m: Mark) => topOf(m) <= at + GAP;
  return [
    { ...block, marks: block.marks.filter(above), height: at, breaks: block.breaks?.filter(b => b < at - GAP) },
    {
      ...block, before: 0, newPage: false, height: block.height - at,
      marks: placeMarks(block.marks.filter(m => !above(m)), 0, -at),
      breaks: block.breaks?.map(b => b - at).filter(b => b > GAP),
    },
  ];
}

export class Pages {
  readonly pages: Page[] = [];
  private y = 0;
  private fresh = true;

  constructor(readonly frame: Frame) {}

  get room() { return this.frame.h - this.frame.top - this.frame.bottom; }
  get inner() { return this.frame.w - this.frame.left - this.frame.right; }
  private get end() { return this.frame.h - this.frame.bottom; }

  newPage() {
    this.pages.push({ w: this.frame.w, h: this.frame.h, marks: [] });
    this.y = this.frame.top;
    this.fresh = true;
  }

  private put(block: Block) {
    this.pages[this.pages.length - 1].marks.push(...placeMarks(block.marks, this.frame.left, this.y));
    this.y += block.height;
    this.fresh = false;
  }

  /** Height of the block and of everything that has to stay with it. */
  private needed(blocks: readonly Block[], i: number): number {
    let sum = blocks[i].height;
    for (let k = i; blocks[k]?.withNext && blocks[k + 1]; k += 1) {
      const next = blocks[k + 1];
      const least = next.flows ? next.breaks?.[0] ?? next.height : next.height;
      sum += (next.before ?? 0) + least;
    }
    return sum;
  }

  /** Returns the index of the page on which each block begins. */
  add(blocks: readonly Block[]): number[] {
    return blocks.map((given, i) => {
      let block = given;
      if (!this.pages.length || (block.newPage && !this.fresh)) this.newPage();
      const before = () => (this.fresh ? 0 : block.before ?? 0);
      if (this.y + before() + this.needed(blocks, i) > this.end + GAP && !this.fresh) {
        const at = block.flows ? breakWithin(block, this.end - this.y - before()) : null;
        if (at === null) this.turn(block);
      }
      this.y += before();
      let start = -1;
      const begin = () => { if (start < 0) start = this.pages.length - 1; };
      while (this.y + block.height > this.end + GAP) {
        const at = breakWithin(block, this.end - this.y);
        if (at === null) {
          if (this.fresh) break; // Nothing can be parted: it runs over the foot rather than get lost.
          this.turn(block);
          continue;
        }
        const [above, below] = part(block, at);
        begin();
        this.put(above);
        this.turn(block);
        block = below;
      }
      begin();
      this.put(block);
      return start;
    });
  }

  private turn(block: Block) {
    this.newPage();
    if (block.repeat) { this.put(block.repeat); this.fresh = true; }
  }
}

/** Several blocks below each other as one, which can still be parted. */
export function stack(blocks: readonly Block[], extra: Partial<Block> = {}): Block {
  let y = 0;
  const marks: Mark[] = [];
  const breaks: number[] = [];
  blocks.forEach((b, i) => {
    if (i > 0) {
      if (!blocks[i - 1].withNext) breaks.push(y);
      y += b.before ?? 0;
    }
    marks.push(...placeMarks(b.marks, 0, y));
    breaks.push(...(b.breaks ?? []).map(x => x + y));
    y += b.height;
  });
  return { marks, height: y, breaks, ...extra };
}
