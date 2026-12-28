/**
 * A report as a PDF file, US Letter: heading, figures, charts drawn as shapes
 * (sharp at any size), and tables whose heading is repeated on every page.
 * This file is large, so it is loaded only when somebody asks for a PDF.
 */
import { jsPDF } from 'jspdf';
import { autoTable, type CellDef, type RowInput } from 'jspdf-autotable';
import { formatMoment, formatValue, isNumeric } from '../core/reports/format';
import { drawChart, RADIUS, type Measure, type Shape } from '../core/reports/scene';
import type { ChartSpec, ReportDoc, ReportSection, ReportTable, ValueType } from '../core/reports/types';
import bold from './fonts/Inter-Bold.ttf?inline';
import regular from './fonts/Inter-Regular.ttf?inline';

const FONT = 'Inter';
const PORTRAIT = { w: 612, h: 792 };
const SIDE = 45;
const TOP = 48;
const FOOT = 48;
/** A pixel of a chart in points. */
const PX = 0.72;
const INK = '#191919';
const SOFT = '#4b5563';
const RULE = '#d1d5db';

const base64 = (address: string) => address.slice(address.indexOf(',') + 1);

/** Characters the built-in letters do not have would come out as empty boxes or nothing: spaces of odd widths become plain ones. */
const clean = (s: string) => s.replace(/[\u2000-\u200a\u202f\u00a0]/g, ' ').replace(/[\u200b-\u200d\ufeff]/g, '');

type Ink = { size?: number; bold?: boolean; color?: string };

class Pages {
  readonly pdf: jsPDF;
  readonly w: number;
  readonly h: number;
  y = TOP;

  constructor(landscape: boolean) {
    this.pdf = new jsPDF({ unit: 'pt', format: 'letter', orientation: landscape ? 'landscape' : 'portrait', compress: true });
    this.pdf.addFileToVFS('Inter-Regular.ttf', base64(regular));
    this.pdf.addFont('Inter-Regular.ttf', FONT, 'normal');
    this.pdf.addFileToVFS('Inter-Bold.ttf', base64(bold));
    this.pdf.addFont('Inter-Bold.ttf', FONT, 'bold');
    this.w = landscape ? PORTRAIT.h : PORTRAIT.w;
    this.h = landscape ? PORTRAIT.w : PORTRAIT.h;
  }

  get inner() { return this.w - 2 * SIDE; }
  get bottom() { return this.h - FOOT; }

  ink({ size = 10, bold: b = false, color = INK }: Ink) {
    this.pdf.setFont(FONT, b ? 'bold' : 'normal').setFontSize(size).setTextColor(color);
  }

  width(text: string, size: number, b = false): number {
    this.pdf.setFont(FONT, b ? 'bold' : 'normal').setFontSize(size);
    return this.pdf.getTextWidth(clean(text));
  }

  /** Starts a new page unless this much room is left. */
  room(height: number) {
    if (this.y + height > this.bottom && this.y > TOP) { this.pdf.addPage(); this.y = TOP; }
  }

  paragraph(text: string, ink: Ink, after = 4) {
    this.ink(ink);
    const size = ink.size ?? 10;
    for (const line of this.pdf.splitTextToSize(clean(text), this.inner) as string[]) {
      this.room(size * 1.4);
      this.ink(ink);
      this.pdf.text(line, SIDE, this.y + size);
      this.y += size * 1.4;
    }
    this.y += after;
  }
}

// ── Charts ──────────────────────────────────────────────────────────────────

