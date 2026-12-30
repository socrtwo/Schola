/** Writes pages into a PDF file, exactly as src/ui/PageView.tsx shows them. */
import { GState, jsPDF } from 'jspdf';
import { plainSpaces } from '../core/page/text';
import { pictureBox, type Mark, type Page, type PictureMark } from '../core/page/types';
import { lettersFor, measure } from './typefaces';

/** A picture as the PDF format can hold it. */
export interface PdfPicture { bytes: Uint8Array; format: 'JPEG' | 'PNG'; w: number; h: number }

export interface PdfOptions {
  title: string;
  author?: string;
  subject?: string;
  /** Entries for the reader's side list, with the index of their page. */
  outline?: readonly { title: string; page: number }[];
}

class Sheet {
  private readonly fonts = new Set<string>();

  constructor(private readonly pdf: jsPDF, private readonly pictures: ReadonlyMap<string, PdfPicture>) {}

  private font(m: Parameters<typeof lettersFor>[0]) {
    const letters = lettersFor(m);
    if (!this.fonts.has(letters.name)) {
      this.pdf.addFileToVFS(`${letters.name}.ttf`, letters.base64);
      this.pdf.addFont(`${letters.name}.ttf`, letters.name, 'normal');
      this.fonts.add(letters.name);
    }
    this.pdf.setFont(letters.name, 'normal');
  }

  private within(opacity: number | undefined, draw: () => void) {
    if (opacity === undefined || opacity >= 1) { draw(); return; }
    this.pdf.saveGraphicsState();
    this.pdf.setGState(new GState({ opacity, 'stroke-opacity': opacity }));
    draw();
    this.pdf.restoreGraphicsState();
  }

  /** Sets the colors; what is to be done with the shape, or null for nothing. */
  private paint(m: { fill?: string; stroke?: string; strokeWidth?: number }): 'F' | 'S' | 'FD' | null {
    const line = m.stroke && (m.strokeWidth ?? 1) > 0;
    if (m.fill) this.pdf.setFillColor(m.fill);
    if (line) this.pdf.setDrawColor(m.stroke!).setLineWidth(m.strokeWidth ?? 1);
    return m.fill ? (line ? 'FD' : 'F') : line ? 'S' : null;
  }

  private picture(m: PictureMark) {
    const p = this.pictures.get(m.picture);
    if (!p) return;
    const box = pictureBox(m, p);
    const cut = box.cut || !!m.radius;
    if (cut) {
      this.pdf.saveGraphicsState();
      const r = Math.min(m.radius ?? 0, m.w / 2, m.h / 2);
      if (r) this.pdf.roundedRect(m.x, m.y, m.w, m.h, r, r, null); else this.pdf.rect(m.x, m.y, m.w, m.h, null);
      this.pdf.clip().discardPath();
    }
    // The same picture on several pages is kept once in the file.
    this.pdf.addImage(p.bytes, p.format, box.x, box.y, box.w, box.h, m.picture, 'FAST');
    if (cut) this.pdf.restoreGraphicsState();
  }

  mark(m: Mark) {
    const { pdf } = this;
    switch (m.kind) {
      case 'text': {
        const text = plainSpaces(m.text);
        if (!text.trim()) return;
        this.within(m.opacity, () => {
          this.font(m);
          pdf.setFontSize(m.size).setTextColor(m.color ?? '#111111');
          pdf.text(text, m.x, m.y, m.angle ? { angle: m.angle } : undefined);
        });
        if (m.link) pdf.link(m.x, m.y - m.size * 0.9, measure(text, m), m.size * 1.15, { url: m.link });
        return;
      }
      case 'box':
        this.within(m.opacity, () => {
          const how = this.paint(m);
          if (!how || m.w <= 0 || m.h <= 0) return;
          const r = Math.min(m.radius ?? 0, m.w / 2, m.h / 2);
          if (r > 0) pdf.roundedRect(m.x, m.y, m.w, m.h, r, r, how); else pdf.rect(m.x, m.y, m.w, m.h, how);
        });
        return;
      case 'ellipse':
        this.within(m.opacity, () => { const how = this.paint(m); if (how) pdf.ellipse(m.x + m.w / 2, m.y + m.h / 2, m.w / 2, m.h / 2, how); });
        return;
      case 'line':
        this.within(m.opacity, () => { pdf.setDrawColor(m.stroke).setLineWidth(m.strokeWidth).line(m.x1, m.y1, m.x2, m.y2); });
        return;
      case 'squares':
        pdf.setFillColor(m.fill);
        m.rows.forEach((row, r) => { for (const run of row.matchAll(/1+/g)) pdf.rect(m.x + run.index! * m.size, m.y + r * m.size, run[0].length * m.size, m.size, 'F'); });
        return;
      case 'picture':
        this.within(m.opacity, () => this.picture(m));
    }
  }
}

/** The typefaces of the pages must have been loaded (loadTypefaces). */
export function pagesToPdf(pages: readonly Page[], pictures: ReadonlyMap<string, PdfPicture>, options: PdfOptions): Uint8Array {
  const shape = (p: Page) => (p.w > p.h ? 'landscape' as const : 'portrait' as const);
  const pdf = new jsPDF({ unit: 'pt', format: [pages[0].w, pages[0].h], orientation: shape(pages[0]), compress: true });
  pdf.setProperties({ title: options.title, author: options.author ?? '', subject: options.subject ?? '', creator: 'Schola' });
  pdf.setLanguage('en-US');
  const sheet = new Sheet(pdf, pictures);
  pages.forEach((page, i) => {
    if (i) pdf.addPage([page.w, page.h], shape(page));
    if (page.background && page.background.toLowerCase() !== '#ffffff') pdf.setFillColor(page.background).rect(0, 0, page.w, page.h, 'F');
    page.marks.forEach(m => sheet.mark(m));
  });
  for (const entry of options.outline ?? []) pdf.outline.add(null, plainSpaces(entry.title), { pageNumber: entry.page + 1 });
  return new Uint8Array(pdf.output('arraybuffer'));
}
