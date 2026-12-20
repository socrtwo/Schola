import type { ReactNode } from 'react';
import { TD, TD_NUM, TH, TH_NUM } from './shared';

export interface Column { label: string; numeric?: boolean }
export interface TableRow { key: string; cells: ReactNode[] }

/**
 * A report table in large type. The first cell of each row names the row
 * (a row header for screen readers); numeric columns line up on the right.
 */
export function ReportTable({ caption, columns, rows, foot }: {
  caption: string;
  columns: readonly Column[];
  rows: readonly TableRow[];
  /** A totals row. */
  foot?: readonly ReactNode[];
}) {
  const cell = (i: number) => (columns[i]?.numeric ? TD_NUM : TD);
  return (
    <table className="w-full">
      <caption className="sr-only">{caption}</caption>
      <thead className="bg-gray-50">
        <tr>
          {columns.map(c => <th key={c.label} scope="col" className={c.numeric ? TH_NUM : TH}>{c.label}</th>)}
        </tr>
      </thead>
      <tbody className="divide-y divide-gray-200">
        {rows.map(r => (
          <tr key={r.key}>
            {r.cells.map((c, i) => (i === 0
              ? <th key={i} scope="row" className={`${cell(i)} text-left font-medium`}>{c}</th>
              : <td key={i} className={cell(i)}>{c}</td>))}
          </tr>
        ))}
      </tbody>
      {foot && (
        <tfoot className="border-t-2 border-gray-300 bg-gray-50">
          <tr>
            {foot.map((c, i) => (i === 0
              ? <th key={i} scope="row" className={`${cell(i)} text-left font-semibold`}>{c}</th>
              : <td key={i} className={`${cell(i)} font-semibold`}>{c}</td>))}
          </tr>
        </tfoot>
      )}
    </table>
  );
}

/** The words shown in a card when its table would be empty. */
export function NoRows({ children }: { children: ReactNode }) {
  return <p className="px-4 md:px-6 py-4 text-base text-gray-800">{children}</p>;
}
