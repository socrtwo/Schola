/** The cover on the screen: things are taken hold of, moved and pulled larger with the mouse, a finger or the arrow keys. */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { guidesOf, HANDLES, itemName, resized, snapped, snappedSize, withinPage, type Box, type Guides, type Handle } from '../../../core/catalog/arrange';
import { itemMarks, type CoverRecords } from '../../../core/catalog/cover';
import type { CoverItem, CoverPage } from '../../../core/catalog/types';
import { LETTER, type PictureSizes } from '../../../core/page/types';
import { measure } from '../../../files/typefaces';
import { MarkShape, type ShownPictures } from '../../../ui/PageView';

interface Pull { id: string; handle: Handle | null; from: Box; startX: number; startY: number; box: Box; lines: Guides; moved: boolean }
const NO_LINES: Guides = { x: [], y: [] };

/** On a small item only the corners, or just one, leave room to take hold of the item itself. */
function handlesFor(w: number, h: number): readonly Handle[] {
  if (w < 60 && h < 60) return ['se'];
  return HANDLES.filter(x => (x.length === 2 ? (w >= 60 && h >= 60) || x === 'se' : x === 'n' || x === 's' ? w >= 110 || h >= w : h >= 110 || w > h));
}
const CURSOR: Record<Handle, string> = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize' };

