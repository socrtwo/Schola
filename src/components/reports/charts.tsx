import { useLayoutEffect, useRef, useState } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCents, formatPrice } from '../../domain/money';
import type { Cents } from '../../domain/types';

export interface MoneyBar {
  label: string;
  /** Integer cents, exactly as the report function returned it. */
  cents: Cents;
}

/** One colour for every bar: there is a single series, and the axis labels name each bar. */
const BAR = '#1d4ed8';
const AXIS_TEXT = '#374151';
const GRID = '#e5e7eb';
const AXIS_LINE = '#9ca3af';

/** Width used where the page cannot be measured (it is always measured in a real browser). */
const FALLBACK_WIDTH = 480;

function useMeasuredWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  return { ref, width: width > 0 ? width : FALLBACK_WIDTH };
}

/** A chart of fewer than two bars says nothing a table does not; callers leave it out. */
export const MIN_BARS = 2;

/**
 * A plain bar chart of money amounts. It is a picture of figures that are
 * always also given in a table next to it, so to assistive technology it is a
 * single image with a spoken summary, and it is left off printed reports.
 * Every bar is named on the axis and there is one series, so nothing depends
 * on telling colours apart.
 *
 * Amounts stay in integer cents all the way to the axis; they are only turned
 * into text by `formatCents` / `formatPrice`.
 */
export function MoneyBarChart({ data, summary, seriesName, direction = 'columns' }: {
  data: MoneyBar[];
  /** Read out in place of the picture. Say what it shows and where the figures are. */
  summary: string;
  /** What one bar measures, e.g. "Money recorded". Shown when pointing at a bar. */
  seriesName: string;
  /** "columns" for bars standing on a time axis; "rows" for a list of named amounts. */
  direction?: 'columns' | 'rows';
}) {
  const { ref, width } = useMeasuredWidth();
  const labelEveryBar = data.length <= 8;
  const tick = { fontSize: 13, fill: AXIS_TEXT };
  const tooltip = (
    <Tooltip
      cursor={{ fill: '#f3f4f6' }}
      // The amount shown is the bar's own integer cents, not a number the chart worked out.
      formatter={(_value, _name, item) => {
        const bar = item.payload as MoneyBar | undefined;
        return [bar ? formatCents(bar.cents) : '', seriesName];
      }}
      contentStyle={{ borderRadius: 8, borderColor: AXIS_LINE, color: '#111827', fontSize: 14 }}
    />
  );

  if (direction === 'rows') {
    const height = Math.max(160, data.length * 36 + 40);
    return (
      <div ref={ref} role="img" aria-label={summary} className="w-full print:hidden">
        <BarChart layout="vertical" width={width} height={height} data={data} margin={{ top: 4, right: 72, bottom: 4, left: 8 }}>
          <CartesianGrid horizontal={false} stroke={GRID} />
          <XAxis type="number" allowDecimals={false} tickFormatter={formatPrice} tick={tick} tickLine={false} axisLine={false} />
          <YAxis type="category" dataKey="label" width={104} tick={tick} tickLine={false} axisLine={{ stroke: AXIS_LINE }} />
          {tooltip}
          <Bar dataKey="cents" name={seriesName} fill={BAR} radius={[0, 4, 4, 0]} maxBarSize={24} isAnimationActive={false}>
            {labelEveryBar && <LabelList dataKey="cents" position="right" formatter={formatPrice} fill="#111827" fontSize={13} />}
          </Bar>
        </BarChart>
      </div>
    );
  }

  return (
    <div ref={ref} role="img" aria-label={summary} className="w-full print:hidden">
      <BarChart width={width} height={260} data={data} margin={{ top: 24, right: 8, bottom: 4, left: 8 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="label" tick={tick} tickLine={false} axisLine={{ stroke: AXIS_LINE }} interval="preserveStartEnd" />
        <YAxis allowDecimals={false} tickFormatter={formatPrice} tick={tick} tickLine={false} axisLine={false} width={72} />
        {tooltip}
        <Bar dataKey="cents" name={seriesName} fill={BAR} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false}>
          {labelEveryBar && <LabelList dataKey="cents" position="top" formatter={formatPrice} fill="#111827" fontSize={13} />}
        </Bar>
      </BarChart>
    </div>
  );
}
