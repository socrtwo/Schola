import { useMemo, useState, type ReactNode } from 'react';
import { DomainError } from '../../domain/errors';
import { formatCents } from '../../domain/money';
import type { Db } from '../../domain/types';
import { importPaymentsCsv, type PaymentImportResult } from '../../io/importers';
import { Modal, Notice, useSave } from '../../ui';
import { CsvFileField } from '../people/CsvFileField';
import { ImportProblems } from '../people/ImportProblems';
import { copyDb, plural, useFocusRequest } from '../people/shared';

interface Props {
  db: Db;
  onClose: () => void;
  /** Go to the "Needs review" list (offered when the import linked payments by name or left some unlinked). */
  onReview: () => void;
}

type Preview = { ok: true; result: PaymentImportResult } | { ok: false; message: string };

const KINDS: Record<PaymentImportResult['kind'], string> = {
  'square-transactions': 'Square “Transactions” report',
  'square-items': 'Square “Item Detail” report',
  ledger: 'Ledger spreadsheet',
};

/**
 * Import payments from a CSV file in two steps: show what the file would add
 * (worked out on a private copy, nothing saved), then apply it.
 */
export function ImportPayments({ db, onClose, onReview }: Props) {
  const save = useSave();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [done, setDone] = useState<PaymentImportResult | null>(null);
  const [doneRef, focusDone] = useFocusRequest<HTMLDivElement>();

  const preview = useMemo<Preview | null>(() => {
    if (!file) return null;
    try {
      return { ok: true, result: importPaymentsCsv(copyDb(db), file.text) };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof DomainError
          ? err.message
          : 'This file could not be read as a list of payments. Save it as CSV (comma-separated values) and try again.',
      };
    }
  }, [db, file]);

  const apply = () => {
    if (!file) return;
    const out = save(
      d => importPaymentsCsv(d, file.text),
      r => (r.added > 0
        ? `Imported ${plural(r.added, 'payment')} totalling ${formatCents(r.addedCents)}.`
        : `Updated ${plural(r.enriched, 'ledger entry', 'ledger entries')} from the file.`),
    );
    // The Import button is about to disappear: move the keyboard to the result.
    if (out.ok) { setDone(out.value); setFile(null); focusDone(); }
  };

  const result = preview?.ok ? preview.result : null;
  const canApply = !done && !!result && (result.added > 0 || result.enriched > 0);

  return (
    <Modal
      title="Import payments from a CSV file"
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>{done ? 'Close' : 'Cancel'}</button>
          {canApply && result && (
            <button type="button" className="btn-primary" onClick={apply}>
              {result.added > 0 ? `Import ${plural(result.added, 'payment')}` : `Update ${plural(result.enriched, 'entry', 'entries')}`}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {done ? (
          <div ref={doneRef} tabIndex={-1} className="space-y-3 outline-none">
            <Notice tone="success" title="Import finished">
              {plural(done.added, 'payment was', 'payments were')} added, totalling {formatCents(done.addedCents)}.{' '}
              {plural(done.skippedDuplicates, 'row was', 'rows were')} already recorded and skipped.
              {done.enriched > 0 ? ` ${plural(done.enriched, 'existing entry', 'existing entries')} gained details.` : ''}
            </Notice>
            {done.linkedByName + done.unlinked > 0 && (
              <Notice
                tone="warning"
                title="Some of these payments need a person to check them"
                action={<button type="button" className="btn-secondary" onClick={onReview}>Open “Needs review”</button>}
              >
                {plural(done.linkedByName, 'payment was', 'payments were')} linked to a person by name alone,
                and {plural(done.unlinked, 'payment was', 'payments were')} not linked to anyone.
              </Notice>
            )}
            <ImportProblems problems={done.problems} />
          </div>
        ) : (
          <>
            <CsvFileField
              label="CSV file of payments"
              help={
                <>
                  Choose a Square <strong>Transactions</strong> report, a Square <strong>Item Detail</strong> report,
                  or a ledger spreadsheet (Schola’s own “Export ledger (CSV)”, or any CSV with Date and Amount
                  columns). Importing the same file twice adds nothing: payments already on the ledger are skipped.
                  Nothing is saved until you have seen the summary and pressed Import.
                </>
              }
              onText={(name, text) => { setReadError(null); setFile({ name, text }); }}
              onError={message => { setFile(null); setReadError(message); }}
            />

            {/* Announces the summary (or the problem) as soon as the file has been read. */}
            <div aria-live="polite" className="space-y-3">
              {readError && <Notice tone="danger" title="The file could not be read">{readError}</Notice>}
              {file && preview && !preview.ok && (
                <Notice tone="danger" title={`“${file.name}” cannot be imported`}>{preview.message}</Notice>
              )}
              {file && result && (
                <section aria-labelledby="import-payments-summary" className="rounded-xl border border-gray-300 p-4">
                  <h3 id="import-payments-summary" className="text-lg font-semibold text-gray-900">
                    What “{file.name}” would do
                  </h3>
                  <dl className="mt-2 divide-y divide-gray-200 text-base">
                    <Row label="Kind of file" value={KINDS[result.kind]} />
                    <Row label="Rows in the file" value={result.rows} />
                    <Row label="New payments to add" value={result.added} />
                    <Row label="Amount to be added" value={formatCents(result.addedCents)} />
                    <Row
                      label="Already recorded (skipped)" value={result.skippedDuplicates}
                      note="Already on the ledger, or the same as an entry on it (same check, or same day, payer, amount, category and method), so they are not added a second time."
                    />
                    {result.enriched > 0 && (
                      <Row
                        label="Existing entries that gain details" value={result.enriched}
                        note="Class or payment-method details are filled in from this file. Amounts do not change."
                      />
                    )}
                    {result.skippedOther > 0 && (
                      <Row
                        label="Other rows skipped" value={result.skippedOther}
                        note="Not completed, voided, a zero amount, or missing a date or amount."
                      />
                    )}
                    <Row
                      label="Linked to a person by name" value={result.linkedByName}
                      note={result.linkedByName > 0
                        ? 'Exactly one person in the directory has the payer’s name. They are listed under “Needs review” so someone can confirm.'
                        : undefined}
                    />
                    <Row
                      label="Not linked to a person" value={result.unlinked}
                      note={result.unlinked > 0 ? 'No one, or more than one person, in the directory has the payer’s name.' : undefined}
                    />
                  </dl>
                  <ImportProblems problems={result.problems} />
                  {!canApply && (
                    <div className="mt-3">
                      <Notice tone="info" title="Nothing to import">
                        {result.rows === 0
                          ? 'This file has column names but no rows of payments.'
                          : result.skippedDuplicates > 0 && result.skippedOther === 0
                            ? 'Every payment in this file is already on the ledger, so importing it again would add nothing.'
                            : 'No row in this file would add a payment: each one is already recorded or was skipped.'}
                      </Notice>
                    </div>
                  )}
                </section>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

function Row({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <div className="py-2 flex items-start justify-between gap-4">
      <dt className="text-gray-900">
        {label}
        {note && <span className="block text-sm text-gray-800">{note}</span>}
      </dt>
      <dd className="font-bold tabular-nums text-gray-900 text-right">{value}</dd>
    </div>
  );
}
