/**
 * Draws a chart as plain shapes (bars, lines, text at fixed places). The
 * screen shows them as SVG and the PDF draws the same shapes, so that a printed
 * chart looks like the one on the screen. All sizes are in pixels.
 */
import { formatValue } from './format';
import type { ChartSpec, ValueType } from './types';

/**
 * Eight colors in a fixed order, checked for color blindness between
 * neighbors. Never more: whatever is over goes together in gray.
 */
export const SERIES_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'] as const;
export const OTHERS_COLOR = '#8c8c8c';
const INK = '#191919';
const INK_SOFT = '#4b5563';
const GRID = '#e5e7eb';
const AXIS = '#9ca3af';
const SURFACE = '#ffffff';

export const colorOf = (name: string, i: number): string => (name === 'All others' ? OTHERS_COLOR : SERIES_COLORS[i % SERIES_COLORS.length]);
/** Text on a colored block: white or near-black, by how light the block is. */
export const inkOn = (fill: string): string => (fill === '#257de0' || fill === '#008a17' || fill === '#6a4ce2' ? '#ffffff' : INK);

export type Shape =
  | { kind: 'rect'; x: number; y: number; w: number; h: number; fill: string; round: 'none' | 'right' | 'left' | 'top' | 'bottom' | 'all' }
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; stroke: string; width: number }
  | { kind: 'path'; points: { x: number; y: number }[]; stroke: string; width: number }
  | { kind: 'dot'; x: number; y: number; r: number; fill: string; ring: string }
  | { kind: 'text'; x: number; y: number; text: string; size: number; fill: string; anchor: 'start' | 'middle' | 'end'; bold?: boolean };

/** Where the pointer shows the figures of one category. */
export interface Spot { x: number; y: number; w: number; h: number; title: string; rows: { name: string; value: string; color: string }[]; at: { x: number; y: number } }
export interface Scene { width: number; height: number; shapes: Shape[]; spots: Spot[] }
/** Width of a text in pixels. */
export type Measure = (text: string, size: number, bold?: boolean) => number;

/** Good enough where nothing can measure text. */
export const roughMeasure: Measure = (text, size, bold) => text.length * size * (bold ? 0.6 : 0.56);

const SIZE = 14;
const LINE = 18;
const RADIUS = 4;
export { RADIUS };

// ── Scales ──────────────────────────────────────────────────────────────────

/** Round steps for an axis from lo to hi, both ends on a step; money in whole dollars, counts in whole numbers. */
export function axisTicks(lo: number, hi: number, type: ValueType, about = 5): number[] {
  const unit = type === 'money' ? 100 : 1;
  const a = Math.min(0, lo) / unit;
  const b = Math.max(0, hi) / unit;
  const span = b - a || (type === 'percent' ? 1 : 1);
  const raw = span / about;
  const power = 10 ** Math.floor(Math.log10(raw));
  let step = [1, 2, 2.5, 5, 10].map(m => m * power).find(s => s >= raw * 0.999) ?? power * 10;
  if (type === 'count' || type === 'money') step = Math.max(1, step === 2.5 ? 5 : step);
  const out: number[] = [];
  const from = Math.floor(a / step + 1e-9);
  const to = Math.max(Math.ceil(b / step - 1e-9), from + 1);
  for (let i = from; i <= to; i++) out.push(Math.round(i * step * 1e6) / 1e6 * unit);
  return out;
}

export function tickLabels(ticks: readonly number[], type: ValueType): string[] {
  const unit = type === 'money' ? 100 : 1;
  const big = Math.max(...ticks.map(t => Math.abs(t / unit))) >= 10000;
  return ticks.map(t => {
    if (type === 'percent') return `${Math.round(t * 1000) / 10}%`;
    const v = t / unit;
    const text = big ? (v === 0 ? '0' : Math.abs(v) >= 1e6 ? `${round1(v / 1e6)}M` : `${round1(v / 1000)}K`) : Math.abs(v).toLocaleString('en-US');
    const plain = big ? text.replace('-', '') : text;
    return `${v < 0 ? '-' : ''}${type === 'money' ? '$' : ''}${plain}`;
  });
}
const round1 = (n: number) => String(Math.round(n * 10) / 10);

