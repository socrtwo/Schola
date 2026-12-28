/** Sheets of address labels and name tags as PDF files, laid out for the usual US Letter sheets. */
import { jsPDF } from 'jspdf';
import { ADDRESS_SHEET, NAME_TAG_SHEET, type LabelSheet } from '../core/labels';
import { addLetters, clean, FONT } from './letters';

const INCH = 72;
/** Printers are a little off: nothing is printed this close to the edge of a label. */
const MARGIN = 9;
const LINE = 1.2;

function sheets(sheet: LabelSheet, count: number, skip: number, draw: (pdf: jsPDF, i: number, x: number, y: number, w: number, h: number) => void): Uint8Array {
  const pdf = new jsPDF({ unit: 'pt', format: 'letter', compress: true });
  addLetters(pdf);
  const each = sheet.across * sheet.down;
  for (let i = 0; i < count; i += 1) {
    const at = (i + skip) % each;
    if (i > 0 && at === 0) pdf.addPage();
    const x = (sheet.left + (at % sheet.across) * sheet.stepX) * INCH;
    const y = (sheet.top + Math.floor(at / sheet.across) * sheet.stepY) * INCH;
    draw(pdf, i, x, y, sheet.width * INCH, sheet.height * INCH);
  }
  return new Uint8Array(pdf.output('arraybuffer'));
}

/** The largest size at which the text fits, and the text itself, shortened only when even the smallest does not. */
function fit(pdf: jsPDF, text: string, width: number, largest: number, smallest: number): { text: string; size: number } {
  const wide = (t: string, size: number) => pdf.setFontSize(size).getTextWidth(t);
  for (let size = largest; size >= smallest; size -= 0.5) if (wide(text, size) <= width) return { text, size };
  let short = text;
  while (short && wide(`${short}…`, smallest) > width) short = short.slice(0, -1);
  return { text: `${short.trimEnd()}…`, size: smallest };
}

/** `skip`: labels already used on the first sheet. */
export function addressLabelsPdf(labels: readonly (readonly string[])[], skip = 0): Uint8Array {
  return sheets(ADDRESS_SHEET, labels.length, skip, (pdf, i, x, y, w, h) => {
    pdf.setFont(FONT, 'normal').setTextColor('#000000');
    const lines = labels[i].map(clean);
    const inner = w - 2 * MARGIN;
    const most = Math.min(10.5, (h - MARGIN) / (lines.length * LINE));
    // One size for the whole label looks tidier than one for each line.
    const size = Math.min(...lines.map(l => fit(pdf, l, inner, most, 6.5).size));
    let at = y + (h - lines.length * size * LINE) / 2 + size * 0.95;
    for (const l of lines) {
      const { text } = fit(pdf, l, inner, size, size);
      pdf.setFontSize(size).text(text, x + MARGIN, at);
      at += size * LINE;
    }
  });
}

export interface NameTag { first: string; last: string; line: string }

export function nameTagsPdf(tags: readonly NameTag[], school: string): Uint8Array {
  return sheets(NAME_TAG_SHEET, tags.length, 0, (pdf, i, x, y, w, h) => {
    const middle = x + w / 2;
    const inner = w - 2 * MARGIN;
    const put = (text: string, bold: boolean, at: number, largest: number, smallest: number) => {
      if (!text) return;
      pdf.setFont(FONT, bold ? 'bold' : 'normal').setTextColor('#000000');
      const f = fit(pdf, clean(text), inner, largest, smallest);
      pdf.setFontSize(f.size).text(f.text, middle, y + at, { align: 'center' });
    };
    const { first, last, line } = tags[i];
    put(school, false, 24, 10, 7);
    put(first || last, true, h * 0.52, 36, 14);
    put(first ? last : '', false, h * 0.72, 20, 10);
    put(line, false, h - 16, 10, 7);
  });
}
