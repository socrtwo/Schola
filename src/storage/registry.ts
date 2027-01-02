/**
 * Chooses the storage connector and sign-in provider for the saved
 * StorageConfig. Each connector lives in its own folder and exposes a
 * `connector` (see ConnectorModule); this file only maps kinds to folders.
 */
import type { AuthProvider } from '../core/auth';
import type { MailService } from '../core/mail/types';
import type { PublicRegistrationApi } from '../core/publicRegistration';
import type { DataStore, StorageConfig, StorageKind } from '../core/store';

export interface ConnectorModule {
  kind: StorageKind;
  /** Plain-language name for the storage choice screens. */
  title: string;
  /** Whether this connector can run here (e.g. desktop-only connectors in a browser). */
  available(): boolean;
  createStore(config: StorageConfig): DataStore;
  createAuth(config: StorageConfig, store: DataStore): AuthProvider;
  /** The public catalog/registration API for this mode (null if none). */
  createPublicApi(config: StorageConfig, store: DataStore): PublicRegistrationApi | null;
  /** Sends the school's emails; absent where there is no server to do it. */
  createMail?(config: StorageConfig, store: DataStore): MailService;
  /** Checks settings before they are saved (e.g. Supabase URL and key). */
  testConnection?(config: StorageConfig): Promise<{ ok: boolean; message: string }>;
}

const CONFIG_KEY = 'schola:storage-config';

export function loadStorageConfig(): StorageConfig | null {
  try {
    const raw = globalThis.localStorage?.getItem(CONFIG_KEY);
    return raw ? (JSON.parse(raw) as StorageConfig) : null;
  } catch {
    return null;
  }
}

let demonstration = false;
/** From now on nothing is remembered: a demonstration must not take the place of the school this device is connected to. */
export const keepStorageConfig = (): void => { demonstration = true; };

/** Returns false if the device refused to store the choice, and always in a demonstration. */
export function saveStorageConfig(config: StorageConfig): boolean {
  if (demonstration) return false;
  try {
    globalThis.localStorage?.setItem(CONFIG_KEY, JSON.stringify(config));
    return globalThis.localStorage?.getItem(CONFIG_KEY) === JSON.stringify(config);
  } catch {
    return false;
  }
}

export async function loadConnector(kind: StorageKind): Promise<ConnectorModule> {
  switch (kind) {
    case 'browser': return (await import('./browser')).connector;
    case 'supabase': return (await import('./supabase')).connector;
    case 'memory': return (await import('./memory')).connector;
    default: throw new Error(`The ${kind} storage mode is not available in this version of Schola yet.`);
  }
}
