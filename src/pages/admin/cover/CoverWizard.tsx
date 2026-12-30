/** Four questions, then covers to choose from. The one chosen is opened in the cover editor, where every part of it can be changed. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, Images, RefreshCw } from 'lucide-react';
import { coverPictures, drawCover, mosaicPictures, type CoverRecords } from '../../../core/catalog/cover';
import { DEFAULT_EXTRA, DEFAULT_TITLE, LETTERINGS, PALETTES, paletteFrom, proposals, type BackKind, type CoverPlan, type Lettering, type Motif, type Palette } from '../../../core/catalog/templates';
import type { CoverDesign, CoverWords } from '../../../core/catalog/types';
import { termWords } from '../../../core/catalog/wordCloud';
import { pictureKey, type PictureRef } from '../../../core/page/types';
import { colorsIn } from '../../../files/pictures';
import { lettersFor, measure } from '../../../files/typefaces';
import { Modal, Notice, PictureChooser, SelectField, TextAreaField, TextField } from '../../../ui';
import { PageView } from '../../../ui/PageView';
import { usePictures } from '../../../ui/usePictures';

const STEPS = ['What it shows', 'Colors and letters', 'Words', 'Choose one'] as const;
const MOTIFS: { motif: Motif; label: string; about: string }[] = [
  { motif: 'words', label: 'A cloud of words', about: 'The subjects of the term in many sizes, for example in the form of an apple.' },
  { motif: 'picture', label: 'One picture', about: 'A photo or a painting. A large picture prints best.' },
  { motif: 'mosaic', label: 'Many pictures', about: 'The pictures of the term’s offerings, side by side.' },
  { motif: 'plain', label: 'Letters only', about: 'The name, the logo and the term, without pictures.' },
];
const BACKS: { back: BackKind; label: string }[] = [
  { back: 'address', label: 'The logo, the address and a QR code to register' },
  { back: 'pictures', label: 'Pictures of the offerings, the address and a QR code' },
  { back: 'none', label: 'Nothing: no back cover' },
];

const Choice = ({ on, onClick, children, className = '' }: { on: boolean; onClick: () => void; children: React.ReactNode; className?: string }) => (
  <button type="button" role="radio" aria-checked={on} onClick={onClick} className={`text-left rounded-xl border-2 p-3 min-h-[44px] ${on ? 'border-blue-700 bg-blue-50' : 'border-gray-300 hover:border-blue-700'} ${className}`}>{children}</button>
);

export function CoverWizard({ records, color, onUpload, uploading, canUpload, onDone, onClose }: {
  records: CoverRecords;
  /** Of the headings in the catalog. */
  color: string;
  onUpload: (file: File) => Promise<PictureRef | null>;
  uploading: boolean;
  canUpload: boolean;
  onDone: (design: CoverDesign) => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState(0);
  const mosaic = useMemo(() => mosaicPictures(records.offerings), [records.offerings]);
  const words = useMemo(() => termWords(records.offerings), [records.offerings]);
  const [motif, setMotif] = useState<Motif>(words.length >= 8 ? 'words' : 'plain');
  const [cloud, setCloud] = useState<CoverWords['shape']>('apple');
  const [picture, setPicture] = useState<PictureRef | null>(null);
  const [fromPicture, setFromPicture] = useState<Palette[]>([]);
  const own: Palette[] = PALETTES.some(p => p.main === color) ? [] : [paletteFrom(color, 'The catalog’s color')];
  const [palette, setPalette] = useState<Palette>(own[0] ?? PALETTES[0]);
  const [letters, setLetters] = useState<Lettering & { name: string }>(LETTERINGS[0]);
  const [title, setTitle] = useState(DEFAULT_TITLE);
  const [extra, setExtra] = useState(DEFAULT_EXTRA);
  const [back, setBack] = useState<BackKind>('address');
  const [round, setRound] = useState(0);
  const [choosing, setChoosing] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const top = useRef<HTMLDivElement>(null);

  const chosen = usePictures(picture ? [pictureKey(picture)!] : []);
  const src = [...chosen.shown.values()].find(p => p.printable)?.src;
  useEffect(() => {
    let alive = true;
    setFromPicture([]);
    if (src) colorsIn(src, 3).then(list => {
      if (!alive || !list.length) return;
      const found = list.map((c, i) => paletteFrom(c, list.length > 1 ? `From the picture, ${i + 1}` : 'From the picture'));
      setFromPicture(found);
      setPalette(found[0]);
    }, () => undefined);
    return () => { alive = false; };
  }, [src]);
  useEffect(() => { top.current?.focus(); }, [step]);

  const designs = useMemo(() => {
    if (step !== 3) return [];
    const plan: CoverPlan = { motif, palette, letters, picture, hasLogo: !!records.settings.org.logoAttachmentId, title, extra, cloud, seed: 1 };
    return proposals(plan, back, round);
  }, [step, motif, palette, letters, picture, records, title, extra, cloud, back, round]);
  const pictures = usePictures(useMemo(() => [...new Set(designs.flatMap(d => coverPictures({ front: d.design.front, back: null }, records)))], [designs, records]));
  const blocked = step === 0 && motif === 'picture' && !picture ? 'Choose a picture first.' : step === 0 && motif === 'mosaic' && !mosaic.length ? 'The offerings of this term have no pictures yet.' : null;

  const next = () => { if (!blocked) { setStep(s => s + 1); setRound(0); } };
  return (
    <Modal title="Cover wizard" size="xl" onClose={onClose} footer={<>
      {step > 0 && <button type="button" className="btn-secondary" onClick={() => setStep(s => s - 1)}>Back</button>}
      <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
      {step < 3 && <button type="button" className="btn-primary" onClick={next} disabled={!!blocked}>Next</button>}
    </>}>
      <div ref={top} tabIndex={-1} data-autofocus className="outline-none space-y-5">
        <p className="text-base font-semibold text-gray-900">Step {step + 1} of {STEPS.length}: {STEPS[step]}</p>

        {step === 0 && (
          <>
            <div role="radiogroup" aria-label="What the cover shows" className="grid gap-3 sm:grid-cols-2">
              {MOTIFS.map(m => <Choice key={m.motif} on={motif === m.motif} onClick={() => setMotif(m.motif)}><span className="block text-lg font-semibold">{m.label}</span><span className="block text-base text-gray-800">{m.about}</span></Choice>)}
            </div>
            {motif === 'words' && (
              <SelectField label="In the form of" value={cloud} onChange={e => setCloud(e.target.value as CoverWords['shape'])}>
                <option value="apple">an apple</option><option value="circle">a circle</option><option value="box">a box</option>
              </SelectField>
            )}
            {motif === 'picture' && (
              <div className="flex flex-wrap items-center gap-3">
                {[...chosen.shown.values()][0] && <img src={[...chosen.shown.values()][0].src} alt="The picture chosen" className="h-32 rounded bg-gray-100" />}
                {canUpload && <button type="button" className="btn-secondary" disabled={uploading} onClick={() => file.current?.click()}><ImagePlus className="w-5 h-5" aria-hidden="true" />{uploading ? 'Preparing the picture…' : picture ? 'Another picture' : 'Choose a picture'}</button>}
                <button type="button" className="btn-secondary" onClick={() => setChoosing(true)}><Images className="w-5 h-5" aria-hidden="true" />Pictures used before</button>
                <input ref={file} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label="Choose a picture file"
                  onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; const ref = f ? await onUpload(f) : null; if (ref) setPicture(ref); }} />
              </div>
            )}
            {blocked && <Notice>{blocked}</Notice>}
          </>
        )}

        {step === 1 && (
          <>
            <div>
              <p className="field-label" id="wizard-colors">Colors</p>
              <div role="radiogroup" aria-labelledby="wizard-colors" className="grid gap-3 grid-cols-2 md:grid-cols-4">
                {[...fromPicture, ...own, ...PALETTES].map(p => (
                  <Choice key={p.name} on={palette.name === p.name} onClick={() => setPalette(p)}>
                    <span className="flex h-8 overflow-hidden rounded border border-gray-300" aria-hidden="true">{[p.dark, p.main, p.accent, p.light].map((c, i) => <span key={i} className="flex-1" style={{ background: c }} />)}</span>
                    <span className="block mt-1 text-base">{p.name}</span>
                  </Choice>
                ))}
              </div>
            </div>
            <div>
              <p className="field-label" id="wizard-letters">Letters</p>
              <div role="radiogroup" aria-labelledby="wizard-letters" className="grid gap-3 grid-cols-2 md:grid-cols-3">
                {LETTERINGS.map(l => (
                  <Choice key={l.name} on={letters.name === l.name} onClick={() => setLetters(l)}>
                    <span className="block text-2xl truncate" style={{ fontFamily: `"${lettersFor({ face: l.title, bold: true }).name}"` }}>{records.settings.org.shortName?.trim() || records.settings.org.name || 'Our school'}</span>
                    <span className="block text-base">{l.name}</span>
                  </Choice>
                ))}
              </div>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <TextField label="Title" value={title} onChange={e => setTitle(e.target.value)} autoComplete="off" help="{school} stands for the school’s name. The term is printed as well." />
            <TextAreaField label="A few more words" optional rows={4} value={extra} onChange={e => setExtra(e.target.value)} help="{tagline}, {website}, {phone} and {count} are filled in by themselves, now and next term." />
            <div>
              <p className="field-label" id="wizard-back">On the back</p>
              <div role="radiogroup" aria-labelledby="wizard-back" className="grid gap-3">{BACKS.map(b => <Choice key={b.back} on={back === b.back} onClick={() => setBack(b.back)}>{b.label}</Choice>)}</div>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <p className="text-base text-gray-800">Choose the one you like best. You can move and change every part of it afterwards.</p>
            {pictures.loading ? <p role="status" className="text-base">Drawing the covers…</p> : (
              <ul className="grid gap-4 grid-cols-2 md:grid-cols-3">
                {designs.map((d, i) => (
                  <li key={`${round}-${i}`}>
                    <button type="button" className="w-full rounded-xl border-2 border-gray-300 p-2 text-left hover:border-blue-700" onClick={() => onDone(d.design)}>
                      <span className="block border border-gray-300"><PageView page={drawCover(d.design.front, records, measure, pictures.sizes)} pictures={pictures.shown} label={`Cover ${i + 1}: ${d.name}`} /></span>
                      <span className="mt-1 block text-base">{d.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="btn-secondary" onClick={() => setRound(r => r + 1)}><RefreshCw className="w-5 h-5" aria-hidden="true" />Show others</button>
          </>
        )}
      </div>
      {choosing && <PictureChooser onClose={() => setChoosing(false)} onChoose={([ref]) => { setChoosing(false); if (ref) { setPicture(ref); } }} />}
    </Modal>
  );
}
