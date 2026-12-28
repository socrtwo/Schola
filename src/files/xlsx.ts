/**
 * A report as an Excel workbook (.xlsx): a sheet for each table with real
 * numbers and dates, headings that stay in view, filters, totals that follow
 * the filters, and Excel's own charts, which can be changed in Excel.
 *
 * An .xlsx file is a zip of XML files; this writes the few kinds a report needs.
 */
import { strToU8, zipSync } from 'fflate';
import { formatMoment, formatValue, isNumeric } from '../core/reports/format';
import { colorOf } from '../core/reports/scene';
import type { CellValue, ChartSpec, ReportDoc, ReportTable, TableColumn, ValueType } from '../core/reports/types';
import { isISODate } from '../core/text';

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** Text for XML, without the characters XML cannot hold. */
const esc = (s: string) => s
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function columnName(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

// ── Styles ──────────────────────────────────────────────────────────────────

const FORMATS = {
  money: '"$"#,##0.00;-"$"#,##0.00', count: '#,##0', percent: '0.0%', date: 'mmm d, yyyy', moment: 'mmm d, yyyy h:mm AM/PM', time: 'h:mm AM/PM',
} as const;
type FormatKey = keyof typeof FORMATS;
const FORMAT_KEYS = Object.keys(FORMATS) as FormatKey[];

/** Style numbers: plain, heading, total, wrapped text, title, soft; then each format plain and as a total. */
const PLAIN = 0; const HEADING = 1; const HEADING_RIGHT = 2; const TOTAL = 3; const WRAPPED = 4; const TITLE = 5; const SOFT = 6; const BOLD = 7;
const FIRST_FORMAT = 8;
function styleOf(type: ValueType, total: boolean): number {
  const i = FORMAT_KEYS.indexOf(type as FormatKey);
  if (i < 0) return total ? TOTAL : type === 'longtext' ? WRAPPED : PLAIN;
  return FIRST_FORMAT + i * 2 + (total ? 1 : 0);
}

function stylesXml(): string {
  const top = '<alignment vertical="top"/>';
  const xf = (font: number, fill: number, border: number, format = 0, align = top) =>
    `<xf numFmtId="${format}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${align}</xf>`;
  const xfs = [
    xf(0, 0, 0),
    xf(1, 2, 1, 0, '<alignment vertical="bottom" wrapText="1"/>'),
    xf(1, 2, 1, 0, '<alignment horizontal="right" vertical="bottom" wrapText="1"/>'),
    xf(1, 0, 2),
    xf(0, 0, 0, 0, '<alignment vertical="top" wrapText="1"/>'),
    xf(2, 0, 0), xf(3, 0, 0, 0, '<alignment vertical="top" wrapText="1"/>'), xf(1, 0, 0),
    ...FORMAT_KEYS.flatMap((_, i) => [xf(0, 0, 0, 164 + i), xf(1, 0, 2, 164 + i)]),
  ];
  const font = (size: number, bold: boolean, color = 'FF191919') => `<font>${bold ? '<b/>' : ''}<sz val="${size}"/><color rgb="${color}"/><name val="Calibri"/><family val="2"/></font>`;
  const side = (tag: string, on: boolean) => (on ? `<${tag} style="thin"><color rgb="FF9CA3AF"/></${tag}>` : `<${tag}/>`);
  const border = (t: boolean, b: boolean) => `<border><left/><right/>${side('top', t)}${side('bottom', b)}<diagonal/></border>`;
  return `${HEAD}<styleSheet xmlns="${NS}"><numFmts count="${FORMAT_KEYS.length}">${FORMAT_KEYS.map((k, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(FORMATS[k])}"/>`).join('')}</numFmts>`
    + `<fonts count="4">${font(11, false)}${font(11, true)}${font(16, true)}${font(11, false, 'FF4B5563')}</fonts>`
    + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEF2F7"/><bgColor indexed="64"/></patternFill></fill></fills>'
    + `<borders count="3">${border(false, false)}${border(false, true)}${border(true, false)}</borders>`
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>`
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
}

// ── Cells ───────────────────────────────────────────────────────────────────

