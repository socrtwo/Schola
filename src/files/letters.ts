/** The letters used in PDF files: they come with Schola, so accented names print everywhere. */
import type { jsPDF } from 'jspdf';
import bold from './fonts/Inter-Bold.ttf?inline';
import regular from './fonts/Inter-Regular.ttf?inline';

export const FONT = 'Inter';

const base64 = (address: string) => address.slice(address.indexOf(',') + 1);

export function addLetters(pdf: jsPDF): void {
  pdf.addFileToVFS('Inter-Regular.ttf', base64(regular));
  pdf.addFont('Inter-Regular.ttf', FONT, 'normal');
  pdf.addFileToVFS('Inter-Bold.ttf', base64(bold));
  pdf.addFont('Inter-Bold.ttf', FONT, 'bold');
}

/** Characters the built-in letters do not have would come out as empty boxes or nothing: spaces of odd widths become plain ones. */
export const clean = (s: string) => s.replace(/[\u2000-\u200a\u202f\u00a0]/g, ' ').replace(/[\u200b-\u200d\ufeff]/g, '');
