import { useEffect, useId, useRef, useState } from 'react';
import { ImagePlus, Images, Trash2 } from 'lucide-react';
import { describeError } from '../core/errors';
import { useStore } from '../core/react';
import { TextField } from './forms';
import { PictureChooser } from './PictureChooser';
import type { PictureDraft } from './pictureDraft';
import { usePictures } from './usePictures';

const KEEPABLE = /\.(jpe?g|png|webp|gif|heic|heif|avif)$/i;

/** Choose a picture from this device, or give the address of one on the web. Nothing is kept until the form is saved. */
export function PictureField({ label = 'Picture', urlLabel = 'Picture address', help, draft, onChange, urlError, busy, filesOnly = false }: {
  label?: string;
  urlLabel?: string;
  help?: string;
  draft: PictureDraft;
  onChange: (next: PictureDraft) => void;
  urlError?: string;
  /** No picture from another website. */
  filesOnly?: boolean;
  /** Called while a large picture is being made smaller, so that the form is not saved without it. */
  busy?: (working: boolean) => void;
}) {
  const store = useStore();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const stored = usePictures(draft.attachmentId ? [`file:${draft.attachmentId}`] : draft.url.trim() ? [`web:${draft.url.trim()}`] : []);
  const shown = draft.file?.src ?? [...stored.shown.values()][0]?.src ?? null;
  const some = !!draft.file || !!draft.attachmentId;
  const latest = useRef({ draft, onChange });
  latest.current = { draft, onChange };
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const take = async (file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    if (file.type && !file.type.startsWith('image/') && !KEEPABLE.test(file.name)) { setProblem('That is not a picture. Choose a JPEG or PNG file.'); return; }
    setWorking(true); busy?.(true);
    try {
      const { preparePicture } = await import('../files/pictures');
      const { blob } = await preparePicture(file);
      if (!alive.current) return;
      const name = `${file.name.replace(/\.[^.]*$/, '') || 'picture'}.${blob.type === 'image/png' ? 'png' : 'jpg'}`;
      latest.current.onChange({ attachmentId: null, url: '', file: { name, blob, src: URL.createObjectURL(blob) } });
    } catch (err) {
      if (alive.current) setProblem(describeError(err));
    } finally {
      if (alive.current) setWorking(false);
      busy?.(false);
    }
  };

  if (filesOnly && !store.blobs) return null;
  return (
    <div role="group" aria-labelledby={`${id}-label`} className="space-y-3">
      <div>
        <p id={`${id}-label`} className="field-label">{label}<span className="font-normal text-gray-600"> (optional)</span></p>
        {help && <p className="field-help">{help}</p>}
      </div>
      {store.blobs && (
        <div
          className={`flex flex-wrap items-center gap-4 rounded-xl border-2 border-dashed p-3 ${over ? 'border-blue-700 bg-blue-50' : 'border-gray-400'}`}
          onDragOver={e => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={e => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]); }}
        >
          {shown && <img src={shown} alt="The picture chosen" className="h-28 max-w-[12rem] object-contain rounded bg-gray-100" />}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-secondary" onClick={() => input.current?.click()} disabled={working}>
              <ImagePlus className="w-5 h-5" aria-hidden="true" />{working ? 'Preparing the picture…' : some || shown ? 'Choose another picture' : 'Choose a picture'}
            </button>
            {!filesOnly && (
              <button type="button" className="btn-ghost" onClick={() => setChoosing(true)} disabled={working}>
                <Images className="w-5 h-5" aria-hidden="true" />Pictures used before
              </button>
            )}
            {(some || draft.url.trim()) && (
              <button type="button" className="btn-ghost" onClick={() => { setProblem(null); onChange({ attachmentId: null, url: '', file: null }); }} disabled={working}>
                <Trash2 className="w-5 h-5" aria-hidden="true" />Take it off
              </button>
            )}
          </div>
          <input
            ref={input} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label={`${label}: choose a file`}
            onChange={e => { void take(e.target.files?.[0]); e.target.value = ''; }}
          />
        </div>
      )}
      {problem && <p role="alert" className="field-error">{problem}</p>}
      {draft.attachmentId && !shown && !stored.loading && <p className="field-error">The picture file cannot be found. Choose it again.</p>}
      {some || filesOnly ? null : (
        <>
          <TextField label={urlLabel} optional help="Or the web address of a picture, starting with https://." type="url" value={draft.url} onChange={e => onChange({ attachmentId: null, url: e.target.value, file: null })} error={urlError} autoComplete="off" />
          {stored.unprintable.size > 0 && <p className="text-base text-amber-900">This website does not let Schola copy the picture: it can be shown on the screen, but not printed in the catalog. Better save it on your device and choose it above.</p>}
        </>
      )}
      {choosing && (
        <PictureChooser onClose={() => setChoosing(false)} onChoose={([ref]) => {
          setChoosing(false);
          setProblem(null);
          onChange({ attachmentId: ref?.attachmentId ?? null, url: ref?.url ?? '', file: null });
        }} />
      )}
    </div>
  );
}