/** A block with rounded corners at one end, as a path. */
function block(p: jsPDF, s: Extract<Shape, { kind: 'rect' }>, x0: number, y0: number, px: number) {
  const x = x0 + s.x * px; const y = y0 + s.y * px; const w = s.w * px; const h = s.h * px;
  p.setFillColor(s.fill);
  const r = Math.min(RADIUS * px, w / (s.round === 'all' ? 2 : 1), h / 2, s.round === 'top' || s.round === 'bottom' ? h : Infinity);
  if (s.round === 'none' || r <= 0.2) { p.rect(x, y, w, h, 'F'); return; }
  const tl = s.round === 'all' || s.round === 'left' || s.round === 'top' ? r : 0;
  const tr = s.round === 'all' || s.round === 'right' || s.round === 'top' ? r : 0;
  const br = s.round === 'all' || s.round === 'right' || s.round === 'bottom' ? r : 0;
  const bl = s.round === 'all' || s.round === 'left' || s.round === 'bottom' ? r : 0;
  const k = 0.4477; // how far a curve's handle stays from the corner
  const steps: number[][] = [];
  steps.push([w - tl - tr, 0]);
  if (tr) steps.push([tr * (1 - k), 0, tr, tr * k, tr, tr]);
  steps.push([0, h - tr - br]);
  if (br) steps.push([0, br * (1 - k), -br * k, br, -br, br]);
  steps.push([-(w - br - bl), 0]);
  if (bl) steps.push([-bl * (1 - k), 0, -bl, -bl * k, -bl, -bl]);
  steps.push([0, -(h - bl - tl)]);
  if (tl) steps.push([0, -tl * (1 - k), tl * k, -tl, tl, -tl]);
  p.lines(steps, x + tl, y, [1, 1], 'F', true);
}

function shapes(pages: Pages, list: readonly Shape[], x0: number, y0: number, px: number) {
  const p = pages.pdf;
  for (const s of list) {
    if (s.kind === 'rect') block(p, s, x0, y0, px);
    else if (s.kind === 'line') { p.setDrawColor(s.stroke).setLineWidth(s.width * px); p.line(x0 + s.x1 * px, y0 + s.y1 * px, x0 + s.x2 * px, y0 + s.y2 * px); }
    else if (s.kind === 'path') {
      p.setDrawColor(s.stroke).setLineWidth(s.width * px).setLineJoin('round').setLineCap('round');
      const steps = s.points.slice(1).map((q, i) => [(q.x - s.points[i].x) * px, (q.y - s.points[i].y) * px]);
      p.lines(steps, x0 + s.points[0].x * px, y0 + s.points[0].y * px, [1, 1], 'S', false);
      p.setLineCap('butt');
    } else if (s.kind === 'dot') {
      p.setFillColor(s.ring).circle(x0 + s.x * px, y0 + s.y * px, (s.r + 2) * px, 'F');
      p.setFillColor(s.fill).circle(x0 + s.x * px, y0 + s.y * px, s.r * px, 'F');
    } else {
      pages.ink({ size: s.size * px, bold: s.bold, color: s.fill });
      p.text(clean(s.text), x0 + s.x * px, y0 + s.y * px, { align: s.anchor === 'middle' ? 'center' : s.anchor === 'end' ? 'right' : 'left' });
    }
  }
}

/** The chart and its size in points. A long list of bars can be taller than a page: it is then made smaller as a whole. */
function planChart(pages: Pages, spec: ChartSpec) {
  const measure: Measure = (text, size, b) => pages.width(text, size * PX, b) / PX;
  const scene = drawChart(spec, pages.inner / PX, measure);
  return { scene, px: PX * Math.min(1, (pages.bottom - TOP - 90) / (scene.height * PX)) };
}

function chart(pages: Pages, spec: ChartSpec) {
  const { scene, px } = planChart(pages, spec);
  pages.room(scene.height * px + 24);
  pages.paragraph(spec.title, { size: 10.5, bold: true }, 6);
  shapes(pages, scene.shapes, SIDE, pages.y, px);
  pages.y += scene.height * px + 6;
  if (spec.note) pages.paragraph(spec.note, { size: 8.5, color: SOFT }, 6);
  pages.y += 8;
}

// ── Tables ──────────────────────────────────────────────────────────────────

const TEXT = 9;
const PAD = 5;
const show = (v: ReportTable['rows'][number][number], t: ValueType) => clean(formatValue(v, t));

interface Widths { least: number[]; best: number[] }

