import { useMemo, useState } from 'react';
import type { Term } from '../../../core/model';
import { centsToDecimal, formatCents, formatPrice } from '../../../core/money';
import { Notice } from '../../../ui';
import { HBarChart } from './charts';
import { fileSlug } from '../../../core/text';
import { termFigures, type ReportData, type TermFigures } from './data';
import { ReportTable } from './ReportTable';
import { ExportButton, sortTerms, TableCard, TermSelect, termName, TERM_NONE, useCsvExport } from './shared';

interface Figure {
  key: string;
  label: string;
  get: (f: TermFigures) => number | null;
  kind: 'count' | 'rate' | 'money';
  /** Drawn on the counts chart or the money chart. */
  chart?: boolean;
}

const COUNT_FIGURES: Figure[] = [
  { key: 'offerings', label: 'Offerings', get: f => f.offerings, kind: 'count' },
  { key: 'registrations', label: 'Registrations', get: f => f.registrations, kind: 'count', chart: true },
  { key: 'people', label: 'People with a place', get: f => f.people, kind: 'count', chart: true },
  { key: 'places', label: 'Places taken', get: f => f.placesTaken, kind: 'count', chart: true },
  { key: 'waitlisted', label: 'On waitlists', get: f => f.waitlisted, kind: 'count', chart: true },
  { key: 'meetings', label: 'Meetings recorded', get: f => f.meetingsHeld, kind: 'count' },
  { key: 'attendance', label: 'Attendance', get: f => f.attendanceRate, kind: 'rate' },
  { key: 'walkins', label: 'Walk-ins', get: f => f.walkIns, kind: 'count', chart: true },
];
const MONEY_FIGURES: Figure[] = [
  { key: 'received', label: 'Money received', get: f => f.receivedCents, kind: 'money', chart: true },
  { key: 'owed', label: 'Still owed to the school', get: f => f.owedCents, kind: 'money', chart: true },
];

function show(kind: Figure['kind'], v: number | null): string {
  if (v === null) return 'No marks yet';
  if (kind === 'money') return formatCents(v);
  if (kind === 'rate') return `${Math.round(v * 100)}%`;
  return String(v);
}

function difference(kind: Figure['kind'], a: number | null, b: number | null): string {
  if (a === null || b === null) return '—';
  const d = kind === 'rate' ? Math.round(a * 100) - Math.round(b * 100) : a - b;
  if (d === 0) return 'Same';
  const sign = d > 0 ? '+' : '−';
  const abs = Math.abs(d);
  if (kind === 'money') return `${sign}${formatCents(abs)}`;
  if (kind === 'rate') return `${sign}${abs} ${abs === 1 ? 'point' : 'points'}`;
  return `${sign}${abs}`;
}

function csvValue(kind: Figure['kind'], v: number | null): string | number {
  if (v === null) return '';
  if (kind === 'money') return centsToDecimal(v);
  if (kind === 'rate') return Math.round(v * 100);
  return v;
}

/** The term listed just before `key` (older), else the one after it. */
export function previousTermKey(terms: readonly Term[], key: string): string {
  const sorted = sortTerms(terms);
  const i = sorted.findIndex(t => t.id === key);
  if (i < 0) return sorted[0]?.id ?? TERM_NONE;
  return sorted[i + 1]?.id ?? sorted[i - 1]?.id ?? key;
}

/** Two terms side by side: counts, attendance and (for finance) money. */
export function CompareTab({ data, terms, termKey, showNone, canFinance, canExport }: {
  data: ReportData; terms: readonly Term[]; termKey: string; showNone: boolean; canFinance: boolean; canExport: boolean;
}) {
  const exportCsv = useCsvExport();
  const [first, setFirst] = useState(termKey);
  const [second, setSecond] = useState(() => previousTermKey(terms, termKey));
  const a = useMemo(() => termFigures(data, first), [data, first]);
  const b = useMemo(() => termFigures(data, second), [data, second]);
  const nameA = termName(terms, first);
  const nameB = termName(terms, second);
  const figures = canFinance ? [...COUNT_FIGURES, ...MONEY_FIGURES] : COUNT_FIGURES;
  const choices = terms.length + (showNone ? 1 : 0);

  if (choices < 2) {
    return <Notice tone="info">There is only one term so far, so there is nothing to compare it with yet.</Notice>;
  }

  const csv = () => exportCsv(`compare-${fileSlug(nameA, 'first')}-${fileSlug(nameB, 'second')}`, [
    ['Figure', nameA, nameB, `Difference (${nameA} minus ${nameB})`],
    ...figures.map(f => {
      const va = f.get(a); const vb = f.get(b);
      return [
        f.kind === 'money' ? `${f.label} ($)` : f.kind === 'rate' ? `${f.label} (%)` : f.label,
        csvValue(f.kind, va), csvValue(f.kind, vb),
        va === null || vb === null ? '' : f.kind === 'money' ? centsToDecimal(va - vb) : f.kind === 'rate' ? Math.round(va * 100) - Math.round(vb * 100) : va - vb,
      ];
    }),
  ]);

  const same = first === second;
  const chartRows = (list: Figure[]) => list.filter(f => f.chart).map(f => ({
    key: f.key, label: f.label, values: [f.get(a) ?? 0, f.get(b) ?? 0],
  }));

  return (
    <div className="space-y-6">
      <div className="card grid gap-4 md:grid-cols-2">
        <TermSelect terms={terms} value={first} onChange={setFirst} showNone={showNone} label="First term" />
        <TermSelect terms={terms} value={second} onChange={setSecond} showNone={showNone} label="Second term" />
      </div>

      {same ? (
        <Notice tone="warning">Both boxes show {nameA}. Choose two different terms to compare.</Notice>
      ) : (
        <>
          <TableCard
            id="report-compare"
            title={`${nameA} compared with ${nameB}`}
            description={`The difference is how much higher (+) or lower (−) ${nameA} is than ${nameB}.`}
            actions={canExport ? <ExportButton onClick={csv} label="Download this table (CSV)" /> : undefined}
          >
            <ReportTable
              caption={`${nameA} compared with ${nameB}`}
              columns={[{ label: 'Figure' }, { label: nameA, numeric: true }, { label: nameB, numeric: true }, { label: 'Difference', numeric: true }]}
              rows={figures.map(f => ({
                key: f.key,
                cells: [f.label, show(f.kind, f.get(a)), show(f.kind, f.get(b)), difference(f.kind, f.get(a), f.get(b))],
              }))}
            />
          </TableCard>

          <section className="card space-y-3" aria-labelledby="compare-counts-heading">
            <h2 id="compare-counts-heading" className="text-lg font-semibold text-gray-900">People and places, side by side</h2>
            <HBarChart
              rows={chartRows(COUNT_FIGURES)}
              series={[nameA, nameB]}
              format={n => String(n)}
              summary={`Bar chart comparing registrations, people, places, waitlists and walk-ins in ${nameA} and ${nameB}. The same figures are in the table above.`}
              labelWidth={210}
            />
          </section>

          {canFinance && (
            <section className="card space-y-3" aria-labelledby="compare-money-heading">
              <h2 id="compare-money-heading" className="text-lg font-semibold text-gray-900">Money, side by side</h2>
              <HBarChart
                rows={chartRows(MONEY_FIGURES)}
                series={[nameA, nameB]}
                format={formatCents}
                tickFormat={formatPrice}
                summary={`Bar chart comparing money received and still owed in ${nameA} and ${nameB}. The same figures are in the table above.`}
                labelWidth={210}
              />
            </section>
          )}
        </>
      )}
    </div>
  );
}
