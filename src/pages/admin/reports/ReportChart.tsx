/**
 * A report's chart on the screen: the same picture as in the PDF, with the
 * figures of a bar or point shown under the pointer, at a touch, or with the
 * arrow keys. The table with every figure always stands under it.
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { drawChart, RADIUS, roughMeasure, type Measure, type Shape } from '../../../core/reports/scene';
import type { ChartSpec } from '../../../core/reports/types';

const rootSize = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

/** The real width of a text in the page's typeface; a good guess where nothing can measure it. */
function measurer(): Measure {
  // jsdom has no canvas, and says so on the console when asked for one.
  if (typeof CanvasRenderingContext2D === 'undefined') return roughMeasure;
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return roughMeasure;
  const family = getComputedStyle(document.body).fontFamily;
  const known = new Map<string, number>();
  return (text, size, bold) => {
    const key = `${bold ? 'b' : ''}${size}|${text}`;
    let width = known.get(key);
    if (width === undefined) {
      context.font = `${bold ? 700 : 400} ${size}px ${family}`;
      width = context.measureText(text).width;
      known.set(key, width);
    }
    return width;
  };
}

/** A rectangle with two corners rounded: the end of a bar that shows its value. */
function barPath(s: Extract<Shape, { kind: 'rect' }>): string {
  const r = Math.min(RADIUS, s.w / 2, s.h / 2);
  const [tl, tr, br, bl] = { none: [0, 0, 0, 0], right: [0, r, r, 0], left: [r, 0, 0, r], top: [r, r, 0, 0], bottom: [0, 0, r, r], all: [r, r, r, r] }[s.round];
  const { x, y, w, h } = s;
  return `M${x + tl},${y}H${x + w - tr}${tr ? `a${tr},${tr} 0 0 1 ${tr},${tr}` : ''}V${y + h - br}${br ? `a${br},${br} 0 0 1 ${-br},${br}` : ''}`
    + `H${x + bl}${bl ? `a${bl},${bl} 0 0 1 ${-bl},${-bl}` : ''}V${y + tl}${tl ? `a${tl},${tl} 0 0 1 ${tl},${-tl}` : ''}Z`;
}

function draw(s: Shape, i: number) {
  switch (s.kind) {
    case 'rect': return s.w > 0 && s.h > 0 ? <path key={i} data-mark="" d={barPath(s)} fill={s.fill} /> : null;
    case 'line': return <line key={i} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={s.stroke} strokeWidth={s.width} />;
    case 'path': return <polyline key={i} data-mark="" points={s.points.map(p => `${p.x},${p.y}`).join(' ')} fill="none" stroke={s.stroke} strokeWidth={s.width} strokeLinejoin="round" strokeLinecap="round" />;
    case 'dot': return <circle key={i} cx={s.x} cy={s.y} r={s.r} fill={s.fill} stroke={s.ring} strokeWidth={2} />;
    case 'text': return <text key={i} x={s.x} y={s.y} fontSize={s.size} fill={s.fill} textAnchor={s.anchor} fontWeight={s.bold ? 700 : 400}>{s.text}</text>;
  }
}

export function ReportChart({ spec, showTitle }: { spec: ChartSpec; showTitle: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const helpId = useId();
  const [size, setSize] = useState({ width: 640, scale: 1 });
  const [at, setAt] = useState<number | null>(null);
  const [measure, setMeasure] = useState<Measure>(() => roughMeasure);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      if (el.clientWidth > 0) setSize(old => (old.width === el.clientWidth && old.scale === rootSize() / 16 ? old : { width: el.clientWidth, scale: rootSize() / 16 }));
    };
    fit();
    setMeasure(() => measurer());
    let frame = 0;
    const later = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(fit); };
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(later);
    watch?.observe(el);
    // The letters get another width when the page's own typeface arrives.
    let gone = false;
    void document.fonts?.ready.then(() => { if (!gone) setMeasure(() => measurer()); });
    return () => { gone = true; watch?.disconnect(); cancelAnimationFrame(frame); };
  }, []);

  const { width, scale } = size;
  const scene = useMemo(() => drawChart(spec, width / scale, measure), [spec, width, scale, measure]);
  useEffect(() => setAt(null), [spec]);
  const spot = at === null ? null : scene.spots[at] ?? null;

  const onKeyDown = (e: KeyboardEvent) => {
    const n = scene.spots.length;
    const next = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (at === null ? 0 : Math.min(n - 1, at + 1))
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (at === null ? n - 1 : Math.max(0, at - 1))
        : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : e.key === 'Escape' ? null : undefined;
    if (next === undefined || n === 0) return;
    e.preventDefault();
    setAt(next);
  };

  return (
    <figure className="print-keep">
      {showTitle && <figcaption className="text-base font-semibold text-gray-900 mb-2">{spec.title}</figcaption>}
      <div
        ref={box}
        className="relative rounded-lg"
        tabIndex={0}
        role="group"
        aria-label={`${spec.title}: chart`}
        aria-describedby={helpId}
        onKeyDown={onKeyDown}
        onBlur={() => setAt(null)}
        onPointerLeave={e => { if (e.pointerType === 'mouse') setAt(null); }}
      >
        <p id={helpId} className="sr-only">Press the arrow keys to hear the figures one by one. The same figures are in the table.</p>
        <svg role="img" aria-label={spec.summary} viewBox={`0 0 ${scene.width} ${scene.height}`} width={scene.width * scale} height={scene.height * scale} className="block max-w-full h-auto">
          {spot && <rect x={spot.x} y={spot.y} width={spot.w} height={spot.h} fill="#111827" opacity={0.06} rx={4} />}
          {scene.shapes.map(draw)}
          {scene.spots.map((s, i) => (
            <rect key={i} data-spot="" x={s.x} y={s.y} width={s.w} height={s.h} fill="transparent" onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)} />
          ))}
        </svg>
        {spot && (
          <div
            className="pointer-events-none absolute z-10 w-max max-w-[16rem] rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-lg print:hidden"
            // Moved back by as much of its own width as the point is across, it never leaves the chart.
            style={{ left: `${(spot.at.x / scene.width) * 100}%`, top: spot.at.y * scale, transform: `translateX(-${(spot.at.x / scene.width) * 100}%)` }}
          >
            <p className="font-semibold">{spot.title}</p>
            {spot.rows.map(r => (
              <p key={r.name} className="flex items-center gap-2">
                <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: r.color }} aria-hidden="true" />
                <span className="font-semibold tabular-nums">{r.value}</span><span className="text-gray-700">{r.name}</span>
              </p>
            ))}
          </div>
        )}
        <p className="sr-only" role="status">{spot ? `${spot.title}: ${spot.rows.map(r => `${r.name} ${r.value}`).join(', ')}` : ''}</p>
      </div>
      {spec.note && <p className="mt-2 text-sm text-gray-700">{spec.note}</p>}
    </figure>
  );
}
