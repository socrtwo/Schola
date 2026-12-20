import { useMemo, useState } from 'react';
import { DomainError } from '../../domain/errors';
import type { Db } from '../../domain/types';
import { importStudentsCsv, type StudentImportResult } from '../../io/importers';
import { Modal, Notice, useSave } from '../../ui';
import { CsvFileField } from './CsvFileField';
import { ImportProblems } from './ImportProblems';
import { copyDb, plural, useFocusRequest } from './shared';

interface Props {
  db: Db;
  onClose: () => void;
  /** Go to the "Possible duplicates" list (offered when the import created same-name records). */
  onShowDuplicates: () => void;
}

type Preview =
  | { ok: true; result: StudentImportResult; updated: number }
  | { ok: false; message: string };

/**
 * Import people from a CSV file in two steps: first show what the file would
 * do (worked out on a private copy, nothing saved), then apply it.
 */
export function ImportPeople({ db, onClose, onShowDuplicates }: Props) {
  const save = useSave();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [done, setDone] = useState<StudentImportResult | null>(null);
  const [doneRef, focusDone] = useFocusRequest<HTMLDivElement>();

  const preview = useMemo<Preview | null>(() => {
    if (!file) return null;
    try {
      const copy = copyDb(db);
      const result = importStudentsCsv(copy, file.text);
      // People already here whose blank details the file would fill in.
      const before = new Map(db.students.map(s => [s.id, JSON.stringify({ ...s, updatedAt: 0 })]));
      const updated = copy.students.filter(s => before.has(s.id) && before.get(s.id) !== JSON.stringify({ ...s, updatedAt: 0 })).length;
      return { ok: true, result, updated };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof DomainError
          ? err.message
          : 'This file could not be read as a list of people. Save it as CSV (comma-separated values) and try again.',
      };
    }
  }, [db, file]);

  const apply = () => {
    if (!file) return;
    const out = save(
      d => importStudentsCsv(d, file.text),
      r => (r.added > 0 ? `Imported ${plural(r.added, 'person', 'people')} into the directory.` : 'Updated the directory from the file.'),
    );
    // The Import button is about to disappear: move the keyboard to the result.
    if (out.ok) { setDone(out.value); setFile(null); focusDone(); }
  };

  const willAdd = preview?.ok ? preview.result.added : 0;
  const willUpdate = preview?.ok ? preview.updated : 0;
  const canApply = !done && !!preview?.ok && (willAdd > 0 || willUpdate > 0);

  return (
    <Modal
      title="Import people from a CSV file"
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>{done ? 'Close' : 'Cancel'}</button>
          {canApply && (
            <button type="button" className="btn-primary" onClick={apply}>
              {willAdd > 0 ? `Import ${plural(willAdd, 'person', 'people')}` : `Fill in details for ${plural(willUpdate, 'person', 'people')}`}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {done ? (
          <div ref={doneRef} tabIndex={-1} className="space-y-3 outline-none">
            <Notice tone="success" title="Import finished">
              {plural(done.added, 'person was', 'people were')} added. {plural(done.matched, 'row was', 'rows were')} already
              in the directory{done.skipped > 0 ? ` and ${plural(done.skipped, 'row was', 'rows were')} skipped` : ''}.
            </Notice>
            {done.possibleDuplicates > 0 && (
              <Notice
                tone="warning"
                title={`${plural(done.possibleDuplicates, 'new person shares', 'new people share')} a name with someone else`}
                action={<button type="button" className="btn-secondary" onClick={onShowDuplicates}>Review possible duplicates</button>}
              >
                They were added as separate records. Nothing was merged. Please compare them.
              </Notice>
            )}
            <ImportProblems problems={done.problems} />
          </div>
        ) : (
          <>
            <CsvFileField
              label="CSV file of people"
              help={
                <>
                  The columns should match <strong>samples/directory-sample.csv</strong> (First Name, Last Name,
                  Email, Phone Number, Address, City, State, Zip, DOB…) or a file made with Schola’s own
                  “Export people (CSV)”. Nothing is saved until you have seen the summary and pressed Import.
                </>
              }
              onText={(name, text) => { setReadError(null); setFile({ name, text }); }}
              onError={message => { setFile(null); setReadError(message); }}
            />

            <Notice tone="info" title="How Schola decides who is already in the directory">
              <p>A row in the file is treated as someone already in the directory only when one of these is true:</p>
              <ul className="list-disc pl-6">
                <li>its Student ID is the ID of a record in the directory (as in a file exported from Schola);</li>
                <li>it is the very same row, with the same details, that was imported before; or</li>
                <li>
                  its name <strong>and</strong> its email, phone number or date of birth match exactly one record
                  (two different dates of birth rule a match out).
                </li>
              </ul>
              <p className="mt-1">
                For those people only details that are blank in the directory are filled in from the file (email,
                phone, address, date of birth, gender, education). Nothing already recorded is changed or overwritten.
              </p>
              <p className="mt-1">
                A name on its own is never enough. A row whose name matches someone, with no other matching detail,
                is added as a new, separate person and listed under “Possible duplicates” for you to compare.
              </p>
            </Notice>

            {/* Announces the summary (or the problem) as soon as the file has been read. */}
            <div aria-live="polite" className="space-y-3">
              {readError && <Notice tone="danger" title="The file could not be read">{readError}</Notice>}
              {file && preview && !preview.ok && (
                <Notice tone="danger" title={`“${file.name}” cannot be imported`}>{preview.message}</Notice>
              )}
              {file && preview?.ok && (
                <section aria-labelledby="import-people-summary" className="rounded-xl border border-gray-300 p-4">
                  <h3 id="import-people-summary" className="text-lg font-semibold text-gray-900">
                    What “{file.name}” would do
                  </h3>
                  <dl className="mt-2 divide-y divide-gray-200 text-base">
                    <Row label="Rows in the file" value={preview.result.rows} />
                    <Row label="New people to add" value={preview.result.added} />
                    <Row
                      label="Already in the directory"
                      value={preview.result.matched}
                      note="Same Student ID, the same row imported before, or the same name with an email, phone or date of birth that matches exactly one record. They are not added again."
                    />
                    {willUpdate > 0 && (
                      <Row label="Of those, records that gain missing details" value={willUpdate} note="Blank details are filled in. Nothing already recorded is overwritten." />
                    )}
                    <Row label="Rows skipped" value={preview.result.skipped} note={preview.result.skipped > 0 ? 'Rows with no name.' : undefined} />
                    <Row
                      label="New people who share a name with someone else"
                      value={preview.result.possibleDuplicates}
                      note={preview.result.possibleDuplicates > 0
                        ? 'A name alone never merges two people. They will be added as separate records and listed under “Possible duplicates” for you to compare.'
                        : undefined}
                    />
                  </dl>
                  <ImportProblems problems={preview.result.problems} />
                  {!canApply && (
                    <div className="mt-3">
                      <Notice tone="info" title="Nothing to import">
                        {preview.result.rows === 0
                          ? 'This file has column names but no rows of people.'
                          : preview.result.matched > 0 && preview.result.skipped === 0
                            ? 'Everyone in this file is already in the directory, so importing it again would add nothing.'
                            : 'No row in this file would add a person: each one is already in the directory or was skipped.'}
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

function Row({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <div className="py-2 flex items-start justify-between gap-4">
      <dt className="text-gray-900">
        {label}
        {note && <span className="block text-sm text-gray-800">{note}</span>}
      </dt>
      <dd className="font-bold tabular-nums text-gray-900">{value}</dd>
    </div>
  );
}
