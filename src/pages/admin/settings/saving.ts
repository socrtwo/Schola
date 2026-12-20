import { useCallback } from 'react';
import { ConflictError } from '../../../core/errors';
import { useSave } from '../../../ui';

export interface SaveOutcome<T> {
  ok: boolean;
  value?: T;
  /** Someone else changed the record first; nothing was saved. */
  conflict: boolean;
  error?: string;
}

/**
 * useSave (honest "Saved" message, reason on failure) that also says whether
 * the failure was an edit conflict, so the screen can keep the person's input
 * and offer to reload.
 */
export function useSaveWithConflict(): <T>(work: () => Promise<T>, successMessage?: string) => Promise<SaveOutcome<T>> {
  const save = useSave();
  return useCallback(async <T,>(work: () => Promise<T>, successMessage?: string) => {
    let conflict = false;
    const r = await save(async () => {
      try {
        return await work();
      } catch (e) {
        if (e instanceof ConflictError) conflict = true;
        throw e;
      }
    }, successMessage);
    return { ok: r.ok, value: r.value, conflict, error: r.error };
  }, [save]);
}
