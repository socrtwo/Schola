// Placeholder. Owner: storage-browser agent. Replace with the real connector.
import { MemoryStore } from '../../core/memoryStore';
import { createLocalPublicApi } from '../../core/registration';
import { createLocalAuth } from '../localAuth';
import type { ConnectorModule } from '../registry';

export const connector: ConnectorModule = {
  kind: 'browser',
  title: 'browser (not built yet)',
  available: () => false,
  createStore: () => new MemoryStore(),
  createAuth: (_config, store) => createLocalAuth(store),
  createPublicApi: (_config, store) => createLocalPublicApi(store),
};
