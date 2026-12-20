import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent, type ReactNode } from 'react';
import {
  CheckCircle2, CircleAlert, Download, Eraser, FileDown, FlaskConical, HardDrive, ShieldCheck, Trash2, Undo2, Upload,
} from 'lucide-react';
import { DomainError, describeError } from '../domain/errors';
import { formatCents } from '../domain/money';
import { localISODate } from '../domain/text';
import type { Db } from '../domain/types';
import { downloadCSV, downloadText, type Cell } from '../io/csv';
import { saveTextFile } from '../io/save-file';
import {
  attendanceCsv, balancesCsv, contactsCsv, coursesCsv, paymentsCsv, registrationsCsv, studentsCsv,
} from '../io/exports';
import { reconcile } from '../reports/finance';
import { listAttachments } from '../store/attachments';
import {
  eraseEverything, exportBackup, hasRecords, parseBackup, readSafetySnapshot, recordBackupMade, restoreBackup,
  startOver, undoLastReplace, type ParsedBackup, type RestoreResult, type UndoPolicy,
} from '../store/backup';
import { APP_VERSION, getLoadIssues, subscribe } from '../store/db';
import { useDb } from '../store/hooks';
import { integrityWarnings } from '../store/integrity';
import { getStorage, NS, readRaw, storageBytesUsed } from '../store/kv';
import { ConfirmDialog, Modal, Notice, PageHeader, TextField, useToast } from '../ui';
import { BackupSummary } from './shell/FirstRun';

/** Rough allowance most browsers give an app for this kind of storage (about five million characters). */
const TYPICAL_ALLOWANCE_BYTES = 10 * 1024 * 1024;

const MIGRATION_LABELS: Record<string, string> = {
  peopleAdded: 'People added to the directory',
  registrations: 'Registrations',
  enrollments: 'Enrollments',
  payments: 'Payments',
  attendanceSessions: 'Attendance records',
  batches: 'Check batches',
  contacts: 'Walk-in contacts',
  offeringEdits: 'Offering changes',
  registrationsSkipped: 'Registrations skipped (no name on them)',
  unknownOfferingsSkipped: 'Class choices skipped (the offering no longer exists)',
  attendanceSkipped: 'Attendance records skipped (unknown offering or date)',
  batchLinesSkipped: 'Batch lines skipped (payment not found)',
  unreadableLists: 'Lists that could not be read',
};

function Section({ id, icon, title, children }: { id: string; icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="card space-y-4">
      <h2 id={id} className="text-xl font-semibold text-gray-900 flex items-center gap-2">
        <span aria-hidden="true" className="text-blue-800">{icon}</span>{title}
      </h2>
      {children}
    </section>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function when(ms: number | undefined): string {
  return ms ? new Date(ms).toLocaleString() : 'never';
}

function quarantineKeys(): string[] {
  try {
    const s = getStorage();
    const keys: string[] = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k?.startsWith(`${NS}quarantine:`)) keys.push(k);
    }
    return keys.sort();
  } catch { return []; }
}

type Pending =
  | { kind: 'restore'; undo: UndoPolicy }
  | { kind: 'start'; dataset: 'demo' | 'own'; undo: UndoPolicy }
  | { kind: 'undo' }
  | { kind: 'erase' };

