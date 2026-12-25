/** The dialog every record form sits in: save and cancel, unsaved changes, conflicts, and focus on the first problem. */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ConfirmDialog, Modal, Notice } from '../../../ui';

export function FormShell({ title, formId, saving, dirty, onClose, onSubmit, conflict, formError, onReload, children, submitLabel, formRef }: {
  title: string; formId: string; saving: boolean; dirty: boolean; onClose: () => void; onSubmit: (e: FormEvent) => void;
  conflict: boolean; formError: string | null; onReload: () => void; children: ReactNode; submitLabel: string;
  formRef: React.RefObject<HTMLFormElement>;
}) {
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const requestClose = () => { if (saving) return; if (dirty) setConfirmDiscard(true); else onClose(); };
  return (
    <>
      <Modal title={title} size="lg" onClose={requestClose} dismissible={!saving}
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={requestClose} disabled={saving}>Cancel</button>
            <button type="submit" form={formId} className="btn-primary" disabled={saving}>{saving ? 'Saving…' : submitLabel}</button>
          </>
        }>
        <form id={formId} ref={formRef} onSubmit={onSubmit} noValidate className="space-y-4" aria-label={title}>
          {conflict && (
            <div data-form-error tabIndex={-1} className="outline-none">
              <Notice tone="danger" title="Someone else changed this record while you were editing."
                action={<button type="button" className="btn-secondary" onClick={onReload}>Load their version (your changes here are discarded)</button>}>
                Nothing was saved. Your changes are still in the boxes below.
              </Notice>
            </div>
          )}
          {formError && !conflict && (
            <div data-form-error tabIndex={-1} className="outline-none">
              <Notice tone="danger" title="Not saved.">{formError}</Notice>
            </div>
          )}
          {children}
        </form>
      </Modal>
      {confirmDiscard && (
        <ConfirmDialog title="Throw away your changes?" confirmLabel="Yes, throw them away" cancelLabel="Keep editing" destructive
          onConfirm={() => { setConfirmDiscard(false); onClose(); }} onCancel={() => setConfirmDiscard(false)}>
          <p>You have made changes that are not saved. If you close now, they are lost.</p>
        </ConfirmDialog>
      )}
    </>
  );
}

/** Moves the focus to the first wrong field, or the message, after each failed attempt. */
export function useFocusFirstProblem(attempt: number) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (attempt === 0) return;
    (ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? ref.current?.querySelector<HTMLElement>('[data-form-error]'))?.focus();
  }, [attempt]);
  return ref;
}
