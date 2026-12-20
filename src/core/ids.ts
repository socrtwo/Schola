import type { ID, Timestamp } from './model';
import { sha256Hex } from './sha256';

/** A random UUID (v4). Works in browsers, Electron, Capacitor and Node. */
export function newId(): ID {
  const c: Crypto | undefined = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  return formatUuid(b);
}

/**
 * A UUID derived from a name, always the same for the same name (v5-style,
 * on SHA-256). Used when importing older data so that importing twice can
 * never create duplicates.
 */
export function stableId(namespace: string, name: string): ID {
  const hex = sha256Hex(`${namespace}\u0000${name}`).slice(0, 32);
  const b = new Uint8Array(16);
  for (let i = 0; i < 16; i++) b[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  return formatUuid(b);
}

function formatUuid(b: Uint8Array): string {
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function nowISO(): Timestamp {
  return new Date().toISOString();
}

/** A short code people can read out on the phone, e.g. "K7Q-4MD" (no 0/O, 1/I). */
export function confirmationCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = new Uint8Array(6);
  const c: Crypto | undefined = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 6; i++) b[i] = Math.floor(Math.random() * 256);
  const s = Array.from(b, x => alphabet[x % alphabet.length]).join('');
  return `${s.slice(0, 3)}-${s.slice(3)}`;
}
