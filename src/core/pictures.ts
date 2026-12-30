/**
 * Pictures kept with the records: the file, its entry among the attachments,
 * and the offering, presenter, catalog or logo that shows it.
 */
import { DomainError } from './errors';
import { newId } from './ids';
import type { AttachmentMeta, CollectionName, ID, NewRecord } from './model';
import { pictureKey, type PictureRef } from './page/types';
import type { DataStore } from './store';

/** Picture addresses that are safe to show: https web addresses and embedded images. */
export function isSafeImageUrl(url: string | undefined | null): url is string {
  if (!url) return false;
  const u = url.trim();
  return /^https:\/\/[^\s]+$/i.test(u) || /^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+$/i.test(u);
}

/** Keeps a file. The bytes go first: an entry never points to a file that is not there. */
export async function storeFile(
  store: DataStore, file: Blob, about: Pick<AttachmentMeta, 'name' | 'purpose'> & Partial<Pick<AttachmentMeta, 'offeringId' | 'presenterId'>>,
): Promise<AttachmentMeta> {
  if (!store.blobs) throw new DomainError('no-attachments', 'The storage this school uses cannot keep pictures or files.');
  const blobKey = newId();
  await store.blobs.put(blobKey, file);
  try {
    return await store.collection('attachments').insert({
      name: about.name, mimeType: file.type || 'application/octet-stream', size: file.size, purpose: about.purpose,
      offeringId: about.offeringId ?? null, presenterId: about.presenterId ?? null, blobKey,
    } as NewRecord<AttachmentMeta>);
  } catch (err) {
    await store.blobs.remove(blobKey).catch(() => undefined);
    throw err;
  }
}

/** Where pictures are named. A new place for pictures has to be added here, or its files would be deleted. */
const NAMED_IN: readonly CollectionName[] = ['offerings', 'presenters', 'catalogs', 'settings'];

/** True while any record still names the file: a copied offering shares its picture with the first one. */
export async function fileInUse(store: DataStore, id: ID): Promise<boolean> {
  for (const c of NAMED_IN) {
    const records: unknown[] = await store.collection(c).list();
    if (records.some(r => JSON.stringify(r).includes(`"${id}"`))) return true;
  }
  return false;
}

/**
 * Deletes a file that has been replaced, unless something still shows it.
 * Failing here only leaves a file behind, so it is never reported as an error
 * of the save that came before.
 */
export async function dropFile(store: DataStore, id: ID | null | undefined): Promise<void> {
  if (!id) return;
  try {
    if (await fileInUse(store, id)) return;
    const meta = await store.collection('attachments').get(id);
    if (!meta) return;
    await store.collection('attachments').remove(id);
    await store.blobs?.remove(meta.blobKey);
  } catch { /* Left behind, and found by nobody: harmless. */ }
}

export interface FoundPicture { blob: Blob | null; url: string | null }

/** The bytes of a stored picture, or the web address of one that is somewhere else. */
export async function findPicture(store: DataStore, ref: PictureRef): Promise<FoundPicture | null> {
  if (ref.attachmentId) {
    const meta = store.blobs ? await store.collection('attachments').get(ref.attachmentId) : null;
    const blob = meta ? await store.blobs!.get(meta.blobKey) : null;
    if (blob) return { blob, url: null };
  }
  return isSafeImageUrl(ref.url) ? { blob: null, url: ref.url.trim() } : null;
}

export const refOfKey = (key: string): PictureRef => (key.startsWith('file:') ? { attachmentId: key.slice(5) } : { url: key.slice(4) });
export const keysOf = (refs: readonly (PictureRef | null | undefined)[]): string[] => [...new Set(refs.map(pictureKey).filter((k): k is string => !!k))];
