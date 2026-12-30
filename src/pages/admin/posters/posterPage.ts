/** A poster as a page for a PDF file: the same words in the same places as Poster.tsx shows and prints. */
import type { Offering, OrgProfile, Presenter, Venue } from '../../../core/model';
import { inkOn } from '../../../core/page/color';
import { qrRows } from '../../../core/page/qr';
import { drawLine, breakLines, parseRuns, withoutMarks } from '../../../core/page/text';
import { LETTER, pictureKey, placeMarks, type Mark, type Measure, type Page, type PictureSizes, type TextStyle } from '../../../core/page/types';
import { shorten, standsAt, Writer } from '../../../core/page/write';
import { formatPhone } from '../../../core/text';
import { feeText, POSTER_THEMES, posterDates, posterPlace, posterTime, type PosterTheme } from './Poster';
import type { RegisterAddress } from './registerAddress';

export interface PosterInput {
  offering: Offering;
  org: OrgProfile;
  kindLabel: string;
  presenters: Presenter[];
  venue: Venue | undefined;
  register: RegisterAddress;
  theme: PosterTheme;
}

const EM = LETTER.w / 51;
const SIDE = 2.5 * EM;
const INNER = LETTER.w - 2 * SIDE;

export const imageOf = (o: Pick<Offering, 'imageAttachmentId' | 'imageUrl'>) => pictureKey({ attachmentId: o.imageAttachmentId, url: o.imageUrl });
export const photoOf = (p: Pick<Presenter, 'photoAttachmentId' | 'photoUrl'> | undefined) => (p ? pictureKey({ attachmentId: p.photoAttachmentId, url: p.photoUrl }) : null);
export const posterPictures = (list: readonly Pick<PosterInput, 'offering' | 'presenters'>[]): string[] =>
  [...new Set(list.flatMap(p => [imageOf(p.offering), photoOf(p.presenters[0])]).filter((k): k is string => !!k))];