class Strings {
  private readonly index = new Map<string, number>();
  uses = 0;
  of(text: string): number {
    this.uses += 1;
    // A cell holds at most 32,767 characters.
    const t = text.length > 32767 ? `${text.slice(0, 32766)}…` : text;
    let i = this.index.get(t);
    if (i === undefined) { i = this.index.size; this.index.set(t, i); }
    return i;
  }
  xml(): string {
    return `${HEAD}<sst xmlns="${NS}" count="${this.uses}" uniqueCount="${this.index.size}">${[...this.index.keys()].map(t => `<si><t xml:space="preserve">${esc(t)}</t></si>`).join('')}</sst>`;
  }
}

/** Days since December 30, 1899, as Excel counts them; null before March 1900, where Excel is a day off. */
function daySerial(day: string): number | null {
  const [y, m, d] = day.split('-').map(Number);
  const n = Date.UTC(y, m - 1, d) / 86_400_000 + 25569;
  return n >= 61 ? n : null;
}

/** The number Excel keeps for a value; null = it is kept as text. */
export function excelNumber(v: CellValue, type: ValueType): number | null {
  if (typeof v === 'number') return !Number.isFinite(v) ? null : type === 'money' ? Math.round(v) / 100 : v;
  if (typeof v !== 'string') return null;
  if (type === 'date' && isISODate(v)) return daySerial(v);
  if (type === 'time') { const t = /^(\d{2}):(\d{2})/.exec(v); return t ? (Number(t[1]) * 60 + Number(t[2])) / 1440 : null; }
  if (type === 'moment' && /^\d{4}-\d{2}-\d{2}T/.test(v)) {
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return null;
    const day = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000 + 25569;
    return day >= 61 ? day + (d.getHours() * 60 + d.getMinutes()) / 1440 : null;
  }
  return null;
}

const textCell = (ref: string, text: string, style: number, strings: Strings) => (text === '' ? `<c r="${ref}" s="${style}"/>` : `<c r="${ref}" s="${style}" t="s"><v>${strings.of(text)}</v></c>`);

function cell(ref: string, v: CellValue, type: ValueType, total: boolean, strings: Strings, formula?: string): string {
  const n = excelNumber(v, type);
  if (n !== null) return `<c r="${ref}" s="${styleOf(type, total)}">${formula ? `<f>${formula}</f>` : ''}<v>${n}</v></c>`;
  return textCell(ref, v === null ? '' : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v), total ? TOTAL : type === 'longtext' ? WRAPPED : PLAIN, strings);
}

// ── Sheets ──────────────────────────────────────────────────────────────────

/** Names of sheets: at most 31 characters, some not allowed, each only once. */
export function sheetName(wanted: string, taken: Set<string>): string {
  const base = wanted.replace(/[[\]:*?/\\]/g, ' ').replace(/^'+|'+$/g, '').replace(/\s+/g, ' ').trim().slice(0, 31).trim() || 'Report';
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base.slice(0, 31 - String(n).length - 1).trim()} ${n}`;
  taken.add(name.toLowerCase());
  return name;
}
const quoted = (name: string) => `'${name.replace(/'/g, "''")}'`;

interface Sheet { name: string; xml: (rels: string) => string; charts: PlacedChart[]; names: string[] }
interface PlacedChart { spec: ChartSpec; categories: string; series: { name: string; values: string }[]; col: number; row: number }

const widthOf = (c: TableColumn, rows: readonly CellValue[][], i: number): number => {
  const longest = rows.slice(0, 2000).reduce((n, r) => Math.max(n, ...formatValue(r[i], c.type).split('\n').map(l => l.length)), 0);
  if (c.type === 'longtext') return Math.min(60, Math.max(18, longest + 2));
  // Short headings stay on one line, long ones take two.
  const heading = c.label.length <= 14 ? c.label.length : Math.min(24, Math.max(...c.label.split(/\s+/).map(w => w.length), Math.ceil(c.label.length / 2) + 2));
  return Math.min(48, Math.max(9, longest + 3, heading + 4));
};

function columnsXml(widths: number[]) {
  return `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`;
}

const footer = (title: string) => `<headerFooter><oddFooter>&amp;L${esc(title.replace(/&/g, '&&'))}&amp;RPage &amp;P of &amp;N</oddFooter></headerFooter>`;

