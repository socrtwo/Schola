import { useEffect, useState } from 'react';
import type { ID } from '../../../core/model';
import { useStore } from '../../../core/react';
import { isSafeImageUrl } from './select';

/**
 * The picture to show for an offering or presenter: a stored attachment when
 * there is one (read from the store's files), else a safe web address, else
 * nothing. A picture that cannot be read is simply left off.
 */
export function useImage(attachmentId: ID | null | undefined, url: string | undefined): string | null {
  const store = useStore();
  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!attachmentId || !store.blobs || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      setObjectUrl(null);
      return;
    }
    let alive = true;
    let made: string | null = null;
    (async () => {
      try {
        const meta = await store.collection('attachments').get(attachmentId);
        const blob = meta ? await store.blobs!.get(meta.blobKey) : null;
        if (!alive || !blob || !blob.type.startsWith('image/')) return;
        made = URL.createObjectURL(blob);
        setObjectUrl(made);
      } catch {
        if (alive) setObjectUrl(null);
      }
    })();
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL?.(made);
    };
  }, [store, attachmentId]);

  return objectUrl ?? (isSafeImageUrl(url) ? url.trim() : null);
}
