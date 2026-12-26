/** Saves one part of the settings, starting from the settings as they are now, with an audit entry. */
import { useCallback } from 'react';
import { recordAudit } from '../../../core/audit';
import { DomainError } from '../../../core/errors';
import { SETTINGS_ID, type RecordPatch, type Settings } from '../../../core/model';
import { useAuth, useStore } from '../../../core/react';
import { useSave } from '../../../ui';

export function useSettingsSave() {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  return useCallback(async (change: (now: Settings) => RecordPatch<Settings>, summary: string, message = 'Saved.'): Promise<boolean> => {
    const out = await save(async () => {
      const now = await store.collection('settings').get(SETTINGS_ID);
      if (!now) throw new DomainError('not-set-up', 'The school has not been set up yet, so there is nowhere to keep this. Nothing was saved.');
      const saved = await store.collection('settings').update(SETTINGS_ID, change(now), { expectedVersion: now.version });
      await recordAudit(store, user, { action: 'settings', collection: 'settings', recordId: SETTINGS_ID, summary });
      return saved;
    }, message);
    return out.ok;
  }, [store, user, save]);
}