function tableSheet(name: string, title: string, t: ReportTable, strings: Strings): Sheet {
  const cols = t.columns.length;
  const last = t.rows.length + 1;
  const rows: string[] = [];
  rows.push(`<row r="1">${t.columns.map((c, i) => textCell(`${columnName(i)}1`, c.label, isNumeric(c.type) ? HEADING_RIGHT : HEADING, strings)).join('')}</row>`);
  t.rows.forEach((r, n) => rows.push(`<row r="${n + 2}">${r.map((v, i) => cell(`${columnName(i)}${n + 2}`, v, t.columns[i].type, false, strings)).join('')}</row>`));
  if (t.total) {
    rows.push(`<row r="${last + 1}">${t.total.map((v, i) => {
      const c = t.columns[i];
      // A formula only where adding up the lines above gives the same figure; a count of different people, say, does not.
      const shown = t.rows.reduce((n, r) => n + (typeof r[i] === 'number' ? (r[i] as number) : 0), 0);
      const adds = c.adds && typeof v === 'number' && shown === v && t.rows.length > 0;
      return cell(`${columnName(i)}${last + 1}`, v, c.type, true, strings, adds ? `SUBTOTAL(109,${columnName(i)}2:${columnName(i)}${last})` : undefined);
    }).join('')}</row>`);
  }
  const widths = t.columns.map((c, i) => widthOf(c, t.rows, i));
  const area = `A1:${columnName(cols - 1)}${last}`;
  const wide = widths.reduce((a, b) => a + b, 0) > 95;
  return {
    name, charts: [],
    names: [
      ...(t.rows.length ? [`<definedName name="_xlnm._FilterDatabase" localSheetId="{i}" hidden="1">${esc(quoted(name))}!$A$1:$${columnName(cols - 1)}$${last}</definedName>`] : []),
      `<definedName name="_xlnm.Print_Titles" localSheetId="{i}">${esc(quoted(name))}!$1:$1</definedName>`,
    ],
    xml: rels => `${HEAD}<worksheet xmlns="${NS}" xmlns:r="${REL}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>`
      + `<sheetViews><sheetView workbookViewId="0"{selected}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>`
      + `<sheetFormatPr defaultRowHeight="15"/>${columnsXml(widths)}<sheetData>${rows.join('')}</sheetData>`
      + `${t.rows.length ? `<autoFilter ref="${area}"/>` : ''}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>`
      + `<pageSetup orientation="${wide ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>${footer(title)}${rels}</worksheet>`,
  };
}

/** What the workbook covers, the figures at the top of the report, and the notes. */
function aboutSheet(name: string, doc: ReportDoc, contents: string[], strings: Strings): Sheet {
  const rows: string[] = [];
  let n = 0;
  const put = (cells: (r: number) => string) => { n += 1; rows.push(`<row r="${n}">${cells(n)}</row>`); };
  const line = (text: string, style: number) => put(r => textCell(`A${r}`, text, style, strings));
  const gap = () => { n += 1; };
  if (doc.school) line(doc.school, SOFT);
  line(doc.title, TITLE);
  for (const c of doc.covers) line(c, PLAIN);
  line(`Made ${formatMoment(doc.madeAt)} with Schola`, SOFT);
  if (doc.figures?.length) {
    gap();
    for (const f of doc.figures) put(r => textCell(`A${r}`, f.label, BOLD, strings) + cell(`B${r}`, f.value, f.type, false, strings) + textCell(`C${r}`, f.hint ?? '', SOFT, strings));
  }
  if (contents.length > 1 || doc.sections.some(s => s.note)) {
    gap();
    line('Sheets', BOLD);
    doc.sections.forEach((s, i) => put(r => textCell(`A${r}`, contents[i], PLAIN, strings) + textCell(`B${r}`, s.note ?? '', SOFT, strings)));
  }
  if (doc.notes.length) { gap(); line('Notes', BOLD); for (const t of doc.notes) line(t, PLAIN); }
  return {
    name, charts: [], names: [],
    xml: rels => `${HEAD}<worksheet xmlns="${NS}" xmlns:r="${REL}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0" workbookViewId="0"{selected}/></sheetViews><sheetFormatPr defaultRowHeight="15"/>`
      + `${columnsXml([34, 20, 40])}<sheetData>${rows.join('')}</sheetData><pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup orientation="portrait" fitToWidth="1" fitToHeight="0"/>${rels}</worksheet>`,
  };
}

