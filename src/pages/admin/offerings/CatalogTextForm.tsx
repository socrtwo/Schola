/**
 * The offering form in catalog-only mode, for the catalog editor
 * (catalog.edit without offerings.edit): the title, subtitle, description,
 * short catalog text, picture, picture credit, position in the catalog and
 * "feature it" can be changed, to fix typos in what the catalog prints.
 * An administrator can also let an editor change the prices, dates and times,
 * class size and number (catalog.details.edit); then those boxes appear too.
 * Everything else is shown for reference and cannot be changed here; only
 * the boxes that were changed are saved, and the database checks the same
 * lists (CATALOG_OFFERING_FIELDS and CATALOG_DETAIL_FIELDS in src/core/roles.ts).
 */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { recordAudit } from '../../../core/audit';
import { ConflictError } from '../../../core/errors';
import type { Offering, RecordPatch, Settings } from '../../../core/model';
import { useAuth, usePermission, useStore } from '../../../core/react';
import {
  CheckboxField, ConfirmDialog, Modal, MoneyField, Notice, PictureField, TextAreaField, TextField, saveWithPicture, useSave, useToast,
} from '../../../ui';
import { offeringLabel } from './actions';
import {
  catalogPatchFromDraft, detailsChangeText, detailsDraft, detailsPatchFromDraft, draftFromOffering,
  type CatalogDraft, type DetailsDraft, type OfferingErrors,
} from './formModel';
import { RoomClashNotice } from './RoomClashNotice';
import { pictureFields, pictureOfOffering } from './picture';
import { ScheduleEditor } from './ScheduleEditor';
import { TopicsEditor } from './TopicsEditor';
import { scheduleFromDraft, type ScheduleErrors } from './scheduleDraft';
import { datesText, kindLabel, STATUS_SHORT } from './shared';

/** Everything this form holds while someone types. */
type FormDraft = CatalogDraft & DetailsDraft;

function formDraft(o: Offering): FormDraft {
  const d = draftFromOffering(o, []);
  return {
    title: d.title, subtitle: d.subtitle, description: d.description, catalogBlurb: d.catalogBlurb,
    imageUrl: d.imageUrl, imageCredit: d.imageCredit, catalogOrder: d.catalogOrder, featured: d.featured, topics: d.topics,
    ...detailsDraft(o),
  };
}

