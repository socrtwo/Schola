/** Everything that can be set for the item chosen on the cover. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlignCenter, AlignLeft, AlignRight, ArrowDownToLine, ArrowUpToLine, Bold, ChevronDown, ChevronUp, CopyPlus, Images, ImagePlus, Italic, Lock, LockOpen, RefreshCw, Trash2 } from 'lucide-react';
import { withinPage, type Order } from '../../../core/catalog/arrange';
import { mosaicPictures, TOKENS, type CoverRecords } from '../../../core/catalog/cover';
import type { CoverItem, CoverText } from '../../../core/catalog/types';
import { termWords } from '../../../core/catalog/wordCloud';
import { LETTER, pictureKey, TYPEFACES, type PictureRef, type Typeface } from '../../../core/page/types';
import { TYPEFACE_NAMES } from '../../../files/typefaces';
import { CheckboxField, ColorField, PictureChooser, SelectField, TextAreaField, TextField } from '../../../ui';
import { NumberField, SliderField } from './Numbers';

function Toggle({ on, label, onClick, children, disabled }: { on: boolean; label: string; onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" aria-pressed={on} aria-label={label} title={label} disabled={disabled} onClick={onClick}
      className={`h-11 w-11 inline-flex items-center justify-center rounded-lg border ${on ? 'border-blue-700 bg-blue-100 text-blue-900' : 'border-gray-400 bg-white text-gray-800'}`}>{children}</button>
  );
}
const FaceSelect = ({ value, onChange }: { value: Typeface; onChange: (f: Typeface) => void }) => (
  <SelectField label="Typeface" value={value} onChange={e => onChange(e.target.value as Typeface)}>
    {TYPEFACES.map(f => <option key={f} value={f}>{TYPEFACE_NAMES[f]}</option>)}
  </SelectField>
);

export function ItemPanel({ item, colors, records, onChange, onOrder, onCopy, onRemove, onUpload, uploading, canUpload, writing }: {
  item: CoverItem;
  /** Colors that are on the cover already. */
  colors: readonly string[];
  records: CoverRecords;
  /** `by` names the control, for undoing. */
  onChange: (patch: Partial<CoverItem>, by: string | null) => void;
  onOrder: (to: Order) => void;
  onCopy: () => void;
  onRemove: () => void;
  onUpload: (file: File) => Promise<PictureRef | null>;
  uploading: boolean;
  canUpload: boolean;
  /** Counts up when the item was clicked twice: write in it. */
  writing: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [choosing, setChoosing] = useState(false);
  const set = (patch: Partial<CoverItem>, by?: string) => onChange(patch, by ? `${by}:${item.id}` : null);
  useEffect(() => { if (writing) box.current?.querySelector('textarea')?.focus(); }, [writing]);
  const place = (p: Partial<CoverItem>) => set(withinPage({ x: item.x, y: item.y, w: item.w, h: item.h, ...p }));
  const inch = (label: string, key: 'x' | 'y' | 'w' | 'h', max: number) => <NumberField label={label} value={item[key]} unit={72} min={key === 'w' || key === 'h' ? 8 : 0} max={max} disabled={item.locked} onChange={v => place({ [key]: v })} />;

  const insert = (token: string) => {
    if (item.kind !== 'text' || !token) return;
    const area = box.current?.querySelector('textarea');
    const at = area?.selectionStart ?? item.text.length;
    set({ text: item.text.slice(0, at) + token + item.text.slice(area?.selectionEnd ?? at) });
    area?.focus();
  };

  return (
    <div ref={box} className="space-y-4">
      {item.kind === 'text' && (
        <>
          <TextAreaField label="Words" rows={3} value={item.text} onChange={e => set({ text: e.target.value }, 'text')} help="**Two stars** make words bold, *one star* slanted." />
          <SelectField label="Put in, filled in by itself each term" value="" onChange={e => insert(e.target.value)}>
            <option value="">Choose…</option>
            {TOKENS.map(t => <option key={t.token} value={t.token}>{t.about} {t.token}</option>)}
          </SelectField>
          <div className="grid grid-cols-2 gap-3">
            <FaceSelect value={item.face} onChange={face => set({ face })} />
            <NumberField label="Size (points)" value={item.size} digits={1} min={6} max={200} onChange={size => set({ size })} />
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Letters and lines">
            <Toggle label="Bold" on={item.bold} onClick={() => set({ bold: !item.bold })}><Bold className="w-5 h-5" /></Toggle>
            <Toggle label="Slanted" on={item.italic} onClick={() => set({ italic: !item.italic })}><Italic className="w-5 h-5" /></Toggle>
            {([['left', 'At the left', AlignLeft], ['center', 'In the middle', AlignCenter], ['right', 'At the right', AlignRight]] as const).map(([align, label, Icon]) => (
              <Toggle key={align} label={label} on={item.align === align} onClick={() => set({ align: align as CoverText['align'] })}><Icon className="w-5 h-5" /></Toggle>
            ))}
          </div>
          <ColorField label="Color of the letters" value={item.color} choices={colors} onChange={color => set({ color }, 'color')} />
          <CheckboxField label="Make the letters smaller when the words would not fit" checked={item.shrink} onChange={e => set({ shrink: e.target.checked })} />
        </>
      )}

      {item.kind === 'picture' && (
        <>
          <div className="flex flex-wrap gap-2">
            {canUpload && <button type="button" className="btn-secondary" disabled={uploading} onClick={() => file.current?.click()}><ImagePlus className="w-5 h-5" aria-hidden="true" />{uploading ? 'Preparing the picture…' : 'Another picture'}</button>}
            <button type="button" className="btn-secondary" onClick={() => setChoosing(true)}><Images className="w-5 h-5" aria-hidden="true" />Used before</button>
            {item.picture && <button type="button" className="btn-ghost" onClick={() => set({ picture: null, fit: 'contain' })}>The school’s logo</button>}
          </div>
          <input ref={file} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label="Choose a picture file"
            onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; const ref = await onUpload(f); if (ref) set({ picture: ref, fit: 'cover' }); }} />
          <SelectField label="The picture" value={item.fit} onChange={e => set({ fit: e.target.value as 'cover' | 'contain' })}>
            <option value="cover">fills its box; what sticks out is cut off</option>
            <option value="contain">is shown whole</option>
          </SelectField>
          {item.fit === 'cover' && (
            <div className="grid grid-cols-2 gap-3">
              <SliderField label="Show more of" words={v => (v < 0.4 ? 'the left' : v > 0.6 ? 'the right' : 'the middle')} min={0} max={1} step={0.05} value={item.focusX} onChange={focusX => set({ focusX }, 'focusX')} />
              <SliderField label="and" words={v => (v < 0.4 ? 'the top' : v > 0.6 ? 'the bottom' : 'the middle')} min={0} max={1} step={0.05} value={item.focusY} onChange={focusY => set({ focusY }, 'focusY')} />
            </div>
          )}
          <SliderField label="Round corners" min={0} max={80} step={1} value={item.radius} onChange={radius => set({ radius }, 'radius')} />
          <TextField label="What it shows" optional help="Read out to people who cannot see the PDF." value={item.alt} onChange={e => set({ alt: e.target.value }, 'alt')} autoComplete="off" />
        </>
      )}

      {item.kind === 'shape' && (
        <>
          <SelectField label="Shape" value={item.shape} onChange={e => set({ shape: e.target.value as 'box' | 'ellipse' })}>
            <option value="box">Box or line</option>
            <option value="ellipse">Circle or oval</option>
          </SelectField>
          <CheckboxField label="Filled with a color" checked={item.fill !== null} onChange={e => set({ fill: e.target.checked ? item.stroke ?? '#1e3a5f' : null, ...(!e.target.checked && !item.stroke ? { stroke: item.fill, strokeWidth: 2 } : {}) })} />
          {item.fill !== null && <ColorField label="Color" value={item.fill} choices={colors} onChange={fill => set({ fill }, 'fill')} />}
          <CheckboxField label="With an outline" checked={!!item.stroke && item.strokeWidth > 0} onChange={e => set(e.target.checked ? { stroke: item.stroke ?? '#16202c', strokeWidth: item.strokeWidth || 2 } : { stroke: null, strokeWidth: 0 })} />
          {item.stroke && item.strokeWidth > 0 && (
            <>
              <ColorField label="Color of the outline" value={item.stroke} choices={colors} onChange={stroke => set({ stroke }, 'stroke')} />
              <SliderField label="Thickness" words={v => `${v} points`} min={0.5} max={20} step={0.5} value={item.strokeWidth} onChange={strokeWidth => set({ strokeWidth }, 'strokeWidth')} />
            </>
          )}
          {item.shape === 'box' && <SliderField label="Round corners" min={0} max={80} step={1} value={item.radius} onChange={radius => set({ radius }, 'radius')} />}
        </>
      )}

      {item.kind === 'words' && (
        <>
          <button type="button" className="btn-secondary" onClick={() => set({ seed: item.seed + 1 })}><RefreshCw className="w-5 h-5" aria-hidden="true" />Arrange them another way</button>
          <SelectField label="Form" value={item.shape} onChange={e => set({ shape: e.target.value as 'box' | 'circle' | 'apple' })}>
            <option value="apple">An apple</option>
            <option value="circle">A circle</option>
            <option value="box">A box</option>
          </SelectField>
          <FaceSelect value={item.face} onChange={face => set({ face })} />
          <CheckboxField label="Take the words from this term’s titles and subjects" checked={!item.words.trim()} onChange={e => set({ words: e.target.checked ? '' : termWords(records.offerings).join('\n') || 'Learning' })} />
          {item.words.trim() !== '' && <TextAreaField label="Words, one to a line" help="The first ones are the largest." rows={8} value={item.words} onChange={e => set({ words: e.target.value || ' ' }, 'words')} />}
          {item.colors.map((c, i) => <ColorField key={i} label={`Color ${i + 1}`} value={c} choices={colors} onChange={v => set({ colors: item.colors.map((x, n) => (n === i ? v : x)) }, `colors${i}`)} />)}
          <div className="flex flex-wrap gap-2">
            {item.colors.length < 6 && <button type="button" className="btn-ghost" onClick={() => set({ colors: [...item.colors, colors.find(c => !item.colors.includes(c)) ?? '#1e3a5f'] })}>One more color</button>}
            {item.colors.length > 1 && <button type="button" className="btn-ghost" onClick={() => set({ colors: item.colors.slice(0, -1) })}>One color less</button>}
          </div>
        </>
      )}

      {item.kind === 'mosaic' && (
        <>
          <p className="text-base text-gray-800">{item.pictures ? `${item.pictures.length} pictures, chosen by you.` : `The pictures of all offerings of the term (${mosaicPictures(records.offerings).length}).`}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary" onClick={() => setChoosing(true)}><Images className="w-5 h-5" aria-hidden="true" />Choose the pictures</button>
            {item.pictures && <button type="button" className="btn-ghost" onClick={() => set({ pictures: null })}>Take all of the term</button>}
          </div>
          <SliderField label="Space between them" words={v => `${v} points`} min={0} max={24} step={1} value={item.gap} onChange={gap => set({ gap }, 'gap')} />
        </>
      )}

      {item.kind === 'code' && (
        <>
          <TextField label="Web address it opens" optional type="url" help={records.registerUrl ? `Leave it blank for ${records.registerUrl}` : 'For example the page where people register.'} value={item.url} onChange={e => set({ url: e.target.value }, 'url')} autoComplete="off" />
          <ColorField label="Color" value={item.color} choices={colors} onChange={color => set({ color }, 'color')} />
          <p className="text-base text-gray-700">Keep it dark, and try it with a phone on a printed page before everything goes to the printer.</p>
        </>
      )}

      <SliderField label="Strength" words={v => `${Math.round(v * 100)}%`} min={0.05} max={1} step={0.05} value={item.opacity ?? 1} onChange={v => set({ opacity: v >= 1 ? undefined : v }, 'opacity')} />

      <fieldset>
        <legend className="field-label">Place and size, in inches</legend>
        <div className="grid grid-cols-2 gap-3">
          {inch('From the left', 'x', LETTER.w)}{inch('From the top', 'y', LETTER.h)}
          {inch('Width', 'w', LETTER.w)}{inch('Height', 'h', LETTER.h)}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn-ghost" disabled={item.locked} onClick={() => place({ x: (LETTER.w - item.w) / 2 })}>Center it across</button>
          <button type="button" className="btn-ghost" disabled={item.locked} onClick={() => place({ y: (LETTER.h - item.h) / 2 })}>Center it from top to bottom</button>
          <button type="button" className="btn-ghost" disabled={item.locked} onClick={() => place({ x: 0, y: 0, w: LETTER.w, h: LETTER.h })}>Fill the page</button>
        </div>
      </fieldset>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Before or behind the other things">
        <button type="button" className="btn-ghost" onClick={() => onOrder('front')}><ArrowUpToLine className="w-5 h-5" aria-hidden="true" />To the front</button>
        <button type="button" className="btn-ghost" onClick={() => onOrder('forward')}><ChevronUp className="w-5 h-5" aria-hidden="true" />Forward</button>
        <button type="button" className="btn-ghost" onClick={() => onOrder('backward')}><ChevronDown className="w-5 h-5" aria-hidden="true" />Backward</button>
        <button type="button" className="btn-ghost" onClick={() => onOrder('back')}><ArrowDownToLine className="w-5 h-5" aria-hidden="true" />To the back</button>
      </div>
      <div className="flex flex-wrap gap-2 border-t border-gray-200 pt-4">
        <button type="button" className="btn-secondary" onClick={onCopy}><CopyPlus className="w-5 h-5" aria-hidden="true" />One more like it</button>
        <button type="button" className="btn-secondary" onClick={() => set({ locked: !item.locked })}>{item.locked ? <LockOpen className="w-5 h-5" aria-hidden="true" /> : <Lock className="w-5 h-5" aria-hidden="true" />}{item.locked ? 'Let it be moved' : 'Hold it in place'}</button>
        <button type="button" className="btn-ghost text-red-800" onClick={onRemove}><Trash2 className="w-5 h-5" aria-hidden="true" />Remove it</button>
      </div>

      {choosing && (
        <PictureChooser many={item.kind === 'mosaic'} title={item.kind === 'mosaic' ? 'Which pictures?' : undefined}
          chosen={item.kind === 'mosaic' ? (item.pictures ?? mosaicPictures(records.offerings)).flatMap(p => pictureKey(p) ?? []) : []}
          onClose={() => setChoosing(false)}
          onChoose={refs => { setChoosing(false); if (item.kind === 'mosaic') set({ pictures: refs }); else if (refs[0]) set({ picture: refs[0], fit: 'cover' }); }} />
      )}
    </div>
  );
}
