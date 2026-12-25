/** A dialog for one entry of a list kept in the settings (a page, a position, a fund…). */
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { FormShell, useFocusFirstProblem } from './FormShell';
import type { FieldErrors } from './useRecordForm';

export function ItemForm<D extends object>({ title, submitLabel, initial, check, onSave, onClose, children }: {
  title: string; submitLabel: string; initial: D; check: (d: D) => FieldErrors<D>;
  /** True when it was saved (the dialog closes). */
  onSave: (d: D) => Promise<boolean>;
  onClose: () => void;
  children: (f: { d: D; set: <K extends keyof D>(k: K, v: D[K]) => void; text: (k: keyof D) => (e: { target: { value: string } }) => void; errors: FieldErrors<D> }) => ReactNode;
}) {
  const formId = useId();
  const [d, setD] = useState(initial);
  const [errors, setErrors] = useState<FieldErrors<D>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const formRef = useFocusFirstProblem(attempt);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const found = Object.fromEntries(Object.entries(check(d)).filter(([, v]) => v)) as FieldErrors<D>;
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length) { setAttempt(n => n + 1); return; }
    setSaving(true);
    const ok = await onSave(d);
    setSaving(false);
    if (ok) onClose();
    else { setFormError('Nothing was saved. What you entered is still here. If someone else changed the same entry, close this window and open it again.'); setAttempt(n => n + 1); }
  };
  return (
    <FormShell title={title} submitLabel={submitLabel} formId={formId} formRef={formRef} saving={saving} dirty={JSON.stringify(d) !== JSON.stringify(initial)}
      onClose={onClose} onSubmit={submit} conflict={false} formError={formError} onReload={() => undefined}>
      {children({ d, errors, set: (k, v) => setD(x => ({ ...x, [k]: v })), text: k => e => setD(x => ({ ...x, [k]: e.target.value })) })}
    </FormShell>
  );
}
