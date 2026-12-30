/** A picture in a form: kept, on another website, or just chosen and not saved yet. */
import { dropFile, storeFile } from '../core/pictures';
import type { AttachmentMeta, ID } from '../core/model';
import type { DataStore } from '../core/store';
import type { PictureRef } from '../core/page/types';

export interface PictureFile { name: string; blob: Blob; /** To show it before it is saved. */ src: string }
export interface PictureDraft { attachmentId: ID | null; url: string; file: PictureFile | null }

export const pictureDraft = (ref: PictureRef | null | undefined): PictureDraft => ({ attachmentId: ref?.attachmentId ?? null, url: ref?.url ?? '', file: null });

/**
 * Saves a record together with its picture. The file is kept first; if the
 * record then cannot be saved the file is taken away again, and once it is
 * saved the picture it had before goes, unless something else shows it.
 */
export async function saveWithPicture<T>(
  store: DataStore, draft: PictureDraft, about: Pick<AttachmentMeta, 'purpose'> & Partial<Pick<AttachmentMeta, 'offeringId' | 'presenterId'>>,
  before: ID | null | undefined, save: (picture: { attachmentId: ID | null; url: string }) => Promise<T>,
): Promise<T> {
  const kept = draft.file ? await storeFile(store, draft.file.blob, { ...about, name: draft.file.name }) : null;
  const attachmentId = kept?.id ?? draft.attachmentId;
  let saved: T;
  try {
    saved = await save({ attachmentId, url: attachmentId ? '' : draft.url.trim() });
  } catch (err) {
    if (kept) await dropFile(store, kept.id);
    throw err;
  }
  if (before && before !== attachmentId) await dropFile(store, before);
  return saved;
}
