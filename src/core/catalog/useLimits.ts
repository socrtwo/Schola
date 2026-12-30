import type { Permission } from '../roles';
import { useAuth, useRecord } from '../react';
import { limitsFor } from './limits';
import type { CatalogLimits } from './types';

/** What the person who is signed in may change in the catalog. null = no limits. `loading` = not known yet. */
export function useCatalogLimits(permission: Permission = 'catalog.edit'): { limits: CatalogLimits | null; loading: boolean } {
  const { user } = useAuth();
  const limited = !!user?.roles.includes('catalog-editor');
  const me = useRecord('users', limited ? user!.userId : null);
  return { limits: limited ? limitsFor(me.data, permission) : null, loading: limited && me.loading && !me.data };
}