/** One short number beside a bar. */
export function shortValue(v: number, type: ValueType): string {
  if (type === 'money' && Math.abs(v) >= 100_000) return formatValue(Math.round(v / 100) * 100, 'money').replace(/\.00$/, '');
  return type === 'money' ? formatValue(v, 'money').replace(/\.00$/, '') : formatValue(v, type);
}

// ── Text ────────────────────────────────────────────────────────────────────

/** Breaks a text into at most `lines` lines of a width; what does not fit ends in "…". */
export function wrap(text: string, width: number, lines: number, measure: Measure, size = SIZE): string[] {
  const out: string[] = [];
  let line = '';
  const words = text.split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (measure(next, size) <= width) { line = next; continue; }
    if (line && out.length < lines - 1) { out.push(line); line = words[i]; if (measure(line, size) <= width) continue; }
    else line = next;
    if (out.length < lines - 1 && i < words.length - 1 && measure(line, size) <= width) continue;
    line = shorten([line, ...words.slice(i + 1)].join(' '), width, measure, size);
    break;
  }
  if (line) out.push(line);
  return out;
}

export function shorten(text: string, width: number, measure: Measure, size = SIZE): string {
  if (measure(text, size) <= width) return text;
  let end = text.length;
  while (end > 1 && measure(`${text.slice(0, end).trimEnd()}…`, size) > width) end--;
  return `${text.slice(0, end).trimEnd()}…`;
}

const longestWord = (text: string, measure: Measure) => Math.max(...text.split(/\s+/).map(w => measure(w, SIZE)));

// ── Putting it together ─────────────────────────────────────────────────────

class Canvas {
  shapes: Shape[] = [];
  spots: Spot[] = [];
  text(x: number, y: number, text: string, opts: Partial<Extract<Shape, { kind: 'text' }>> = {}) {
    this.shapes.push({ kind: 'text', x, y, text, size: SIZE, fill: INK_SOFT, anchor: 'start', ...opts });
  }
  line(x1: number, y1: number, x2: number, y2: number, stroke: string, width = 1) { this.shapes.push({ kind: 'line', x1, y1, x2, y2, stroke, width }); }
  rect(x: number, y: number, w: number, h: number, fill: string, round: Extract<Shape, { kind: 'rect' }>['round']) {
    if (w > 0 && h > 0) this.shapes.push({ kind: 'rect', x, y, w, h, fill, round });
  }
}

/** Names of the series with their colors; returns the height used. */
function legend(c: Canvas, names: { name: string; color: string; extra?: string }[], width: number, top: number, measure: Measure): number {
  let x = 0;
  let y = top;
  for (const n of names) {
    const label = shorten(n.extra ? `${n.name}, ${n.extra}` : n.name, width - 20, measure);
    const w = 18 + measure(label, SIZE) + 18;
    if (x > 0 && x + w - 18 > width) { x = 0; y += LINE + 4; }
    c.rect(x, y + 3, 12, 12, n.color, 'all');
    c.text(x + 18, y + 14, label, { fill: INK });
    x += w;
  }
  return y - top + LINE + 10;
}

export function drawChart(spec: ChartSpec, width: number, measure: Measure = roughMeasure): Scene {
  const c = new Canvas();
  const names = spec.series.map((s, i) => ({ name: s.name, color: colorOf(s.name, i) }));
  if (spec.kind === 'share') return share(spec, width, measure, c);
  const top = names.length > 1 ? legend(c, names, width, 0, measure) : 4;
  const height = spec.kind === 'line' ? lines(spec, width, top, measure, c)
    : spec.kind === 'bar' || !columnsFit(spec, width, measure) ? bars(spec, width, top, measure, c) : columns(spec, width, top, measure, c);
  return { width, height, shapes: c.shapes, spots: c.spots };
}

const tipRows = (spec: ChartSpec, i: number) => spec.series.map((s, k) => ({ name: s.name, value: s.values[i] === null ? '—' : formatValue(s.values[i], spec.type), color: colorOf(s.name, k) }));

function extent(spec: ChartSpec): [number, number] {
  const stacked = spec.kind === 'stacked';
  const values = stacked ? spec.categories.map((_, i) => spec.series.reduce((n, s) => n + (s.values[i] ?? 0), 0)) : spec.series.flatMap(s => s.values).filter((v): v is number => v !== null);
  return [Math.min(0, ...values), Math.max(0, ...values)];
}

