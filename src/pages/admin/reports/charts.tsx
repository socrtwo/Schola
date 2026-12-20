/**
 * Bar charts for the reports. Horizontal bars, so long offering names stay
 * readable in large type.
 *
 * Colors: one series uses the first categorical blue; two series add the
 * orange (checked together for color-blind separation). The orange is
 * lighter than text contrast asks for, so every chart has its numbers
 * printed at the bar ends and the same figures in a table under it; text
 * always uses the text colors, never the series color. Two measures with
 * different units (counts and dollars) are never put on one chart.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import {
  Bar, BarChart, CartesianGrid, LabelList, Legend, ReferenceLine, Tooltip, XAxis, YAxis,
  type TooltipProps,
} from 'recharts';

export const SERIES_COLORS = ['#257de0', '#f47230'] as const;
const INK = '#1f2937';
const INK_MUTED = '#4b5563';
const GRID = '#e5e7eb';
const SURFACE = '#ffffff';

export interface ChartRow {
  key: string;
  /** Category name on the axis (shortened there; shown in full on hover). */
  label: string;
  /** One value per series. */
  values: number[];
  /** Extra words for the hover box, e.g. "10 of 20 places taken". */
  note?: string;
}

/** Width of the chart's box; a fixed width where the browser cannot measure (tests, print preview). */
function useWidth(fallback: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => { if (el.clientWidth > 0) setWidth(el.clientWidth); };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

function shorten(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** An axis name on one line (shortened, full text on hover), never wrapped. */
function CategoryTick({ x, y, payload, chars }: { x?: number; y?: number; payload?: { value: string }; chars: number }) {
  const full = payload?.value ?? '';
  return (
    <text x={x} y={y} dx={-8} dy={5} textAnchor="end" fill={INK} fontSize={15}>
      <title>{full}</title>
      {shorten(full, chars)}
    </text>
  );
}

function HoverBox({ active, payload, rows, series, format }: TooltipProps<number, string> & {
  rows: readonly ChartRow[]; series: readonly string[]; format: (n: number) => string;
}) {
  if (!active || !payload?.length) return null;
  const row = rows.find(r => r.key === (payload[0].payload as { key: string }).key);
  if (!row) return null;
  return (
    <div className="rounded-lg border border-gray-300 bg-white px-3 py-2 shadow-md text-base text-gray-900 max-w-xs">
      <p className="font-semibold">{row.label}</p>
      {row.values.map((v, i) => (
        <p key={series[i]} className="flex items-center gap-2 tabular-nums">
          <span aria-hidden="true" className="inline-block w-3 h-3 rounded-sm" style={{ background: SERIES_COLORS[i] }} />
          {series.length > 1 ? `${series[i]}: ` : ''}{format(v)}
        </p>
      ))}
      {row.note && <p className="text-gray-700">{row.note}</p>}
    </div>
  );
}

/**
 * Horizontal bar chart with one or two series. The chart is a picture for
 * sighted readers; screen readers get `summary`, and everyone gets the table
 * the screen puts next to it.
 */
export function HBarChart({ rows, series, format, tickFormat = format, max, reference, summary, labelWidth = 230 }: {
  rows: readonly ChartRow[];
  /** Series names, at most two (legend shown for two). */
  series: readonly string[];
  /** Values are whole numbers (counts, percents, cents); this words them for labels. */
  format: (n: number) => string;
  /** Shorter words for the axis ticks, e.g. "$500" rather than "$500.00". */
  tickFormat?: (n: number) => string;
  /** Right end of the value axis (e.g. 100 for percent) while every value fits under it. */
  max?: number;
  /** A thin marker line, e.g. at 100% full. */
  reference?: { value: number; label: string };
  summary: string;
  labelWidth?: number;
}) {
  const { ref, width } = useWidth(720);
  const two = series.length > 1;
  const bar = two ? 18 : 22;
  const band = two ? bar * 2 + 2 + 16 : bar + 14;
  const legend = two ? 40 : 0;
  const top = reference ? 28 : 8;
  const height = rows.length * band + 36 + legend + top;
  const biggest = Math.max(0, ...rows.flatMap(r => r.values));
  // A fixed end (100%) when everything fits under it, else rounded steps chosen by the chart.
  const fixedEnd = max !== undefined && biggest <= max;
  const domain: [number, number | 'auto'] = fixedEnd ? [0, max] : [0, biggest > 0 ? 'auto' : 1];
  const ticks = fixedEnd && max === 100 ? [0, 25, 50, 75, 100] : undefined;
  const data = rows.map(r => ({ key: r.key, label: r.label, s0: r.values[0] ?? 0, s1: r.values[1] ?? 0 }));
  const narrow = width < 520;
  const yWidth = narrow ? Math.min(labelWidth, 150) : labelWidth;
  const chars = Math.max(8, Math.floor((yWidth - 12) / 8));

  return (
    <div ref={ref} role="img" aria-label={summary} className="w-full overflow-hidden">
      <BarChart
        width={width}
        height={height}
        data={data}
        layout="vertical"
        margin={{ top, right: 72, bottom: 4, left: 4 }}
        barGap={2}
        barCategoryGap={two ? 16 : 14}
      >
        <CartesianGrid horizontal={false} stroke={GRID} strokeWidth={1} />
        <XAxis
          type="number"
          domain={domain}
          ticks={ticks}
          tickFormatter={tickFormat}
          tick={{ fill: INK_MUTED, fontSize: 14 }}
          axisLine={false}
          tickLine={false}
          allowDecimals={false}
        />
        <YAxis
          type="category"
          dataKey="label"
          width={yWidth}
          tick={<CategoryTick chars={chars} />}
          axisLine={{ stroke: '#9ca3af' }}
          tickLine={false}
        />
        <Tooltip
          cursor={{ fill: '#f3f4f6' }}
          isAnimationActive={false}
          content={<HoverBox rows={rows} series={series} format={format} />}
        />
        {two && (
          <Legend
            verticalAlign="top"
            align="left"
            iconType="square"
            height={legend}
            formatter={(value: string) => <span style={{ color: INK, fontSize: 15 }}>{value}</span>}
          />
        )}
        {reference && (
          <ReferenceLine
            x={reference.value}
            stroke={INK_MUTED}
            strokeWidth={1}
            label={{ value: reference.label, position: 'top', fill: INK, fontSize: 14 }}
          />
        )}
        {series.slice(0, 2).map((name, i) => (
          <Bar
            key={name}
            dataKey={i === 0 ? 's0' : 's1'}
            name={name}
            fill={SERIES_COLORS[i]}
            stroke={SURFACE}
            strokeWidth={two ? 1 : 0}
            barSize={bar}
            radius={[0, 4, 4, 0]}
            isAnimationActive={false}
          >
            <LabelList
              dataKey={i === 0 ? 's0' : 's1'}
              position="right"
              formatter={(v: number) => format(v)}
              fill={INK}
              fontSize={14}
            />
          </Bar>
        ))}
      </BarChart>
    </div>
  );
}

/** "50%" for a rate of 0.5. */
export function percent(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

/** "50%" for a value already in percent. */
export const percentValue = (n: number): string => `${Math.round(n)}%`;
