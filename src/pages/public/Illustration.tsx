/**
 * Drawn illustrations for offerings that have no picture of their own, so that
 * no class or event stands there bare. The subject decides what is drawn, the
 * title which colors and details: the same class always looks the same, and
 * neighbors differ. Decoration only.
 */
import { useId, type ReactNode } from 'react';
import type { PublicOffering } from '../../core/publicRegistration';

interface Palette { sky: [string, string]; sun: string; mid: string; deep: string; light: string }
const PALETTES: readonly Palette[] = [
  { sky: ['#fdeacb', '#f4b189'], sun: '#dd6a3f', mid: '#8a3350', deep: '#2d2d55', light: '#fff6e6' },
  { sky: ['#dcf2ef', '#8ccfcd'], sun: '#ec8f4c', mid: '#1f7a83', deep: '#123f5a', light: '#fffaf0' },
  { sky: ['#f1f6d6', '#bcd98c'], sun: '#e3ac34', mid: '#4b8a4a', deep: '#1f4d3d', light: '#fffdf2' },
  { sky: ['#eee3f8', '#c0a0e2'], sun: '#f0a45c', mid: '#7a4fae', deep: '#38235e', light: '#fffaf3' },
  { sky: ['#fde6e4', '#f0a5ae'], sun: '#e6b84f', mid: '#b8425f', deep: '#51203f', light: '#fff8f1' },
  { sky: ['#e3eefb', '#9cc1ee'], sun: '#f4b860', mid: '#3a6fb5', deep: '#1b3563', light: '#fffdf6' },
];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

type Scene = (p: Palette, n: (i: number, span: number) => number) => ReactNode;

const note = (x: number, y: number, k: number, fill: string, pair = false) => (
  <g key={`${x}-${y}`} transform={`translate(${x} ${y}) scale(${k})`} fill={fill}>
    <ellipse cx="0" cy="0" rx="13" ry="9" transform="rotate(-20)" /><rect x="9" y="-62" width="5" height="60" />
    {pair ? <><ellipse cx="46" cy="-8" rx="13" ry="9" transform="rotate(-20 46 -8)" /><rect x="55" y="-70" width="5" height="60" /><path d="M9-62 60-70v15L9-47z" /></>
      : <path d="M14-62c2 18 24 20 20 44-3-14-12-18-20-20z" />}
  </g>
);
const hills = (p: Palette, shift = 0) => (
  <>
    <path d={`M0 290C110 ${230 + shift} 210 ${250 + shift} 330 290S560 ${240 - shift} 640 270V400H0z`} fill={p.mid} opacity=".55" />
    <path d={`M0 330C120 ${290 - shift} 260 350 380 320S560 300 640 ${325 + shift / 2}V400H0z`} fill={p.mid} />
    <path d="M0 372c140-34 260-8 360-10s190-26 280-6v44H0z" fill={p.deep} />
  </>
);
const tree = (x: number, y: number, k: number, p: Palette) => (
  <g key={x} transform={`translate(${x} ${y}) scale(${k})`}><rect x="-4" y="-34" width="8" height="40" fill={p.deep} /><path d="M0-130 34-70H20l26 42H-46l26-42h-14z" fill={p.deep} /></g>
);
const gull = (x: number, y: number, k: number, c: string) => <path key={`${x}${y}`} d={`M${x} ${y}q${12 * k}-${14 * k} ${24 * k} 0q${12 * k}-${14 * k} ${24 * k} 0`} fill="none" stroke={c} strokeWidth={3.5 * k} strokeLinecap="round" />;
const book = (x: number, y: number, w: number, h: number, c: string, light: string) => <g key={`${x}-${y}`}><rect x={x} y={y} width={w} height={h} rx="4" fill={c} /><rect x={x + 14} y={y + h * 0.28} width={w - 28} height={h * 0.16} fill={light} opacity=".75" /></g>;

