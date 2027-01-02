/** Many pictures at once: which file belongs to which offering, by the number in its name. */
import type { ID, Offering } from './model';

/** Where a file goes: an offering, the large picture of the website, or nowhere (yet). */
export type PicturePlace = { offeringId: ID } | 'website' | null;

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** "201.jpg", "No. 201 Harps.png" and "pictures/201-harps.jpeg" belong to number 201; "cover.jpg" to the website. */
export function placeFor(fileName: string, offerings: readonly Pick<Offering, 'id' | 'number' | 'title'>[]): PicturePlace {
  const name = (fileName.split(/[\\/]/).pop() ?? '').replace(/\.[a-z0-9]{2,5}$/i, '');
  const words = name.split(/[\s_.,()]+/).flatMap(w => [w, ...w.split('-')]).map(plain).filter(Boolean);
  const numbered = offerings.filter(o => o.number && words.includes(plain(o.number)));
  if (numbered.length === 1) return { offeringId: numbered[0].id };
  if (numbered.length > 1) return null;
  const titled = offerings.filter(o => plain(o.title).length > 3 && plain(name) === plain(o.title));
  if (titled.length === 1) return { offeringId: titled[0].id };
  return words.includes('cover') ? 'website' : null;
}

/** Files to look at in a ZIP: pictures, without what a Mac puts beside them. */
export const isPictureFile = (path: string): boolean =>
  /\.(jpe?g|png|webp|gif)$/i.test(path) && !/(^|\/)(__MACOSX\/|\._|\.)/.test(path);
