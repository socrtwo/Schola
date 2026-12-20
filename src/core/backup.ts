/**
 * The Schola backup file: the one format every storage mode can write and
 * read, and the means of switching from one mode to another.
 *
 * A file is JSON:
 *   {
 *     "format": "schola-backup", "formatVersion": 2,
 *     "createdAt": "...", "appVersion": "2.0.0",
 *     "source": { "kind": "browser", "label": "This browser on this device" },
 *     "collections": { "settings": [...], "terms": [...], ... },
 *     "counts": { "settings": 1, "terms": 4, ... },
 *     "checksum": "<sha256 of canonicalJson(collections)>",
 *     "attachments": [ { "key": "...", "mimeType": "image/jpeg", "base64": "..." } ]
 *   }
 * Records are stored exactly as in the model (ids, timestamps and versions
 * kept), so restoring into another mode gives identical records.
 * Implementation: src/storage/backup.ts. Switching: src/storage/switch.ts.
 */
import type { CollectionName, RecordTypes } from './model';
import { sha256Hex } from './sha256';
import type { StorageKind } from './store';

export const BACKUP_FORMAT = 'schola-backup';
export const BACKUP_FORMAT_VERSION = 2;

export type BackupCollections = { [K in CollectionName]?: RecordTypes[K][] };

export interface BackupAttachment {
  key: string;
  mimeType: string;
  base64: string;
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  formatVersion: typeof BACKUP_FORMAT_VERSION;
  createdAt: string;
  appVersion: string;
  source: { kind: StorageKind; label: string };
  collections: BackupCollections;
  counts: Partial<Record<CollectionName, number>>;
  checksum: string;
  attachments?: BackupAttachment[];
}

/** JSON with object keys sorted at every level, so equal data gives equal text. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as object).sort()) {
      const x = (v as Record<string, unknown>)[k];
      if (x !== undefined) out[k] = sortKeys(x);
    }
    return out;
  }
  return v;
}

/** Checksum of the collections: records sorted by id, keys sorted, undefined dropped. */
export function collectionsChecksum(collections: BackupCollections): string {
  const normalized: Record<string, unknown[]> = {};
  for (const name of Object.keys(collections).sort()) {
    const rows = [...(collections[name as CollectionName] ?? [])] as { id: string }[];
    rows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    normalized[name] = rows;
  }
  return sha256Hex(canonicalJson(normalized));
}
