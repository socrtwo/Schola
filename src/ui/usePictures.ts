import { useEffect, useMemo, useState } from 'react';
import { findPicture, refOfKey } from '../core/pictures';
import { useStore } from '../core/react';
import type { DataStore } from '../core/store';
import type { PictureSizes } from '../core/page/types';
import { openPicture } from '../files/pictures';
import type { ShownPicture } from './PageView';

export interface LoadedPicture extends ShownPicture {
  /** false = another website shows it, but does not let it be copied into a PDF. */
  printable: boolean;
}
export interface Pictures {
  shown: ReadonlyMap<string, LoadedPicture>;
  sizes: PictureSizes;
  unprintable: ReadonlySet<string>;
  /** Some are still on their way. */
  loading: boolean;
}

/** Opened pictures of a store, kept while the app is open. */
const opened = new WeakMap<DataStore, Map<string, Promise<LoadedPicture | null>>>();

async function open(store: DataStore, key: string): Promise<LoadedPicture | null> {
  const found = await findPicture(store, refOfKey(key));
  if (!found) return null;
  let { blob } = found;
  let printable = true;
  if (!blob && found.url!.startsWith('data:')) { const p = await openPicture(found.url!); return { src: p.src, w: p.w, h: p.h, printable }; }
  if (!blob) {
    try {
      const res = await fetch(found.url!, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (res.ok) blob = await res.blob();
    } catch { /* The website does not allow copying; showing it may still work. */ }
    printable = !!blob;
  }
  const src = blob ? URL.createObjectURL(blob) : found.url!;
  const p = await openPicture(src);
  return { src, w: p.w, h: p.h, printable };
}

const NONE: ReadonlyMap<string, LoadedPicture> = new Map();

/** Opens the pictures with these keys (pictureKey). Ones that cannot be found are left out. */
export async function openPictures(store: DataStore, keys: readonly string[]): Promise<ReadonlyMap<string, LoadedPicture>> {
  let cache = opened.get(store);
  if (!cache) { cache = new Map(); opened.set(store, cache); }
  const all = await Promise.all(keys.map(key => {
    let p = cache!.get(key);
    if (!p) {
      p = open(store, key).catch(() => null);
      cache!.set(key, p);
      // A picture that was not there is looked for again the next time.
      void p.then(r => { if (!r) cache!.delete(key); });
    }
    return p;
  }));
  return new Map(keys.flatMap((k, i) => (all[i] ? [[k, all[i]!] as const] : [])));
}

/** openPictures for a screen. */
export function usePictures(keys: readonly string[]): Pictures {
  const store = useStore();
  const wanted = keys.join('\n');
  const [state, setState] = useState<{ wanted: string | null; shown: ReadonlyMap<string, LoadedPicture> }>({ wanted: null, shown: NONE });

  useEffect(() => {
    let alive = true;
    void openPictures(store, wanted ? wanted.split('\n') : []).then(shown => { if (alive) setState({ wanted, shown }); });
    return () => { alive = false; };
  }, [store, wanted]);

  const { shown } = state;
  return useMemo(() => ({
    shown, sizes: shown, unprintable: new Set([...shown].filter(([, p]) => !p.printable).map(([k]) => k)), loading: state.wanted !== wanted,
  }), [shown, state.wanted, wanted]);
}
