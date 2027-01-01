/**
 * The confirmation as a letter on US Letter paper, for people who registered
 * on paper, by phone or in person, and for whoever has no email.
 *
 * Folded in three, the address shows through the window of an ordinary #10
 * window envelope: with the sheet pushed to either side of the envelope, the
 * part that always stays in sight is 0.9 to 4.4 inches from the left edge and
 * 2.5 to 3.2 inches from the top. Nothing else is printed near it.
 */
import { addressLines } from '../labels';
import type { ISODate, Person, Settings } from '../model';
import { formatCents, priceText } from '../money';
import { howToPay, mailingAddress } from '../org';
import { Pages, type Block } from '../page/flow';
import type { Run } from '../page/text';
import { LETTER, type Mark, type Measure, type Page, type TextStyle } from '../page/types';
import { shorten, standsAt, Writer } from '../page/write';
import { personName } from '../people';
import { amounts, thanks, WAITLIST_WORDS } from './confirmation';
import type { ConfirmationFacts, PlaceLine } from './facts';
import { contactWords, org } from './words';

const LEFT = 72;
const FRAME = { ...LETTER, left: LEFT, right: 72, top: 54, bottom: 50 };
const INNER = FRAME.w - FRAME.left - FRAME.right;
/** Where the address may stand. */
export const WINDOW = { left: LEFT, top: 181, width: 240, height: 47 } as const;
/** Where the letter begins: below the window, whichever way the sheet slides in the envelope. */
const BODY_TOP = 268;

