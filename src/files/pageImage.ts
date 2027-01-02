/** A page of the catalog or its cover as a JPEG picture: the same marks as on the screen and in the PDF. */
import { pictureBox, type Page } from '../core/page/types';
import { openPicture, toBlob } from './pictures';
import { lettersFor } from './typefaces';

/** `pictures`: by pictureKey(); one that is missing is left out. The typefaces have to be loaded. */
export async function pageImage(page: Page, pictures: ReadonlyMap<string, { src: string; w: number; h: number }>, width = 1200): Promise<Blob> {
  const images = new Map<string, HTMLImageElement>();
  for (const m of page.marks) {
    const p = m.kind === 'picture' ? pictures.get(m.picture) : undefined;
    if (m.kind === 'picture' && p && !images.has(m.picture)) images.set(m.picture, (await openPicture(p.src)).image);
  }
  const k = width / page.w;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width);
  canvas.height = Math.round(page.h * k);
  const cx = canvas.getContext('2d');
  if (!cx) throw new Error('This device has too little memory for the picture.');
  cx.imageSmoothingQuality = 'high';
  cx.scale(k, k);
  cx.fillStyle = page.background ?? '#ffffff';
  cx.fillRect(0, 0, page.w, page.h);
  for (const m of page.marks) {
    cx.save();
    cx.globalAlpha = m.kind === 'squares' ? 1 : m.opacity ?? 1;
    const paint = (fill: string | undefined, stroke: string | undefined, line: number | undefined) => {
      if (fill) { cx.fillStyle = fill; cx.fill(); }
      if (stroke && line) { cx.strokeStyle = stroke; cx.lineWidth = line; cx.stroke(); }
    };
    cx.beginPath();
    switch (m.kind) {
      case 'text':
        cx.translate(m.x, m.y);
        if (m.angle) cx.rotate((-m.angle * Math.PI) / 180);
        cx.font = `${m.size}px "${lettersFor(m).name}"`;
        cx.fontKerning = 'none';
        cx.fillStyle = m.color ?? '#111111';
        cx.fillText(m.text, 0, 0);
        break;
      case 'box':
        cx.roundRect(m.x, m.y, Math.max(0, m.w), Math.max(0, m.h), m.radius ?? 0);
        paint(m.fill, m.stroke, m.strokeWidth);
        break;
      case 'ellipse':
        cx.ellipse(m.x + m.w / 2, m.y + m.h / 2, Math.max(0, m.w / 2), Math.max(0, m.h / 2), 0, 0, Math.PI * 2);
        paint(m.fill, m.stroke, m.strokeWidth);
        break;
      case 'line':
        cx.moveTo(m.x1, m.y1); cx.lineTo(m.x2, m.y2);
        paint(undefined, m.stroke, m.strokeWidth);
        break;
      case 'squares':
        cx.fillStyle = m.fill;
        m.rows.forEach((row, r) => { for (const run of row.matchAll(/1+/g)) cx.fillRect(m.x + run.index! * m.size, m.y + r * m.size, run[0].length * m.size, m.size); });
        break;
      case 'picture': {
        const image = images.get(m.picture);
        if (!image) break;
        const box = pictureBox(m, { w: image.naturalWidth, h: image.naturalHeight });
        cx.roundRect(m.x, m.y, m.w, m.h, m.radius ?? 0);
        cx.clip();
        cx.drawImage(image, box.x, box.y, box.w, box.h);
      }
    }
    cx.restore();
  }
  return toBlob(canvas, 'image/jpeg', 0.86);
}
