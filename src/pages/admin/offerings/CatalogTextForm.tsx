/**
 * The offering form in catalog-only mode, for the catalog editor
 * (catalog.edit without offerings.edit): the title, subtitle, description,
 * short catalog text, picture, picture credit, position in the catalog and
 * "feature it" can be changed, to fix typos in what the catalog prints.
 * Everything else is shown for reference and cannot be changed here; only
 * the boxes that were changed are saved, and the database checks the same
 * list (CATALOG_OFFERING_FIELDS in src/core/roles.ts).
 */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { recordAudit } from '../../../core/audit';
import { ConflictError } from '../../../core/errors';
import type { Offering, Settings } from '../../../core/model';
import { useAuth, useStore } from '../../../core/react';
import {
  CheckboxField, ConfirmDialog, Modal, Notice, TextAreaField, TextField, useSave, useToast,
} from '../../../ui';
import { offeringLabel } from './actions';
import { catalogPatchFromDraft, draftFromOffering, type CatalogDraft, type OfferingErrors } from './formModel';
import { datesText, kindLabel, STATUS_SHORT } from './shared';

function catalogDraft(o: Offering): CatalogDraft {
  const d = draftFromOffering(o, []);
  return {
    title: d.title, subtitle: d.subtitle, description: d.description, catalogBlurb: d.catalogBlurb,
    imageUrl: d.imageUrl, imageCredit: d.imageCredit, catalogOrder: d.catalogOrder, featured: d.featured,
  };
}

