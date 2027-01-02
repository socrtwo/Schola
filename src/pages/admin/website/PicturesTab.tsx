import { useMemo, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { useQuery, useSettings } from '../../../core/react';
import { matches, usedPictures } from '../../../core/usedPictures';
import { EmptyState, TextField, useToast } from '../../../ui';
import { usePictures } from '../../../ui/usePictures';
import { LoadError } from '../reports/shared';
import { homeContent } from '../../../core/site';
import { ManyPicturesButton } from './ManyPictures';

/** Every picture that is used for an offering, a presenter or a catalog. */
export function PicturesTab() {
  const toast = useToast();
  const offerings = useQuery('offerings');
  const presenters = useQuery('presenters');
  const catalogs = useQuery('catalogs');
  const settings = useSettings();
  const [words, setWords] = useState('');
  const pictures = useMemo(() => usedPictures({ offerings: offerings.data, presenters: presenters.data, catalogs: catalogs.data, home: homeContent(settings.data) }), [offerings.data, presenters.data, catalogs.data, settings.data]);
  // Pictures on other websites are shown from there; only the files kept here have to be opened first.
  const files = usePictures(useMemo(() => pictures.filter(p => p.ref.attachmentId).map(p => p.key), [pictures]));
  const list = pictures.filter(p => matches(p, words));
  const error = offerings.error ?? presenters.error ?? catalogs.error;
  const copy = async (url: string) => {
    try { await navigator.clipboard.writeText(url); toast.success('Copied. Paste it in the picture box of another class.'); }
    catch { toast.error('This device did not allow copying. Hold down on the address and copy it yourself.'); }
  };
  return (
    <div className="space-y-4">
      <p className="text-base text-gray-800">Every picture used for a class, an event, a presenter or a catalog so far. To use one again, choose “Pictures used before” where a picture can be chosen, for example when you edit an offering. A class without a picture gets a drawing that fits its subject on the website.</p>
      <ManyPicturesButton />
      {error && <LoadError what="the pictures" error={error} />}
      {pictures.length > 0 && <TextField label="Find a picture" optional type="search" value={words} onChange={e => setWords(e.target.value)} help="By class, presenter or credit." />}
      {list.length === 0 ? <EmptyState icon={<ImageIcon className="w-10 h-10" />} title={pictures.length ? 'Nothing matches' : 'No pictures yet'} /> : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map(p => {
            const src = p.ref.attachmentId ? files.shown.get(p.key)?.src : p.ref.url;
            return (
              <li key={p.key} className="card space-y-2">
                {src ? <img src={src} alt="" loading="lazy" className="w-full h-44 object-contain bg-gray-100 rounded" />
                  : <p className="w-full h-44 flex items-center justify-center bg-gray-100 rounded text-base text-gray-700">{files.loading ? 'Loading…' : 'The file cannot be found'}</p>}
                <p className="font-semibold">{p.usedFor.join('; ')}</p>
                <p className="text-base text-gray-700">{p.credit ? `Credit: ${p.credit}` : 'No credit written down'}</p>
                {p.ref.url && <button type="button" className="btn-secondary" onClick={() => void copy(p.ref.url!)}>Copy the address<span className="sr-only"> of the picture for {p.usedFor[0]}</span></button>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
