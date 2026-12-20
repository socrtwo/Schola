import { useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { Database, FlaskConical, GraduationCap, RefreshCw, Upload } from 'lucide-react';
import { describeError } from '../../domain/errors';
import { formatCents } from '../../domain/money';
import { parseBackup, restoreBackup, type ParsedBackup } from '../../store/backup';
import { initialize, reloadFromStorage } from '../../store/db';
import { Notice } from '../../ui';

/** Centered single-column page used before the database exists (no navigation yet). */
function Frame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-full bg-gray-50 flex items-start justify-center p-4 sm:p-8 overflow-y-auto">
      <main id="main" tabIndex={-1} className="w-full max-w-3xl space-y-6 outline-none">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 bg-schola-navy rounded-xl flex items-center justify-center shrink-0" aria-hidden="true">
            <GraduationCap className="w-7 h-7 text-white" />
          </div>
          <h1 className="text-3xl font-bold text-gray-900">{title}</h1>
        </div>
        {children}
      </main>
    </div>
  );
}

/**
 * First run on a device: nothing is stored yet. The person chooses how to
 * begin; nothing is created until they do, so demonstration records never
 * appear among a school's real records by accident.
 */
export function FirstRun() {
  const [error, setError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedBackup | null>(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const start = (dataset: 'demo' | 'own') => {
    setError(null);
    try { initialize(dataset); }
    catch (err) { setError(describeError(err)); }
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setFileName(file.name);
    try { setParsed(parseBackup(await file.text())); }
    catch { setParsed({ ok: false, error: 'This file could not be read from the device.' }); }
  };

  const restore = async () => {
    if (!parsed?.ok) return;
    setBusy(true);
    setError(null);
    try { await restoreBackup(parsed.backup, 'replace'); }
    catch (err) { setError(`The backup was not restored. ${describeError(err)}`); }
    finally { setBusy(false); }
  };

  return (
    <Frame title="Welcome to Schola">
      <p className="text-lg text-gray-800">
        Schola keeps a school's registrations, class lists, attendance and payments <strong>on this device only</strong>.
        Nothing is sent to the internet, and other computers do not see what you enter here. Choose how you would like to begin.
      </p>

      {error && <Notice tone="danger" title="That did not work">{error}</Notice>}

      <section aria-labelledby="start-empty" className="card space-y-3">
        <h2 id="start-empty" className="text-xl font-semibold text-gray-900 flex items-center gap-2">
          <Database className="w-6 h-6 text-blue-700" aria-hidden="true" /> Start with an empty database
        </h2>
        <p className="text-gray-800">
          For real use. You begin with no people, classes or payments and add your own (you can import your people and
          payments from spreadsheets later).
        </p>
        <button type="button" className="btn-primary" onClick={() => start('own')}>Start empty</button>
      </section>

      <section aria-labelledby="start-demo" className="card space-y-3">
        <h2 id="start-demo" className="text-xl font-semibold text-gray-900 flex items-center gap-2">
          <FlaskConical className="w-6 h-6 text-amber-700" aria-hidden="true" /> Explore with demonstration data
        </h2>
        <p className="text-gray-800">
          For trying Schola out. Loads a small made-up school: invented people, classes and payments, each marked
          &ldquo;Demo&rdquo;. You can clear it and start empty at any time from <em>Data &amp; Backup</em>.
        </p>
        <button type="button" className="btn-secondary" onClick={() => start('demo')}>Load the demonstration</button>
      </section>

      <section aria-labelledby="start-restore" className="card space-y-3">
        <h2 id="start-restore" className="text-xl font-semibold text-gray-900 flex items-center gap-2">
          <Upload className="w-6 h-6 text-green-700" aria-hidden="true" /> Restore from a backup file
        </h2>
        <p className="text-gray-800">
          If you have a Schola backup file (its name starts with <code>schola-backup</code>) from this or another
          computer, choose it here to bring those records onto this device.
        </p>
        <input ref={fileRef} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1}
          aria-label="Backup file to restore" onChange={onFile} />
        <button type="button" className="btn-secondary" onClick={() => fileRef.current?.click()}>Choose a backup file…</button>

        {parsed && !parsed.ok && (
          <Notice tone="danger" title={`${fileName || 'That file'} cannot be restored`}>
            <span>{parsed.error}</span>
            {parsed.problems && parsed.problems.length > 0 && (
              <ul className="list-disc pl-5 mt-2">{parsed.problems.slice(0, 8).map(p => <li key={p}>{p}</li>)}</ul>
            )}
          </Notice>
        )}
        {parsed?.ok && (
          <div className="border border-gray-300 rounded-lg p-4 space-y-3" role="group" aria-label="Backup summary">
            <p className="font-semibold text-gray-900">{fileName}</p>
            <BackupSummary parsed={parsed} />
            <button type="button" className="btn-primary" disabled={busy} onClick={restore}>
              {busy ? 'Restoring…' : 'Restore this backup'}
            </button>
          </div>
        )}
      </section>
    </Frame>
  );
}

/** What a backup file contains, shown before anything is loaded from it. */
export function BackupSummary({ parsed }: { parsed: Extract<ParsedBackup, { ok: true }> }) {
  const { preview } = parsed;
  const made = preview.createdAt ? new Date(preview.createdAt) : null;
  const c = preview.counts;
  const lines: [string, number][] = [
    ['People', c.students ?? 0], ['Offerings', c.courses ?? 0], ['Enrollments', c.enrollments ?? 0],
    ['Payments', c.payments ?? 0], ['Registrations', c.registrations ?? 0], ['Attendance records', c.attendance ?? 0],
    ['Deposit batches', c.batches ?? 0], ['Walk-in contacts', c.contacts ?? 0], ['Attached files', preview.attachmentCount],
  ];
  return (
    <div className="space-y-3 text-gray-800">
      <p>
        Made {made && !Number.isNaN(made.getTime()) ? made.toLocaleString() : 'at an unknown time'} by Schola {preview.appVersion}.{' '}
        {preview.dataset === 'demo' ? 'It holds the demonstration data.' : 'It holds a school\u2019s own records.'}{' '}
        Ledger total: <strong>{formatCents(preview.ledgerTotalCents)}</strong>.
      </p>
      <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-1">
        {lines.map(([label, n]) => (
          <div key={label} className="flex justify-between gap-3 border-b border-gray-200 py-1">
            <dt>{label}</dt><dd className="font-semibold tabular-nums">{n}</dd>
          </div>
        ))}
      </dl>
      {preview.checksum === 'ok' && <p className="text-green-900 font-medium">The file is complete and unchanged since it was made.</p>}
      {preview.checksum === 'missing' && (
        <Notice tone="warning">This file carries no integrity check, so Schola cannot confirm it is undamaged.</Notice>
      )}
      {preview.warnings.length > 0 && (
        <Notice tone="warning" title="Before you restore">
          <ul className="list-disc pl-5">{preview.warnings.map(w => <li key={w}>{w}</li>)}</ul>
        </Notice>
      )}
    </div>
  );
}

/** The device refuses to store anything (private browsing, blocked site data, full disk). */
export function StorageUnavailable() {
  return (
    <Frame title="Schola cannot save on this device">
      <Notice tone="danger" title="Nothing you enter would be kept">
        <p>
          This browser is not letting Schola store data, so the app has stopped rather than lose your work.
        </p>
      </Notice>
      <div className="card space-y-3 text-gray-800">
        <h2 className="text-xl font-semibold text-gray-900">What to try</h2>
        <ul className="list-disc pl-6 space-y-1">
          <li>Leave private or incognito browsing and open Schola in an ordinary window.</li>
          <li>Allow this site to store data (browser settings &rarr; cookies and site data).</li>
          <li>Free some space on the device if its storage is full.</li>
          <li>In the desktop or phone app, close Schola completely and open it again.</li>
        </ul>
        <button type="button" className="btn-primary" onClick={() => reloadFromStorage()}>
          <RefreshCw className="w-5 h-5" aria-hidden="true" /> Try again
        </button>
      </div>
    </Frame>
  );
}

/** The stored data was written by a newer Schola than this one; refuse to touch it. */
export function DataTooNew() {
  return (
    <Frame title="Please update Schola">
      <Notice tone="warning" title="This device holds records from a newer version of Schola">
        <p role="alert">
          To protect those records, this older version will not open or change them. Install the latest version of
          Schola on this device (or reload the page if you use it in a browser) and your records will be here.
        </p>
      </Notice>
      <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
        <RefreshCw className="w-5 h-5" aria-hidden="true" /> Reload
      </button>
    </Frame>
  );
}

/** The public registration page was opened on a device that has no database yet. */
export function RegistrationNotSetUp() {
  return (
    <Frame title="Registration is not set up on this device">
      <div className="card space-y-3 text-lg text-gray-800">
        <p>
          This device has no class list yet, so there is nothing to register for here. Please ask a member of staff
          for help.
        </p>
        <p className="text-base">
          Staff: open the staff area and choose how to set up Schola on this device.
        </p>
        <Link to="/dashboard" className="btn-secondary">Staff area</Link>
      </div>
    </Frame>
  );
}