/** A letter that would need a second sheet for a few lines is set a little smaller first. */
const SIZES = [12, 11.4, 10.8] as const;
interface Look { body: TextStyle; bold: TextStyle; measure: Measure }
const look = (size: number, measure: Measure): Look => ({ body: { face: 'serif', size }, bold: { face: 'serif', size, bold: true }, measure });
const SMALL: TextStyle = { face: 'serif', size: 10 };
const GREY = '#555555';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const longDate = (d: ISODate): string => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8))}, ${d.slice(0, 4)}`;

/** Words as they are: what somebody typed is not read as formatting. */
const plain = (w: Writer, text: string, style: TextStyle, opts: Parameters<Writer['runs']>[2] = {}) => {
  text.split('\n').forEach((line, i) => w.runs([{ text: line || ' ' }], style, i ? { ...opts, before: 0 } : opts));
  return w;
};

function row(label: string, value: string, strong: boolean, { body, bold, measure }: Look): Block {
  const style = strong ? bold : body;
  const w = new Writer(measure, INNER - measure(value, style) - 12);
  plain(w, label, style);
  const marks: Mark[] = [{ kind: 'text', x: INNER - measure(value, style), y: standsAt(style.size), text: value, ...style }];
  return w.add(marks).block();
}

function place(p: PlaceLine, { body, bold, measure }: Look): Block {
  const right = p.position ? `number ${p.position}` : priceText(p.priceCents);
  const room = INNER - measure(right, bold) - 14;
  const w = new Writer(measure, room);
  w.add([{ kind: 'text', x: INNER - measure(right, bold), y: standsAt(bold.size), text: right, ...bold }]);
  const title: Run[] = [{ text: [p.number, p.title].filter(Boolean).join('  '), bold: true }];
  w.runs(title, body);
  if (p.offeringCancelled) plain(w, 'This was cancelled and will not take place.', bold);
  for (const line of [p.when, p.dates && `Dates: ${p.dates}`, [p.where, p.presenters.length ? `with ${p.presenters.join(' and ')}` : ''].filter(Boolean).join(', ')]) {
    if (line) plain(w, line, body, { indent: 12 });
  }
  return w.block({ before: 6 });
}

const heading = (text: string, { bold, measure }: Look): Block => {
  const w = new Writer(measure, INNER);
  plain(w, text, { ...bold, size: 13 });
  const y = w.height + 1;
  return { ...w.add([{ kind: 'line', x1: 0, x2: INNER, y1: y, y2: y, stroke: GREY, strokeWidth: 0.75 }]).moveTo(y + 1).block(), before: 11, withNext: true };
};
const words = (text: string, { body, measure }: Look, before = 9): Block => plain(new Writer(measure, INNER), text, body).block({ before, flows: true });

/** To send back with a check, so that the office knows whose it is. */
function slip(f: ConfirmationFacts, owed: number, { bold, measure }: Look): Block {
  const w = new Writer(measure, INNER);
  const marks: Mark[] = [];
  for (let x = 0; x < INNER; x += 8) marks.push({ kind: 'line', x1: x, x2: Math.min(x + 4, INNER), y1: 5, y2: 5, stroke: GREY, strokeWidth: 0.75 });
  w.add(marks).moveTo(12);
  plain(w, 'If you pay by check, please cut here and send this part with it.', { ...SMALL, italic: true });
  const y = w.height + 4 + standsAt(bold.size);
  const amount = `Amount: ${formatCents(owed)}`;
  const code = `Code: ${f.code}`;
  const right = INNER - measure(amount, bold);
  const middle = right - measure(code, bold) - 24;
  w.add([[shorten(f.name, bold, middle - 20, measure), 0], [code, middle], [amount, right]].map(([text, x]): Mark => ({ kind: 'text', x: x as number, y, text: text as string, ...bold })));
  return w.moveTo(y + 4).block({ before: 12 });
}

export interface LetterInput {
  facts: ConfirmationFacts;
  person: Pick<Person, 'firstName' | 'lastName' | 'building' | 'unit' | 'street' | 'city' | 'state' | 'zip'>;
  settings: Settings;
  date: ISODate;
}

export function confirmationLetter(input: LetterInput, measure: Measure): Page[] {
  const first = setLetter(input, look(SIZES[0], measure));
  for (const size of SIZES) {
    const pages = setLetter(input, look(size, measure));
    if (pages.length < Math.max(2, first.length)) return pages;
  }
  return first;
}

function setLetter({ facts: f, person, settings, date }: LetterInput, t: Look): Page[] {
  const { body, bold, measure } = t;
  const school = org(settings);
  const pages = new Pages(FRAME);
  pages.newPage();
  const first = pages.pages[0].marks;
  const put = (text: string, x: number, y: number, style: TextStyle) => first.push({ kind: 'text', x, y, text, ...style });

  // The sender, top left, where a second window would show it.
  school.lines.forEach((line, i) => put(shorten(line, i ? SMALL : { ...bold, size: 13 }, 330, measure), LEFT, 54 + i * 13.5, i ? SMALL : { ...bold, size: 13 }));

  // Beside it, where no window is.
  [longDate(date), `Confirmation code: ${f.code}`].forEach((line, i) => {
    const style = i ? bold : body;
    put(line, FRAME.w - FRAME.right - measure(line, style), 54 + i * 15, style);
  });

  const address = [personName(person), ...addressLines(person)];
  const step = WINDOW.height / Math.max(4, address.length);
  const size = Math.min(11.2, step / 1.05);
  address.forEach((line, i) => {
    const style = { ...body, size };
    put(shorten(line, style, WINDOW.width, measure), WINDOW.left, WINDOW.top + size * 0.78 + i * step, style);
  });
  // Where to fold, in the margin.
  for (const y of [264, 528]) first.push({ kind: 'line', x1: 20, x2: 30, y1: y, y2: y, stroke: '#aaaaaa', strokeWidth: 0.5 });

  const owed = f.balanceCents ?? f.chargedCents;
  const byCheck = owed > 0 && !!mailingAddress(settings.org);
  const blocks: Block[] = [
    words(`Dear ${f.name},`, t),
    words(f.places.length ? thanks(f.source, f.school) : `Thank you for registering with ${f.school}. What you chose is full at the moment, and you are on the waitlist.`, t),
    ...(f.places.length ? [heading('You have a place in', t), ...f.places.map(p => place(p, t))] : []),
    ...(f.waiting.length ? [heading('You are on the waitlist for', t), words(WAITLIST_WORDS, t, 4), ...f.waiting.map(p => place(p, t))] : []),
    ...(f.places.length && (f.chargedCents > 0 || f.paidCents)
      ? [heading('What it costs', t), ...amounts(f).map((a, i) => ({ ...row(a.label, a.value, !!a.strong, t), before: i ? 1 : 5 }))] : []),
    ...(f.pay.length ? [words((byCheck ? howToPay(settings.org, owed) : f.pay).join(' '), t)] : []),
    ...(f.note ? [words(f.note, t)] : []),
    words(`Questions, or a change? Please ${contactWords(settings, false)}.`.replace(/\((\d{3})\) /g, '($1)\u00a0'), t),
    { ...signature(settings, t), before: 12 },
    ...(byCheck ? [slip(f, owed, t)] : []),
  ];
  // The letter itself begins under the window.
  pages.add([{ marks: [], height: BODY_TOP - FRAME.top }, ...blocks]);
  const all = pages.pages;
  if (all.length > 1) {
    all.forEach((p, i) => {
      const text = `${f.name}, ${f.code}, page ${i + 1} of ${all.length}`;
      p.marks.push({ kind: 'text', x: FRAME.w - FRAME.right - measure(text, SMALL), y: FRAME.h - 30, text, ...SMALL, color: GREY });
    });
  }
  return all;
}

function signature(settings: Settings, { body, measure }: Look): Block {
  const w = new Writer(measure, INNER);
  plain(w, 'Sincerely,', body);
  const by = settings.communications.signedBy?.trim();
  // Room to sign by hand.
  w.moveTo(w.height + (by ? 24 : 4));
  plain(w, [by, org(settings).name].filter(Boolean).join('\n'), body);
  return w.block();
}

