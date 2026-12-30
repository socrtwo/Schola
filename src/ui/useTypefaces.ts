import { useCallback, useEffect, useState } from 'react';
import type { Typeface } from '../core/page/types';
import { loadTypefaces } from '../files/typefaces';

export const LETTERS_MISSING = 'The letters for the pages could not be loaded. They come over the internet the first time they are used on this device. Check the connection and try again.';

/** True once these typefaces can be drawn and measured. */
export function useTypefaces(faces: readonly Typeface[]): { ready: boolean; error: string | null; retry: () => void } {
  const wanted = [...new Set(faces)].sort().join(',');
  const [have, setHave] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let alive = true;
    setError(null);
    loadTypefaces((wanted ? wanted.split(',') : []) as Typeface[]).then(
      () => { if (alive) setHave(wanted); },
      () => { if (alive) setError(LETTERS_MISSING); },
    );
    return () => { alive = false; };
  }, [wanted, round]);
  // Faces that were loaded before stay usable while another one is on its way.
  const ready = have !== null && wanted.split(',').every(f => !f || have.split(',').includes(f));
  return { ready, error, retry: useCallback(() => setRound(n => n + 1), []) };
}