// ── Bars from left to right ─────────────────────────────────────────────────

function bars(spec: ChartSpec, width: number, top: number, measure: Measure, c: Canvas): number {
  const stacked = spec.kind === 'stacked';
  const k = stacked ? 1 : spec.series.length;
  const thick = k === 1 ? 18 : k <= 3 ? 14 : 10;
  const labelled = stacked || k <= 3;
  const [lo, hi] = extent(spec);

  const wanted = Math.max(...spec.categories.map(t => measure(t, SIZE)));
  const labelWidth = Math.min(Math.ceil(wanted) + 2, Math.floor(width * 0.4));
  const total = (i: number) => spec.series.reduce((n, s) => n + (s.values[i] ?? 0), 0);
  const ends = labelled ? Math.max(0, ...spec.categories.flatMap((_, i) => (stacked ? [total(i)] : spec.series.map(s => s.values[i] ?? 0)).map(v => measure(shortValue(v, spec.type), SIZE)))) + 8 : 6;
  const left = labelWidth + 12 + (lo < 0 ? ends : 0);
  const right = Math.max(left + 40, width - ends);
  const ticks = axisTicks(lo, hi, spec.type, Math.max(2, Math.floor((right - left) / 90)));
  const from = labelled ? lo : ticks[0];
  const to = (labelled ? hi : ticks[ticks.length - 1]) || 1;
  const x = (v: number) => left + ((v - from) / (to - from)) * (right - left);

  const wrapped = spec.categories.map(t => wrap(t, labelWidth, 2, measure));
  const rows = wrapped.map(w => Math.max(k * thick + (k - 1) * 2, w.length * LINE) + 12);
  const bottom = top + rows.reduce((n, h) => n + h, 0);
  if (!labelled) {
    const words = tickLabels(ticks, spec.type);
    ticks.forEach((t, i) => { c.line(x(t), top, x(t), bottom, GRID); c.text(x(t), bottom + 16, words[i], { anchor: 'middle' }); });
  }
  let y = top;
  spec.categories.forEach((title, i) => {
    const h = rows[i];
    const mid = y + h / 2;
    wrapped[i].forEach((t, n) => c.text(labelWidth, mid - (wrapped[i].length * LINE) / 2 + n * LINE + 13, t, { anchor: 'end', fill: INK }));
    let by = mid - (k * thick + (k - 1) * 2) / 2;
    if (stacked) {
      let at = x(0);
      spec.series.forEach((s, n) => {
        const w = x(s.values[i] ?? 0) - x(0);
        const last = spec.series.slice(n + 1).every(o => !(o.values[i] ?? 0));
        c.rect(at, by, Math.max(0, w - (last ? 0 : 2)), thick, colorOf(s.name, n), last ? 'right' : 'none');
        at += w;
      });
      c.text(at + 6, mid + 5, shortValue(total(i), spec.type), { fill: INK });
    } else {
      spec.series.forEach((s, n) => {
        const v = s.values[i];
        if (v !== null) {
          const a = Math.min(x(0), x(v)); const w = Math.abs(x(v) - x(0));
          c.rect(a, by, w, thick, colorOf(s.name, n), v < 0 ? 'left' : 'right');
          if (labelled) c.text(v < 0 ? a - 6 : a + w + 6, by + thick / 2 + 5, shortValue(v, spec.type), { fill: INK, anchor: v < 0 ? 'end' : 'start' });
        }
        by += thick + 2;
      });
    }
    c.spots.push({ x: 0, y, w: width, h, title, rows: tipRows(spec, i), at: { x: Math.min(width - 20, left + 20), y: y + h } });
    y += h;
  });
  c.line(x(0), top, x(0), bottom, AXIS);
  return bottom + (labelled ? 4 : 24);
}

// ── Columns from bottom to top ──────────────────────────────────────────────

const PLOT = 220;

