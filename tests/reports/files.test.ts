import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { possibleParts, READY, runParts } from '../../src/core/reports/ready';
import { drawChart, roughMeasure, tickLabels, axisTicks, wrap } from '../../src/core/reports/scene';
import { fieldCatalog } from '../../src/core/reports/subjects';
import type { ChartSpec, ReportDoc, SubjectKey } from '../../src/core/reports/types';
import { reportPdf } from '../../src/files/pdf';
import { columnName, excelNumber, reportXlsx, sheetName } from '../../src/files/xlsx';
import { contextOf, demo, MADE_AT } from './helpers';

const { cx, viewer, settings } = contextOf(demo());
const catalogOf = (s: SubjectKey) => fieldCatalog(s, settings, viewer);
const docs = READY.map(r => [r.key, runParts(r.title, possibleParts(r.parts, catalogOf, viewer), catalogOf, cx, { figures: r.figures?.(cx, { mode: 'current-previous' }), notes: r.notes?.(cx) }, MADE_AT)] as const);
const charts = docs.flatMap(([key, d]) => d.sections.flatMap(s => (s.charts ?? []).map(c => [`${key}: ${c.title}`, c] as const)));

const tiny = (over: Partial<ReportDoc> = {}): ReportDoc => ({
  title: 'A & B <report>', school: 'School “Ü”', covers: [], notes: ['Note'], madeAt: MADE_AT,
  sections: [{
    title: '', table: {
      columns: [
        { key: 'a', label: 'Name', type: 'text' }, { key: 'b', label: 'Fee', type: 'money', adds: true }, { key: 'c', label: 'Day', type: 'date' },
        { key: 'd', label: 'People', type: 'count', adds: true },
      ],
      rows: [['=HYPERLINK("http://x")', 1050, '2026-09-06', 2], ['Zoë\u0007 & <Bob>', 250, null, 3]],
      total: ['Total', 1300, null, 4],
    },
  }],
  ...over,
});

function open(bytes: Uint8Array) {
  const files = unzipSync(bytes);
  const xml = (path: string) => {
    const d = new DOMParser().parseFromString(strFromU8(files[path]), 'application/xml');
    expect(d.getElementsByTagName('parsererror'), path).toHaveLength(0);
    return d;
  };
  return { files, xml };
}

