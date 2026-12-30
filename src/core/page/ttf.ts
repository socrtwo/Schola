/**
 * Reads the widths of the letters from a TrueType file, so that lines can be
 * filled without a browser and end at the same word on the screen and in the
 * PDF (jsPDF reads the same numbers).
 */

export interface LetterWidths {
  /** Width of one character, as a part of the type size. */
  width(codePoint: number): number;
  has(codePoint: number): boolean;
}

export function readLetterWidths(bytes: Uint8Array): LetterWidths {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = new Map<string, number>();
  for (let i = 0, n = v.getUint16(4); i < n; i += 1) {
    const at = 12 + i * 16;
    tables.set(String.fromCharCode(...bytes.subarray(at, at + 4)), v.getUint32(at + 8));
  }
  const table = (name: string) => {
    const at = tables.get(name);
    if (at === undefined) throw new Error(`The typeface has no ${name} table.`);
    return at;
  };
  const unitsPerEm = v.getUint16(table('head') + 18);
  const measured = v.getUint16(table('hhea') + 34);
  const hmtx = table('hmtx');
  const advance = (glyph: number) => v.getUint16(hmtx + 4 * Math.min(glyph, measured - 1)) / unitsPerEm;

  const cmap = table('cmap');
  const glyphs = new Map<number, number>();
  for (let i = 0, n = v.getUint16(cmap + 2); i < n && glyphs.size === 0; i += 1) {
    const at = cmap + v.getUint32(cmap + 4 + i * 8 + 4);
    if (v.getUint16(at) !== 4) continue;
    const twice = v.getUint16(at + 6);
    for (let s = 0; s < twice; s += 2) {
      const end = v.getUint16(at + 14 + s);
      const start = v.getUint16(at + 16 + twice + s);
      const delta = v.getInt16(at + 16 + 2 * twice + s);
      const rangeAt = at + 16 + 3 * twice + s;
      const range = v.getUint16(rangeAt);
      for (let c = start; c <= end && c !== 0xffff; c += 1) {
        const raw = range === 0 ? c : v.getUint16(rangeAt + range + 2 * (c - start));
        const glyph = range !== 0 && raw === 0 ? 0 : (raw + delta) & 0xffff;
        if (glyph) glyphs.set(c, glyph);
      }
    }
  }
  const missing = advance(0);
  return {
    has: c => glyphs.has(c),
    width: c => { const g = glyphs.get(c); return g === undefined ? missing : advance(g); },
  };
}
