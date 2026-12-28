/** A finished report on the screen: figures, charts, tables and how they were worked out. */
import { useId, useState } from 'react';
import { formatMoment, formatValue, isNumeric } from '../../../core/reports/format';
import type { CellValue, ReportDoc, ReportSection, ValueType } from '../../../core/reports/types';
import { Stat, TableBox } from '../../../ui';
import { ReportChart } from './ReportChart';
import { TD, TD_NUM, TH, TH_NUM } from './shared';

/** Lines shown before "Show all"; the files always have them all. */
export const FIRST_LINES = 100;

const text = (v: CellValue, type: ValueType) => formatValue(v, type) || '—';
const right = (type: ValueType) => isNumeric(type);

export function ReportView({ doc }: { doc: ReportDoc }) {
  return (
    <div className="space-y-6">
      {doc.covers.length > 0 && <ul className="text-base text-gray-800 space-y-0.5" aria-label="What this report covers">{doc.covers.map(c => <li key={c}>{c}</li>)}</ul>}
      {doc.figures && (
        <div className="stat-grid">
          {doc.figures.map(f => <Stat key={f.label} label={f.label} value={text(f.value, f.type)} hint={f.hint} />)}
        </div>
      )}
      {doc.sections.map((s, i) => <Section key={i} section={s} name={s.title || doc.title} />)}
      {doc.notes.length > 0 && (
        <section aria-label="About these figures" className="text-base text-gray-800">
          <h2 className="font-semibold text-gray-900">About these figures</h2>
          <ul className="list-disc pl-5 mt-1 space-y-1">{doc.notes.map(n => <li key={n}>{n}</li>)}</ul>
        </section>
      )}
      <p className="text-sm text-gray-700">Made {formatMoment(doc.madeAt)}{doc.school ? ` for ${doc.school}` : ''}.</p>
    </div>
  );
}

function Section({ section, name }: { section: ReportSection; name: string }) {
  const id = useId();
  const [all, setAll] = useState(false);
  const { columns, rows, total } = section.table;
  const shown = all ? rows : rows.slice(0, FIRST_LINES);
  // Wide tables of a few words each are easier to read with less room around them.
  const tight = columns.length > 7 ? ' !px-2.5' : '';
  return (
    <section className="card p-0 overflow-hidden print:shadow-none print:border-0" aria-labelledby={section.title ? id : undefined} aria-label={section.title ? undefined : name}>
      {(section.title || section.note) && (
        <div className="px-4 md:px-6 py-4 border-b border-gray-200">
          {section.title && <h2 id={id} className="text-lg font-semibold text-gray-900">{section.title}</h2>}
          {section.note && <p className="text-base text-gray-700 mt-0.5">{section.note}</p>}
        </div>
      )}
      {rows.length === 0 ? <p className="px-4 md:px-6 py-4 text-base text-gray-800">{section.empty ?? 'There is nothing to show.'}</p> : (
        <>
          {section.charts?.map(c => <div key={c.title} className="px-4 md:px-6 pt-4 pb-5"><ReportChart spec={c} showTitle={c.title !== section.title} /></div>)}
          <TableBox className={section.charts?.length ? 'border-t border-gray-200' : ''}>
            <table className="w-full">
              <caption className="sr-only">{name}</caption>
              <thead className="bg-gray-50">
                <tr>{columns.map(c => <th key={c.key} scope="col" className={`${right(c.type) ? TH_NUM : TH}${tight} !normal-case !tracking-normal align-bottom`}>{c.label}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {shown.map((r, i) => (
                  <tr key={i}>
                    {r.map((v, k) => {
                      const { key, type } = columns[k];
                      const cls = `${right(type) ? TD_NUM : TD}${tight}${type === 'longtext' ? ' min-w-[16rem] whitespace-pre-line' : ''}`;
                      return k === 0
                        ? <th key={key} scope="row" className={`${cls} text-left font-medium`}>{text(v, type)}</th>
                        : <td key={key} className={cls}>{text(v, type)}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
              {total && (
                <tfoot className="border-t-2 border-gray-300 bg-gray-50">
                  <tr>
                    {total.map((v, k) => {
                      const { key, type } = columns[k];
                      const cls = `${right(type) ? TD_NUM : TD}${tight} font-semibold`;
                      return k === 0 ? <th key={key} scope="row" className={`${cls} text-left`}>{formatValue(v, type)}</th> : <td key={key} className={cls}>{formatValue(v, type)}</td>;
                    })}
                  </tr>
                </tfoot>
              )}
            </table>
          </TableBox>
          {shown.length < rows.length && (
            <div className="px-4 md:px-6 py-3 border-t border-gray-200 flex flex-wrap items-center gap-3">
              <p className="text-base text-gray-800">These are the first {shown.length} of {rows.length.toLocaleString('en-US')} lines. The files have them all.</p>
              <button type="button" className="btn-secondary" onClick={() => setAll(true)}>Show all lines here</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
