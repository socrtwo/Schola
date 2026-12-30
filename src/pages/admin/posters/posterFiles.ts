/** Posters as files: one PDF with a page for each, or a PDF for each in one zip file. */
import type { DataStore } from '../../../core/store';
import { fileSlug } from '../../../core/text';
import { loadTypefaces, measure } from '../../../files/typefaces';
import { openPictures } from '../../../ui/usePictures';
import { posterPage, posterPictures, type PosterInput } from './posterPage';

export const ZIP_TYPE = 'application/zip';

export interface PosterFile {
  bytes: Uint8Array;
  /** Pictures that are missing from the file, because their website does not let them be copied or they are gone. */
  missing: number;
}

const nameOf = (p: PosterInput, taken: Set<string>): string => {
  const base = fileSlug([p.offering.number, p.offering.title].filter(Boolean).join(' '), 'poster');
  let name = base;
  for (let n = 2; taken.has(name); n += 1) name = `${base}-${n}`;
  taken.add(name);
  return `${name}.pdf`;
};

export async function posterFile(store: DataStore, posters: readonly PosterInput[], kind: 'one' | 'zip', title: string): Promise<PosterFile> {
  const keys = posterPictures(posters);
  const [{ pagesToPdf }, { picturesForPdf }, opened] = await Promise.all([
    import('../../../files/pagePdf'), import('../../../files/pictures'), openPictures(store, keys), loadTypefaces(['sans']),
  ]);
  const sizes = new Map([...opened].filter(([, p]) => p.printable));
  const pages = posters.map(p => posterPage(p, measure, sizes));
  const pictures = await picturesForPdf(pages, opened);
  const missing = keys.filter(k => !sizes.has(k)).length;
  const author = posters[0]?.org.name;
  if (kind === 'one') {
    return { missing, bytes: pagesToPdf(pages, pictures, { title, author, outline: posters.map((p, page) => ({ title: [p.offering.number, p.offering.title].filter(Boolean).join(' '), page })) }) };
  }
  const { zipSync } = await import('fflate');
  const taken = new Set<string>();
  // PDF files are compressed already.
  const files = Object.fromEntries(posters.map((p, i) => [nameOf(p, taken), [pagesToPdf([pages[i]], pictures, { title: `Poster for ${p.offering.title}`, author }), { level: 0 as const }] as [Uint8Array, { level: 0 }]]));
  return { missing, bytes: zipSync(files) };
}