const SCENES = {
  piano: (p, n) => (
    <>
      {[0, 1, 2, 3, 4].map(i => <path key={i} d={`M0 ${100 + i * 20}C160 ${50 + i * 20} 330 ${180 + i * 20} 640 ${84 + i * 20}`} fill="none" stroke={p.light} strokeWidth="3" opacity=".9" />)}
      {note(110 + n(1, 40), 140, 1.15, p.deep, true)}{note(300 + n(2, 50), 176, 1.3, p.mid)}{note(470 + n(3, 40), 150, 1.2, p.deep, n(4, 2) === 1)}
      <rect x="0" y="282" width="640" height="118" fill={p.deep} />
      {Array.from({ length: 14 }, (_, i) => <rect key={i} x={i * 46 + 1.5} y="292" width="43" height="120" rx="4" fill={p.light} />)}
      {Array.from({ length: 13 }, (_, i) => ([2, 6, 9, 13].includes(i) ? null : <rect key={i} x={i * 46 + 32} y="288" width="28" height="66" rx="3" fill={p.deep} />))}
    </>
  ),
  violin: (p, n) => (
    <>
      {note(96, 170, 1.3, p.mid, true)}{note(520 + n(1, 30), 130, 1.2, p.deep)}{note(560, 300, 1, p.mid)}
      <g transform={`rotate(${24 + n(2, 10)} 320 210)`}>
        <path d="M320 150c52-4 74 30 62 62-6 16-22 22-20 38 2 18 44 26 40 76-4 46-44 62-82 62s-78-16-82-62c-4-50 38-58 40-76 2-16-14-22-20-38-12-32 10-66 62-62z" fill={p.sun} />
        <path d="M320 162c40-2 58 24 48 48-6 14-20 22-18 42 2 22 42 32 38 74-4 36-36 50-68 50" fill="none" stroke={p.light} strokeWidth="3" opacity=".5" />
        <rect x="309" y="-10" width="22" height="210" rx="6" fill={p.deep} /><circle cx="320" cy="-14" r="15" fill={p.deep} />
        <path d="M284 262q-12 20 0 42M356 262q12 20 0 42" stroke={p.deep} strokeWidth="6" fill="none" strokeLinecap="round" />
        <rect x="292" y="312" width="56" height="9" rx="3" fill={p.deep} /><path d="M308 326h24l-6 46h-12z" fill={p.deep} />
        {[314, 318, 322, 326].map(x => <path key={x} d={`M${x}-4V330`} stroke={p.light} strokeWidth="1.3" />)}
      </g>
      <g transform="rotate(-38 320 210)"><rect x="120" y="270" width="420" height="5" rx="2" fill={p.deep} /><rect x="130" y="280" width="390" height="4" fill={p.light} /></g>
    </>
  ),
  stage: (p, n) => (
    <>
      <rect width="640" height="400" fill={p.deep} />
      <path d={`M${200 + n(1, 60)} 0 90 330h420L${300 + n(1, 60)} 0z`} fill={p.sun} opacity=".28" /><path d="M440 0 190 330h340L500 0z" fill={p.light} opacity=".2" />
      <ellipse cx="320" cy="338" rx="215" ry="30" fill={p.sky[1]} opacity=".65" />
      <rect x="316" y="180" width="8" height="150" fill={p.light} /><ellipse cx="320" cy="334" rx="44" ry="9" fill={p.light} /><rect x="302" y="134" width="36" height="62" rx="18" fill={p.sun} /><path d="M302 158h36M302 172h36" stroke={p.deep} strokeWidth="3" />
      {[0, 1].map(s => (
        <g key={s} transform={s ? 'translate(640 0) scale(-1 1)' : undefined}>
          <path d="M0 0h190c-6 120-60 190-150 250 10 60 8 110 0 150H0z" fill={p.mid} />
          {[36, 78, 120].map(x => <path key={x} d={`M${x} 0c-2 110-14 180-${x / 1.6} 250`} stroke={p.deep} strokeWidth="6" opacity=".35" fill="none" />)}
          <path d="M34 246q20 16 44-6l-6 18q-18 12-40 6z" fill={p.sun} />
        </g>
      ))}
      <path d="M0 0h640v44q-40 30-80 0t-80 0-80 0-80 0-80 0-80 0-80 0-80 0z" fill={p.mid} /><path d="M0 44q40 30 80 0t80 0 80 0 80 0 80 0 80 0 80 0 80 0" fill="none" stroke={p.sun} strokeWidth="6" />
    </>
  ),
  easel: (p, n) => (
    <>
      <path d="M0 330h640v70H0z" fill={p.mid} opacity=".5" />
      <path d="M232 380 300 60M408 380 340 60M320 60v300" stroke={p.deep} strokeWidth="13" strokeLinecap="round" />
      <rect x="196" y="84" width="248" height="186" rx="4" fill={p.light} stroke={p.deep} strokeWidth="7" />
      <clipPath id="canvas"><rect x="202" y="90" width="236" height="174" /></clipPath>
      <g clipPath="url(#canvas)"><rect x="202" y="90" width="236" height="174" fill={p.sky[1]} /><circle cx={270 + n(1, 110)} cy="142" r="28" fill={p.sun} /><path d="M202 216c60-44 110-20 150-6s60-20 86-16v76H202z" fill={p.mid} /><path d="M202 244c80-20 150 6 236-10v40H202z" fill={p.deep} /></g>
      <rect x="184" y="270" width="272" height="14" rx="4" fill={p.deep} />
      <g transform="translate(86 262)"><path d="M0 50C-10 0 50-26 96-8s44 74 6 82c-20 4-18-16-36-14S10 92 0 50z" fill={p.light} stroke={p.deep} strokeWidth="5" />{[[26, 22, p.sun], [56, 10, p.mid], [88, 20, p.deep], [22, 52, p.sky[1]]].map(([x, y, c]) => <circle key={String(x)} cx={x} cy={y} r="10" fill={c as string} />)}</g>
      <g transform={`rotate(${16 + n(2, 14)} 540 250)`}><rect x="534" y="150" width="11" height="150" rx="5" fill={p.sun} /><rect x="531" y="130" width="17" height="26" fill={p.light} /><path d="M531 130q8-44 10-44t7 44z" fill={p.mid} /></g>
    </>
  ),
  temple: (p, n) => (
    <>
      <circle cx={150 + n(1, 340)} cy="130" r="62" fill={p.sun} />
      <path d="M0 322c150-40 480-40 640 0v78H0z" fill={p.mid} />
      <path d="M320 62 528 146H112z" fill={p.light} stroke={p.deep} strokeWidth="6" strokeLinejoin="round" /><circle cx="320" cy="118" r="15" fill={p.sun} />
      <rect x="124" y="146" width="392" height="24" fill={p.light} stroke={p.deep} strokeWidth="6" />
      {[142, 216, 290, 364, 438].map(x => <g key={x}><rect x={x} y="172" width="46" height="138" fill={p.light} stroke={p.deep} strokeWidth="5" /><path d={`M${x + 15} 180v122M${x + 30} 180v122`} stroke={p.deep} strokeWidth="3" opacity=".4" /></g>)}
      <rect x="110" y="308" width="420" height="18" fill={p.light} stroke={p.deep} strokeWidth="6" /><rect x="88" y="326" width="464" height="20" fill={p.light} stroke={p.deep} strokeWidth="6" />
    </>
  ),
  letter: (p, n) => (
    <>
      <g transform={`rotate(${-7 + n(1, 5)} 320 200)`}>
        <path d="M170 64h280c28 0 28 40 0 40v222c0 34-40 34-40 0H150c-34 0-34-40 0-40h20z" fill={p.light} stroke={p.deep} strokeWidth="6" strokeLinejoin="round" />
        {[132, 160, 188, 216, 244].map((y, i) => <path key={y} d={`M200 ${y}q20-9 40 0t40 0 40 0 ${i === 4 ? '20 0' : '40 0 30 0'}`} fill="none" stroke={p.mid} strokeWidth="5" strokeLinecap="round" />)}
        <path d="M206 284q30-26 50 0t60-8" fill="none" stroke={p.deep} strokeWidth="5" strokeLinecap="round" /><circle cx="392" cy="282" r="25" fill={p.sun} /><circle cx="392" cy="282" r="14" fill="none" stroke={p.light} strokeWidth="4" />
      </g>
      <path d="M560 40c-80 30-150 120-190 236l12 6C430 200 540 170 560 40z" fill={p.mid} /><path d="M556 50C480 110 410 190 376 282" stroke={p.light} strokeWidth="4" fill="none" /><path d="M376 276l-14 34 22-26z" fill={p.deep} />
    </>
  ),
  nature: (p, n) => (
    <>
      <circle cx={140 + n(1, 360)} cy="130" r="66" fill={p.sun} /><circle cx={140 + n(1, 360)} cy="130" r="92" fill={p.sun} opacity=".22" />
      <path d="M0 300 130 150l70 78 90-118 130 150 70-70 150 110v100H0z" fill={p.mid} opacity=".35" /><path d="M290 110l-34 45 20 10 14-10 16 14 18-12z" fill={p.light} />
      {hills(p, n(2, 30))}{tree(90, 360, 0.9, p)}{tree(150, 372, 0.66, p)}{tree(500 + n(3, 40), 362, 1, p)}{tree(576, 374, 0.7, p)}
      {gull(330, 96, 1, p.deep)}{gull(400, 70, 0.7, p.deep)}{gull(290, 60, 0.6, p.deep)}
    </>
  ),
  bird: (p, n) => (
    <>
      <circle cx={470 + n(1, 70)} cy="110" r="58" fill={p.sun} />
      <path d="M-10 300C140 260 360 318 650 262" stroke={p.deep} strokeWidth="18" fill="none" strokeLinecap="round" /><path d="M420 282c40-50 60-60 110-70M120 282c-20-40-50-54-80-60" stroke={p.deep} strokeWidth="10" fill="none" strokeLinecap="round" />
      {[[530, 212, 20], [488, 234, -30], [560, 250, 60], [40, 222, 30], [78, 244, 80], [590, 300, 100], [180, 316, 120]].map(([x, y, r]) => <path key={`${x}`} transform={`translate(${x} ${y}) rotate(${r})`} d="M0 0q24-26 54 0q-30 26-54 0z" fill={p.mid} />)}
      <path d="M196 236 110 300l30 8 82-40z" fill={p.deep} /><path d="M176 232c8-82 74-132 138-124 26-26 72-18 82 18l34 12-34 12c-8 84-64 134-128 134-54 0-94-18-92-52z" fill={p.mid} />
      <path d="M310 150c50 20 70 70 30 126-20 10-42 8-72 6 34-34 50-84 42-132z" fill={p.light} opacity=".9" /><path d="M186 226c30-60 80-64 120-44-10 50-60 84-116 76z" fill={p.deep} /><path d="M206 224c26-30 56-34 84-26M216 242c22-18 44-22 62-20" stroke={p.sky[1]} strokeWidth="4" fill="none" strokeLinecap="round" />
      <circle cx="366" cy="124" r="9" fill={p.light} /><circle cx="368" cy="124" r="5" fill={p.deep} /><path d="M396 126l38 12-36 12z" fill={p.sun} /><path d="M268 282v22M292 280v22" stroke={p.sun} strokeWidth="6" strokeLinecap="round" />
    </>
  ),
  space: (p, n) => (
    <>
      <rect width="640" height="400" fill={p.deep} /><path d="M0 250C180 120 420 320 640 130V400H0z" fill={p.mid} opacity=".45" />
      {Array.from({ length: 42 }, (_, i) => <circle key={i} cx={(i * 97 + n(1, 60)) % 640} cy={(i * 61 + n(2, 50)) % 300} r={i % 7 === 0 ? 3.6 : i % 3 ? 1.5 : 2.3} fill={p.light} />)}
      <g transform={`rotate(-16 ${420 - n(3, 60)} 130)`}><circle cx={420 - n(3, 60)} cy="130" r="68" fill={p.sun} /><path d={`M${352 - n(3, 60)} 118q68 26 136 0M${356 - n(3, 60)} 150q64 24 128 0`} stroke={p.light} strokeWidth="6" opacity=".45" fill="none" /><ellipse cx={420 - n(3, 60)} cy="134" rx="122" ry="24" fill="none" stroke={p.light} strokeWidth="9" strokeDasharray="250 90" strokeDashoffset="-4" /></g>
      <circle cx="120" cy="92" r="30" fill={p.light} /><circle cx="134" cy="84" r="27" fill={p.deep} />
      <path d="M0 352c150-50 420-30 640-8v56H0z" fill="#0d1526" /><g transform="translate(196 318)"><path d="M0 10-30 74M0 10l30 64M0 10v64" stroke="#0d1526" strokeWidth="7" strokeLinecap="round" /><g transform="rotate(-36)"><rect x="-56" y="-15" width="124" height="28" rx="6" fill={p.sky[1]} /><rect x="62" y="-20" width="16" height="38" rx="4" fill={p.light} /><rect x="-76" y="-8" width="22" height="14" fill={p.light} /></g></g>
    </>
  ),
  network: (p, n) => (
    <>
      {[[90, 92], [210, 60], [330, 104], [460, 58], [560, 120], [118, 210], [540, 224]].map(([x, y], i, all) => {
        const [a, b] = all[(i + 2 + n(1, 2)) % all.length];
        return <g key={x}><path d={`M${x} ${y}L${a} ${b}M${x} ${y}L320 210`} stroke={p.mid} strokeWidth="4" opacity=".5" /><circle cx={x} cy={y} r={i % 2 ? 15 : 21} fill={i % 3 ? p.sun : p.mid} /><circle cx={x} cy={y} r="7" fill={p.light} /></g>;
      })}
      <rect x="176" y="138" width="288" height="184" rx="14" fill={p.deep} /><rect x="190" y="152" width="260" height="156" rx="5" fill={p.light} />
      <circle cx="268" cy="230" r="48" fill={p.mid} /><path d="M220 230h96M268 182v96M268 182c-32 30-32 66 0 96M268 182c32 30 32 66 0 96" stroke={p.light} strokeWidth="4" fill="none" />
      <rect x="338" y="190" width="90" height="13" rx="6" fill={p.sun} /><rect x="338" y="216" width="70" height="13" rx="6" fill={p.mid} opacity=".6" /><rect x="338" y="242" width="82" height="13" rx="6" fill={p.mid} opacity=".6" /><rect x="338" y="268" width="50" height="13" rx="6" fill={p.mid} opacity=".6" />
      <path d="M130 322h380l26 32c0 10-6 14-14 14H118c-8 0-14-4-14-14z" fill={p.mid} /><rect x="272" y="330" width="96" height="10" rx="5" fill={p.light} opacity=".7" />
    </>
  ),
  books: (p, n) => (
    <>
      <circle cx="320" cy="170" r={118 + n(1, 20)} fill={p.sun} opacity=".3" />
      <path d="M320 150C270 110 180 104 92 122v196c90-18 176-10 228 28 52-38 138-46 228-28V122c-88-18-178-12-228 28z" fill={p.light} stroke={p.deep} strokeWidth="7" strokeLinejoin="round" /><path d="M320 150v196" stroke={p.deep} strokeWidth="6" />
      <path d="M78 140v204c100-20 186-8 242 30 56-38 142-50 242-30V140" fill="none" stroke={p.mid} strokeWidth="13" strokeLinejoin="round" />
      {[160, 188, 216, 244, 272].map((y, i) => <g key={y} fill="none" stroke={p.mid} strokeWidth="5" strokeLinecap="round" opacity=".7"><path d={`M128 ${y}c56-8 104-2 ${i === 4 ? 90 : 152} ${i === 4 ? 4 : 22}`} /><path d={`M512 ${y}c-56-8-104-2-152 22`} /></g>)}
      <path d="M452 110v88l17-16 17 18v-86z" fill={p.sun} />
      {[[200, 66], [320, 46], [440, 72], [260, 92]].map(([x, y], i) => <path key={x} transform={`translate(${x + n(i, 14)} ${y}) scale(${i % 2 ? 0.7 : 1})`} d="M0-20 5-5 20 0 5 5 0 20-5 5-20 0-5-5z" fill={i % 2 ? p.mid : p.sun} />)}
    </>
  ),
  world: (p, n) => (
    <>
      <path d="M0 340h640v60H0z" fill={p.mid} opacity=".45" />
      <path d="M320 20a176 176 0 0 1 124 300" fill="none" stroke={p.sun} strokeWidth="13" strokeLinecap="round" /><path d="M320 340v30M250 380q70-26 140 0z" stroke={p.deep} strokeWidth="12" fill={p.deep} strokeLinejoin="round" />
      <g transform={`rotate(${-14 - n(1, 10)} 320 184)`}><circle cx="320" cy="184" r="142" fill={p.mid} /><path d="M236 84c40-30 88-22 96 6s-36 30-30 56-40 34-52 64-56-18-62-46 18-58 48-80zM356 120c44-16 76 4 86 40s-16 50-20 82-44 40-52 10 12-46-8-66-30-54-6-66zM258 272c20-10 50 4 48 26s-22 18-34 14-26-34-14-40z" fill={p.sky[0]} /><ellipse cx="320" cy="184" rx="142" ry="142" fill="none" stroke={p.deep} strokeWidth="6" /><path d="M178 184h284M198 114h244M198 254h244M320 42c-74 76-74 208 0 284M320 42c74 76 74 208 0 284" stroke={p.deep} strokeWidth="2.5" fill="none" opacity=".45" /></g>
      {book(64, 320, 128, 26, p.deep, p.light)}{book(78, 296, 104, 24, p.sun, p.light)}
    </>
  ),
  health: (p, n) => (
    <>
      <circle cx="320" cy="250" r="148" fill={p.sun} opacity=".3" /><circle cx="320" cy="250" r="102" fill={p.sun} opacity=".55" />
      {Array.from({ length: 9 }, (_, i) => <path key={i} d="M320 84v-38" transform={`rotate(${-80 + i * 20} 320 250)`} stroke={p.sun} strokeWidth="9" strokeLinecap="round" />)}
      <path d="M0 322c160-34 480-34 640 0v78H0z" fill={p.mid} />
      {[-62, -34, 34, 62].map(r => <path key={r} transform={`rotate(${r} 320 336)`} d="M320 336c-44-50-44-110 0-160 44 50 44 110 0 160z" fill={p.mid} stroke={p.light} strokeWidth="5" />)}
      <path d="M320 340c-50-56-50-126 0-184 50 58 50 128 0 184z" fill={p.sky[1]} stroke={p.light} strokeWidth="5" />
      <path d="M320 276c-16-15-32-26-32-43 0-20 24-27 32-9 8-18 32-11 32 9 0 17-16 28-32 43z" fill={p.deep} />
      {[120 + n(1, 30), 500 + n(2, 30)].map(x => <g key={x} stroke={p.deep} strokeWidth="6" fill="none" strokeLinecap="round"><path d={`M${x} 372v-92`} />{[300, 322, 344].map(y => <path key={y} d={`M${x} ${y}q-26-4-32-26M${x} ${y}q26-4 32-26`} />)}</g>)}
    </>
  ),
  travel: (p, n) => (
    <>
      <circle cx="520" cy="96" r="46" fill={p.sun} />{hills(p, 20)}<path d="M300 400c-10-44 70-54 40-88s60-30 70-52l8 2c-4 24-50 26-28 56s-30 40-16 82z" fill={p.light} opacity=".85" />
      <g transform={`translate(${170 + n(1, 80)} ${20 + n(2, 24)})`}><path d="M0 92C0 30 46-4 92-4s92 34 92 96c0 52-52 88-66 116H66C52 180 0 144 0 92z" fill={p.mid} /><path d="M46 92C46 30 70-4 92-4s46 34 46 96c0 52-24 88-30 116H76C70 180 46 144 46 92z" fill={p.sun} /><path d="M76 92C76 30 84-4 92-4s16 34 16 96c0 52-6 88-8 116H84c-2-28-8-64-8-116z" fill={p.light} /><path d="M68 208l8 32M116 208l-8 32" stroke={p.deep} strokeWidth="4" /><rect x="70" y="238" width="44" height="30" rx="5" fill={p.deep} /></g>
      {gull(440, 168, 0.8, p.deep)}{gull(500, 196, 0.6, p.deep)}
    </>
  ),
  ship: (p, n) => (
    <>
      <circle cx={130 + n(1, 60)} cy="116" r="54" fill={p.sun} /><path d="M420 92q30-34 68-12 40-24 62 12 34 4 30 30H396q-6-28 24-30z" fill={p.light} opacity=".8" />
      <path d="M120 252h400l-46 74H172z" fill={p.deep} /><path d="M120 252h400l-8 14H128z" fill={p.sun} /><rect x="190" y="208" width="262" height="44" rx="4" fill={p.light} />{[212, 250, 288, 326, 364, 402].map(x => <circle key={x} cx={x + 10} cy="230" r="8" fill={p.mid} />)}
      {[232, 300, 368].map((x, i) => <g key={x}><path d={`M${x} 132h38l-4 76h-30z`} fill={p.mid} /><path d={`M${x} 132h38l-1 18H${x + 1}z`} fill={p.deep} /><path d={`M${x + 18} 122q-${20 + n(i, 16)}-34-64-30`} stroke={p.light} strokeWidth="13" fill="none" strokeLinecap="round" opacity=".7" /></g>)}
      <path d="M0 312q32-22 64 0t64 0 64 0 64 0 64 0 64 0 64 0 64 0 64 0 64 0v88H0z" fill={p.mid} /><path d="M-32 346q32-22 64 0t64 0 64 0 64 0 64 0 64 0 64 0 64 0 64 0 64 0v60H-32z" fill={p.deep} opacity=".75" />
    </>
  ),
  ideas: (p, n) => (
    <>
      <circle cx="320" cy="140" r="122" fill={p.light} opacity=".55" /><path d="M0 346h640v54H0z" fill={p.deep} />
      {Array.from({ length: 7 }, (_, i) => <path key={i} d="M320 22v-26" transform={`rotate(${-72 + i * 24} 320 140) translate(0 16)`} stroke={p.sun} strokeWidth="9" strokeLinecap="round" />)}
      <path d="M320 62c50 0 84 36 84 80 0 34-20 50-32 74-4 8-6 16-6 22h-92c0-6-2-14-6-22-12-24-32-40-32-74 0-44 34-80 84-80z" fill={p.sun} /><path d="M298 234v-52l-22-34 24 12 20-16 20 16 24-12-22 34v52" stroke={p.light} strokeWidth="6" fill="none" strokeLinejoin="round" /><path d="M276 244h88v12h-88zM282 262h76v12h-76z" fill={p.deep} />
      {book(214, 318, 212, 28, p.mid, p.light)}{book(232, 290, 184, 28, p.light, p.sun)}
      {[0, 1, 2, 3].map(i => <rect key={i} x={62 + i * 32} y={214 + n(i, 36)} width="27" height={132 - n(i, 36)} rx="3" fill={[p.mid, p.sun, p.light, p.mid][i]} />)}{[0, 1, 2].map(i => <rect key={i} x={486 + i * 34} y={226 + n(i + 4, 30)} width="28" height={120 - n(i + 4, 30)} rx="3" fill={[p.light, p.mid, p.sun][i]} />)}
    </>
  ),
  window: (p, n) => (
    <>
      <rect width="640" height="400" fill={p.deep} /><path d="M196 400V190a124 124 0 0 1 248 0v210z" fill={p.light} />
      <clipPath id="arch"><path d="M208 400V190a112 112 0 0 1 224 0v210z" /></clipPath>
      <g clipPath="url(#arch)">{Array.from({ length: 40 }, (_, i) => <path key={i} transform={`translate(${208 + (i % 5) * 45} ${70 + Math.floor(i / 5) * 42})`} d="M22 0 45 21 22 42 0 21z" fill={[p.sun, p.mid, p.sky[1], p.sky[0]][(i + n(i % 6, 4)) % 4]} />)}</g>
      <circle cx="320" cy="176" r="44" fill={p.sun} stroke={p.deep} strokeWidth="6" /><path d="M320 132v88M276 176h88M289 145l62 62M351 145l-62 62" stroke={p.deep} strokeWidth="4" />
      <path d="M208 236h224M320 236v164" stroke={p.deep} strokeWidth="6" /><path d="M196 400 60 400 196 250zM444 400h136L444 250z" fill={p.sun} opacity=".18" />
    </>
  ),
} satisfies Record<string, Scene>;

