import { useMemo, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { useQuery } from '../../../core/react';
import { safeWebAddress } from '../../../core/site';
import { EmptyState, TextField, useToast } from '../../../ui';
import { LoadError } from '../reports/shared';

/** Every picture already used for an offering or a presenter, to find one again and use it a second time. */
export function PicturesTab() {
  const toast = useToast();
  const offerings = useQuery('offerings');
  const presenters = useQuery('presenters');
  const [words, setWords] = useState('');
  const pictures = useMemo(() => {
    const out = new Map<string, { url: string; credit: string; usedFor: string[] }>();
    const add = (url: string | undefined, credit: string | undefined, use: string) => {
      const safe = safeWebAddress(url);
      if (!safe) return;
      const p = out.get(safe) ?? { url: safe, credit: '', usedFor: [] };
      p.credit ||= credit?.trim() ?? '';
      p.usedFor.push(use);
      out.set(safe, p);
    };
    for (const o of offerings.data) add(o.imageUrl, o.imageCredit, o.title);
    for (const p of presenters.data) add(p.photoUrl, undefined, p.name);
    return [...out.values()].sort((a, b) => a.usedFor[0].localeCompare(b.usedFor[0]));
  }, [offerings.data, presenters.data]);
  const want = words.trim().toLowerCase();
  const list = pictures.filter(p => !want || `${p.usedFor.join(' ')} ${p.credit}`.toLowerCase().includes(want));
  const copy = async (url: string) => {
    try { await navigator.clipboard.writeText(url); toast.success('Copied. Paste it in the picture box of another class.'); }
    catch { toast.error('This device did not allow copying. Hold down on the address and copy it yourself.'); }
  };
  return (
    <div className="space-y-4">
      <p className="text-base text-gray-800">Every picture used for a class, an event or a presenter so far. Copy its address to use it again. Uploading picture files comes with the catalog builder in a later version.</p>
      {(offerings.error ?? presenters.error) && <LoadError what="the pictures" error={(offerings.error ?? presenters.error)!} />}
      {pictures.length > 0 && <TextField label="Find a picture" optional type="search" value={words} onChange={e => setWords(e.target.value)} help="By class, presenter or credit." />}
      {list.length === 0 ? <EmptyState icon={<ImageIcon className="w-10 h-10" />} title={pictures.length ? 'Nothing matches' : 'No pictures yet'} /> : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map(p => (
            <li key={p.url} className="card space-y-2">
              <img src={p.url} alt="" loading="lazy" className="w-full h-44 object-contain bg-gray-100 rounded" />
              <p className="font-semibold">{p.usedFor.join('; ')}</p>
              <p className="text-base text-gray-700">{p.credit ? `Credit: ${p.credit}` : 'No credit written down'}</p>
              <button type="button" className="btn-secondary" onClick={() => void copy(p.url)}>Copy the address<span className="sr-only"> of the picture for {p.usedFor[0]}</span></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
