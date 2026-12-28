/** A report as plain rows, for a CSV file: one table under another, each with its heading when there are several. */
import { plainValue } from './format';
import type { ReportDoc } from './types';

export function reportRows(doc: ReportDoc): (string | number)[][] {
  const several = doc.sections.length > 1;
  return doc.sections.flatMap((s, i) => {
    const { columns, rows, total } = s.table;
    return [
      ...(several ? [...(i ? [[]] : []), [s.title]] : []),
      columns.map(c => c.label),
      ...rows.map(r => r.map((v, k) => plainValue(v, columns[k].type))),
      ...(total ? [total.map((v, k) => plainValue(v, columns[k].type))] : []),
    ];
  });
}