export function posterPage(p: PosterInput, measure: Measure, sizes: PictureSizes): Page {
  const { offering: o, org } = p;
  const colors = POSTER_THEMES[p.theme];
  const sans = (size: number, look: Partial<TextStyle> = {}): TextStyle => ({ face: 'sans', size: size * EM, color: '#000000', ...look });
  const marks: Mark[] = [];
  const put = (list: readonly Mark[], x: number, y: number) => marks.push(...placeMarks(list, x, y));

  // The band with the school's name.
  const head = new Writer(measure, INNER);
  const ink = p.theme === 'plain' ? colors.bandText : inkOn(colors.band);
  if (org.name) head.text(org.name, sans(1.6, { bold: true, color: ink }), { leading: 1.25 });
  if (org.tagline) head.text(org.tagline, sans(1.05, { color: ink }), { leading: 1.35 });
  const band = 2 * EM + head.height + 1.2 * EM;
  if (p.theme !== 'plain') marks.push({ kind: 'box', x: 0, y: 0, w: LETTER.w, h: band, fill: colors.band });
  put(head.block().marks, SIDE, 2 * EM);

  // From the foot upwards: how to register, and the box with date, time, place and fee.
  const url = p.register.url;
  const phone = org.phone?.trim() ? formatPhone(org.phone) : '';
  const rows = url ? qrRows(url) : null;
  const side = rows ? 7.6 * EM : o.number ? 8 * EM : 0;
  const foot = new Writer(measure, INNER - side - (side ? 1.5 * EM : 0));
  foot.text('How to register', sans(1.44, { bold: true }), { leading: 1.35 });
  if (url) { foot.text(rows ? 'Point the camera of your phone at the square, or type:' : 'Online:', sans(1.1), { leading: 1.35 }); foot.text(url, sans(1.1, { bold: true }), { leading: 1.35 }); }
  if (phone) foot.text(`${url ? 'Or call' : 'Call'} **${phone}**`, sans(1.25), { leading: 1.35 });
  if (!url && !phone) foot.text(`Ask at the front desk${org.name ? ` of ${org.name}` : ''}.`, sans(1.25), { leading: 1.35 });
  const numberHigh = o.number ? 3.1 * EM : 0;
  const footHigh = Math.max(foot.height, rows ? side + numberHigh : numberHigh);
  const footTop = LETTER.h - 2 * EM - footHigh;
  put(foot.block().marks, SIDE, LETTER.h - 2 * EM - foot.height);
  const edge = LETTER.w - SIDE;
  if (o.number) {
    const [a, b] = [sans(0.9, { bold: true }), sans(1.8, { bold: true })];
    marks.push({ kind: 'text', x: edge - measure('OFFERING', a), y: footTop + 0.9 * EM, text: 'OFFERING', ...a });
    marks.push({ kind: 'text', x: edge - measure(o.number, b), y: footTop + 2.6 * EM, text: o.number, ...b });
  }
  if (rows) marks.push({ kind: 'squares', x: edge - side, y: LETTER.h - 2 * EM - side, size: side / rows.length, rows, fill: '#000000', alt: `QR code for ${url}` });

  const facts = new Writer(measure, INNER - 2.4 * EM);
  const label = 5.2 * EM;
  const fact = (name: string, lines: readonly string[]) => {
    facts.gap(0.6 * EM);
    const top = facts.height;
    facts.add([{ kind: 'text', x: 0, y: top + standsAt(1.35 * EM, 1.375), text: name, ...sans(1.35, { color: colors.accent, bold: true }) }]);
    lines.forEach((l, i) => facts.runs(parseRuns(l).map(r => ({ ...r, bold: r.bold || (name === 'Place' && i === 0 && lines.length > 1) })), sans(1.35), { indent: label, leading: 1.375 }));
  };
  if (posterDates(o)) fact('Date', [posterDates(o)]);
  const time = posterTime(o);
  if (time) fact('Time', [time]);
  const place = posterPlace(o, p.venue);
  if (place.length) fact('Place', place);
  fact('Fee', [feeText(o)]);
  const boxHigh = facts.height + 2.2 * EM;
  const boxTop = footTop - EM - boxHigh;
  marks.push({ kind: 'box', x: SIDE, y: boxTop, w: INNER, h: boxHigh, stroke: '#000000', strokeWidth: 0.15 * EM, radius: 0.6 * EM });
  put(facts.block().marks, SIDE + 1.2 * EM, boxTop + 1.1 * EM);

  // What it is, from the band downwards, in the room that is left.
  const top = new Writer(measure, INNER);
  top.text(p.kindLabel.toUpperCase(), sans(1.05, { bold: true, color: colors.accent }), { leading: 1.5 });
  const title = withoutMarks(o.title);
  top.text(o.title, sans(title.length <= 28 ? 4.2 : title.length <= 56 ? 3.3 : 2.6, { bold: true }), { before: 0.2 * EM, leading: 1.08 });
  if (o.subtitle) top.text(o.subtitle, sans(1.5), { before: 0.4 * EM, leading: 1.375 });
  let y = band + 1.4 * EM;
  put(top.block().marks, SIDE, y);
  y += top.height;

  const lead = p.presenters[0];
  const photo = photoOf(lead);
  const shown = photo && sizes.has(photo) ? photo : null;
  const face = 5 * EM;
  const names = new Writer(measure, INNER - (shown ? face + EM : 0));
  if (lead) names.text(`with **${p.presenters.map(x => x.name).join(' and ')}**`, sans(1.5), { leading: 1.375 });
  const namesHigh = lead ? Math.max(names.height, shown ? face : 0) + 1.2 * EM : 0;

  const image = imageOf(o);
  if (image && sizes.has(image)) {
    // A long title leaves less room: the picture gives way before the words do.
    const high = Math.min(LETTER.h * 0.24, boxTop - y - namesHigh - 3.2 * EM);
    if (high > 4 * EM) {
      marks.push({ kind: 'picture', x: SIDE, y: y + 1.2 * EM, w: INNER, h: high, picture: image, fit: 'cover', radius: 0.6 * EM });
      y += 1.2 * EM + high;
    }
  }
  if (lead) {
    y += 1.2 * EM;
    const high = namesHigh - 1.2 * EM;
    if (shown) {
      marks.push({ kind: 'picture', x: SIDE, y, w: face, h: face, picture: shown, fit: 'cover', radius: face / 2, alt: `Photo of ${lead.name}` });
      marks.push({ kind: 'ellipse', x: SIDE, y, w: face, h: face, stroke: '#000000', strokeWidth: 0.12 * EM });
    }
    put(names.block().marks, SIDE + (shown ? face + EM : 0), y + (high - names.height) / 2);
    y += high;
  }
  const blurb = withoutMarks((o.catalogBlurb?.trim() || o.description?.trim() || '')).replace(/\s+/g, ' ').trim();
  if (blurb) {
    const style = sans(1.2);
    const line = style.size * 1.45;
    const room = Math.max(0, Math.min(image ? 4 : 8, Math.floor((boxTop - EM - y - EM) / line)));
    const lines = breakLines([{ text: blurb }], style, measure, () => ({ x: 0, width: INNER }));
    const shownLines = lines.slice(0, room);
    if (room > 0 && lines.length > room) {
      const last = lines[room - 1].pieces.map(piece => piece.text).join('');
      const cut = shorten(`${last.trimEnd()} …`, style, INNER, measure);
      shownLines[room - 1] = breakLines([{ text: cut.replace(/\s*…$/, '…') }], style, measure, () => ({ x: 0, width: INNER * 2 }))[0];
    }
    shownLines.forEach((l, i) => put(drawLine(l, i * line + standsAt(style.size, 1.45), 'left', measure), SIDE, y + EM));
  }
  if (p.theme === 'plain') marks.push({ kind: 'box', x: 0.175 * EM, y: 0.175 * EM, w: LETTER.w - 0.35 * EM, h: LETTER.h - 0.35 * EM, stroke: '#000000', strokeWidth: 0.35 * EM });
  return { ...LETTER, marks };
}