export function CatalogTextForm({ offering, settings, onClose }: {
  offering: Offering;
  settings: Settings | null;
  onClose: () => void;
}) {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const toast = useToast();
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);

  const [base, setBase] = useState<Offering>(offering);
  const [start, setStart] = useState<CatalogDraft>(() => catalogDraft(offering));
  const [draft, setDraft] = useState<CatalogDraft>(start);
  const [errors, setErrors] = useState<OfferingErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const set = <K extends keyof CatalogDraft>(key: K, value: CatalogDraft[K]) => setDraft(d => ({ ...d, [key]: value }));
  const text = (key: Exclude<keyof CatalogDraft, 'featured'>) => (e: { target: { value: string } }) => set(key, e.target.value);
  const dirty = JSON.stringify(draft) !== JSON.stringify(start);

  // After a refused save, put the cursor on the first box with a problem.
  useEffect(() => {
    if (attempt === 0) return;
    const target = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
      ?? formRef.current?.querySelector<HTMLElement>('[data-form-error]');
    target?.focus();
  }, [attempt]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const result = catalogPatchFromDraft(draft, base);
    setErrors(result.errors);
    if (!result.patch) {
      setFormError(null);
      setAttempt(n => n + 1);
      return;
    }
    const patch = result.patch;
    if (Object.keys(patch).length === 0) {
      toast.info('Nothing was changed, so there was nothing to save.');
      onClose();
      return;
    }
    setSaving(true);
    setFormError(null);
    setConflict(false);
    let isConflict = false;
    const out = await save(async () => {
      try {
        const saved = await store.collection('offerings').update(base.id, patch, { expectedVersion: base.version });
        await recordAudit(store, user, {
          action: 'update', collection: 'offerings', recordId: saved.id,
          summary: `Edited the catalog text of offering ${offeringLabel(saved)}.`,
        });
        return saved;
      } catch (err) {
        isConflict = err instanceof ConflictError;
        throw err;
      }
    }, saved => `Saved the catalog text of ${offeringLabel(saved)}.`);
    setSaving(false);
    if (out.ok && out.value) {
      if ('catalogOrder' in patch && patch.catalogOrder === undefined && out.value.catalogOrder !== undefined) {
        toast.info('Saved, but this kind of storage could not clear the position in the catalog; it is unchanged.');
      }
      onClose();
      return;
    }
    setConflict(isConflict);
    setFormError(out.error ?? 'Nothing was saved.');
    setAttempt(n => n + 1);
  };

  const reload = async () => {
    const latest = await store.collection('offerings').get(base.id).catch(() => null);
    if (!latest) {
      setFormError('This offering could not be loaded again. It may have been deleted by someone else. Close this window.');
      return;
    }
    const fresh = catalogDraft(latest);
    setBase(latest);
    setStart(fresh);
    setDraft(fresh);
    setConflict(false);
    setFormError(null);
    setErrors({});
  };

  const requestClose = () => {
    if (saving) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  };

  const title = `Catalog text: ${offeringLabel(base)}`;
  const errorCount = Object.keys(errors).length;

  return (
    <>
      <Modal
        title={title}
        size="lg"
        onClose={requestClose}
        dismissible={!saving}
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={requestClose} disabled={saving}>Cancel</button>
            <button type="submit" form={formId} className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button>
          </>
        }
      >
        <form id={formId} ref={formRef} onSubmit={submit} noValidate className="space-y-5" aria-label={title}>
          {conflict && (
            <div data-form-error tabIndex={-1} className="outline-none">
              <Notice
                tone="danger"
                title="Someone else changed this offering while you were editing it."
                action={<button type="button" className="btn-secondary" onClick={reload}>Load their version (your changes here are discarded)</button>}
              >
                Nothing was saved. Your changes are still in the boxes below. You can copy anything you need,
                then load the latest version and make your changes again.
              </Notice>
            </div>
          )}
          {formError && !conflict && (
            <div data-form-error tabIndex={-1} className="outline-none">
              <Notice tone="danger" title="The catalog text was not saved.">{formError}</Notice>
            </div>
          )}
          {attempt > 0 && errorCount > 0 && !formError && (
            <div role="alert" className="text-base font-semibold text-red-800">
              Please fix the {errorCount === 1 ? 'box' : `${errorCount} boxes`} marked in red, then save again.
            </div>
          )}

          <Notice>
            Here you can correct what the catalog says about this offering: its title, text and picture.
            To change the price, the number of places, the dates and times, the venue, the number or the
            status, ask the program chair.
          </Notice>
          <dl className="grid grid-cols-1 sm:grid-cols-[10rem_1fr] gap-x-4 gap-y-1 text-base" aria-label="Details you cannot change here">
            <dt className="font-semibold text-gray-900">Number</dt><dd className="text-gray-900">{base.number || '—'}</dd>
            <dt className="font-semibold text-gray-900">Kind</dt><dd className="text-gray-900">{kindLabel(base.kind, settings?.offeringKinds)}</dd>
            <dt className="font-semibold text-gray-900">Dates</dt><dd className="text-gray-900">{datesText(base)}</dd>
            <dt className="font-semibold text-gray-900">Status</dt><dd className="text-gray-900">{STATUS_SHORT[base.status]}</dd>
          </dl>

          <TextField label="Title" value={draft.title} onChange={text('title')} error={errors.title} autoComplete="off" data-autofocus />
          <TextField label="Subtitle" optional value={draft.subtitle} onChange={text('subtitle')} autoComplete="off" />
          <TextAreaField label="Description" optional rows={5} value={draft.description} onChange={text('description')} />
          <TextAreaField label="Short catalog text" optional help="A sentence or two for the catalog and posters. If blank, the description is used." value={draft.catalogBlurb} onChange={text('catalogBlurb')} />

          <fieldset className="border border-gray-300 rounded-xl p-4">
            <legend className="px-1 text-base font-semibold text-gray-900">Picture and place in the catalog</legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <TextField label="Picture address" optional help="A web address starting with https://." type="url" value={draft.imageUrl} onChange={text('imageUrl')} error={errors.imageUrl} autoComplete="off" />
              <TextField label="Picture credit" optional help="For example “Photo: A. Example”." value={draft.imageCredit} onChange={text('imageCredit')} autoComplete="off" />
              <TextField label="Position in the catalog" optional help="1 comes first. Leave blank to sort by number." inputMode="numeric" value={draft.catalogOrder} onChange={text('catalogOrder')} error={errors.catalogOrder} autoComplete="off" />
              <div className="sm:pt-8">
                <CheckboxField label="Feature it (shown first and larger)" checked={draft.featured} onChange={e => set('featured', e.target.checked)} />
              </div>
            </div>
          </fieldset>
        </form>
      </Modal>

      {confirmDiscard && (
        <ConfirmDialog
          title="Throw away your changes?"
          confirmLabel="Yes, throw them away"
          cancelLabel="Keep editing"
          destructive
          onConfirm={() => { setConfirmDiscard(false); onClose(); }}
          onCancel={() => setConfirmDiscard(false)}
        >
          <p>You have changed the catalog text but not saved it. If you close now, the changes are lost.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
