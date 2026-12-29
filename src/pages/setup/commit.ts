/**
 * Writing what the setup wizard decided. Settings, terms and numbering series
 * are written together: if any write fails, the ones already made are undone
 * so nothing is left half-saved, and the error is passed on unchanged.
 */
import { recordAudit } from '../../core/audit';
import type { SignedInUser } from '../../core/auth';
import type { BackupFile } from '../../core/backup';
import { defaultSettings } from '../../core/defaults';
import { ConflictError, describeError, DomainError } from '../../core/errors';
import type { Settings, Term } from '../../core/model';
import { SETTINGS_ID } from '../../core/model';
import type { DataStore } from '../../core/store';
import { currentTermIndex, termSystemLabel } from '../../core/termTemplates';
import { termsByTime } from '../../core/termOrder';
import { restoreBackup } from '../../storage/backup';
import { buildDemoData, loadDemoData } from '../../storage/demo';
import { importLegacyV1 } from '../../storage/legacyV1';
import { buildPlan, numberingLabel, recordValues, type SetupPlan, type WizardDraft } from './wizardDraft';

async function writeAll(store: DataStore, plan: SetupPlan, baseVersion: number | null): Promise<Settings> {
  const undo: (() => Promise<void>)[] = [];
  try {
    for (const t of plan.terms) {
      await store.collection('terms').insert(t);
      undo.push(() => store.collection('terms').remove(t.id));
    }
    for (const s of plan.series) {
      await store.collection('series').insert(s);
      undo.push(() => store.collection('series').remove(s.id));
    }
    const existing = await store.collection('settings').get(SETTINGS_ID);
    if (existing) {
      // Someone else set the school up while this wizard was open.
      if (baseVersion === null) throw new ConflictError('settings', SETTINGS_ID, undefined, existing.version);
      return await store.collection('settings').update(SETTINGS_ID, plan.settingsPatch, { expectedVersion: baseVersion });
    }
    return await store.collection('settings').insert({ ...plan.settingsValues, id: SETTINGS_ID });
  } catch (err) {
    let undone = true;
    for (const u of undo.reverse()) {
      try { await u(); } catch { undone = false; }
    }
    if (!undone) {
      throw new DomainError(
        'setup-partly-saved',
        `Setup was not finished: ${describeError(err)} Some of the new terms or numbering series could not be removed again; check the Terms & numbering page.`,
      );
    }
    throw err;
  }
}

/**
 * Writes the plan's terms, series and settings as one change. Uses the
 * store's transaction when it has one; otherwise undoes the writes already
 * made when a later one fails. Throws ConflictError when the settings record
 * changed since `baseVersion`.
 */
export async function commitSetup(store: DataStore, plan: SetupPlan, baseVersion: number | null): Promise<Settings> {
  if (store.transaction) return store.transaction(tx => writeAll(tx, plan, baseVersion));
  return writeAll(store, plan, baseVersion);
}

/** Manual setup: the default settings (or the school's current ones), marked as set up by hand. */
export async function writeManualSetup(store: DataStore, now: string): Promise<Settings> {
  const existing = await store.collection('settings').get(SETTINGS_ID);
  if (existing) {
    return store.collection('settings').update(
      SETTINGS_ID,
      { setupMode: 'manual', setupCompletedAt: existing.setupCompletedAt ?? now },
      { expectedVersion: existing.version },
    );
  }
  return store.collection('settings').insert({
    ...recordValues(defaultSettings(now)), id: SETTINGS_ID, setupMode: 'manual', setupCompletedAt: now,
  });
}

export interface FinishInput {
  store: DataStore;
  user: SignedInUser | null;
  draft: WizardDraft;
  existingTerms: readonly Term[];
  now: string;
  today: string;
  /** The checked backup file, when the person chose to restore one. */
  backup: BackupFile | null;
}

export interface FinishResult {
  /** Plain-language lines for the person (what was added, imported or restored). */
  notes: string[];
  /** Setup was saved but a later part (demonstration data, 1.x import) was not. */
  problem?: string;
}

/**
 * Finishes the wizard. Throws only when nothing was saved (the caller keeps
 * the answers and shows the reason). A failure after the settings were saved
 * is returned in `problem`, so the person is told exactly what was kept.
 */
