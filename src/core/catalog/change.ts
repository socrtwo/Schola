/**
 * Changing a catalog that several people work on at once. Each change is made
 * to the newest version of the record and touches only its own part, so that
 * one editor's directions and another one's welcome do not get in each other's
 * way. If somebody changed the very same part, nothing is saved.
 */
import { canonicalJson } from '../backup';
import { ConflictError, NotFoundError } from '../errors';
import type { Catalog, ID, RecordPatch } from '../model';
import type { DataStore } from '../store';
import { readSections } from './sections';
import type { CatalogSection } from './types';

const same = (a: unknown, b: unknown) => canonicalJson(a ?? null) === canonicalJson(b ?? null);

export async function changeCatalog(store: DataStore, id: ID, change: (latest: Catalog) => RecordPatch<Catalog>): Promise<Catalog> {
  for (let attempt = 0; ; attempt += 1) {
    const latest = await store.collection('catalogs').get(id);
    if (!latest) throw new NotFoundError('catalogs', id);
    const patch = change(latest);
    try {
      return await store.collection('catalogs').update(id, patch, { expectedVersion: latest.version });
    } catch (err) {
      if (!(err instanceof ConflictError) || attempt >= 3) throw err;
    }
  }
}

/** Puts a section in the place of the one the person began with. */
export function withSection(latest: Catalog, before: CatalogSection, after: CatalogSection): RecordPatch<Catalog> {
  const i = latest.sections.findIndex(s => s.id === before.id);
  if (i < 0 || !same(readSections([latest.sections[i]])[0], before)) throw new ConflictError('catalogs', latest.id);
  return { sections: latest.sections.map((s, n) => (n === i ? after : s)) };
}

/** Puts another value in the place of the one the person began with: the cover, or the look. */
export function withPart<K extends 'cover' | 'look'>(latest: Catalog, key: K, before: Catalog[K], after: Catalog[K]): RecordPatch<Catalog> {
  if (!same(latest[key], before)) throw new ConflictError('catalogs', latest.id);
  return { [key]: after } as RecordPatch<Catalog>;
}

/** One place up (-1) or down (1). */
export function movedSection(sections: readonly CatalogSection[], id: ID, by: -1 | 1): CatalogSection[] {
  const i = sections.findIndex(s => s.id === id);
  const to = i + by;
  if (i < 0 || to < 0 || to >= sections.length) return [...sections];
  const out = [...sections];
  [out[i], out[to]] = [out[to], out[i]];
  return out;
}
