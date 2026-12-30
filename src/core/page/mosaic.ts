/** Fills a box with rows of pictures, none of them cut more than a little. */
export interface Tile { index: number; x: number; y: number; w: number; h: number }

/** How well the pictures fill rows of a width: the height all rows have together. */
function rowsOf(ratios: readonly number[], count: number): number[][] {
  // Rows with about the same sum of widths, in the order given.
  const total = ratios.reduce((a, b) => a + b, 0);
  const rows: number[][] = [];
  let row: number[] = [];
  let sum = 0;
  let done = 0;
  ratios.forEach((r, i) => {
    const left = ratios.length - i;
    const missing = count - rows.length;
    const goal = (total - done) / missing;
    if (row.length && missing > 1 && (sum + r / 2 > goal || left < missing)) { rows.push(row); done += sum; row = []; sum = 0; }
    row.push(i);
    sum += r;
  });
  if (row.length) rows.push(row);
  return rows;
}

/** `ratios` = width divided by height of each picture. The tiles fill the box exactly. */
export function mosaic(ratios: readonly number[], w: number, h: number, gap: number): Tile[] {
  if (!ratios.length || w <= 0 || h <= 0) return [];
  const safe = ratios.map(r => Math.min(3, Math.max(0.4, r || 1)));
  let best: { rows: number[][]; heights: number[]; off: number } | null = null;
  for (let n = 1; n <= safe.length; n += 1) {
    const rows = rowsOf(safe, n);
    const heights = rows.map(row => (w - gap * (row.length - 1)) / row.reduce((s, i) => s + safe[i], 0));
    const tall = heights.reduce((a, b) => a + b, 0) + gap * (rows.length - 1);
    const off = Math.abs(Math.log(tall / h));
    if (!best || off < best.off) best = { rows, heights, off };
    if (tall > h * 2.5) break;
  }
  const { rows, heights } = best!;
  const stretch = (h - gap * (rows.length - 1)) / heights.reduce((a, b) => a + b, 0);
  const tiles: Tile[] = [];
  let y = 0;
  rows.forEach((row, r) => {
    const high = Math.max(1, heights[r] * stretch);
    let x = 0;
    const wide = w - gap * (row.length - 1);
    const sum = row.reduce((s, i) => s + safe[i], 0);
    for (const i of row) {
      const tw = (wide * safe[i]) / sum;
      tiles.push({ index: i, x, y, w: tw, h: high });
      x += tw + gap;
    }
    y += high + gap;
  });
  return tiles;
}