// ── Charts ──────────────────────────────────────────────────────────────────

/**
 * Where the chart's figures stand in its own table, so that changing the
 * table in Excel changes the chart; null when the chart shows them otherwise.
 */
function inTable(spec: ChartSpec, t: ReportTable, sheet: string): Omit<PlacedChart, 'col' | 'row' | 'spec'> | null {
  const n = spec.categories.length;
  if (!n || n > t.rows.length) return null;
  const by = t.columns.findIndex((c, i) => t.rows.slice(0, n).every((r, k) => (formatValue(r[i], c.type) || 'Not recorded') === spec.categories[k]));
  if (by < 0) return null;
  const used = new Set<number>();
  const series = spec.series.map(s => {
    const col = t.columns.findIndex((c, i) => !used.has(i) && i !== by && c.type === spec.type && t.rows.slice(0, n).every((r, k) => (typeof r[i] === 'number' ? r[i] : null) === s.values[k]));
    if (col >= 0) used.add(col);
    return { name: s.name, col };
  });
  if (series.some(s => s.col < 0)) return null;
  const area = (i: number) => `${quoted(sheet)}!$${columnName(i)}$2:$${columnName(i)}$${n + 1}`;
  return { categories: area(by), series: series.map(s => ({ name: s.name, values: area(s.col) })) };
}

/** A sheet of figures for the charts that need their own. */
class ChartData {
  readonly rows: string[] = [];
  private n = 0;
  constructor(readonly name: string, private readonly strings: Strings) {}
  add(spec: ChartSpec): Omit<PlacedChart, 'col' | 'row' | 'spec'> {
    const head = this.n + 2;
    this.rows.push(`<row r="${this.n + 1}">${textCell(`A${this.n + 1}`, spec.title, BOLD, this.strings)}</row>`);
    this.rows.push(`<row r="${head}">${['', ...spec.series.map(s => s.name)].map((t, i) => textCell(`${columnName(i)}${head}`, t, i ? HEADING_RIGHT : HEADING, this.strings)).join('')}</row>`);
    spec.categories.forEach((c, k) => {
      const r = head + 1 + k;
      this.rows.push(`<row r="${r}">${textCell(`A${r}`, c, PLAIN, this.strings)}${spec.series.map((s, i) => cell(`${columnName(i + 1)}${r}`, s.values[k], spec.type, false, this.strings)).join('')}</row>`);
    });
    const area = (i: number) => `${quoted(this.name)}!$${columnName(i)}$${head + 1}:$${columnName(i)}$${head + spec.categories.length}`;
    this.n = head + spec.categories.length + 1;
    return { categories: area(0), series: spec.series.map((s, i) => ({ name: s.name, values: area(i + 1) })) };
  }
  sheet(): Sheet {
    return {
      name: this.name, charts: [], names: [],
      xml: rels => `${HEAD}<worksheet xmlns="${NS}" xmlns:r="${REL}"><sheetViews><sheetView workbookViewId="0"{selected}/></sheetViews><sheetFormatPr defaultRowHeight="15"/>${columnsXml([36, ...Array<number>(8).fill(18)])}<sheetData>${this.rows.join('')}</sheetData>${rels}</worksheet>`,
    };
  }
}

const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const solid = (hex: string) => `<a:solidFill><a:srgbClr val="${hex.replace('#', '').toUpperCase()}"/></a:solidFill>`;
const letters = (size: number, bold = false) => `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size}" b="${bold ? 1 : 0}">${solid('#4b5563')}</a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`;

