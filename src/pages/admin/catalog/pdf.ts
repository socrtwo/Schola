/** Makes the catalog's PDF files: as designed, in large print, or as a booklet. */
import type { PlacedSection } from '../../../core/catalog/layout';
import { sectionName } from '../../../core/catalog/sections';
import { wholeCatalog } from '../../../core/catalog/whole';
import type { CatalogRecords } from '../../../core/catalog/layout';
import { booklet } from '../../../core/page/booklet';
import { measure } from '../../../files/typefaces';
import type { Pictures } from '../../../ui/usePictures';
import type { ReadableCatalog } from './data';

export type Edition = 'normal' | 'large' | 'booklet';
export const LARGE_PRINT = 18;

const outline = (placed: readonly PlacedSection[], offset: number, sections: ReadableCatalog['sections']) =>
  placed.flatMap(p => { const s = sections.find(x => x.id === p.id); return s ? [{ title: sectionName(s), page: p.first + offset }] : []; });

export async function catalogPdf(catalog: ReadableCatalog, records: CatalogRecords, registerUrl: string, pictures: Pictures, edition: Edition, insides: boolean, name: string): Promise<{ bytes: Uint8Array; pages: number }> {
  const [{ pagesToPdf }, { picturesForPdf }] = await Promise.all([import('../../../files/pagePdf'), import('../../../files/pictures')]);
  const read = edition === 'large' ? { ...catalog, look: { ...catalog.look, size: LARGE_PRINT } } : catalog;
  // What cannot be copied from its website cannot be printed either.
  const sizes = new Map([...pictures.shown].filter(([, p]) => p.printable));
  const whole = wholeCatalog(read, records, registerUrl, { measure, sizes }, insides);
  const pages = edition === 'booklet' ? booklet(whole.pages, whole.kinds.includes('back')) : whole.pages;
  const bytes = pagesToPdf(pages, await picturesForPdf(pages, pictures.shown), {
    title: name, author: records.settings.org.name, subject: records.term?.name,
    outline: edition === 'booklet' ? [] : outline(whole.layout.sections, whole.offset, read.sections),
  });
  return { bytes, pages: whole.pages.length };
}
