// Placeholder. Owner: storage-supabase agent. Replace with the real connector.
import { OpenAccessAuth } from '../../core/auth';
import { MemoryStore } from '../../core/memoryStore';
import type { ConnectorModule } from '../registry';

export const connector: ConnectorModule = {
  kind: 'supabase',
  title: 'Supabase (not built yet)',
  available: () => false,
  createStore: () => new MemoryStore(),
  createAuth: () => new OpenAccessAuth(),
  createPublicApi: () => null,
};