/** The first that fits, by words in the title and subject, and then by kind. */
const WORDS: readonly [RegExp, keyof typeof SCENES][] = [
  [/\b(violins?|cello|strings?|quartet|fiddl\w*|chamber|harps?|guitars?)\b/i, 'violin'],
  [/\b(tap|danc\w*|theat\w*|drama|plays?|actors?|comed\w*|opera|broadway|magic|storytell\w*|readers)\b/i, 'stage'],
  [/\b(ships?|titanic|ferr\w+|ocean|sea|seas|naval|navy|sail\w*|harbou?rs?|rivers?|canal)\b/i, 'ship'],
  [/\b(birds?|owls?|nests?|migrations?)\b/i, 'bird'],
  [/\b(moon|stars?|stargaz\w*|astronom\w*|planets?|space|universe|cosmos|telescopes?|solar)\b/i, 'space'],
  [/\b(constitution|documents?|democracy|founders?|founding|declaration|letters?|memoirs?|life story|writing|journal\w*|genealog\w*|geneolog\w*)\b/i, 'letter'],
  [/\b(computers?|internet|wi-?fi|bluetooth|phones?|smartphones?|tablets?|passwords?|scams?|online|digital|artificial intelligence|ai|technolog\w*|photos?|video)\b/i, 'network'],
  [/\b(travel\w*|trips?|tours?|journeys?|railroads?)\b/i, 'travel'],
  [/\b(music\w*|piano|songs?|sing\w*|jazz|concerts?|choirs?|bach|beethoven|mozart)\b/i, 'piano'],
  [/\b(paint\w*|draw\w*|sketch\w*|art|arts|watercolou?r|pottery|museum|oils?|crafts?|sculpt\w*|architecture)\b/i, 'easel'],
  [/\b(health|yoga|tai chi|wellness|heart|medicare|medicine|exercise|aging|balance|nutrition)\b/i, 'health'],
  [/\b(nature|science|geology|rocks?|gardens?|botan\w*|trees?|climate|glaciers?|animals?|bears?|environment|biology)\b/i, 'nature'],
  [/\b(bible|faith|religio\w*|churche?s?|spiritual\w*|theolog\w*)\b/i, 'window'],
  [/\b(current affairs|great decisions|world|foreign|global|politic\w*|econom\w*|countr\w+)\b/i, 'world'],
  [/\b(books?|literature|poetry|poems?|novels?|reading|language|philosoph\w*|plato)\b/i, 'books'],
  [/\b(history|histor\w*|ancient|civil war|century|war|rome|greece|presidents?)\b/i, 'temple'],
];

export function sceneFor(o: Pick<PublicOffering, 'title' | 'category' | 'kind'>): keyof typeof SCENES {
  // The title says more than the subject, which says more than the kind.
  for (const text of [o.title, o.category]) for (const [words, scene] of WORDS) if (words.test(text)) return scene;
  return o.kind === 'performance' ? 'stage' : o.kind === 'trip' ? 'travel' : 'ideas';
}

export function Illustration({ o, className = '' }: { o: Pick<PublicOffering, 'title' | 'category' | 'kind'>; className?: string }) {
  const id = useId();
  const h = hash(o.title);
  const p = PALETTES[h % PALETTES.length];
  const draw: Scene = SCENES[sceneFor(o)];
  return (
    <svg viewBox="0 0 640 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" className={className} data-testid="illustration">
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={p.sky[0]} /><stop offset="1" stopColor={p.sky[1]} /></linearGradient></defs>
      <rect width="640" height="400" fill={`url(#${id})`} />
      {draw(p, (i, span) => (h >>> (i * 3 + 3)) % span)}
    </svg>
  );
}