export function CatalogTextForm({ offering, settings, offerings, enrolled, onClose }: {
  offering: Offering;
  settings: Settings | null;
  /** Every offering (all terms), for number and room clashes. */
  offerings: readonly Offering[];
  /** How many are enrolled; null when this person may not see that. */
  enrolled: number | null;
  onClose: () => void;
}) {
  const store = useStore();
  const { user } = useAuth();
  const canEditDetails = usePermission('catalog.details.edit');
  const save = useSave();
  const toast = useToast();
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);

  const [base, setBase] = useState<Offering>(offering);
  const [start, setStart] = useState<FormDraft>(() => formDraft(offering));
  const [draft, setDraft] = useState<FormDraft>(start);
  const [errors, setErrors] = useState<OfferingErrors>({});
  const [scheduleErrors, setScheduleErrors] = useState<ScheduleErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [picture, setPicture] = useState(() => pictureOfOffering(offering));
  const [preparing, setPreparing] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const set = <K extends keyof FormDraft>(key: K, value: FormDraft[K]) => setDraft(d => ({ ...d, [key]: value }));
  const text = (key: Exclude<keyof FormDraft, 'featured' | 'schedule' | 'topics'>) => (e: { target: { value: string } }) => set(key, e.target.value);
  const newPicture = !!picture.file || picture.attachmentId !== (base.imageAttachmentId ?? null);
  const dirty = newPicture || JSON.stringify(draft) !== JSON.stringify(start);

  // After a refused save, put the cursor on the first box with a problem.
  useEffect(() => {
    if (attempt === 0) return;
    const target = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
      ?? formRef.current?.querySelector<HTMLElement>('[data-form-error]');
    target?.focus();
  }, [attempt]);

  const capacityNow = Number(draft.capacity.trim());
  const belowEnrolled = enrolled !== null && draft.capacity.trim() !== '' && Number.isInteger(capacityNow) && capacityNow < enrolled;
  const preview = canEditDetails ? scheduleFromDraft(draft.schedule).schedule : null;
  // Only a change of dates or times made here is checked for a room clash.
  const moved = preview && JSON.stringify(draft.schedule) !== JSON.stringify(start.schedule)
    ? { ...base, number: draft.number, title: draft.title || base.title, schedule: preview } : null;
  const what = canEditDetails ? 'catalog entry' : 'catalog text';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const details = canEditDetails ? detailsPatchFromDraft(draft, base, offerings) : { patch: {}, errors: {}, scheduleErrors: {} };
    const words = catalogPatchFromDraft(draft, base, details.patch?.schedule);
    setErrors({ ...words.errors, ...details.errors });
    setScheduleErrors(details.scheduleErrors);
    if (!words.patch || !details.patch) {
      setFormError(null);
      setAttempt(n => n + 1);
      return;
    }
    const patch: RecordPatch<Offering> = { ...words.patch, ...details.patch };
    const changes = detailsChangeText(base, details.patch);
    if (Object.keys(patch).length === 0 && !newPicture) {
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
        const saved = newPicture
          ? await saveWithPicture(store, picture, { purpose: 'image', offeringId: base.id }, base.imageAttachmentId,
            at => store.collection('offerings').update(base.id, { ...patch, ...pictureFields(at, base) }, { expectedVersion: base.version }))
          : await store.collection('offerings').update(base.id, patch, { expectedVersion: base.version });
        await recordAudit(store, user, {
          action: 'update', collection: 'offerings', recordId: saved.id,
          summary: `Edited the ${what} of offering ${offeringLabel(saved)}${changes ? ` (${changes})` : ''}.`,
        });
        return saved;
      } catch (err) {
        isConflict = err instanceof ConflictError;
        throw err;
      }
    }, saved => `Saved the ${what} of ${offeringLabel(saved)}.`);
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
    const fresh = formDraft(latest);
    setBase(latest);
    setPicture(pictureOfOffering(latest));
    setStart(fresh);
    setDraft(fresh);
    setConflict(false);
    setFormError(null);
    setErrors({});
    setScheduleErrors({});
  };

  const requestClose = () => {
    if (saving) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  };

  const title = `${canEditDetails ? 'Catalog entry' : 'Catalog text'}: ${offeringLabel(base)}`;
  const errorCount = Object.keys(errors).length + Object.keys(scheduleErrors).length;

  return (
    <>
      <Modal
        title={title}
        size={canEditDetails ? 'xl' : 'lg'}
        onClose={requestClose}
        dismissible={!saving}
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={requestClose} disabled={saving}>Cancel</button>
            <button type="submit" form={formId} className="btn-primary" disabled={saving || preparing}>{saving ? 'Saving…' : preparing ? 'Preparing the picture…' : 'Save changes'}</button>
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
              <Notice tone="danger" title={`The ${what} was not saved.`}>{formError}</Notice>
            </div>
          )}
          {attempt > 0 && errorCount > 0 && !formError && (
            <div role="alert" className="text-base font-semibold text-red-800">
              Please fix the {errorCount === 1 ? 'box' : `${errorCount} boxes`} marked in red, then save again.
            </div>
          )}

          <Notice>
            {canEditDetails ? (
              <>
                Here you can correct what the catalog says about this offering: its title, text and picture, and also
                its number, dates and times, class size and prices. A new price applies to people who register from
                now on; people already enrolled are not told about new dates or times, so let the registrar know.
                To change the venue, the presenters or the status, ask the program chair.
              </>
            ) : (
              <>
                Here you can correct what the catalog says about this offering: its title, text and picture.
                To change the price, the number of places, the dates and times, the venue, the number or the
                status, ask the program chair.
              </>
            )}
          </Notice>
          <dl className="grid grid-cols-1 sm:grid-cols-[10rem_1fr] gap-x-4 gap-y-1 text-base" aria-label="Details you cannot change here">
            {!canEditDetails && (
              <><dt className="font-semibold text-gray-900">Number</dt><dd className="text-gray-900">{base.number || '—'}</dd></>
            )}
            <dt className="font-semibold text-gray-900">Kind</dt><dd className="text-gray-900">{kindLabel(base.kind, settings?.offeringKinds)}</dd>
            {!canEditDetails && (
              <><dt className="font-semibold text-gray-900">Dates</dt><dd className="text-gray-900">{datesText(base)}</dd></>
            )}
            <dt className="font-semibold text-gray-900">Status</dt><dd className="text-gray-900">{STATUS_SHORT[base.status]}</dd>
          </dl>

          <TextField label="Title" value={draft.title} onChange={text('title')} error={errors.title} autoComplete="off" data-autofocus />
          <TextField label="Subtitle" optional value={draft.subtitle} onChange={text('subtitle')} autoComplete="off" />
          <TextAreaField label="Description" optional rows={5} value={draft.description} onChange={text('description')} />
          <TextAreaField label="Short catalog text" optional help="A sentence or two for the catalog and posters. If blank, the description is used." value={draft.catalogBlurb} onChange={text('catalogBlurb')} />

          {canEditDetails && (
            <>
              <ScheduleEditor draft={draft.schedule} onChange={s => set('schedule', s)} errors={scheduleErrors} daysOff={settings?.daysOff} />
              <RoomClashNotice candidate={moved} offerings={offerings}
                advice="You can still save, but check with the program chair, who can change the venue." />
              <fieldset className="border border-gray-300 rounded-xl p-4">
                <legend className="px-1 text-base font-semibold text-gray-900">Number, class size and prices</legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <TextField label="Number" optional help="The catalog number, such as 105." value={draft.number} onChange={text('number')} error={errors.number} autoComplete="off" />
                  <div>
                    <TextField label="Most people who can enroll" optional help="Leave blank for no limit." inputMode="numeric" autoComplete="off" value={draft.capacity} onChange={text('capacity')} error={errors.capacity} />
                    {belowEnrolled && <p className="text-base text-amber-900 mt-1">{enrolled} people are already enrolled, more than this limit. Nobody is removed; new registrations will wait.</p>}
                    {enrolled === null && <p className="text-base text-gray-800 mt-1">Your account does not show how many are enrolled. Before lowering this, ask the registrar.</p>}
                  </div>
                  <TextField label="Fewest people it is held for" optional help="Leave blank if it is held anyway." inputMode="numeric" autoComplete="off" value={draft.minimum} onChange={text('minimum')} error={errors.minimum} />
                  <MoneyField label="Fee" help="Enter 0 if it is free." value={draft.fee} onChange={text('fee')} error={errors.fee} />
                  <MoneyField label="Member fee" optional help="Leave blank to charge members the same fee." value={draft.memberFee} onChange={text('memberFee')} error={errors.memberFee} />
                  <MoneyField label="Price at the door" optional help="Leave blank if people cannot pay at the door." value={draft.doorPrice} onChange={text('doorPrice')} error={errors.doorPrice} />
                </div>
              </fieldset>
            </>
          )}

          <TopicsEditor schedule={canEditDetails ? preview : base.schedule} topics={draft.topics} onChange={t => set('topics', t)} />

          <fieldset className="border border-gray-300 rounded-xl p-4">
            <legend className="px-1 text-base font-semibold text-gray-900">Picture and place in the catalog</legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <PictureField draft={picture} onChange={p => { setPicture(p); set('imageUrl', p.url); }} urlError={errors.imageUrl} busy={setPreparing}
                  help="Printed in the catalog and on the poster, and shown on the website." />
              </div>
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
          <p>You have changed the {what} but not saved it. If you close now, the changes are lost.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