function chartXml(p: PlacedChart): string {
  const { spec } = p;
  const kind = spec.kind === 'share' ? 'bar' : spec.kind;
  const format = esc(FORMATS[spec.type as FormatKey]?.replace(/\.00/g, '').replace('0.0%', '0%') ?? 'General');
  const labels = spec.series.length === 1 && kind !== 'line' && spec.categories.length <= 25;
  const cache = (vals: (string | number | null)[], text: boolean) => `<c:${text ? 'strCache' : 'numCache'}>${text ? '' : `<c:formatCode>${format}</c:formatCode>`}<c:ptCount val="${vals.length}"/>${vals.map((v, i) => (v === null ? '' : `<c:pt idx="${i}"><c:v>${typeof v === 'string' ? esc(v) : v}</c:v></c:pt>`)).join('')}</c:${text ? 'strCache' : 'numCache'}>`;
  const series = spec.series.map((s, i) => {
    const color = solid(colorOf(s.name, i));
    return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:v>${esc(s.name)}</c:v></c:tx>`
      + (kind === 'line'
        ? `<c:spPr><a:ln w="25400" cap="rnd">${color}<a:round/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="6"/><c:spPr>${color}<a:ln w="9525">${solid('#ffffff')}</a:ln></c:spPr></c:marker>`
        : `<c:spPr>${color}${kind === 'stacked' ? `<a:ln w="12700">${solid('#ffffff')}</a:ln>` : ''}</c:spPr><c:invertIfNegative val="0"/>`)
      + (labels ? `<c:dLbls><c:numFmt formatCode="${format}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${letters(900)}<c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>` : '')
      + `<c:cat><c:strRef><c:f>${esc(p.categories)}</c:f>${cache(spec.categories, true)}</c:strRef></c:cat>`
      + `<c:val><c:numRef><c:f>${esc(p.series[i].values)}</c:f>${cache(s.values.map(v => excelNumber(v, spec.type)), false)}</c:numRef></c:val>${kind === 'line' ? '<c:smooth val="0"/>' : ''}</c:ser>`;
  }).join('');
  const across = kind === 'bar';
  const plot = kind === 'line'
    ? `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${series}<c:marker val="1"/><c:axId val="111"/><c:axId val="222"/></c:lineChart>`
    : `<c:barChart><c:barDir val="${across ? 'bar' : 'col'}"/><c:grouping val="${kind === 'stacked' ? 'stacked' : 'clustered'}"/><c:varyColors val="0"/>${series}<c:gapWidth val="60"/>${kind === 'stacked' ? '<c:overlap val="100"/>' : '<c:overlap val="-5"/>'}<c:axId val="111"/><c:axId val="222"/></c:barChart>`;
  const line = (hex: string) => `<c:spPr><a:ln w="9525">${solid(hex)}</a:ln></c:spPr>`;
  return `${HEAD}<c:chartSpace xmlns:c="${C}" xmlns:a="${A}" xmlns:r="${REL}"><c:roundedCorners val="0"/><c:chart>`
    + `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1200" b="1">${solid('#191919')}</a:defRPr></a:pPr><a:r><a:rPr lang="en-US" sz="1200" b="1">${solid('#191919')}</a:rPr><a:t>${esc(spec.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`
    + `<c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>${plot}`
    // Bars go down the page in the order of the table.
    + `<c:catAx><c:axId val="111"/><c:scaling><c:orientation val="${across ? 'maxMin' : 'minMax'}"/></c:scaling><c:delete val="0"/><c:axPos val="${across ? 'l' : 'b'}"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/>${line('#9ca3af')}${letters(900)}<c:crossAx val="222"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`
    + `<c:valAx><c:axId val="222"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${across ? 'b' : 'l'}"/><c:majorGridlines>${line('#e5e7eb')}</c:majorGridlines><c:numFmt formatCode="${format}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${letters(900)}<c:crossAx val="111"/><c:crosses val="${across ? 'max' : 'autoZero'}"/><c:crossBetween val="between"/></c:valAx>`
    + `<c:spPr><a:noFill/></c:spPr></c:plotArea>${spec.series.length > 1 ? `<c:legend><c:legendPos val="t"/><c:overlay val="0"/>${letters(900)}</c:legend>` : ''}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>`
    + `<c:spPr>${solid('#ffffff')}<a:ln w="9525">${solid('#d1d5db')}</a:ln></c:spPr></c:chartSpace>`;
}

