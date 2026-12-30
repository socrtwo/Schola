import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Image as ImageIcon } from 'lucide-react';
import type { PictureRef } from '../core/page/types';
import { useQuery } from '../core/react';
import { matches, usedPictures } from '../core/usedPictures';
import { TextField } from './forms';
import { EmptyState } from './layout';
import { Modal } from './Modal';
import { usePictures } from './usePictures';

/** The pictures that are used somewhere already: choose one, or with `many` as many as wanted. */
export function PictureChooser({ title = 'Pictures used before', many = false, chosen = [], onChoose, onClose }: {
  title?: string; many?: boolean; /** Keys that are chosen already. */ chosen?: readonly string[]; onChoose: (refs: PictureRef[]) => void; onClose: () => void;
}) {
  const offerings = useQuery('offerings');
  const presenters = useQuery('presenters');
  const catalogs = useQuery('catalogs');
  const [words, setWords] = useState('');
  const [picked, setPicked] = useState<readonly string[]>(chosen);
  const all = useMemo(() => usedPictures({ offerings: offerings.data, presenters: presenters.data, catalogs: catalogs.data }), [offerings.data, presenters.data, catalogs.data]);
  const pictures = usePictures(all.map(p => p.key));
  const loading = offerings.loading || presenters.loading || catalogs.loading || pictures.loading;
  const list = all.filter(p => pictures.shown.has(p.key) && matches(p, words));
  const refOf = (key: string) => all.find(p => p.key === key)?.ref;
  // Outside of the form it may be opened from: Enter in the search box must not send that form.
  return createPortal(
    <Modal title={title} size="xl" onClose={onClose} footer={<>
      <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
      {many && <button type="button" className="btn-primary" disabled={!picked.length} onClick={() => onChoose(picked.flatMap(k => refOf(k) ?? []))}>Use {picked.length === 1 ? 'this picture' : `these ${picked.length} pictures`}</button>}
    </>}>
      <div className="space-y-4">
        {all.length > 0 && <TextField label="Find a picture" optional type="search" value={words} onChange={e => setWords(e.target.value)} help="By class, presenter or credit." />}
        {loading ? <p role="status" className="text-base text-gray-800">Loading the pictures…</p>
          : list.length === 0 ? <EmptyState icon={<ImageIcon className="w-10 h-10" />} title={all.length ? 'Nothing matches' : 'No pictures yet'}>{!all.length && 'Pictures of offerings and presenters appear here.'}</EmptyState> : (
            <ul className="grid gap-3 grid-cols-2 md:grid-cols-3">
              {list.map(p => {
                const on = picked.includes(p.key);
                return (
                  <li key={p.key}>
                    <button type="button" aria-pressed={many ? on : undefined} className={`w-full h-full text-left rounded-xl border-2 p-2 ${many && on ? 'border-blue-700 bg-blue-50' : 'border-gray-300 hover:border-blue-700'}`}
                      onClick={() => (many ? setPicked(on ? picked.filter(k => k !== p.key) : [...picked, p.key]) : onChoose([p.ref]))}>
                      <img src={pictures.shown.get(p.key)!.src} alt="" className="w-full h-32 object-contain bg-gray-100 rounded" />
                      <span className="mt-1 block text-base font-medium">{many && on && <Check className="inline w-5 h-5 mr-1 text-blue-800" aria-hidden="true" />}{p.usedFor.slice(0, 2).join('; ')}{p.usedFor.length > 2 ? ` and ${p.usedFor.length - 2} more` : ''}</span>
                      {p.credit && <span className="block text-base text-gray-700">Credit: {p.credit}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
      </div>
    </Modal>, document.body);
}
