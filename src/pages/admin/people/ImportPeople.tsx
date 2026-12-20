/**
 * Import people from a CSV file: choose the file, see what it would do
 * (nothing saved yet), then import. A name alone never matches anyone.
 */
import { useId, useMemo, useState } from 'react';
import { useAction, useAuth, useQuery, useSettings, useStore } from '../../../core/react';
import { Modal, Notice, useToast } from '../../../ui';
import { readTextFile } from './csv';
import { applyPeopleImport, planPeopleImport, type ImportProblem, type PeopleImportPlan, type PeopleImportResult } from './importPeople';
import { plural } from './shared';

interface Props {
  onClose: () => void;
  onShowDuplicates?: () => void;
}

export function ImportPeople({ onClose, onShowDuplicates }: Props) {
  const store = useStore();
  const { user } = useAuth();
  const toast = useToast();
  const run = useAction();
  const people = useQuery('people');
  const { data: settings } = useSettings();
  const inputId = useId();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<PeopleImportResult | null>(null);

  const plan = useMemo<PeopleImportPlan | null>(() => {
    if (!file || people.loading) return null;
    return planPeopleImport(file.text, people.data, settings?.customFields ?? []);
    // Made once per chosen file, against the records as they were then. If they change
    // before Import is pressed, the import stops (version check) and nothing is saved.
  }, [file, people.loading]);

  const onFile = async (f: File | undefined) => {
    setFailure(null);
    setDone(null);
    if (!f) { setFile(null); return; }
    try {
      setFile({ name: f.name, text: await readTextFile(f) });
      setReadError(null);
    } catch {
      setFile(null);
      setReadError('This file could not be read. Save it as a CSV file (comma-separated values) and try again.');
    }
  };

  const apply = async () => {
    if (!plan || !file || saving) return;
    setSaving(true);
    setFailure(null);
    const out = await run(() => applyPeopleImport(store, user, plan, file.name));
    setSaving(false);
    if (out.ok && out.value) {
      setDone(out.value);
      setFile(null);
      toast.success(`Imported ${plural(out.value.added, 'new person', 'new people')}.`);
    } else {
      setFailure(out.error ?? 'Nothing was saved.');
    }
  };

  const canApply = !!plan && !done && (plan.toAdd.length > 0 || plan.matched.some(m => Object.keys(m.fill).length > 0));
  const updates = plan ? plan.matched.filter(m => Object.keys(m.fill).length > 0).length : 0;

  return (
    <Modal
      title="Import people from a CSV file"
      onClose={onClose}
      size="lg"
      dismissible={!saving}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>{done ? 'Close' : 'Cancel'}</button>
          {canApply && (
            <button type="button" className="btn-primary" onClick={apply} disabled={saving}>
              {saving ? 'Importing…' : plan!.toAdd.length > 0 ? `Import ${plural(plan!.toAdd.length, 'person', 'people')}` : `Fill in details for ${plural(updates, 'person', 'people')}`}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {done ? (
          <>
            <Notice tone="success" title="Import finished">
              {plural(done.added, 'person was', 'people were')} added and {plural(done.updated, 'existing record was', 'existing records were')} given
              missing details. Nothing was merged.
            </Notice>
            {done.flagged > 0 && (
              <Notice
                tone="warning"
                title={`${plural(done.flagged, 'new record looks', 'new records look')} like someone already here`}
                action={onShowDuplicates ? <button type="button" className="btn-secondary" onClick={onShowDuplicates}>Review possible duplicates</button> : undefined}
              >
                They were added as separate people. Please compare them under “Possible duplicates”.
              </Notice>
            )}
          </>
        ) : (
          <>
            <div>
              <label htmlFor={inputId} className="field-label">CSV file of people</label>
              <p id={`${inputId}-help`} className="field-help">
                Columns such as First Name, Last Name, Email, Phone, Street, City, State, ZIP, Birth Date and Member Status
                (a file from “Export people” works). Nothing is saved until you have seen the summary and pressed Import.
              </p>
              <input
                id={inputId}
                type="file"
                accept=".csv,text/csv"
                aria-describedby={`${inputId}-help`}
                className="block w-full min-h-[44px] text-base file:mr-3 file:min-h-[44px] file:rounded-lg file:border file:border-gray-500 file:bg-white file:px-4 file:font-semibold"
                onChange={e => { void onFile(e.target.files?.[0]); }}
              />
            </div>

            <Notice tone="info" title="How Schola decides who is already here">
              A row is matched to someone already in the directory only when the name <strong>and</strong> the email or
              phone number are the same. Then only details that are blank on their record are filled in; nothing recorded
              is overwritten. Every other row is added as a new person. Rows that only share a name (or only an email or
              phone) are added as new people and listed under “Possible duplicates” for you to compare. Nothing is merged.
            </Notice>

            <div aria-live="polite" className="space-y-3">
              {readError && <Notice tone="danger" title="The file could not be read">{readError}</Notice>}
              {failure && <Notice tone="danger" title="Nothing was imported">{failure}</Notice>}
              {file && plan && (
                <section aria-labelledby="import-summary" className="rounded-xl border border-gray-300 p-4">
                  <h3 id="import-summary" className="text-lg font-semibold text-gray-900">What “{file.name}” would do</h3>
                  <dl className="mt-2 divide-y divide-gray-200 text-base">
                    <Row label="Rows in the file" value={plan.rows} />
                    <Row label="New people to add" value={plan.toAdd.length} />
                    <Row label="Of those, looking like someone already here" value={plan.toAdd.filter(r => r.possibleDuplicate).length} />
                    <Row label="Already here (same name and email or phone)" value={plan.matched.length} />
                    <Row label="Of those, gaining missing details" value={updates} />
                    <Row label="Rows skipped" value={plan.problems.length} />
                  </dl>
                  {plan.ignoredColumns.length > 0 && (
                    <p className="text-base text-gray-700 mt-2">Columns not used: {plan.ignoredColumns.join(', ')}.</p>
                  )}
                  <Problems problems={plan.problems} />
                  {!canApply && (
                    <p className="mt-3 text-base text-gray-900">Nothing to import: every row is already here or was skipped.</p>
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

function Row({ label, value }: { label: string; value: number }) {
  return (
    <div className="py-2 flex items-start justify-between gap-4">
      <dt className="text-gray-900">{label}</dt>
      <dd className="font-bold tabular-nums text-gray-900">{value}</dd>
    </div>
  );
}

function Problems({ problems }: { problems: ImportProblem[] }) {
  if (problems.length === 0) return null;
  return (
    <div className="mt-3">
      <h4 className="text-base font-semibold text-gray-900">Rows that will be skipped</h4>
      <ul className="mt-1 list-disc pl-6 space-y-1 text-base text-gray-900 max-h-60 overflow-y-auto">
        {problems.map(p => <li key={p.line}>Line {p.line}: {p.message}</li>)}
      </ul>
    </div>
  );
}