function yAxis(spec: ChartSpec, width: number, top: number, measure: Measure, c: Canvas) {
  const ticks = axisTicks(...extent(spec), spec.type, 4);
  const words = tickLabels(ticks, spec.type);
  const left = Math.ceil(Math.max(...words.map(w => measure(w, SIZE)))) + 10;
  const plotTop = top + 20;
  const y = (v: number) => plotTop + PLOT - ((v - ticks[0]) / (ticks[ticks.length - 1] - ticks[0])) * PLOT;
  return {
    left, y, bottom: plotTop + PLOT,
    draw: (right = width) => ticks.forEach((t, i) => { c.line(left, y(t), right, y(t), t === 0 ? AXIS : GRID); c.text(left - 8, y(t) + 5, words[i], { anchor: 'end' }); }),
  };
}

const slot = (spec: ChartSpec, width: number) => (width - 60) / Math.max(1, spec.categories.length);
/** The names under the columns can be read, in two lines, and the columns are not slivers. */
function columnsFit(spec: ChartSpec, width: number, measure: Measure): boolean {
  const w = slot(spec, width);
  const k = spec.kind === 'stacked' ? 1 : spec.series.length;
  if (w < k * 8 + 8) return false;
  return isTimeline(spec) || spec.categories.every(t => longestWord(t, measure) <= w - 6 && wrap(t, w - 6, 2, measure).join(' ') === t.split(/\s+/).join(' '));
}
/** Days, months, years, weeks: some of the names may be left out without harm. */
const isTimeline = (spec: ChartSpec) => spec.categories.length > 6 && spec.categories.every(t => /^(\d{1,4}|Q\d \d{4}|[A-Z][a-z]{2} \d{4}|[A-Z][a-z]{2} \d{1,2}, \d{4}|Week of .+|\d{4}–\d{2})$/.test(t));

function under(spec: ChartSpec, centers: number[], w: number, width: number, bottom: number, measure: Measure, c: Canvas): number {
  const timeline = isTimeline(spec) || spec.kind === 'line';
  const wide = Math.max(...spec.categories.map(t => measure(t, SIZE)));
  const step = timeline ? Math.max(1, Math.ceil((Math.min(wide, 110) + 24) / w)) : 1;
  let deep = 1;
  spec.categories.forEach((t, i) => {
    if (i % step) return;
    const lines = wrap(t, Math.max(w * step - 6, 40), 2, measure);
    deep = Math.max(deep, lines.length);
    // The first and last names stay inside the picture.
    lines.forEach((l, n) => {
      const half = measure(l, SIZE) / 2;
      c.text(Math.max(half, Math.min(width - half, centers[i])), bottom + 18 + n * LINE, l, { anchor: 'middle' });
    });
  });
  return bottom + 10 + deep * LINE;
}

function columns(spec: ChartSpec, width: number, top: number, measure: Measure, c: Canvas): number {
  const stacked = spec.kind === 'stacked';
  const axis = yAxis(spec, width, top, measure, c);
  axis.draw();
  const w = (width - axis.left) / spec.categories.length;
  const k = stacked ? 1 : spec.series.length;
  const thick = Math.min(24, Math.floor((w - 8) / k) - 2);
  const centers = spec.categories.map((_, i) => axis.left + w * (i + 0.5));
  const zero = axis.y(0);
  spec.categories.forEach((title, i) => {
    let x = centers[i] - (k * thick + (k - 1) * 2) / 2;
    if (stacked) {
      let at = zero;
      spec.series.forEach((s, n) => {
        const h = zero - axis.y(s.values[i] ?? 0);
        const last = spec.series.slice(n + 1).every(o => !(o.values[i] ?? 0));
        c.rect(x, at - h + (last ? 0 : 2), thick, h - (last ? 0 : 2), colorOf(s.name, n), last ? 'top' : 'none');
        at -= h;
      });
      const total = spec.series.reduce((n, s) => n + (s.values[i] ?? 0), 0);
      const label = shortValue(total, spec.type);
      if (measure(label, SIZE) <= w) c.text(centers[i], at - 6, label, { anchor: 'middle', fill: INK });
    } else {
      spec.series.forEach((s, n) => {
        const v = s.values[i];
        if (v !== null) {
          const y = axis.y(v);
          c.rect(x, Math.min(y, zero), thick, Math.abs(zero - y), colorOf(s.name, n), v < 0 ? 'bottom' : 'top');
          const label = shortValue(v, spec.type);
          if (k === 1 && measure(label, SIZE) <= w - 2) c.text(x + thick / 2, v < 0 ? y + 16 : y - 6, label, { anchor: 'middle', fill: INK });
        }
        x += thick + 2;
      });
    }
    c.spots.push({ x: axis.left + w * i, y: top, w, h: axis.bottom - top + 40, title, rows: tipRows(spec, i), at: { x: centers[i], y: top + 20 } });
  });
  return under(spec, centers, w, width, axis.bottom, measure, c);
}

