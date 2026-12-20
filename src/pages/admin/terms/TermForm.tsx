import { useState } from 'react';
import type { RegistrationRules, Term } from '../../../core/model';
import { hasErrors, validateTerm, type FieldErrors } from '../../../core/settingsRules';
import { Modal, Notice } from '../../../ui';
import { ErrorSummary } from '../settings/fields';
import type { SaveOutcome } from '../settings/saving';
import { TermFields, type TermValues } from './TermFields';

/** Add or change one term. The parent saves; on an edit conflict the input stays and a reload is offered. */
export function TermForm({ title, initial, others, deadlineMode, onCancel, onSubmit, onReload }: {
  title: string;
  initial: TermValues;
  /** The school's other terms, for the uniqueness checks. */
  others: readonly Pick<Term, 'name' | 'code' | 'sequence'>[];
  deadlineMode: RegistrationRules['deadlineMode'];
  onCancel: () => void;
  onSubmit: (values: TermValues) => Promise<SaveOutcome<unknown>>;
  /** For edits: fetches the term as it is now (after a conflict). */
  onReload?: () => Promise<TermValues | null>;
}) {
  const [values, setValues] = useState<TermValues>(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [formKey, setFormKey] = useState(0);

  const submit = async () => {
    const clean = { ...values, name: values.name.trim(), code: values.code.trim() };
    const e = validateTerm(clean, others);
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
          <button type="button" className="btn-primary" onClick={submit} disabled={busy}>{busy ? 'Saving…' : 'Save term'}</button>
        </>
      )}
    >
      <form noValidate className="space-y-4" onSubmit={e => { e.preventDefault(); void submit(); }}>
        {conflict && (
          <Notice
            tone="danger"
            title="Someone else changed this term"
            action={onReload && <button type="button" className="btn-secondary" onClick={reload}>Reload the term (your changes here are lost)</button>}
          >
            Nothing was saved. Your changes are still in the boxes below. Reload to see the other changes, then make
            yours again.
          </Notice>
        )}
        <ErrorSummary errors={Object.values(errors)} />
        <TermFields key={formKey} value={values} onChange={setValues} errors={errors} deadlineMode={deadlineMode} />
      </form>
    </Modal>
  );
}
