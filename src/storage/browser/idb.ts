/**
 * Small helpers around the IndexedDB API: opening the Schola 2 database and
 * turning the browser's errors into StorageError with plain-language messages.
 *
 * The Schola 2 database is called `schola2`. It never touches the
 * localStorage keys or the `schola-attachments` database of Schola 1.x.
 */
import { StorageError } from '../../core/errors';
import { COLLECTIONS } from '../../core/model';

export const DEFAULT_DB_NAME = 'schola2';
/**
 * Goes up whenever COLLECTIONS grows, so that devices with an older database
 * get the new object stores (openDatabase adds what is missing, keeping the
 * rest). 2: bookings, documents, awards, videos. 3: savedReports. 4: catalogs.
 */
export const DB_VERSION = 4;
/** Object store holding attachment bytes (BlobStore); keys are blob keys. */
export const BLOB_STORE = 'blobs';

/** What is kept in the blob object store: the bytes and their type, not a Blob (not every engine can store Blobs). */
export interface StoredBlob {
  type: string;
  size: number;
  bytes: ArrayBuffer;
}

/** The IndexedDB factory, or null when this device does not offer one (or refuses access to it). */
export function getIndexedDb(factory?: IDBFactory | null): IDBFactory | null {
  if (factory) return factory;
  try {
    return typeof indexedDB !== 'undefined' && indexedDB ? indexedDB : null;
  } catch {
    // Some sandboxed frames throw a SecurityError just for looking.
    return null;
  }
}

const UNAVAILABLE_MESSAGE =
  'This browser is not letting Schola keep data on this device (this happens in private browsing, ' +
  'or when site data is blocked). Nothing was saved.';

const FULL_MESSAGE =
  'This device\'s storage is full, so the change was refused. Nothing was saved.';

const REFUSED_MESSAGE =
  'This browser refused to save the change. Nothing was saved.';

function errorName(err: unknown): string {
  return err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : '';
}

/** True for the browser's "storage is full" error, whatever engine reports it. */
export function isQuotaError(err: unknown): boolean {
  const name = errorName(err);
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

/**
 * Any IndexedDB failure as a StorageError. `whileOpening` marks failures to
 * open the database at all (private mode, blocked storage), which are
 * reported as 'unavailable'.
 */
export function toStorageError(err: unknown, whileOpening = false, key?: string): StorageError {
  if (err instanceof StorageError) return err;
  if (isQuotaError(err)) return new StorageError('write-failed', FULL_MESSAGE, key);
  const name = errorName(err);
  if (whileOpening || name === 'InvalidStateError' || name === 'SecurityError' || name === 'UnknownError') {
    return new StorageError('unavailable', UNAVAILABLE_MESSAGE, key);
  }
  return new StorageError('write-failed', REFUSED_MESSAGE, key);
}

/**
 * Opens (creating or upgrading as needed) the Schola 2 database: one object
 * store per collection, keyed by record id, plus one for attachment bytes.
 */
export function openDatabase(factory: IDBFactory, name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(name, DB_VERSION);
    } catch (err) {
      reject(toStorageError(err, true));
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const c of COLLECTIONS) {
        if (!db.objectStoreNames.contains(c)) db.createObjectStore(c, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(BLOB_STORE)) db.createObjectStore(BLOB_STORE);
    };
    request.onsuccess = () => {
      const db = request.result;
      if (settled) {
        // We already gave up (blocked); do not keep a stray connection open.
        db.close();
        return;
      }
      settled = true;
      resolve(db);
    };
    request.onerror = () => {
      if (settled) return;
      settled = true;
      reject(toStorageError(request.error, true));
    };
    request.onblocked = () => {
      if (settled) return;
      settled = true;
      reject(new StorageError(
        'not-ready',
        'Schola is open in another tab or window that is still using an older version. ' +
        'Close the other Schola tabs and windows, then reload this page. Nothing was saved.',
      ));
    };
  });
}

/** A Blob as bytes that any IndexedDB engine can store. */
export async function blobToStored(blob: Blob): Promise<StoredBlob> {
  const bytes = await readBlobBytes(blob);
  return { type: blob.type, size: bytes.byteLength, bytes: bytes.buffer as ArrayBuffer };
}

/** A fresh Blob from stored bytes. */
export function storedToBlob(stored: StoredBlob): Blob {
  // Copy into this page's own Uint8Array: the stored buffer may come from another realm.
  const view = new Uint8Array(stored.bytes);
  return new Blob([Uint8Array.from(view)], { type: stored.type });
}

/** The bytes of a Blob (with a FileReader fallback for older engines). */
export async function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') return Uint8Array.from(new Uint8Array(await blob.arrayBuffer()));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(Uint8Array.from(new Uint8Array(reader.result as ArrayBuffer)));
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'));
    reader.readAsArrayBuffer(blob);
  });
}
