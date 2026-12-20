import { OpenAccessAuth } from '../core/auth';
import { MemoryStore } from '../core/memoryStore';
import type { ConnectorModule } from './registry';

export const connector: ConnectorModule = {
  kind: 'memory',
  title: 'Try it out (nothing is saved)',
  available: () => true,
  createStore: () => new MemoryStore(),
  createAuth: () => new OpenAccessAuth(),
};
