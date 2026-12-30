/** Add or edit a presenter: biography, photo, contact details, usual fee, tax form and their offerings. */
import { useId, useMemo, useRef, useState, type FormEvent, useEffect } from 'react';
import { recordAudit } from '../../../core/audit';
import { ConflictError } from '../../../core/errors';
import type { NewRecord, Offering, Presenter, Settings, Term } from '../../../core/model';
import { centsToDecimal, parseMoney } from '../../../core/money';
import { useAuth, usePermission, useStore } from '../../../core/react';
import { isValidEmail } from '../../../core/text';
import {
  CheckboxField, ConfirmDialog, Modal, MoneyField, Notice, PictureField, TextAreaField, TextField, saveWithPicture, useSave,
} from '../../../ui';
import { CustomFieldInputs, customDraft, customFieldsFor, customFromDraft, type CustomDraft } from '../offerings/customFields';
import { photoFields, photoOfPresenter } from '../offerings/picture';
import { datesText, isWebAddress, STATUS_SHORT } from '../offerings/shared';

interface Draft {
  name: string;
  sortName: string;
  bio: string;
  photoUrl: string;
  email: string;
  phone: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  website: string;
  defaultFee: string;
  taxFormOnFile: boolean;
  notes: string;
  active: boolean;
  custom: CustomDraft;
}
type Field = 'name' | 'email' | 'photoUrl' | 'website' | 'defaultFee';

function toDraft(p: Presenter | null, custom: CustomDraft): Draft {
  return {
    name: p?.name ?? '', sortName: p?.sortName ?? '', bio: p?.bio ?? '', photoUrl: p?.photoUrl ?? '',
    email: p?.email ?? '', phone: p?.phone ?? '', street: p?.street ?? '', city: p?.city ?? '', state: p?.state ?? '',
    zip: p?.zip ?? '', website: p?.website ?? '', defaultFee: p ? centsToDecimal(p.defaultFeeCents) : '',
    taxFormOnFile: p?.taxFormOnFile ?? false, notes: p?.notes ?? '', active: p?.active ?? true, custom,
  };
}

