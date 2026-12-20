/**
 * Storage mode "This browser on this device" (IndexedDB). Works offline in
 * every build; one person at a time; sign-in is a convenience lock only.
 */
import { createLocalPublicApi } from '../../core/registration';
import { createLocalAuth } from '../localAuth';
import type { ConnectorModule } from '../registry';
import { getIndexedDb } from './idb';
import { IndexedDbStore } from './IndexedDbStore';

export { IndexedDbStore } from './IndexedDbStore';

export const connector: ConnectorModule = {
  kind: 'browser',
  title: 'This browser on this device',
  available: () => getIndexedDb() !== null,
  createStore: () => new IndexedDbStore(),
  createAuth: (_config, store) => createLocalAuth(store),
  createPublicApi: (_config, store) => createLocalPublicApi(store),
};