export async function finishSetup(input: FinishInput): Promise<FinishResult> {
  const { store, user, draft, now } = input;
  const notes: string[] = [];

  if (draft.startData === 'backup') {
    if (!input.backup) throw new DomainError('no-backup-file', 'Choose the backup file again on the "What to start with" step. Nothing was saved.');
    const report = await restoreBackup(store, input.backup);
    const total = Object.values(report.counts).reduce((a, b) => a + (b ?? 0), 0);
    notes.push(`The backup was restored: ${total} records${report.attachments ? ` and ${report.attachments} files` : ''}. Its settings, terms and numbering were kept.`
      + (report.skipped?.includes('users') ? ' Staff accounts were not restored: add the other staff on the Users & roles page.' : ''));
    await recordAudit(store, user, { action: 'restore', summary: `Restored a backup made ${input.backup.createdAt} during setup (${total} records)` });
    try {
      const restored = await store.collection('settings').get(SETTINGS_ID);
      if (!restored) {
        await commitSetup(store, buildPlan(draft, { settings: null, existingTerms: await store.collection('terms').list(), now }), null);
        notes.push('The backup had no settings, so the answers from this wizard were saved.');
      } else if (!restored.setupCompletedAt) {
        await store.collection('settings').update(SETTINGS_ID, { setupMode: 'wizard', setupCompletedAt: now }, { expectedVersion: restored.version });
      }
      await recordAudit(store, user, { action: 'settings', collection: 'settings', recordId: SETTINGS_ID, summary: 'Finished the setup wizard by restoring a backup' });
    } catch (err) {
      return { notes, problem: `The backup was restored, but Schola could not mark setup as finished: ${describeError(err)}` };
    }
    return { notes };
  }

  const demo = draft.startData === 'demo';
  const demoHasTerms = demo && (buildDemoData().terms?.length ?? 0) > 0;
  const settingsBefore = await store.collection('settings').get(SETTINGS_ID);
  const plan = buildPlan(draft, { settings: settingsBefore, existingTerms: input.existingTerms, now, skipTermsAndSeries: demoHasTerms });
  await commitSetup(store, plan, draft.baseSettingsVersion);

  // Everything below is after the save: failures are reported, not thrown.
  await recordAudit(store, user, {
    action: 'settings', collection: 'settings', recordId: SETTINGS_ID,
    summary: `Finished the setup wizard (${termSystemLabel(draft.termSystem)}; numbering: ${numberingLabel(draft.numbering)})`,
  });
  if (plan.terms.length) {
    notes.push(`Added ${plan.terms.length} term${plan.terms.length === 1 ? '' : 's'}: ${plan.terms.map(t => t.name).join(', ')}.`);
    await recordAudit(store, user, { action: 'create', collection: 'terms', summary: `Added terms during setup: ${plan.terms.map(t => t.name).join(', ')}` });
  }
  if (plan.series.length) {
    notes.push(`Added ${plan.series.length} numbering series.`);
    await recordAudit(store, user, { action: 'create', collection: 'series', summary: `Added numbering series during setup: ${plan.series.map(s => `${s.name} (${s.pattern})`).join(', ')}` });
  }
  if (draft.storage.switchedTo) {
    await recordAudit(store, user, { action: 'switch-storage', summary: `Chose where to keep the school's records during setup: ${store.label}` });
  }

  if (demo) {
    try {
      await loadDemoData(store);
    } catch (err) {
      return { notes, problem: `Your setup was saved, but the demonstration data was not loaded: ${describeError(err)} You can load it later from Data & storage.` };
    }
    notes.push('The demonstration data was loaded. Its records are marked "Demo".');
    await recordAudit(store, user, { action: 'import', summary: 'Loaded the demonstration data during setup' });
    try {
      // The demonstration may bring its own settings and terms: keep this wizard's answers, and a current term that exists.
      const s = await store.collection('settings').get(SETTINGS_ID);
      if (s) {
        const terms = termsByTime((await store.collection('terms').list()).filter(t => t.status !== 'archived'));
        const exists = (id: string | null | undefined) => !!id && terms.some(t => t.id === id);
        const keep = exists(plan.settingsPatch.currentTermId) ? plan.settingsPatch.currentTermId!
          : exists(s.currentTermId) ? s.currentTermId
          : terms[currentTermIndex(terms, input.today)]?.id ?? null;
        await store.collection('settings').update(
          SETTINGS_ID,
          { ...plan.settingsPatch, currentTermId: draft.termSystem === 'none' ? null : keep },
          { expectedVersion: s.version },
        );
      }
    } catch (err) {
      return { notes, problem: `Your setup and the demonstration data were saved, but your answers could not be applied over the demonstration's settings: ${describeError(err)} Check them in Settings.` };
    }
  }

  if (draft.startData === 'legacy') {
    try {
      const r = await importLegacyV1(store);
      notes.push(`Brought over from Schola 1.x: ${r.people} people, ${r.registrations} registrations, ${r.enrollments} enrollments, ${r.payments} payments, ${r.attendance} attendance records and ${r.batches} deposit batches.`);
      notes.push(...r.warnings);
      await recordAudit(store, user, { action: 'import', summary: `Imported Schola 1.x data during setup (${r.people} people, ${r.registrations} registrations, ${r.payments} payments)` });
    } catch (err) {
      return { notes, problem: `Your setup was saved, but the Schola 1.x data was not brought over: ${describeError(err)} You can try again later from Data & storage.` };
    }
  }
  return { notes };
}
