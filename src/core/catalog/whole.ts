/** The catalog from its front to its back cover, as it is printed. */
import type { Catalog } from '../model';
import { LETTER, type Page } from '../page/types';
import { drawCover, type CoverRecords } from './cover';
import { layoutCatalog, type CatalogPages, type CatalogRecords, type LayoutTools } from './layout';
import { LETTERINGS, PALETTES, paletteFrom, proposals } from './templates';
import type { CoverDesign } from './types';

export type PageKind = 'front' | 'inside' | 'empty' | 'back';
export interface WholeCatalog {
  pages: Page[];
  kinds: PageKind[];
  /** Where the pages of `layout` begin. */
  offset: number;
  layout: CatalogPages;
}

/** What is printed while nobody has made a cover: the school's name, its logo and the term. */
export function plainCover(records: Pick<CoverRecords, 'settings'>, color: string): CoverDesign {
  const plan = {
    motif: 'plain' as const, palette: color === PALETTES[0].main ? PALETTES[0] : paletteFrom(color, 'The catalog’s color'), letters: LETTERINGS[1], picture: null,
    hasLogo: !!records.settings.org.logoAttachmentId, title: '{school}', extra: '{tagline}\n{website}', cloud: 'box' as const, seed: 1,
  };
  return proposals(plan, 'none', 0, 1)[0].design;
}

const EMPTY = (): Page => ({ ...LETTER, marks: [] });

/** `insides`: the insides of the covers stay empty, for printing on both sides of the paper. */
export function wholeCatalog(catalog: Pick<Catalog, 'look' | 'sections' | 'cover'>, records: CatalogRecords, registerUrl: string, tools: LayoutTools, insides: boolean): WholeCatalog {
  const layout = layoutCatalog(catalog, records, tools);
  const cover = catalog.cover ?? plainCover(records, catalog.look.color);
  const r: CoverRecords = { settings: records.settings, term: records.term, offerings: records.offerings, registerUrl };
  const out: { page: Page; kind: PageKind }[] = [{ page: drawCover(cover.front, r, tools.measure, tools.sizes), kind: 'front' }];
  if (insides) out.push({ page: EMPTY(), kind: 'empty' });
  const offset = out.length;
  for (const page of layout.pages) out.push({ page, kind: 'inside' });
  if (cover.back) {
    // The back cover is the back of a sheet, and its inside is empty.
    if (insides) for (let n = out.length % 2 === 0 ? 1 : 2; n > 0; n -= 1) out.push({ page: EMPTY(), kind: 'empty' });
    out.push({ page: drawCover(cover.back, r, tools.measure, tools.sizes), kind: 'back' });
  }
  return { pages: out.map(x => x.page), kinds: out.map(x => x.kind), offset, layout };
}
