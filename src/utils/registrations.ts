import type { RegistrationRecord } from '../data/sampleData';
import { genId, loadJSON, saveJSON } from './storage';

const KEY = 'schola:registrations';

export function listRegistrations(): RegistrationRecord[] {
  return loadJSON<RegistrationRecord[]>(KEY, []);
}

/** Saves a registration. Returns null if the browser refused to store it. */
export function saveRegistration(rec: Omit<RegistrationRecord, 'id' | 'recordedAt'>): RegistrationRecord | null {
  const full: RegistrationRecord = { ...rec, id: genId('reg-'), recordedAt: Date.now() };
  const all = listRegistrations();
  all.unshift(full);
  if (!saveJSON(KEY, all)) return null;
  window.dispatchEvent(new Event('schola:registrations-updated'));
  return full;
}

export function markConfirmationSent(id: string): void {
  const all = listRegistrations();
  const next = all.map(r => r.id === id ? { ...r, confirmationSent: true } : r);
  saveJSON(KEY, next);
  window.dispatchEvent(new Event('schola:registrations-updated'));
}

export function setBatchOnRegistrations(ids: string[], batchId: string | null): void {
  const all = listRegistrations();
  const set = new Set(ids);
  const next = all.map(r => set.has(r.id) ? { ...r, batchId: batchId ?? undefined } : r);
  saveJSON(KEY, next);
  window.dispatchEvent(new Event('schola:registrations-updated'));
}

export function unbatchedPaperRegistrations() {
  return listRegistrations().filter(
    r => r.mode === 'paper' && r.amountEnclosed > 0 && !r.batchId,
  );
}
