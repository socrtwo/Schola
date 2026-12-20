import { useState } from 'react';
import type { NumberingSeries, Offering, OfferingKind, Term, TermSystem } from '../../../core/model';
import { hasErrors, validateSeries, type FieldErrors } from '../../../core/settingsRules';
import type { SeriesDraft } from '../../../core/termTemplates';
import { Modal, Notice } from '../../../ui';
import { ErrorSummary } from '../settings/fields';
import type { SaveOutcome } from '../settings/saving';
import { SeriesFields } from './SeriesFields';
import { SeriesWarnings } from './SeriesWarnings';

/** Add or change a numbering series, with a live preview and warnings about numbers already in use. */
export function SeriesForm({ title, initial, seriesId, allSeries, kinds, termSystem, previewTerm, offerings, onCancel, onSubmit, onReload }: {
  title: string;
  initial: SeriesDraft;
  /** The series being changed (null when adding). */
  seriesId: string | null;
  allSeries: readonly NumberingSeries[];
  kinds: readonly OfferingKind[];
  termSystem: TermSystem;
  previewTerm: Term | null;
  offerings: readonly Offering[];
  onCancel: () => void;
  onSubmit: (values: SeriesDraft) => Promise<SaveOutcome<unknown>>;
  onReload?: () => Promise<SeriesDraft | null>;
}) {
  const [values, setValues] = useState<SeriesDraft>(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [formKey, setFormKey] = useState(0);

  const submit = async () => {
    const clean = { ...values, name: values.name.trim(), pattern: values.pattern.trim() };
    const e = validateSeries(clean, termSystem);
    setErrors(e);
    if (hasErrors(e)) return;
    setBusy(true);
    try {
      const r = await onSubmit(clean);
      setConflict(r.conflict);
    } finally {
      setBusy(false);
    }
  };

  const reload = async () => {
    if (!onReload) return;
    const fresh = await onReload();
    if (fresh) {
      setValues(fresh);
      setFormKey(k => k + 1);
    }
    setConflict(false);
  };

  return (
    <Modal
      title={title}
      onClose={onCancel}
      dismissible={!busy}
      size="lg"
      footer={(
        <>
          <button type="button" className="btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="button" className="btn-primary" onClick={submit} disabled={busy}>{busy ? 'Saving…' : 'Save series'}</button>
        </>
      )}
    >
      <form noValidate className="space-y-4" onSubmit={e => { e.preventDefault(); void submit(); }}>
        {conflict && (
          <Notice
            tone="danger"
            title="Someone else changed this series"
            action={onReload && <button type="button" className="btn-secondary" onClick={reload}>Reload the series (your changes here are lost)</button>}
          >
            Nothing was saved. Your changes are still in the boxes below. Reload to see the other changes, then make
            yours again.
          </Notice>
        )}
        <ErrorSummary errors={Object.values(errors)} />
        <SeriesFields
          key={formKey}
          value={values}
          onChange={setValues}
          kinds={kinds}
          termSystem={termSystem}
          previewTerm={previewTerm}
          errors={errors}
          warnings={(
            <SeriesWarnings
              series={{ ...values, id: seriesId ?? undefined }}
              allSeries={allSeries}
              term={previewTerm}
              offerings={offerings}
            />
          )}
        />
      </form>
    </Modal>
  );
}