function widths(pages: Pages, table: ReportTable): Widths {
  const word = (s: string, b: boolean) => Math.max(0, ...s.split(/[\s/]+/).map(w => pages.width(w.slice(0, 24), TEXT, b)));
  const least: number[] = [];
  const best: number[] = [];
  table.columns.forEach((c, i) => {
    const long = c.type === 'longtext';
    const cells = table.rows.map(r => show(r[i], c.type));
    const total = table.total ? pages.width(show(table.total[i], c.type), TEXT, true) : 0;
    // Numbers, dates and times stay in one piece.
    const whole = isNumeric(c.type) || c.type === 'date' || c.type === 'time';
    const widest = Math.max(whole ? total : 0, ...cells.map(t => pages.width(t.slice(0, 160), TEXT)));
    const a = Math.max(word(c.label, true), whole ? widest : long ? Math.min(widest, 130) : Math.min(Math.max(0, ...cells.map(t => word(t, false))), 120)) + 2 * PAD;
    least.push(a);
    best.push(Math.max(a, Math.min(Math.max(widest, Math.min(pages.width(c.label, TEXT, true), 90)), long ? 300 : 210) + 2 * PAD));
  });
  return { least, best };
}

const sum = (list: readonly number[]) => list.reduce((n, x) => n + x, 0);

function fitted({ least, best }: Widths, room: number): number[] {
  if (sum(best) <= room) return best;
  const spare = room - sum(least);
  const wish = sum(best) - sum(least);
  return least.map((a, i) => a + (wish > 0 ? (spare * (best[i] - a)) / wish : 0));
}

