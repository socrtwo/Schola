/** Download a backup file, and restore one. */
import { useRef, useState, type ChangeEvent } from 'react';
import { Download, RotateCcw, ShieldCheck } from 'lucide-react';
import { recordAudit } from '../../../core/audit';
import type { BackupFile } from '../../../core/backup';
import { DomainError } from '../../../core/errors';
import { useAction, useAuth, usePermission, useStore } from '../../../core/react';
import { canBackUpEverything } from '../../../core/roles';
import {
  backupFileName, backupToText, collectionsLeftAlone, createBackup, parseBackup, restoreBackup, type TransferReport,
} from '../../../storage/backup';
import { ConfirmDialog, Notice, useToast } from '../../../ui';
import { saveFile } from '../../../ui/download';
import {
  ProgressList, Section, STAFF_ACCOUNTS_NOT_RESTORED, explainFailure, summarizeCounts, totalRecords,
} from './shared';

function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'an unknown date';
  return d.toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' });
}

export function BackupSection() {
  const store = useStore();
  const { user } = useAuth();
  // A server that enforces permissions leaves out what this person may not see; restoring such a file would erase it.
  const wouldBeIncomplete = store.capabilities.enforcesPermissions && !canBackUpEverything(user?.roles ?? []);
  const canExport = usePermission('data.export') && !wouldBeIncomplete;
  const canRestore = usePermission('data.import');
  const toast = useToast();
  const run = useAction();
  // Where a server keeps the staff accounts (Supabase), a restore leaves them as they are.
  const keepsOwnAccounts = collectionsLeftAlone(store).includes('users');

  const [downloading, setDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState<{ fileName: string; summary: string } | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const fileRef = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<{ name: string; backup: BackupFile } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [steps, setSteps] = useState<string[]>([]);
  const [restored, setRestored] = useState<TransferReport | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const download = async () => {
    setDownloading(true);
    setDownloaded(null);
    setDownloadError(null);
    const outcome = await run(async () => {
      const backup = await createBackup(store);
      const fileName = backupFileName();
      const saved = await saveFile(fileName, backupToText(backup), 'application/json');
      if (saved === 'cancelled') throw new DomainError('cancelled', 'The window was closed without choosing where the file should go.');
      if (saved === 'failed') throw new DomainError('no-downloads', 'This device cannot save files from Schola. Nothing was downloaded.');
      return { backup, fileName };
    });
    setDownloading(false);
    if (!outcome.ok || !outcome.value) {
      setDownloadError(`No backup file was made. ${outcome.error ?? ''}`.trim());
      return;
    }
    const { backup, fileName } = outcome.value;
    const summary = summarizeCounts(backup.counts, backup.attachments?.length ?? 0);
    setDownloaded({ fileName, summary });
    toast.success(`Backup file made: ${fileName}`);
    await recordAudit(store, user, { action: 'export', summary: `Downloaded a backup file (${fileName}): ${summary}.` });
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setChosen(null);
    setFileError(null);
    setRestored(null);
    setRestoreError(null);
    setSteps([]);
    if (!file) return;
    let text: string;
    try {
      text = await file.text();
    } catch {
      setFileError('That file could not be read from this device. Choose it again, or try another copy.');
      return;
    }
    const parsed = await run(async () => parseBackup(text));
    if (!parsed.ok || !parsed.value) {
      setFileError(parsed.error ?? 'That file is not a Schola backup.');
      return;
    }
    setChosen({ name: file.name, backup: parsed.value });
  };

  const askToRestore = async () => {
    const counts: Record<string, number> = {};
    for (const name of ['people', 'offerings', 'registrations', 'payments'] as const) {
      try { counts[name] = await store.collection(name).count(); } catch { /* shown without it */ }
    }
    setConfirming(summarizeCounts(counts));
  };

  const doRestore = async () => {
    if (!chosen) return;
    setConfirming(null);
    setRestoring(true);
    setSteps([]);
    setRestored(null);
    setRestoreError(null);
    let report: TransferReport;
    try {
      report = await restoreBackup(store, chosen.backup, { onProgress: m => setSteps(s => [...s, m]) });
    } catch (err) {
      setRestoring(false);
      setRestoreError(explainFailure(err));
      return;
    }
    setRestoring(false);
    setRestored(report);
    setChosen(null);
    if (fileRef.current) fileRef.current.value = '';
    toast.success('The backup was restored and checked.');
    await recordAudit(store, user, {
      action: 'restore',
      summary: `Restored the backup made ${formatWhen(chosen.backup.createdAt)} (${chosen.name}): ${totalRecords(report.counts)} records and ${report.attachments} attached files, checked against the file.`
        + (report.skipped?.length ? ` Staff accounts were left as they were.` : ''),
    });
  };

  return (
    <Section id="data-backup" icon={<ShieldCheck className="w-6 h-6" />} title="Backups">
      <p className="text-base text-gray-800">
        A backup file holds every record and attached file. Keep copies somewhere other than this device, such as a USB stick or
        your email. A backup can be restored here or in any other storage mode.
      </p>

      {wouldBeIncomplete && (
        <Notice tone="warning" title="Ask an administrator to make backups">
          Your account may not see every kind of record, so a backup made with it would leave some out, and restoring that
          file would erase them. You can still download lists as spreadsheets on their own screens.
        </Notice>
      )}
      {canExport && (
        <div className="space-y-3">
          <button type="button" className="btn-primary" onClick={download} disabled={downloading}>
            <Download className="w-5 h-5" aria-hidden="true" />
            {downloading ? 'Making the backup file…' : 'Download a backup file'}
          </button>
          {downloaded && (
            <Notice tone="success" title="Backup file made">
              “{downloaded.fileName}” holds {downloaded.summary}. Your browser saves it where it normally puts downloads.
            </Notice>
          )}
          {downloadError && <Notice tone="danger">{downloadError}</Notice>}
        </div>
      )}

      <div className="border-t border-gray-200 pt-4 space-y-3">
        <h3 className="text-lg font-semibold text-gray-900">Restore from a backup file</h3>
        {!canRestore ? (
          <p className="text-base text-gray-700">Only an administrator can restore a backup.</p>
        ) : (
          <>
            <div>
              <label htmlFor="restore-file" className="field-label">Backup file</label>
              <p id="restore-file-help" className="field-help">Choose a file whose name starts with “schola-backup”. Nothing changes until you confirm.</p>
              <input
                id="restore-file"
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                onChange={onFile}
                disabled={restoring}
                aria-describedby="restore-file-help"
                className="block w-full min-h-[44px] text-base file:mr-4 file:min-h-[44px] file:px-4 file:rounded-lg file:border-0 file:bg-blue-50 file:text-blue-900 file:font-semibold"
              />
            </div>
            {fileError && <Notice tone="danger" title="This file cannot be restored">{fileError}</Notice>}
            {chosen && (
              <Notice
                tone="info"
                title="This backup can be restored"
                action={(
                  <button type="button" className="btn-danger" onClick={askToRestore} disabled={restoring}>
                    <RotateCcw className="w-5 h-5" aria-hidden="true" />
                    Restore this backup…
                  </button>
                )}
              >
                Made {formatWhen(chosen.backup.createdAt)} from “{chosen.backup.source.label}”. It holds{' '}
                {summarizeCounts(chosen.backup.counts, chosen.backup.attachments?.length ?? 0)}.
                {keepsOwnAccounts && <> {STAFF_ACCOUNTS_NOT_RESTORED}</>}
              </Notice>
            )}
            <ProgressList steps={steps} busy={restoring} />
            {restored && (
              <Notice tone="success" title="Restored and checked">
                {totalRecords(restored.counts)} records and {restored.attachments} attached file{restored.attachments === 1 ? '' : 's'} were
                restored. Schola read everything back and it matches the backup file exactly.
                {restored.skipped?.includes('users') && <> {STAFF_ACCOUNTS_NOT_RESTORED}</>}
              </Notice>
            )}
            {restoreError && <Notice tone="danger" title="The backup was not restored">{restoreError}</Notice>}
          </>
        )}
      </div>

      {confirming !== null && chosen && (
        <ConfirmDialog
          title="Replace all data with this backup?"
          confirmLabel="Replace everything"
          destructive
          onCancel={() => setConfirming(null)}
          onConfirm={doRestore}
        >
          <p>
            Everything Schola holds now in “{store.label}” ({confirming}) will be replaced by the backup made{' '}
            {formatWhen(chosen.backup.createdAt)}.
          </p>
          <p>This cannot be undone, except by restoring another backup. If you are not sure, cancel and download a backup of the current data first.</p>
          {keepsOwnAccounts && <p>{STAFF_ACCOUNTS_NOT_RESTORED}</p>}
        </ConfirmDialog>
      )}
    </Section>
  );
}