// ── Lines ───────────────────────────────────────────────────────────────────

function lines(spec: ChartSpec, width: number, top: number, measure: Measure, c: Canvas): number {
  const axis = yAxis(spec, width, top, measure, c);
  const ends = spec.series.map((s, k) => {
    const last = s.values.reduce<number>((at, v, i) => (v !== null ? i : at), -1);
    return { name: s.name, k, last, value: last >= 0 ? s.values[last]! : 0 };
  }).filter(e => e.last >= 0);
  // The latest figure stands at the end of each line when those do not run into each other.
  const apart = ends.every((a, i) => ends.every((b, j) => i === j || a.last !== b.last || Math.abs(axis.y(a.value) - axis.y(b.value)) >= LINE));
  const room = Math.max(...ends.map(e => measure(shortValue(e.value, spec.type), SIZE)), 0) + 14;
  const right = width - room;
  axis.draw(right);
  const n = spec.categories.length;
  const w = (right - axis.left) / Math.max(1, n);
  const centers = spec.categories.map((_, i) => axis.left + w * (i + 0.5));
  spec.series.forEach((s, k) => {
    const color = colorOf(s.name, k);
    let run: { x: number; y: number }[] = [];
    const flush = () => { if (run.length > 1) c.shapes.push({ kind: 'path', points: run, stroke: color, width: 2 }); run = []; };
    s.values.forEach((v, i) => { if (v === null) flush(); else run.push({ x: centers[i], y: axis.y(v) }); });
    flush();
  });
  for (const s of spec.series.map((x, k) => ({ x, k }))) {
    s.x.values.forEach((v, i) => {
      if (v !== null && (n <= 12 || ends.some(e => e.k === s.k && e.last === i))) c.shapes.push({ kind: 'dot', x: centers[i], y: axis.y(v), r: 4, fill: colorOf(s.x.name, s.k), ring: SURFACE });
    });
  }
  if (apart) for (const e of ends) c.text(centers[e.last] + 9, axis.y(e.value) + 5, shortValue(e.value, spec.type), { fill: INK });
  spec.categories.forEach((title, i) => c.spots.push({ x: axis.left + w * i, y: top, w, h: axis.bottom - top + 40, title, rows: tipRows(spec, i), at: { x: centers[i], y: top + 20 } }));
  return under(spec, centers, w, width, axis.bottom, measure, c);
}

// ── One whole and its parts ─────────────────────────────────────────────────

function share(spec: ChartSpec, width: number, measure: Measure, c: Canvas): Scene {
  const values = spec.series[0]?.values.map(v => v ?? 0) ?? [];
  const total = values.reduce((n, v) => n + v, 0) || 1;
  const H = 28;
  const free = width - 2 * Math.max(0, values.length - 1);
  let x = 0;
  const names = spec.categories.map((name, i) => {
    const w = (values[i] / total) * free;
    const color = colorOf(name, i);
    const words = `${Math.round((values[i] / total) * 100)}%`;
    const fits = measure(words, SIZE, true) + 16 <= w;
    c.rect(x, 4, w, H, color, 'all');
    if (fits) c.text(x + 8, 4 + H / 2 + 5, words, { fill: inkOn(color), bold: true });
    c.spots.push({ x, y: 0, w: Math.max(w, 4), h: H + 8, title: name, rows: [{ name: spec.series[0].name, value: `${formatValue(values[i], spec.type)} (${words})`, color }], at: { x: x + Math.min(w / 2, 40), y: H + 8 } });
    x += w + 2;
    return { name, color, extra: fits ? undefined : words };
  });
  const h = legend(c, names, width, H + 14, measure);
  return { width, height: H + 14 + h, shapes: c.shapes, spots: c.spots };
}
