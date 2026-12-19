import { DomainError } from '../domain/errors';
import { genId } from '../domain/text';
import type { Attachment } from '../domain/types';

/**
 * Files attached to offerings (handouts, syllabi, slides). They are kept in
 * IndexedDB, which has far more room than localStorage. The database name and
 * layout are unchanged from earlier versions, so existing attachments remain.
 */
const DB_NAME = 'schola-attachments';
const DB_VERSION = 1;
const STORE_FILES = 'files';
const STORE_META = 'meta';

/** Largest single attachment accepted. Larger files make backups impractically big. */
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('File storage is not available on this device.')); return; }
    let req: IDBOpenDBRequest;
    try { req = indexedDB.open(DB_NAME, DB_VERSION); }
    catch (err) { reject(err instanceof Error ? err : new Error('File storage is not available.')); return; }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_FILES)) db.createObjectStore(STORE_FILES);
      if (!db.objectStoreNames.contains(STORE_META)) {
        const s = db.createObjectStore(STORE_META, { keyPath: 'id' });
        s.createIndex('byCourse', 'courseId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('File storage could not be opened.'));
    req.onblocked = () => reject(new Error('File storage is busy in another window.'));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('The file could not be stored.'));
    tx.onabort = () => reject(tx.error ?? new Error('The file could not be stored (storage may be full).'));
  });
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('File storage could not be read.'));
  });
}

/** Store a file's bytes and description. Resolves only after the device confirms the write. */
export async function putAttachment(meta: Attachment, data: ArrayBuffer): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction([STORE_FILES, STORE_META], 'readwrite');
    tx.objectStore(STORE_FILES).put(data, meta.id);
    tx.objectStore(STORE_META).put(meta);
    await done(tx);
  } finally { db.close(); }
}

export async function saveAttachment(courseId: string, file: File): Promise<Attachment> {
  if (file.size > MAX_ATTACHMENT_BYTES) {
    throw new DomainError('file-too-large',
      `"${file.name}" is larger than ${Math.round(MAX_ATTACHMENT_BYTES / 1024 / 1024)} MB and was not attached.`);
  }
  const meta: Attachment = {
    id: genId('file-'), courseId, name: file.name,
    type: file.type || 'application/octet-stream', size: file.size, createdAt: Date.now(),
  };
  await putAttachment(meta, await file.arrayBuffer());
  return meta;
}

/** All attachment descriptions (newest first), optionally for one offering. */
export async function listAttachments(courseId?: string): Promise<Attachment[]> {
  const db = await openDb();
  try {
    const all = await request(db.transaction(STORE_META).objectStore(STORE_META).getAll() as IDBRequest<Attachment[]>);
    all.sort((a, b) => b.createdAt - a.createdAt);
    return courseId ? all.filter(a => a.courseId === courseId) : all;
  } finally { db.close(); }
}

/** The bytes of one attachment, or null when missing. Accepts files stored by earlier versions. */
export async function getAttachmentData(id: string): Promise<ArrayBuffer | null> {
  const db = await openDb();
  try {
    const value = await request(db.transaction(STORE_FILES).objectStore(STORE_FILES).get(id) as IDBRequest<unknown>);
    // Checked by tag rather than `instanceof`, which fails for values from another frame or realm.
    const tag = Object.prototype.toString.call(value);
    if (tag === '[object ArrayBuffer]') return value as ArrayBuffer;
    if (ArrayBuffer.isView(value)) {
      return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer;
    }
    if (tag === '[object Blob]' || tag === '[object File]') return await (value as Blob).arrayBuffer();
    return null;
  } finally { db.close(); }
}

export async function getAttachmentBlob(id: string, type = 'application/octet-stream'): Promise<Blob | null> {
  const data = await getAttachmentData(id);
  return data ? new Blob([data], { type }) : null;
}

export async function deleteAttachment(id: string): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction([STORE_FILES, STORE_META], 'readwrite');
    tx.objectStore(STORE_FILES).delete(id);
    tx.objectStore(STORE_META).delete(id);
    await done(tx);
  } finally { db.close(); }
}

export async function clearAttachments(): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction([STORE_FILES, STORE_META], 'readwrite');
    tx.objectStore(STORE_FILES).clear();
    tx.objectStore(STORE_META).clear();
    await done(tx);
  } finally { db.close(); }
}

export function bytesToBase64(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data);
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export function base64ToBytes(text: string): ArrayBuffer {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}