const XDR = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
function drawingXml(charts: readonly PlacedChart[]): string {
  const EMU = 9525;
  return `${HEAD}<xdr:wsDr xmlns:xdr="${XDR}" xmlns:a="${A}">${charts.map((p, i) => {
    const across = p.spec.kind === 'bar' || p.spec.kind === 'share';
    const rows = across ? Math.max(260, 110 + p.spec.categories.length * (14 + 14 * p.spec.series.length)) : 340;
    return `<xdr:oneCellAnchor><xdr:from><xdr:col>${p.col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${p.row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="${640 * EMU}" cy="${rows * EMU}"/>`
      + `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="Chart ${i + 1}" descr="${esc(p.spec.summary)}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>`
      + `<a:graphic><a:graphicData uri="${C}"><c:chart xmlns:c="${C}" xmlns:r="${REL}" r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor>`;
  }).join('')}</xdr:wsDr>`;
}

// ── The workbook ────────────────────────────────────────────────────────────

const relsXml = (list: { type: string; target: string }[]) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map((r, i) => `<Relationship Id="rId${i + 1}" Type="${r.type}" Target="${r.target}"/>`).join('')}</Relationships>`;

export function reportXlsx(doc: ReportDoc): Uint8Array {
  const strings = new Strings();
  const taken = new Set<string>(['about', 'chart figures']);
  const sheets: Sheet[] = [];
  const contents: string[] = [];
  const data = new ChartData('Chart figures', strings);
  for (const s of doc.sections) {
    const name = sheetName(s.title || doc.title, taken);
    contents.push(name);
    const sheet = tableSheet(name, s.title || doc.title, s.table, strings);
    let row = 0;
    for (const spec of s.charts ?? []) {
      sheet.charts.push({ spec, ...(inTable(spec, s.table, name) ?? data.add(spec)), col: s.table.columns.length + 1, row });
      row += 20;
    }
    sheets.push(sheet);
  }
  sheets.push(aboutSheet('About', doc, contents, strings));
  if (data.rows.length) sheets.push(data.sheet());

  const files: Record<string, Uint8Array> = {};
  const put = (path: string, xml: string) => { files[path] = strToU8(xml); };
  const kinds: string[] = [];
  let drawings = 0;
  let charts = 0;
  sheets.forEach((s, i) => {
    let rels = '';
    if (s.charts.length) {
      drawings += 1;
      const first = charts;
      s.charts.forEach(c => {
        charts += 1;
        put(`xl/charts/chart${charts}.xml`, chartXml(c));
        kinds.push(`<Override PartName="/xl/charts/chart${charts}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`);
      });
      put(`xl/drawings/drawing${drawings}.xml`, drawingXml(s.charts));
      put(`xl/drawings/_rels/drawing${drawings}.xml.rels`, relsXml(s.charts.map((_, k) => ({ type: `${REL}/chart`, target: `../charts/chart${first + k + 1}.xml` }))));
      put(`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, relsXml([{ type: `${REL}/drawing`, target: `../drawings/drawing${drawings}.xml` }]));
      kinds.push(`<Override PartName="/xl/drawings/drawing${drawings}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);
      rels = '<drawing r:id="rId1"/>';
    }
    put(`xl/worksheets/sheet${i + 1}.xml`, s.xml(rels).replace('{selected}', i === 0 ? ' tabSelected="1"' : ''));
    kinds.push(`<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);
  });
  const names = sheets.flatMap((s, i) => s.names.map(n => n.replace('{i}', String(i))));
  put('xl/workbook.xml', `${HEAD}<workbook xmlns="${NS}" xmlns:r="${REL}"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000"/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${names.length ? `<definedNames>${names.join('')}</definedNames>` : ''}<calcPr calcId="191029"/></workbook>`);
  put('xl/_rels/workbook.xml.rels', relsXml([
    ...sheets.map((_, i) => ({ type: `${REL}/worksheet`, target: `worksheets/sheet${i + 1}.xml` })),
    { type: `${REL}/styles`, target: 'styles.xml' }, { type: `${REL}/sharedStrings`, target: 'sharedStrings.xml' },
  ]));
  put('xl/styles.xml', stylesXml());
  put('xl/sharedStrings.xml', strings.xml());
  put('docProps/core.xml', `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(doc.title)}</dc:title><dc:creator>${esc(doc.school || 'Schola')}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${doc.madeAt.replace(/\.\d+Z$/, 'Z')}</dcterms:created></cp:coreProperties>`);
  put('_rels/.rels', relsXml([
    { type: `${REL}/officeDocument`, target: 'xl/workbook.xml' },
    { type: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', target: 'docProps/core.xml' },
  ]));
  put('[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${kinds.join('')}</Types>`);
  return zipSync(files, { level: 6 });
}