export function CoverCanvas({ page, records, sizes, pictures, selected, onSelect, onPlace, onRemove, onOpen, readOnly, label }: {
  page: CoverPage;
  records: CoverRecords;
  sizes: PictureSizes;
  pictures: ShownPictures;
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** A new place or size. `by` names the control, for undoing. */
  onPlace: (id: string, box: Box, by: string | null) => void;
  onRemove: (id: string) => void;
  /** Clicked twice: to write in it. */
  onOpen: (id: string) => void;
  readOnly: boolean;
  label: string;
}) {
  const id = useId();
  const svg = useRef<SVGSVGElement>(null);
  const [pull, setPull] = useState<Pull | null>(null);
  const live = useRef<Pull | null>(null);
  const set = (p: Pull | null) => { live.current = p; setPull(p); };
  /** Points of the page for one pixel of the screen. */
  const scale = () => LETTER.w / (svg.current?.getBoundingClientRect().width || LETTER.w);
  // The handles stay as large as a fingertip, however small the page is shown.
  const [k, setK] = useState(1);
  useEffect(() => {
    const see = () => setK(scale());
    see();
    if (typeof ResizeObserver === 'undefined' || !svg.current) return;
    const watch = new ResizeObserver(see);
    watch.observe(svg.current);
    return () => watch.disconnect();
  }, []);
  const item = page.items.find(i => i.id === selected) ?? null;
  const box: Box | null = item && (pull?.id === item.id ? pull.box : item);
  const guides = useMemo(() => guidesOf(page.items.filter(i => i.id !== pull?.id && !(i.w >= LETTER.w && i.h >= LETTER.h))), [page.items, pull?.id]);

  const down = (e: PointerEvent, target: CoverItem, handle: Handle | null) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    svg.current?.focus({ preventScroll: true });
    const was = selected === target.id;
    if (!was) onSelect(target.id);
    // A finger that only wants to scroll the page must not move anything: it selects first and moves then.
    if (readOnly || target.locked || (e.pointerType === 'touch' && !was)) return;
    svg.current?.setPointerCapture?.(e.pointerId);
    set({ id: target.id, handle, from: { x: target.x, y: target.y, w: target.w, h: target.h }, startX: e.clientX, startY: e.clientY, box: target, lines: NO_LINES, moved: false });
  };
  const move = (e: PointerEvent) => {
    const p = live.current;
    if (!p) return;
    const [dx, dy] = [(e.clientX - p.startX) * scale(), (e.clientY - p.startY) * scale()];
    if (!p.moved && Math.hypot(e.clientX - p.startX, e.clientY - p.startY) < 4) return;
    const reach = e.altKey ? -1 : 6 * scale();
    const target = page.items.find(i => i.id === p.id);
    if (p.handle) {
      // The logo, a QR code and a picture that is shown whole keep their form when a corner is pulled.
      const keep = e.shiftKey || target?.kind === 'code' || (target?.kind === 'picture' && target.fit === 'contain');
      const next = resized(p.from, p.handle, dx, dy, keep);
      const s = keep ? { box: next, lines: NO_LINES } : snappedSize(next, p.handle, guides, reach);
      set({ ...p, ...s, moved: true });
    } else set({ ...p, ...snapped(withinPage({ ...p.from, x: p.from.x + dx, y: p.from.y + dy }), guides, reach), moved: true });
  };
  const up = () => {
    const p = live.current;
    set(null);
    if (p?.moved) onPlace(p.id, p.box, null);
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && selected) { e.stopPropagation(); onSelect(null); return; }
    if (!item || readOnly || item.locked) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); onRemove(item.id); return; }
    const by = e.shiftKey ? 10 : 1;
    const d = ({ ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] } as Record<string, [number, number]>)[e.key];
    if (!d) return;
    e.preventDefault();
    onPlace(item.id, withinPage({ x: item.x + d[0], y: item.y + d[1], w: item.w, h: item.h }), `keys:${item.id}`);
  };

  const drawn = (i: CoverItem) => {
    const p = pull?.id === i.id && pull.moved ? pull.box : null;
    const marks = (what: CoverItem) => itemMarks(what, records, measure, sizes).map((m, n) => <MarkShape key={n} m={m} id={`${id}-${i.id}-${n}`} pictures={pictures} />);
    if (!p) return <g key={i.id}>{marks(i)}</g>;
    // A cloud of words is laid out again only when it is let go: until then it is stretched.
    if (!pull!.handle || i.kind === 'words' || i.kind === 'mosaic') return <g key={i.id} transform={`translate(${p.x} ${p.y}) scale(${p.w / i.w} ${p.h / i.h}) translate(${-i.x} ${-i.y})`}>{marks(i)}</g>;
    return <g key={i.id}>{marks({ ...i, ...p })}</g>;
  };
  const dot = 5 * k;

  return (
    <svg
      ref={svg} viewBox={`0 0 ${LETTER.w} ${LETTER.h}`} className="block w-full h-auto select-none focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
      role="application" tabIndex={0} aria-label={`${label}. ${item ? `Chosen: ${itemName(item)}. The arrow keys move it.` : 'Choose something from the list, or click it here.'}`}
      onPointerDown={() => onSelect(null)} onPointerMove={move} onPointerUp={up} onPointerCancel={() => set(null)} onKeyDown={keys}
    >
      <rect width={LETTER.w} height={LETTER.h} fill={page.background} />
      {page.items.map(drawn)}
      {page.items.map(i => {
        const b = pull?.id === i.id ? pull.box : i;
        return (
          <rect key={i.id} data-item={i.id} x={b.x} y={b.y} width={b.w} height={b.h} fill="transparent" pointerEvents="all"
            style={{ cursor: readOnly || i.locked ? 'default' : 'move', touchAction: i.id === selected && !readOnly && !i.locked ? 'none' : 'auto' }}
            onPointerDown={e => down(e, i, null)} onDoubleClick={() => onOpen(i.id)} />
        );
      })}
      {pull?.moved && pull.lines.x.map(x => <line key={`x${x}`} x1={x} x2={x} y1={0} y2={LETTER.h} stroke="#d6249f" strokeWidth={1.2 * k} pointerEvents="none" />)}
      {pull?.moved && pull.lines.y.map(y => <line key={`y${y}`} y1={y} y2={y} x1={0} x2={LETTER.w} stroke="#d6249f" strokeWidth={1.2 * k} pointerEvents="none" />)}
      {box && item && (
        <g>
          <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="none" stroke="#ffffff" strokeWidth={3.5 * k} pointerEvents="none" />
          <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="none" stroke="#1d4ed8" strokeWidth={1.8 * k} strokeDasharray={item.locked ? `${5 * k} ${4 * k}` : undefined} pointerEvents="none" />
          {!readOnly && !item.locked && handlesFor(box.w / k, box.h / k).map(h => {
            const x = h.includes('w') ? box.x : h.includes('e') ? box.x + box.w : box.x + box.w / 2;
            const y = h.includes('n') ? box.y : h.includes('s') ? box.y + box.h : box.y + box.h / 2;
            return (
              <g key={h} style={{ cursor: CURSOR[h], touchAction: 'none' }} data-handle={h} onPointerDown={e => down(e, item, h)}>
                <circle cx={x} cy={y} r={18 * k} fill="transparent" />
                <rect x={x - dot} y={y - dot} width={2 * dot} height={2 * dot} fill="#ffffff" stroke="#1d4ed8" strokeWidth={1.8 * k} />
              </g>
            );
          })}
        </g>
      )}
    </svg>
  );
}
