/** Bringing over what Schola 1.x left in this browser. Shown only when there is something to bring. */
import { useState } from 'react';
import { History } from 'lucide-react';
import { useAuth, useStore } from '../../../core/react';
import { importLegacyV1, type LegacyImportReport, type LegacyImportOptions } from '../../../storage/legacyV1';
import { ConfirmDialog, Notice, useToast } from '../../../ui';
import { Section, explainFailure } from './shared';

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "12 people, 30 registrations and 4 offerings" — the kinds of record that were added. */
export function describeLegacyReport(r: LegacyImportReport): string {
  const parts = [
    r.people && plural(r.people, 'person', 'people'),
    r.offerings && plural(r.offerings, 'offering'),
    r.registrations && plural(r.registrations, 'registration'),
    r.enrollments && plural(r.enrollments, 'class place'),
    r.payments && plural(r.payments, 'payment'),
    r.batches && plural(r.batches, 'deposit batch', 'deposit batches'),
    r.sessions && plural(r.sessions, 'class meeting'),
    r.attendance && plural(r.attendance, 'attendance mark'),
    r.messages && plural(r.messages, 'sent reminder'),
  ].filter((p): p is string => !!p);
  if (!parts.length) return 'nothing new';
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

export function LegacySection({ storage }: { storage?: LegacyImportOptions['storage'] }) {
  const store = useStore();
  const { user } = useAuth();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<LegacyImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const doImport = async () => {
    setConfirming(false);
    setBusy(true);
    setError(null);
    setReport(null);
    try {
      const r = await importLegacyV1(store, { storage, user });
      setReport(r);
      toast.success('The Schola 1.x records were brought over.');
    } catch (err) {
      setError(explainFailure(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section id="data-legacy" icon={<History className="w-6 h-6" />} title="Records from Schola 1.x">
      <p className="text-base text-gray-800">
        The earlier version of Schola left records in this browser: registrations, payments, deposits, attendance, contacts and
        sent reminders. Schola can copy them in. The old records are only read; they stay where they are.
      </p>
      <p className="text-base text-gray-800">
        People are matched only when the name and the email or phone number agree. Two people who simply share a name are kept
        apart. Bringing the records over a second time adds only what is new.
      </p>
      <button type="button" className="btn-primary" onClick={() => setConfirming(true)} disabled={busy}>
        {busy ? 'Bringing the records over…' : 'Bring over the Schola 1.x records…'}
      </button>
      {busy && <p role="status" className="text-base text-gray-700">Bringing the records over…</p>}
      {report && (
        <Notice tone={report.warnings.length ? 'warning' : 'success'} title="Records brought over">
          <p>Added {describeLegacyReport(report)}.</p>
          {report.alreadyImported > 0 && (
            <p>{plural(report.alreadyImported, 'record was', 'records were')} already here from an earlier import and were left as they are.</p>
          )}
          {report.warnings.length > 0 && (
            <>
              <p className="mt-2 font-semibold">Please look at these:</p>
              <ul className="list-disc pl-6 space-y-1">
                {report.warnings.map((w, i) => <li key={i}>{w}</li>)}
              </ul>
            </>
          )}
        </Notice>
      )}
      {error && <Notice tone="danger" title="Nothing was brought over">{error}</Notice>}
      {confirming && (
        <ConfirmDialog
          title="Bring over the Schola 1.x records?"
          confirmLabel="Bring them over"
          onCancel={() => setConfirming(false)}
          onConfirm={doImport}
        >
          <p>Schola will add the records it finds to “{store.label}”. Nothing already here is changed or removed.</p>
          <p>If you are not sure, download a backup first.</p>
        </ConfirmDialog>
      )}
    </Section>
  );
}
