/** Everything the catalog and cover screens read, put together once for both. */
import { useMemo } from 'react';
import { catalogPictures, type CatalogRecords } from '../../../core/catalog/layout';
import { coverFaces, coverPictures } from '../../../core/catalog/cover';
import { readLook, readSections } from '../../../core/catalog/sections';
import { plainCover } from '../../../core/catalog/whole';
import type { BaseRecord, Catalog, ID, Offering } from '../../../core/model';
import type { Typeface } from '../../../core/page/types';
import { useQuery, useSettings, useStore } from '../../../core/react';
import { useTypefaces } from '../../../ui/useTypefaces';
import { usePictures } from '../../../ui/usePictures';
import { localISODate } from '../../../core/text';
import { registerAddress } from '../posters/registerAddress';
import { defaultTermKey, TERM_NONE } from '../reports/shared';

const byId = <T extends BaseRecord>(list: readonly T[]): Map<ID, T> => new Map(list.map(x => [x.id, x]));

/** Settings, terms, offerings and the rest. `choice`: the term somebody has chosen, or null for the current one. */
export function useCatalogRecords(choice: string | null) {
  const store = useStore();
  const settings = useSettings();
  const terms = useQuery('terms');
  const offerings = useQuery('offerings');
  const presenters = useQuery('presenters');
  const hosts = useQuery('hosts');
  const venues = useQuery('venues');
  const catalogs = useQuery('catalogs');
  const termKey = choice ?? defaultTermKey(terms.data, settings.data, localISODate());
  const termId: ID | null = termKey === TERM_NONE ? null : termKey;
  const all = [settings, terms, offerings, presenters, hosts, venues, catalogs];

  const ofTerm: Offering[] = useMemo(() => offerings.data.filter(o => o.termId === termId && o.status !== 'archived'), [offerings.data, termId]);
  const records: CatalogRecords | null = useMemo(() => (settings.data ? {
    settings: settings.data, term: terms.data.find(t => t.id === termId) ?? null, offerings: ofTerm.filter(o => o.status === 'published'),
    presenters: byId(presenters.data), hosts: byId(hosts.data), venues: byId(venues.data),
  } : null), [settings.data, terms.data, termId, ofTerm, presenters.data, hosts.data, venues.data]);
  const registerUrl = registerAddress(window.location, store.capabilities, settings.data).url ?? settings.data?.org.website?.trim() ?? '';
  return {
    loading: all.some(q => q.loading), error: all.map(q => q.error).find(Boolean) ?? null,
    termKey, termId, records, ofTerm, registerUrl,
    terms: terms.data, offerings: offerings.data, presenters: presenters.data, catalogs: catalogs.data,
    catalog: catalogs.data.find(c => c.termId === termId) ?? null,
  };
}
export type CatalogData = ReturnType<typeof useCatalogRecords>;

/** The catalog as the drawing functions read it: nothing missing, whatever version of the app wrote it. */
export function useReadable(catalog: Catalog | null) {
  return useMemo(() => (catalog ? { look: readLook(catalog.look), sections: readSections(catalog.sections), cover: catalog.cover } : null), [catalog]);
}
export type ReadableCatalog = NonNullable<ReturnType<typeof useReadable>>;

/** Pictures and letters of a catalog, with its cover. */
export function useCatalogParts(catalog: ReadableCatalog | null, records: CatalogRecords | null, registerUrl: string) {
  const { keys, faces } = useMemo(() => {
    if (!catalog || !records) return { keys: [] as string[], faces: [] as Typeface[] };
    const cover = catalog.cover ?? plainCover(records, catalog.look.color);
    return {
      keys: [...new Set([...catalogPictures(catalog.sections, records), ...coverPictures(cover, { ...records })])],
      faces: [catalog.look.face, ...coverFaces(cover)] as Typeface[],
    };
  }, [catalog, records]);
  const pictures = usePictures(keys);
  const letters = useTypefaces(faces);
  return { pictures, letters, registerUrl };
}