export function PresenterForm({ presenter, settings, offerings, terms, onClose }: {
  presenter: Presenter | null;
  settings: Settings | null;
  offerings: readonly Offering[];
  terms: readonly Term[];
  onClose: () => void;
}) {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const canSeeSensitive = usePermission('people.viewContact');
  const customDefs = useMemo(() => customFieldsFor(settings, 'presenter', canSeeSensitive), [settings, canSeeSensitive]);
  const [base, setBase] = useState<Presenter | null>(presenter);
  const [start, setStart] = useState(() => toDraft(presenter, customDraft(customDefs, presenter?.custom)));
  const [draft, setDraft] = useState<Draft>(start);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [customErrors, setCustomErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [photo, setPhoto] = useState(() => photoOfPresenter(presenter));
  const [preparing, setPreparing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  useEffect(() => {
    if (attempt === 0) return;
    (formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? formRef.current?.querySelector<HTMLElement>('[data-form-error]'))?.focus();
  }, [attempt]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft(d => ({ ...d, [key]: value }));
  const text = (key: keyof Draft) => (e: { target: { value: string } }) => set(key, e.target.value as never);
  const theirs = base
    ? offerings.filter(o => o.presenterIds.includes(base.id)).sort((a, b) => (a.termId ?? '').localeCompare(b.termId ?? '') || a.number.localeCompare(b.number, 'en', { numeric: true }))
    : [];
  const termName = (id: string | null) => terms.find(t => t.id === id)?.name ?? 'Not in a term';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found: Partial<Record<Field, string>> = {};
    if (!draft.name.trim()) found.name = 'Enter the presenter’s name.';
    if (draft.email.trim() && !isValidEmail(draft.email)) found.email = 'That email address does not look right. It should look like name@example.org.';
    if (!isWebAddress(draft.photoUrl)) found.photoUrl = 'The photo address must be a web address starting with https:// — or leave it blank.';
    if (!isWebAddress(draft.website)) found.website = 'The website must be a web address starting with https:// — or leave it blank.';
    const fee = draft.defaultFee.trim() ? parseMoney(draft.defaultFee) : 0;
    if (fee === null) found.defaultFee = 'That is not an amount of money. Enter it like 150 or 150.00.';
    const { values: custom, errors: cErrors } = customFromDraft(customDefs, draft.custom, base?.custom);
    setErrors(found);
    setCustomErrors(cErrors);
    setFormError(null);
    if (Object.keys(found).length || Object.keys(cErrors).length || fee === null) { setAttempt(n => n + 1); return; }

    const record: NewRecord<Presenter> = {
      name: draft.name.trim(), sortName: draft.sortName.trim(), bio: draft.bio.trim(), photoUrl: draft.photoUrl.trim(),
      email: draft.email.trim(), phone: draft.phone.trim(), street: draft.street.trim(), city: draft.city.trim(),
      state: draft.state.trim(), zip: draft.zip.trim(), website: draft.website.trim(), defaultFeeCents: fee,
      taxFormOnFile: draft.taxFormOnFile, notes: draft.notes.trim(), active: draft.active, custom,
    };
    setSaving(true);
    setConflict(false);
    let isConflict = false;
    const out = await save(async () => {
      try {
        if (base) {
          const saved = await saveWithPicture(store, photo, { purpose: 'image', presenterId: base.id }, base.photoAttachmentId,
            at => store.collection('presenters').update(base.id, { ...record, ...photoFields(at, base) }, { expectedVersion: base.version }));
          await recordAudit(store, user, { action: 'update', collection: 'presenters', recordId: saved.id, summary: `Edited presenter ${saved.name}.` });
          return saved;
        }
        const saved = await saveWithPicture(store, photo, { purpose: 'image' }, null,
          at => store.collection('presenters').insert({ ...record, ...photoFields(at, null) }));
        await recordAudit(store, user, { action: 'create', collection: 'presenters', recordId: saved.id, summary: `Added presenter ${saved.name}.` });
        return saved;
      } catch (err) {
        isConflict = err instanceof ConflictError;
        throw err;
      }
    }, saved => (base ? `Saved the changes to ${saved.name}.` : `Added ${saved.name}.`));
    setSaving(false);
    if (out.ok) { onClose(); return; }
    setConflict(isConflict);
    setFormError(out.error ?? 'Nothing was saved.');
    setAttempt(n => n + 1);
  };

  const reload = async () => {
    if (!base) return;
    const latest = await store.collection('presenters').get(base.id).catch(() => null);
    if (!latest) { setFormError('This presenter could not be loaded again. They may have been deleted by someone else.'); setConflict(false); return; }
    const fresh = toDraft(latest, customDraft(customDefs, latest.custom));
    setBase(latest); setPhoto(photoOfPresenter(latest)); setStart(fresh); setDraft(fresh); setConflict(false); setFormError(null); setErrors({});
  };

  const dirty = !!photo.file || photo.attachmentId !== (base?.photoAttachmentId ?? null) || JSON.stringify(draft) !== JSON.stringify(start);
  const requestClose = () => { if (saving) return; if (dirty) setConfirmDiscard(true); else onClose(); };
  const title = base ? `Edit ${base.name}` : 'Add a presenter';

  return (
    <>
      <Modal
        title={title}
        size="xl"
        onClose={requestClose}
        dismissible={!saving}
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={requestClose} disabled={saving}>Cancel</button>
            <button type="submit" form={formId} className="btn-primary" disabled={saving || preparing}>{saving ? 'Saving…' : preparing ? 'Preparing the photo…' : base ? 'Save changes' : 'Add presenter'}</button>
          </>
        }
      >
        <form id={formId} ref={formRef} onSubmit={submit} noValidate className="space-y-5" aria-label={title}>
          {conflict && (
            <div data-form-error tabIndex={-1} className="outline-none">
              <Notice tone="danger" title="Someone else changed this presenter while you were editing."
                action={<button type="button" className="btn-secondary" onClick={reload}>Load their version (your changes here are discarded)</button>}>
                Nothing was saved. Your changes are still in the boxes below.
              </Notice>
            </div>
          )}
          {formError && !conflict && (
            <div data-form-error tabIndex={-1} className="outline-none">
              <Notice tone="danger" title="The presenter was not saved.">{formError}</Notice>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <TextField label="Name" help="As it should appear in the catalog, e.g. Dr. Robin Example." value={draft.name} onChange={text('name')} error={errors.name} autoComplete="off" data-autofocus />
            <TextField label="Name for sorting" optional help="For alphabetical lists, e.g. Example, Robin." value={draft.sortName} onChange={text('sortName')} autoComplete="off" />
          </div>
          <TextAreaField label="Biography" optional rows={5} help="Printed in the catalog and the offerings grid." value={draft.bio} onChange={text('bio')} />
          <PictureField label="Photo" urlLabel="Photo address" draft={photo} onChange={p => { setPhoto(p); set('photoUrl', p.url); }} urlError={errors.photoUrl} busy={setPreparing}
            help="Printed beside the biography and on posters. Ask the presenter whether the school may use it." />
          <fieldset className="border border-gray-300 rounded-xl p-4">
            <legend className="px-1 text-base font-semibold text-gray-900">How to reach them</legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <TextField label="Email" optional type="email" value={draft.email} onChange={text('email')} error={errors.email} autoComplete="off" />
              <TextField label="Phone" optional type="tel" value={draft.phone} onChange={text('phone')} autoComplete="off" />
              <TextField className="sm:col-span-2" label="Street address" optional value={draft.street} onChange={text('street')} autoComplete="off" />
              <TextField label="City" optional value={draft.city} onChange={text('city')} autoComplete="off" />
              <div className="grid grid-cols-2 gap-4">
                <TextField label="State" optional value={draft.state} onChange={text('state')} autoComplete="off" />
                <TextField label="ZIP code" optional value={draft.zip} onChange={text('zip')} autoComplete="off" />
              </div>
              <TextField className="sm:col-span-2" label="Website" optional type="url" value={draft.website} onChange={text('website')} error={errors.website} autoComplete="off" />
            </div>
          </fieldset>
          <fieldset className="border border-gray-300 rounded-xl p-4 space-y-4">
            <legend className="px-1 text-base font-semibold text-gray-900">Pay</legend>
            <MoneyField className="max-w-xs" label="Usual fee" optional help="Offered as the presenter’s fee when you add them to an offering." value={draft.defaultFee} onChange={text('defaultFee')} error={errors.defaultFee} />
            <CheckboxField label="Tax form (W-9) received" help="Tick this once their W-9 is on file." checked={draft.taxFormOnFile} onChange={e => set('taxFormOnFile', e.target.checked)} />
          </fieldset>
          <TextAreaField label="Notes" optional help="For staff only; never printed." value={draft.notes} onChange={text('notes')} />
          <CheckboxField label="Active" help="Untick for presenters who no longer teach; they stay on past offerings." checked={draft.active} onChange={e => set('active', e.target.checked)} />
          <CustomFieldInputs defs={customDefs} draft={draft.custom} errors={customErrors} idPrefix={formId}
            onChange={(key, value) => setDraft(d => ({ ...d, custom: { ...d.custom, [key]: value } }))} />
          {base && (
            <section aria-labelledby={`${formId}-offerings`}>
              <h3 id={`${formId}-offerings`} className="text-lg font-semibold text-gray-900">Their offerings</h3>
              {theirs.length === 0 ? (
                <p className="text-base text-gray-800">None yet. Choose them as a presenter on the Offerings page.</p>
              ) : (
                <ul className="mt-1 space-y-1 text-base">
                  {theirs.map(o => (
                    <li key={o.id}>
                      <span className="font-semibold">{o.number ? `${o.number} ` : ''}{o.title}</span>
                      {' '}— {termName(o.termId)}, {datesText(o)} ({STATUS_SHORT[o.status].toLowerCase()})
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </form>
      </Modal>
      {confirmDiscard && (
        <ConfirmDialog title="Throw away your changes?" confirmLabel="Yes, throw them away" cancelLabel="Keep editing" destructive
          onConfirm={() => { setConfirmDiscard(false); onClose(); }} onCancel={() => setConfirmDiscard(false)}>
          <p>You have changed this presenter but not saved. If you close now, the changes are lost.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