function grid(pages: Pages, table: ReportTable, w: number[]) {
  const align = (t: ValueType) => (isNumeric(t) ? 'right' as const : 'left' as const);
  const body: RowInput[] = table.rows.map(r => r.map((v, i) => show(v, table.columns[i].type)));
  const foot = table.total && [table.total.map((v, i): CellDef => ({ content: show(v, table.columns[i].type), styles: { halign: align(table.columns[i].type) } }))];
  autoTable(pages.pdf, {
    startY: pages.y,
    margin: { left: SIDE, right: SIDE, top: TOP, bottom: FOOT },
    tableWidth: sum(w),
    head: [table.columns.map((c): CellDef => ({ content: clean(c.label), styles: { halign: align(c.type) } }))],
    body, foot: foot || undefined, showFoot: 'lastPage',
    theme: 'plain',
    styles: { font: FONT, fontSize: TEXT, cellPadding: { top: 4, bottom: 4, left: PAD, right: PAD }, textColor: INK, valign: 'top', overflow: 'linebreak', lineColor: RULE, lineWidth: { bottom: 0.5 } },
    headStyles: { fontStyle: 'bold', fillColor: '#eef2f7', valign: 'bottom', lineColor: '#9ca3af', lineWidth: { bottom: 0.8 } },
    footStyles: { fontStyle: 'bold', lineColor: '#9ca3af', lineWidth: { top: 0.8 } },
    columnStyles: Object.fromEntries(table.columns.map((c, i) => [i, { cellWidth: w[i], halign: align(c.type) }])),
    rowPageBreak: 'avoid',
  });
  pages.y = (pages.pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14;
}

/** More columns than a page is wide: every line becomes a small list of headings and values. */
function cards(pages: Pages, table: ReportTable) {
  const label = Math.min(150, Math.max(...table.columns.map(c => pages.width(c.label, TEXT, true))) + 2 * PAD);
  const lines = table.total ? [...table.rows, table.total] : table.rows;
  lines.forEach((r, n) => {
    const filled = table.columns.map((c, i) => ({ c, text: show(r[i], c.type) })).filter(x => x.text !== '');
    if (!filled.length) return;
    const isTotal = n === table.rows.length;
    pages.room(60);
    autoTable(pages.pdf, {
      startY: pages.y, margin: { left: SIDE, right: SIDE, top: TOP, bottom: FOOT }, theme: 'plain',
      body: filled.map((x, i): RowInput => [
        { content: clean(x.c.label), styles: { fontStyle: 'bold', textColor: i === 0 && !isTotal ? INK : SOFT } },
        { content: x.text, styles: { fontStyle: i < 2 || isTotal ? 'bold' : 'normal' } },
      ]),
      styles: { font: FONT, fontSize: TEXT, cellPadding: { top: 2, bottom: 2, left: PAD, right: PAD }, textColor: INK, valign: 'top', overflow: 'linebreak' },
      columnStyles: { 0: { cellWidth: label }, 1: { cellWidth: pages.inner - label } },
      didDrawPage: () => undefined,
    });
    pages.y = (pages.pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5;
    pages.pdf.setDrawColor(RULE).setLineWidth(0.5).line(SIDE, pages.y, SIDE + pages.inner, pages.y);
    pages.y += 7;
  });
}

function table(pages: Pages, t: ReportTable) {
  const w = widths(pages, t);
  if (sum(w.least) > pages.inner) cards(pages, t); else grid(pages, t, fitted(w, pages.inner));
}

// ── Figures ─────────────────────────────────────────────────────────────────

function figures(pages: Pages, list: NonNullable<ReportDoc['figures']>) {
  const across = Math.min(list.length, pages.w > pages.h ? 6 : 3);
  const w = pages.inner / across;
  for (let i = 0; i < list.length; i += across) {
    pages.room(58);
    list.slice(i, i + across).forEach((f, k) => {
      const x = SIDE + k * w;
      pages.ink({ size: 9, color: SOFT }); pages.pdf.text(clean(f.label), x, pages.y + 9);
      pages.ink({ size: 17, bold: true }); pages.pdf.text(show(f.value, f.type), x, pages.y + 28);
      if (f.hint) { pages.ink({ size: 8.5, color: SOFT }); pages.pdf.text(clean(f.hint), x, pages.y + 41); }
    });
    pages.y += 58;
  }
  pages.y += 6;
}

function section(pages: Pages, s: ReportSection) {
  // A heading never stands alone at the foot of a page: the first chart, or the first lines of the table, follow it.
  if (s.title) {
    const first = s.table.rows.length ? s.charts?.[0] : undefined;
    const plan = first && planChart(pages, first);
    pages.room(plan ? Math.min(plan.scene.height * plan.px + 80, pages.bottom - TOP) : 110);
    pages.paragraph(s.title, { size: 13, bold: true }, 2);
  }
  if (s.note) pages.paragraph(s.note, { size: 8.5, color: SOFT }, 6);
  if (s.table.rows.length) {
    for (const c of s.charts ?? []) chart(pages, c);
    table(pages, s.table);
  } else pages.paragraph(s.empty ?? 'There is nothing to show.', { size: 10 }, 10);
}

// ── The document ────────────────────────────────────────────────────────────

/** Upright unless a table is a tight fit that way. */
function wantsLandscape(doc: ReportDoc): boolean {
  const upright = new Pages(false);
  return doc.sections.some(s => {
    const w = widths(upright, s.table);
    const wide = PORTRAIT.h - 2 * SIDE;
    return sum(w.least) <= wide && (sum(w.least) > upright.inner || sum(w.best) > upright.inner * 1.35);
  });
}

export function reportPdf(doc: ReportDoc): Uint8Array {
  const pages = new Pages(wantsLandscape(doc));
  const { pdf } = pages;
  pdf.setProperties({ title: doc.title, author: doc.school, creator: 'Schola' }).setLanguage('en-US');

  if (doc.school) pages.paragraph(doc.school, { size: 10, color: SOFT }, 2);
  pages.paragraph(doc.title, { size: 19, bold: true }, 4);
  for (const c of doc.covers) pages.paragraph(c, { size: 10, color: SOFT }, 0);
  pages.y += 12;
  if (doc.figures?.length) figures(pages, doc.figures);
  for (const s of doc.sections) section(pages, s);
  if (doc.notes.length) {
    pages.room(40);
    pages.paragraph('Notes', { size: 10, bold: true }, 2);
    for (const n of doc.notes) pages.paragraph(n, { size: 8.5, color: SOFT }, 2);
  }

  const total = pdf.getNumberOfPages();
  const made = `Made ${formatMoment(doc.madeAt)} with Schola`;
  for (let i = 1; i <= total; i++) {
    pdf.setPage(i);
    pages.ink({ size: 8, color: SOFT });
    pdf.text(clean(made), SIDE, pages.h - 26);
    pdf.text(`Page ${i} of ${total}`, pages.w - SIDE, pages.h - 26, { align: 'right' });
    if (i > 1) pdf.text(clean(doc.title), pages.w / 2, pages.h - 26, { align: 'center', maxWidth: pages.inner * 0.4 });
  }
  return new Uint8Array(pdf.output('arraybuffer'));
}
