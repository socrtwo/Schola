/** A page of the catalog, a cover or a poster on the screen: the same drawing as in the PDF. */
import { memo, useId, type CSSProperties } from 'react';
import { pictureBox, type Mark, type Page, type PictureMark } from '../core/page/types';
import { lettersFor } from '../files/typefaces';

/** What a picture looks like on the screen. */
export interface ShownPicture { src: string; w: number; h: number }
export type ShownPictures = ReadonlyMap<string, ShownPicture>;

/** Letters as wide as they are in the PDF: no pairs moved together, no joined letters. */
const LETTERS: CSSProperties = { fontKerning: 'none', fontVariantLigatures: 'none', whiteSpace: 'pre' };

function PictureShape({ m, picture, clip }: { m: PictureMark; picture: ShownPicture; clip: string }) {
  const box = pictureBox(m, picture);
  const cut = box.cut || !!m.radius;
  return (
    <g opacity={m.opacity}>
      {cut && <clipPath id={clip}><rect x={m.x} y={m.y} width={m.w} height={m.h} rx={m.radius ?? 0} /></clipPath>}
      <image href={picture.src} x={box.x} y={box.y} width={box.w} height={box.h} preserveAspectRatio="none" clipPath={cut ? `url(#${clip})` : undefined}>
        {m.alt && <title>{m.alt}</title>}
      </image>
    </g>
  );
}

export function MarkShape({ m, id, pictures }: { m: Mark; id: string; pictures: ShownPictures }) {
  switch (m.kind) {
    case 'text':
      return (
        <text
          x={m.x} y={m.y} fontFamily={`"${lettersFor(m).name}"`} fontSize={m.size} fill={m.color ?? '#111111'} opacity={m.opacity} style={LETTERS}
          transform={m.angle ? `rotate(${-m.angle} ${m.x} ${m.y})` : undefined}
        >{m.text}</text>
      );
    case 'box':
      return <rect x={m.x} y={m.y} width={Math.max(0, m.w)} height={Math.max(0, m.h)} rx={m.radius} fill={m.fill ?? 'none'} stroke={m.stroke} strokeWidth={m.strokeWidth} opacity={m.opacity} />;
    case 'ellipse':
      return <ellipse cx={m.x + m.w / 2} cy={m.y + m.h / 2} rx={Math.max(0, m.w / 2)} ry={Math.max(0, m.h / 2)} fill={m.fill ?? 'none'} stroke={m.stroke} strokeWidth={m.strokeWidth} opacity={m.opacity} />;
    case 'line':
      return <line x1={m.x1} y1={m.y1} x2={m.x2} y2={m.y2} stroke={m.stroke} strokeWidth={m.strokeWidth} opacity={m.opacity} />;
    case 'squares': {
      let d = '';
      m.rows.forEach((row, r) => { for (const run of row.matchAll(/1+/g)) d += `M${m.x + run.index! * m.size} ${m.y + r * m.size}h${run[0].length * m.size}v${m.size}h${-run[0].length * m.size}z`; });
      return <path d={d} fill={m.fill} shapeRendering="crispEdges">{m.alt && <title>{m.alt}</title>}</path>;
    }
    case 'picture': {
      const picture = pictures.get(m.picture);
      if (picture) return <PictureShape m={m} picture={picture} clip={id} />;
      // Still loading, or gone: the place stays visible.
      return <rect x={m.x} y={m.y} width={m.w} height={m.h} fill="#eef1f5" stroke="#c3c9d2" strokeDasharray="4 3" />;
    }
  }
}

export const PageView = memo(function PageView({ page, pictures, label, className = '' }: { page: Page; pictures: ShownPictures; label: string; className?: string }) {
  const id = useId();
  return (
    <svg viewBox={`0 0 ${page.w} ${page.h}`} role="img" aria-label={label} className={`block w-full h-auto ${className}`} xmlns="http://www.w3.org/2000/svg">
      <rect width={page.w} height={page.h} fill={page.background ?? '#ffffff'} />
      {page.marks.map((m, i) => <MarkShape key={i} m={m} id={`${id}-${i}`} pictures={pictures} />)}
    </svg>
  );
});