describe('Excel files', () => {
  it.each(docs)('%s: every part is sound XML and every link points to a part that is there', (_key, doc) => {
    const { files, xml } = open(reportXlsx(doc));
    for (const path of Object.keys(files)) {
      const d = xml(path);
      if (!path.endsWith('.rels')) continue;
      const base = path.replace(/_rels\/[^/]+$/, '');
      for (const r of d.getElementsByTagName('Relationship')) {
        const target = new URL(r.getAttribute('Target')!, `http://x/${base}`).pathname.slice(1);
        expect(Object.keys(files)).toContain(target);
      }
    }
    const listed = [...xml('[Content_Types].xml').getElementsByTagName('Override')].map(o => o.getAttribute('PartName')!.slice(1));
    for (const p of listed) expect(Object.keys(files)).toContain(p);
    expect([...xml('xl/workbook.xml').getElementsByTagName('sheet')].every(s => s.getAttribute('name')!.length <= 31)).toBe(true);
  });

  it('keeps numbers as numbers and dates as dates, and text is never a formula', () => {
    const { xml } = open(reportXlsx(tiny()));
    const sheet = xml('xl/worksheets/sheet1.xml');
    const cell = (ref: string) => [...sheet.getElementsByTagName('c')].find(c => c.getAttribute('r') === ref)!;
    const strings = [...xml('xl/sharedStrings.xml').getElementsByTagName('t')].map(t => t.textContent);
    expect(cell('B2').textContent).toBe('10.5');
    expect(cell('C2').textContent).toBe('46271');
    expect(cell('A2').getAttribute('t')).toBe('s');
    expect(strings[Number(cell('A2').textContent)]).toBe('=HYPERLINK("http://x")');
    expect(strings).toContain('Zoë & <Bob>');
    expect(cell('B4').getElementsByTagName('f')[0].textContent).toBe('SUBTOTAL(109,B2:B3)');
    // 2 and 3 people are 4 different people: that total is not the sum of the lines, so it is no formula.
    expect(cell('D4').getElementsByTagName('f')).toHaveLength(0);
    expect(cell('D4').textContent).toBe('4');
  });

  it('values as Excel counts them', () => {
    expect(excelNumber('1900-03-01', 'date')).toBe(61);
    expect(excelNumber('1899-01-01', 'date')).toBeNull();
    expect(excelNumber('18:00', 'time')).toBe(0.75);
    expect(excelNumber('No limit', 'count')).toBeNull();
    expect([0, 25, 26, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA']);
  });

  it('gives sheets names Excel accepts', () => {
    const taken = new Set<string>();
    expect(sheetName('Money: in/out [2026]?', taken)).toBe('Money in out 2026');
    const long = 'Past students without a place this term';
    expect(sheetName(long, taken)).toHaveLength(31);
    expect(sheetName(long, taken)).toMatch(/ 2$/);
    expect(sheetName('', taken)).toBe('Report');
  });
});

describe('PDF files', () => {
  const pages = (b: Uint8Array) => (new TextDecoder('latin1').decode(b).match(/\/Type \/Page\b(?!s)/g) ?? []).length;

  it('makes one for every ready-made report', () => {
    for (const [key, doc] of docs) {
      const pdf = reportPdf(doc);
      expect(new TextDecoder('latin1').decode(pdf.slice(0, 5)), key).toBe('%PDF-');
      expect(pages(pdf), key).toBeGreaterThan(0);
    }
  }, 30_000);

  it('goes on over as many pages as it takes', () => {
    const doc = tiny();
    doc.sections[0].table.rows = Array.from({ length: 200 }, (_, i) => [`Person ${i}`, i * 100, '2026-09-06', i]);
    expect(pages(reportPdf(doc))).toBeGreaterThan(4);
  });
});

describe('charts', () => {
  it('there are charts of every kind to look at', () => {
    expect(new Set(charts.map(([, c]) => c.kind))).toEqual(new Set(['bar', 'column', 'line', 'stacked', 'share']));
  });

  it.each([300, 640, 1100])('nothing sticks out at %i pixels', width => {
    for (const [key, spec] of charts) {
      const scene = drawChart(spec, width);
      for (const s of scene.shapes) {
        const box = s.kind === 'rect' ? [s.x, s.x + s.w, s.y, s.y + s.h]
          : s.kind === 'text' ? (w => (s.anchor === 'end' ? [s.x - w, s.x] : s.anchor === 'middle' ? [s.x - w / 2, s.x + w / 2] : [s.x, s.x + w]))(roughMeasure(s.text, s.size, s.bold)).concat(s.y - s.size, s.y + 3)
            : s.kind === 'line' ? [Math.min(s.x1, s.x2), Math.max(s.x1, s.x2), Math.min(s.y1, s.y2), Math.max(s.y1, s.y2)] : [];
        if (!box.length) continue;
        const what = `${key} at ${width}: ${JSON.stringify(s)}`;
        expect(box[0], what).toBeGreaterThanOrEqual(-8);
        expect(box[1], what).toBeLessThanOrEqual(width + 8);
        expect(box[2], what).toBeGreaterThanOrEqual(-2);
        expect(box[3], what).toBeLessThanOrEqual(scene.height + 2);
      }
    }
  });

  it('labels in a row do not run into each other', () => {
    for (const [key, spec] of charts) {
      for (const width of [300, 640, 1100]) {
        const texts = drawChart(spec, width).shapes.flatMap(s => {
          if (s.kind !== 'text') return [];
          const w = roughMeasure(s.text, s.size, s.bold);
          const x = s.anchor === 'end' ? s.x - w : s.anchor === 'middle' ? s.x - w / 2 : s.x;
          return [{ t: s.text, x, r: x + w, y: s.y }];
        });
        for (const a of texts) for (const b of texts) if (a !== b && Math.abs(a.y - b.y) < 11 && a.x <= b.x) expect(a.r, `${key} at ${width}: “${a.t}” and “${b.t}”`).toBeLessThanOrEqual(b.x + 1);
      }
    }
  });

  it('axis steps are round, and money is written as money', () => {
    expect(axisTicks(0, 37, 'count')).toEqual([0, 10, 20, 30, 40]);
    expect(axisTicks(0, 2, 'count')).toEqual([0, 1, 2]);
    expect(tickLabels(axisTicks(-20000, 50000, 'money'), 'money')).toEqual(['-$200', '$0', '$200', '$400', '$600']);
    expect(tickLabels([0, 1_000_000, 2_000_000], 'money')).toEqual(['$0', '$10K', '$20K']);
  });

  it('long names are wrapped, and only then shortened', () => {
    const m = (t: string) => t.length;
    expect(wrap('one two three', 7, 2, m)).toEqual(['one two', 'three']);
    expect(wrap('one two three four five', 9, 2, m)).toEqual(['one two', 'three fo…']);
  });

  it('more series than colors never repeats a color', () => {
    const spec: ChartSpec = { kind: 'share', title: 't', summary: 's', type: 'count', categories: ['a', 'b', 'All others'], series: [{ name: 'n', values: [5, 3, 2] }] };
    const fills = drawChart(spec, 600).shapes.filter(s => s.kind === 'rect' && s.h === 28).map(s => (s as { fill: string }).fill);
    expect(new Set(fills).size).toBe(3);
  });
});
