/** The front cover of a catalog as a picture, for the website. */
import { coverFaces, coverPictures, drawCover, type CoverRecords } from '../../../core/catalog/cover';
import { readLook } from '../../../core/catalog/sections';
import { plainCover } from '../../../core/catalog/whole';
import type { Catalog } from '../../../core/model';
import type { DataStore } from '../../../core/store';
import { pageImage } from '../../../files/pageImage';
import { loadTypefaces, measure } from '../../../files/typefaces';
import { openPictures } from '../../../ui/usePictures';

export async function coverPicture(store: DataStore, catalog: Pick<Catalog, 'cover' | 'look'>, records: CoverRecords): Promise<Blob> {
  const whole = catalog.cover ?? plainCover(records, readLook(catalog.look).color);
  const design = { ...whole, back: null };
  const [pictures] = await Promise.all([openPictures(store, coverPictures(design, records)), loadTypefaces(coverFaces(design))]);
  return pageImage(drawCover(design.front, records, measure, pictures), pictures);
}
