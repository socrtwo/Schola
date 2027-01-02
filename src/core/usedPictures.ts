/** Every picture that is used somewhere, to find one again and use it a second time. */
import type { Catalog, HomeContent, Offering, Presenter } from './model';
import { pictureKey, type PictureRef } from './page/types';
import { isSafeImageUrl } from './pictures';

export interface UsedPicture { key: string; ref: PictureRef; credit: string; usedFor: string[] }

export function usedPictures(from: {
  offerings: readonly Pick<Offering, 'title' | 'imageAttachmentId' | 'imageUrl' | 'imageCredit'>[];
  presenters: readonly Pick<Presenter, 'name' | 'photoAttachmentId' | 'photoUrl'>[];
  /** The large picture of the website. */
  home?: Pick<HomeContent, 'pictureAttachmentId' | 'pictureUrl'> | null;
  catalogs?: readonly Pick<Catalog, 'name' | 'sections' | 'cover'>[];
}): UsedPicture[] {
  const out = new Map<string, UsedPicture>();
  const add = (attachmentId: string | null | undefined, url: string | undefined, credit: string | undefined, use: string) => {
    const ref: PictureRef | null = attachmentId ? { attachmentId } : isSafeImageUrl(url) ? { url: url.trim() } : null;
    const key = pictureKey(ref);
    if (!ref || !key) return;
    const p = out.get(key) ?? { key, ref, credit: '', usedFor: [] };
    p.credit ||= credit?.trim() ?? '';
    if (!p.usedFor.includes(use)) p.usedFor.push(use);
    out.set(key, p);
  };
  for (const o of from.offerings) add(o.imageAttachmentId, o.imageUrl, o.imageCredit, o.title);
  for (const p of from.presenters) add(p.photoAttachmentId, p.photoUrl, undefined, p.name);
  if (from.home) add(from.home.pictureAttachmentId, from.home.pictureUrl, undefined, 'First page of the website');
  for (const c of from.catalogs ?? []) {
    for (const s of c.sections) if (s.type === 'text') add(s.picture?.attachmentId, s.picture?.url, undefined, `${s.heading.trim() || 'Text'} (${c.name})`);
    for (const i of [...(c.cover?.front.items ?? []), ...(c.cover?.back?.items ?? [])]) {
      const refs = i.kind === 'picture' ? [i.picture] : i.kind === 'mosaic' ? i.pictures ?? [] : [];
      for (const r of refs) add(r?.attachmentId, r?.url, undefined, `Cover (${c.name})`);
    }
  }
  return [...out.values()].sort((a, b) => a.usedFor[0].localeCompare(b.usedFor[0]));
}

export const matches = (p: UsedPicture, words: string): boolean => {
  const want = words.trim().toLowerCase();
  return !want || `${p.usedFor.join(' ')} ${p.credit}`.toLowerCase().includes(want);
};