export default function DataBackup() {
  const db = useDb();
  const toast = useToast();
  const issues = useSyncExternalStore(subscribe, getLoadIssues, getLoadIssues);
  const fileRef = useRef<HTMLInputElement>(null);

  const [busy, setBusy] = useState(false);
  const [backupNote, setBackupNote] = useState<{ fileName: string; attachmentErrors: number; shared: boolean } | null>(null);
  const [parsed, setParsed] = useState<ParsedBackup | null>(null);
  const [fileName, setFileName] = useState('');
  const [mode, setMode] = useState<'replace' | 'merge'>('replace');
  const [pending, setPending] = useState<Pending | null>(null);
  const [restored, setRestored] = useState<RestoreResult | null>(null);
  const [eraseWord, setEraseWord] = useState('');
  const [eraseError, setEraseError] = useState<string | null>(null);
  const [attachmentCount, setAttachmentCount] = useState<number | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [tick, setTick] = useState(0);

  const snapshot = useMemo(() => readSafetySnapshot(), [db, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const quarantined = useMemo(() => quarantineKeys(), [db, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const used = useMemo(() => storageBytesUsed(), [db, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const warnings = useMemo(() => integrityWarnings(db), [db]);
  const recon = useMemo(() => reconcile(db), [db]);
  const usedPct = Math.min(100, Math.round((used / TYPICAL_ALLOWANCE_BYTES) * 100));
  const changedSinceBackup = (db.meta.lastChangeAt ?? 0) > (db.meta.lastBackupAt ?? 0);

  useEffect(() => {
    let alive = true;
    listAttachments().then(list => { if (alive) setAttachmentCount(list.length); })
      .catch(() => { if (alive) setAttachmentCount(null); });
    return () => { alive = false; };
  }, [db, tick]);

  useEffect(() => {
    let alive = true;
    const storage = typeof navigator !== 'undefined' ? navigator.storage : undefined;
    if (!storage?.persisted) return;
    storage.persisted().then(v => { if (alive) setPersisted(v); }).catch(() => undefined);
    return () => { alive = false; };
  }, []);

  /* ---------- Back up ---------- */

  const backUp = async () => {
    setBusy(true);
    try {
      const out = await exportBackup();
      const outcome = await saveTextFile(out.fileName, out.text, 'application/json');
      if (outcome === 'failed') {
        setBackupNote(null);
        toast.error('The backup file could not be produced on this device. Nothing was changed. Free some space and try again.');
        return;
      }
      if (outcome === 'cancelled') {
        setBackupNote(null);
        toast.info('No backup was kept: the share sheet was closed without choosing where to put the file.');
        return;
      }
      try { recordBackupMade(); } catch { /* the file was produced even though the date could not be noted */ }
      setBackupNote({ fileName: out.fileName, attachmentErrors: out.attachmentErrors, shared: outcome === 'shared' });
    } catch (err) {
      toast.error(`No backup was made. ${describeError(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const askToPersist = async () => {
    try {
      const granted = await navigator.storage.persist();
      setPersisted(granted);
      if (granted) toast.success('The browser agreed to keep Schola\u2019s records until you remove them.');
      else toast.info('The browser did not agree. It may clear stored records if the device runs low on space, so keep making backups.');
    } catch {
      toast.info('This browser does not offer that option. Keep making backups.');
    }
  };

  /* ---------- Restore ---------- */

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestored(null);
    setFileName(file.name);
    setMode('replace');
    try { setParsed(parseBackup(await file.text())); }
    catch { setParsed({ ok: false, error: 'This file could not be read from the device.' }); }
  };

  const runRestore = async (undo: UndoPolicy) => {
    if (!parsed?.ok) return;
    setPending(null);
    setBusy(true);
    try {
      const result = await restoreBackup(parsed.backup, mode, Date.now(), undo);
      setRestored(result);
      setParsed(null);
      setTick(t => t + 1);
      toast.success(mode === 'replace' ? 'The backup was restored.' : 'The backup was merged into the records on this device.');
    } catch (err) {
      if (err instanceof DomainError && err.code === 'no-undo-copy') setPending({ kind: 'restore', undo: 'skip' });
      else toast.error(`The backup was not restored, and the records on this device are unchanged. ${describeError(err)}`);
    } finally {
      setBusy(false);
    }
  };

  /* ---------- Start over / undo / erase ---------- */

  const runStartOver = (dataset: 'demo' | 'own', undo: UndoPolicy) => {
    setPending(null);
    try {
      startOver(dataset, Date.now(), undo);
      setTick(t => t + 1);
      setRestored(null);
      toast.success(dataset === 'demo' ? 'The demonstration data is loaded.' : 'You now have an empty database.');
    } catch (err) {
      if (err instanceof DomainError && err.code === 'no-undo-copy') setPending({ kind: 'start', dataset, undo: 'skip' });
      else toast.error(`Nothing was changed. ${describeError(err)}`);
    }
  };

  const runUndo = () => {
    setPending(null);
    try {
      undoLastReplace();
      setTick(t => t + 1);
      setRestored(null);
      toast.success('The earlier records are back.');
    } catch (err) {
      toast.error(`The earlier records could not be put back; nothing was changed. ${describeError(err)}`);
    }
  };

  const runErase = async () => {
    if (eraseWord.trim().toUpperCase() !== 'ERASE') {
      setEraseError('Type the word ERASE to confirm.');
      return;
    }
    setBusy(true);
    try {
      await eraseEverything();
      // The store is now empty; the application shows the first-run choices.
    } catch (err) {
      toast.error(`The records could not be erased. ${describeError(err)}`);
    } finally {
      setBusy(false);
      setPending(null);
      setEraseWord('');
      setEraseError(null);
    }
  };

  /* ---------- CSV exports ---------- */

  const exportsList: { label: string; file: string; rows: (d: Db) => Cell[][]; count: number }[] = [
    { label: 'Students', file: 'students', rows: studentsCsv, count: db.students.length },
    { label: 'Offerings', file: 'offerings', rows: coursesCsv, count: db.courses.length },
    { label: 'Payments ledger', file: 'ledger', rows: d => paymentsCsv(d), count: db.payments.length },
    { label: 'Registrations', file: 'registrations', rows: registrationsCsv, count: db.registrations.length },
    { label: 'Attendance summary', file: 'attendance', rows: attendanceCsv, count: db.attendance.length },
    { label: 'Balances', file: 'balances', rows: balancesCsv, count: db.enrollments.length },
    { label: 'Walk-in contacts', file: 'contacts', rows: contactsCsv, count: db.contacts.length },
  ];

  const exportCsv = (label: string, file: string, rows: Cell[][]) => {
    const name = `schola-${file}-${localISODate()}.csv`;
    if (downloadCSV(name, rows)) toast.info(`${label}: the file ${name} was produced. Look in your Downloads folder.`);
    else toast.error(`${label} could not be exported on this device.`);
  };

  const saveQuarantined = (key: string) => {
    const text = readRaw(key);
    if (text === null) { toast.error('That set-aside copy is no longer on the device.'); return; }
    const name = `schola-unreadable-${key.slice(NS.length).replace(/[^a-z0-9]+/gi, '-')}.txt`;
    if (!downloadText(name, text, 'text/plain;charset=utf-8')) toast.error('The file could not be produced on this device.');
  };

  const counts: [string, number | string][] = [
    ['Students', db.students.length], ['Offerings', db.courses.length],
    ['Enrollments', db.enrollments.filter(e => e.status === 'enrolled').length],
    ['Payments', db.payments.length], ['Registrations', db.registrations.length],
    ['Attendance records', db.attendance.length], ['Deposit batches', db.batches.length],
    ['Walk-in contacts', db.contacts.length], ['Attached files', attachmentCount ?? 'unavailable'],
  ];

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="Data & Backup"
        description="Everything in Schola is stored on this device only. A backup file is the only copy that survives a lost, broken or reset device, so make one regularly and keep it somewhere else."
      />

      {issues.length > 0 && (
        <Notice tone="warning" title="Some stored records could not be read when Schola opened">
          <ul className="list-disc pl-5 space-y-1">
            {issues.map(issue => <li key={issue.key}>{issue.message}</li>)}
          </ul>
          <p className="mt-2">
            The unreadable text was set aside (see &ldquo;Set-aside copies&rdquo; below). If records are missing, restore
            your most recent backup.
          </p>
        </Notice>
      )}

      <Section id="data-status" icon={<HardDrive className="w-6 h-6" />} title="What is on this device">
        <p className="text-gray-800">
          {db.meta.dataset === 'demo'
            ? <>This device holds the <strong>demonstration data</strong> (made-up records marked &ldquo;Demo&rdquo;), plus anything you have added to it.</>
            : <>This device holds <strong>your own records</strong>.</>}
        </p>
        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-1 text-gray-800">
          {counts.map(([label, n]) => (
            <div key={label} className="flex justify-between gap-3 border-b border-gray-200 py-1">
              <dt>{label}</dt><dd className="font-semibold tabular-nums">{n}</dd>
            </div>
          ))}
        </dl>
        <p className="text-gray-800">
          Last change: <strong>{when(db.meta.lastChangeAt)}</strong>. Last backup: <strong>{when(db.meta.lastBackupAt)}</strong>.
        </p>
        <div>
          <p className="text-gray-800" id="storage-used">
            Storage used by records: about <strong>{formatBytes(used)}</strong>, roughly {usedPct}% of what browsers
            usually allow. Attached files are stored separately and do not count toward this.
          </p>
          <div className="mt-2 h-3 w-full max-w-md rounded bg-gray-200 overflow-hidden" role="progressbar"
            aria-labelledby="storage-used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={usedPct}>
            <div className={`h-full ${usedPct >= 70 ? 'bg-amber-600' : 'bg-blue-700'}`} style={{ width: `${usedPct}%` }} />
          </div>
          {usedPct >= 70 && (
            <p className="mt-2 text-amber-900 font-medium">
              Storage is filling up. Make a backup now. If a save is ever refused, Schola will tell you and keep what was already saved.
            </p>
          )}
        </div>
        {persisted !== null && (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-gray-800">
              {persisted
                ? 'The browser has agreed to keep these records until you remove them.'
                : 'The browser may clear stored records if the device runs low on space or the site is not used for a while.'}
            </p>
            {!persisted && <button type="button" className="btn-secondary" onClick={askToPersist}>Ask the browser to keep them</button>}
          </div>
        )}
      </Section>

      <Section id="data-backup" icon={<Download className="w-6 h-6" />} title="Back up">
        <p className="text-gray-800">
          Produces one file containing every record and every attached file. Copy it to a USB stick, another computer
          or your school&rsquo;s shared drive. The file contains personal details of your students, so store it as
          carefully as you would a paper register.
        </p>
        {db.meta.dataset === 'own' && changedSinceBackup && (
          <p className="text-amber-900 font-medium flex items-center gap-2">
            <CircleAlert className="w-5 h-5 shrink-0" aria-hidden="true" /> There are changes that are not in any backup yet.
          </p>
        )}
        <button type="button" className="btn-primary" onClick={backUp} disabled={busy}>
          <Download className="w-5 h-5" aria-hidden="true" /> {busy ? 'Working…' : 'Back up now'}
        </button>
        {backupNote && (
          <Notice tone={backupNote.attachmentErrors ? 'warning' : 'success'} title="Backup file produced">
            <p role="status">
              {backupNote.shared ? (
                <>
                  <strong>{backupNote.fileName}</strong> was handed to the place you chose in the share sheet. Open that
                  place and confirm the file is there. Schola cannot see whether the file was kept.
                </>
              ) : (
                <>
                  <strong>{backupNote.fileName}</strong> was handed to this device to save. Look in your Downloads folder
                  to confirm it is there, then copy it somewhere safe. Schola cannot see whether the file was kept.
                </>
              )}
            </p>
            {backupNote.attachmentErrors > 0 && (
              <p className="mt-1">
                {backupNote.attachmentErrors} attached file(s) could not be read and are <strong>not</strong> in this backup.
                All records are included.
              </p>
            )}
          </Notice>
        )}
      </Section>

      <Section id="data-restore" icon={<Upload className="w-6 h-6" />} title="Restore from a backup">
        <p className="text-gray-800">
          Choose a backup file to see what it contains. Nothing changes until you confirm.
        </p>
        <input ref={fileRef} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1}
          aria-label="Backup file to restore" onChange={onFile} />
        <button type="button" className="btn-secondary" onClick={() => fileRef.current?.click()} disabled={busy}>
          <Upload className="w-5 h-5" aria-hidden="true" /> Choose a backup file…
        </button>

        {parsed && !parsed.ok && (
          <Notice tone="danger" title={`${fileName || 'That file'} cannot be restored`}>
            <span>{parsed.error}</span>
            {parsed.problems && parsed.problems.length > 0 && (
              <ul className="list-disc pl-5 mt-2">{parsed.problems.slice(0, 8).map(p => <li key={p}>{p}</li>)}</ul>
            )}
          </Notice>
        )}

        {parsed?.ok && (
          <div className="border border-gray-300 rounded-lg p-4 space-y-4">
            <h3 className="font-semibold text-gray-900 text-lg">{fileName}</h3>
            <BackupSummary parsed={parsed} />
            <fieldset className="space-y-2">
              <legend className="field-label">How should it be loaded?</legend>
              <label className="flex items-start gap-3 p-3 rounded-lg border border-gray-300 cursor-pointer">
                <input type="radio" name="restore-mode" className="mt-1 w-5 h-5" checked={mode === 'replace'}
                  onChange={() => setMode('replace')} />
                <span>
                  <span className="font-semibold text-gray-900 block">Replace what is on this device</span>
                  <span className="text-gray-800">
                    The records here now are swapped for the backup&rsquo;s. Use this to move to a new computer or to go
                    back to an earlier state.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-3 p-3 rounded-lg border border-gray-300 cursor-pointer">
                <input type="radio" name="restore-mode" className="mt-1 w-5 h-5" checked={mode === 'merge'}
                  onChange={() => setMode('merge')} />
                <span>
                  <span className="font-semibold text-gray-900 block">Add what is missing</span>
                  <span className="text-gray-800">
                    Records in the backup that are not on this device are added. Everything already here is left exactly
                    as it is. Use this to bring in registrations taken on another device.
                  </span>
                </span>
              </label>
            </fieldset>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary" disabled={busy}
                onClick={() => setPending({ kind: 'restore', undo: 'require' })}>
                {mode === 'replace' ? 'Restore this backup…' : 'Merge this backup…'}
              </button>
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => setParsed(null)}>Cancel</button>
            </div>
          </div>
        )}

        {restored && (
          <Notice tone={restored.attachmentsFailed || !restored.undoAvailable ? 'warning' : 'success'}
            title={restored.mode === 'replace' ? 'Backup restored' : 'Backup merged'}>
            <div role="status" className="space-y-1">
              {restored.merge && (
                <p>
                  Added {Object.values(restored.merge.added).reduce((a, b) => a + b, 0)} record(s);{' '}
                  {Object.values(restored.merge.skipped).reduce((a, b) => a + b, 0)} were already here and left unchanged.
                </p>
              )}
              <p>{restored.attachmentsRestored} attached file(s) restored.</p>
              {restored.attachmentsFailed > 0 && (
                <p><strong>{restored.attachmentsFailed} attached file(s) could not be stored on this device.</strong> The records themselves are complete.</p>
              )}
              {restored.merge?.warnings.map(w => <p key={w}>{w}</p>)}
              <p>
                {restored.undoAvailable
                  ? 'The records that were here before are kept as an undo copy (below).'
                  : 'No undo copy of the earlier records was kept.'}
              </p>
            </div>
          </Notice>
        )}
      </Section>

      {snapshot && (
        <Section id="data-undo" icon={<Undo2 className="w-6 h-6" />} title="Undo copy">
          <p className="text-gray-800">
            Schola kept a copy of the records as they were on <strong>{when(snapshot.savedAt)}</strong>, {snapshot.reason}:{' '}
            {snapshot.db.students.length} students, {snapshot.db.payments.length} payments,{' '}
            {snapshot.db.registrations.length} registrations. Putting it back replaces what is on the device now.
          </p>
          <button type="button" className="btn-secondary" onClick={() => setPending({ kind: 'undo' })}>
            <Undo2 className="w-5 h-5" aria-hidden="true" /> Put the earlier records back…
          </button>
        </Section>
      )}

      <Section id="data-export" icon={<FileDown className="w-6 h-6" />} title="Export spreadsheets (CSV)">
        <p className="text-gray-800">
          Spreadsheet copies for Excel or Google Sheets. These are for reading and reporting; they are <strong>not</strong> a
          backup and cannot be used to restore Schola.
        </p>
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {exportsList.map(x => (
            <li key={x.file}>
              <button type="button" className="btn-secondary w-full justify-between"
                onClick={() => exportCsv(x.label, x.file, x.rows(db))}>
                <span>{x.label}</span>
                <span className="text-gray-700 font-normal">{x.count} {x.count === 1 ? 'row' : 'rows'}</span>
              </button>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="data-check" icon={<ShieldCheck className="w-6 h-6" />} title="Data check">
        {warnings.length === 0 && recon.ok ? (
          <p className="text-green-900 font-medium flex items-start gap-2">
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              No problems found. Every record refers to a person, offering and payment that exists, and the reports add
              up to the ledger total of {formatCents(recon.ledgerCents)}.
            </span>
          </p>
        ) : (
          <Notice tone="warning" title="Some records need a look">
            <ul className="list-disc pl-5 space-y-1">
              {warnings.map(w => <li key={w}>{w}</li>)}
              {!recon.ok && recon.checks.filter(c => !c.ok).map(c => (
                <li key={c.name}>
                  {c.name}: expected {formatCents(c.expectedCents)}, found {formatCents(c.actualCents)}.
                </li>
              ))}
            </ul>
            <p className="mt-2">Make a backup before changing anything, then correct the records these refer to.</p>
          </Notice>
        )}
      </Section>

      {db.meta.migratedFromLegacyAt && (
        <Section id="data-migration" icon={<CheckCircle2 className="w-6 h-6" />} title="Brought forward from the earlier version">
          <p className="text-gray-800">
            On {when(db.meta.migratedFromLegacyAt)} Schola converted the records kept by version 1.0&ndash;1.3. The old
            copies were left on the device untouched.
          </p>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-gray-800">
            {Object.entries(db.meta.migrationSummary ?? {}).map(([key, n]) => (
              <div key={key} className="flex justify-between gap-3 border-b border-gray-200 py-1">
                <dt>{MIGRATION_LABELS[key] ?? key}</dt><dd className="font-semibold tabular-nums">{n}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}

      {quarantined.length > 0 && (
        <Section id="data-quarantine" icon={<CircleAlert className="w-6 h-6" />} title="Set-aside copies">
          <p className="text-gray-800">
            Stored text that Schola could not read was copied here instead of being discarded. Save a copy before
            asking for help; it may be recoverable.
          </p>
          <ul className="space-y-2">
            {quarantined.map(key => (
              <li key={key} className="flex flex-wrap items-center justify-between gap-2 border border-gray-300 rounded-lg p-3">
                <span className="text-gray-800 break-all">{key.slice(NS.length)}</span>
                <button type="button" className="btn-secondary" onClick={() => saveQuarantined(key)}>Save a copy</button>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section id="data-start-over" icon={<Eraser className="w-6 h-6" />} title="Start over">
        <p className="text-gray-800">
          Both choices replace the records on this device. Schola keeps an undo copy when there is room, but make a
          backup first if the records matter.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary" onClick={() => setPending({ kind: 'start', dataset: 'own', undo: 'require' })}>
            <Eraser className="w-5 h-5" aria-hidden="true" /> Start with an empty database…
          </button>
          <button type="button" className="btn-secondary" onClick={() => setPending({ kind: 'start', dataset: 'demo', undo: 'require' })}>
            <FlaskConical className="w-5 h-5" aria-hidden="true" /> Load the demonstration data…
          </button>
        </div>
      </Section>

      <Section id="data-erase" icon={<Trash2 className="w-6 h-6" />} title="Erase everything from this device">
        <p className="text-gray-800">
          Removes every record, attached file, undo copy and anything left by earlier versions. Use this before giving
          the device to someone else. <strong>This cannot be undone.</strong>
        </p>
        <button type="button" className="btn-danger" onClick={() => { setEraseWord(''); setEraseError(null); setPending({ kind: 'erase' }); }}>
          <Trash2 className="w-5 h-5" aria-hidden="true" /> Erase everything…
        </button>
      </Section>

      <p className="text-gray-700 text-sm">Schola version {APP_VERSION}</p>

      {/* ---------- Confirmations ---------- */}

      {pending?.kind === 'restore' && pending.undo === 'require' && parsed?.ok && (
        <ConfirmDialog
          title={mode === 'replace' ? 'Replace the records on this device?' : 'Merge this backup into the records on this device?'}
          confirmLabel={mode === 'replace' ? 'Replace with the backup' : 'Merge the backup'}
          destructive={mode === 'replace'}
          onConfirm={() => runRestore('require')}
          onCancel={() => setPending(null)}
        >
          {mode === 'replace' ? (
            <p>
              The {db.students.length} students, {db.payments.length} payments and {db.registrations.length} registrations
              on this device now will be replaced by the contents of <strong>{fileName}</strong>
              {hasRecords(db) ? '. An undo copy of the current records will be kept.' : '.'}
            </p>
          ) : (
            <p>
              Records in <strong>{fileName}</strong> that are not yet on this device will be added. Nothing already here
              will be changed or removed.
            </p>
          )}
        </ConfirmDialog>
      )}

      {pending?.kind === 'restore' && pending.undo === 'skip' && (
        <ConfirmDialog
          title="There is no room to keep an undo copy"
          confirmLabel="Continue without an undo copy"
          destructive
          onConfirm={() => runRestore('skip')}
          onCancel={() => setPending(null)}
        >
          <p>
            Nothing has been changed yet. This device does not have enough free space to keep a copy of the current
            records while loading the backup. If you continue, the only way back is a backup file of the current
            records. Cancel and press &ldquo;Back up now&rdquo; first if you do not have one.
          </p>
        </ConfirmDialog>
      )}

      {pending?.kind === 'start' && pending.undo === 'require' && (
        <ConfirmDialog
          title={pending.dataset === 'own' ? 'Start with an empty database?' : 'Load the demonstration data?'}
          confirmLabel={pending.dataset === 'own' ? 'Start empty' : 'Load the demonstration'}
          destructive={hasRecords(db)}
          onConfirm={() => runStartOver(pending.dataset, 'require')}
          onCancel={() => setPending(null)}
        >
          <p>
            {hasRecords(db)
              ? <>The {db.students.length} students, {db.payments.length} payments and {db.registrations.length} registrations
                  on this device now will be removed{pending.dataset === 'demo' ? ' and replaced by made-up demonstration records' : ''}.
                  An undo copy will be kept. Attached files are not removed.</>
              : <>The database is empty now, so nothing will be lost.</>}
          </p>
          {db.meta.dataset === 'own' && hasRecords(db) && changedSinceBackup && (
            <p className="mt-2 font-semibold">There are changes that are not in any backup.</p>
          )}
        </ConfirmDialog>
      )}

      {pending?.kind === 'start' && pending.undo === 'skip' && (
        <ConfirmDialog
          title="There is no room to keep an undo copy"
          confirmLabel="Continue without an undo copy"
          destructive
          onConfirm={() => runStartOver(pending.dataset, 'skip')}
          onCancel={() => setPending(null)}
        >
          <p>
            Nothing has been changed yet. This device does not have enough free space to keep a copy of the current
            records. If you continue they are gone unless you have a backup file. Cancel and press &ldquo;Back up
            now&rdquo; first if you do not have one.
          </p>
        </ConfirmDialog>
      )}

      {pending?.kind === 'undo' && snapshot && (
        <ConfirmDialog
          title="Put the earlier records back?"
          confirmLabel="Put them back"
          destructive
          onConfirm={runUndo}
          onCancel={() => setPending(null)}
        >
          <p>
            The records on this device now ({db.students.length} students, {db.payments.length} payments) will be replaced
            by the copy from {when(snapshot.savedAt)}. Anything entered since then will be lost unless it is in a backup.
          </p>
        </ConfirmDialog>
      )}

      {pending?.kind === 'erase' && (
        <Modal
          title="Erase everything from this device?"
          onClose={() => setPending(null)}
          footer={(
            <>
              <button type="button" className="btn-secondary" onClick={() => setPending(null)}>Cancel</button>
              <button type="button" className="btn-danger" disabled={busy} onClick={runErase}>Erase everything</button>
            </>
          )}
        >
          <div className="space-y-3 text-gray-800">
            <p>
              All {db.students.length} students, {db.payments.length} payments, {db.registrations.length} registrations,
              attendance, deposits, attached files and the undo copy will be permanently removed from this device.
            </p>
            <p className="font-semibold">There is no undo. Make a backup first if you might need these records.</p>
            <TextField label="Type ERASE to confirm" value={eraseWord} error={eraseError}
              onChange={e => { setEraseWord(e.target.value); setEraseError(null); }} autoComplete="off" data-autofocus />
          </div>
        </Modal>
      )}
    </div>
  );
}
