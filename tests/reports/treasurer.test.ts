/** The treasurer's report as a document, and reports as CSV rows. */
import { describe, expect, it } from 'vitest';
import { councilReport, financeRules } from '../../src/core/finance';
import type { Settings } from '../../src/core/model';
import { reportRows } from '../../src/core/reports/rows';
import { reportPdf } from '../../src/files/pdf';
import { reportXlsx } from '../../src/files/xlsx';
import { treasurersDoc } from '../../src/pages/admin/finance/reportDoc';
import { demo, MADE_AT, run } from './helpers';

const data = demo();
const rules = financeRules(data.settings![0] as Settings);
const report = councilReport({ payments: data.payments!, expenses: data.expenses!, rules, from: '2026-01-01', to: '2026-12-28' });
const doc = treasurersDoc(report, { rules, school: 'Example', period: 'Jan 1, 2026 to Dec 28, 2026', madeAt: MADE_AT });

describe('the treasurer’s report', () => {
  it('has the same sums as the screen: every section adds up to its last line', () => {
    expect(doc.figures!.map(f => f.value)).toEqual([report.incomeCents, report.expenseCents, report.incomeCents - report.expenseCents, report.unpaidCents]);
    expect(report.incomeCents).toBeGreaterThan(0);
    for (const { title, table } of doc.sections) {
      table.columns.forEach((c, i) => {
        if (c.type !== 'money' || c.key === 'balance') return;
        expect([title, c.key, table.total![i]]).toEqual([title, c.key, table.rows.reduce((n, r) => n + ((r[i] as number | null) ?? 0), 0)]);
      });
      for (const r of table.rows) expect(r).toHaveLength(table.columns.length);
    }
  });

  it('makes a PDF and an Excel file', async () => {
    const pdf = await reportPdf(doc);
    expect(new TextDecoder('latin1').decode(pdf.slice(0, 5))).toBe('%PDF-');
    const xlsx = await reportXlsx(doc);
    expect([...xlsx.slice(0, 2)]).toEqual([0x50, 0x4b]);
  });

  it('leaves the total in the funds open when one opening balance is missing', () => {
    const open = { ...report, funds: report.funds.map((f, i) => ({ ...f, balanceCents: i ? 100 : null })) };
    const table = treasurersDoc(open, { rules, school: '', period: '', madeAt: MADE_AT }).sections[0].table;
    expect(table.total!.at(-1)).toBeNull();
  });
});

describe('a report as rows for a CSV file', () => {
  it('has plain figures, and a heading over each table when there are several', () => {
    const { doc: one } = run({ subject: 'payments', layout: 'totals', groups: [{ field: 'payment.method' }], measures: [{ op: 'count' }, { op: 'sum', field: 'payment.amountCents' }] }, data);
    const rows = reportRows(one);
    expect(rows).toHaveLength(one.sections[0].table.rows.length + 2);
    expect(String(rows[1][2])).toMatch(/^-?\d+\.\d\d$/);
    const both = reportRows({ ...one, sections: [{ ...one.sections[0], title: 'First' }, { ...one.sections[0], title: 'Second' }] });
    expect(both[0]).toEqual(['First']);
    expect(both).toContainEqual(['Second']);
    expect(both).toContainEqual([]);
  });
});
