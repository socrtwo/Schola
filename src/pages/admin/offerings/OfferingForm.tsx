/**
 * Add or edit an offering: every field of the Offering record, with a number
 * suggestion from the numbering series, a live preview of the meeting dates
 * and a warning when another offering already uses the room at that time.
 */
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle } from 'lucide-react';
import { recordAudit } from '../../../core/audit';
import { ConflictError } from '../../../core/errors';
import type {
  Host, NumberingSeries, Offering, OfferingStatus, Presenter, Settings, Term, Venue,
} from '../../../core/model';
import { centsToDecimal, formatCents } from '../../../core/money';
import { nextNumber, numberTaken, seriesForKind, usedNumbers } from '../../../core/numbering';
import { useAuth, usePermission, useStore } from '../../../core/react';
import { addDays, firstSessionDate, formatShortDate } from '../../../core/schedule';
import { termsByTime } from '../../../core/termOrder';
import {
  CheckboxField, ConfirmDialog, Modal, MoneyField, Notice, PictureField, SelectField, TextAreaField, TextField, saveWithPicture, useSave, useToast,
} from '../../../ui';
import { offeringLabel, statusChangeText } from './actions';
import { CustomFieldInputs, customFieldsFor } from './customFields';
import {
  draftChanged, draftFromOffering, newOfferingDraft, offeringFromDraft, type OfferingDraft, type OfferingErrors,
} from './formModel';
import { PresenterPicker } from './PresenterPicker';
import { RoomClashNotice } from './RoomClashNotice';
import { pictureFields, pictureOfOffering } from './picture';
import { ScheduleEditor } from './ScheduleEditor';
import { TopicsEditor } from './TopicsEditor';
import type { ScheduleErrors } from './scheduleDraft';
import { scheduleFromDraft } from './scheduleDraft';
import { EnrolledWarning } from './StatusDialog';
import { STATUS_LABELS, STATUS_NEXT } from './shared';

export interface OfferingFormData {
  settings: Settings | null;
  terms: readonly Term[];
  series: readonly NumberingSeries[];
  /** Every offering (all terms), for numbers and room clashes. */
  offerings: readonly Offering[];
  presenters: readonly Presenter[];
  hosts: readonly Host[];
  venues: readonly Venue[];
  enrolledCount: (offeringId: string) => number;
}

export type OfferingFormMode = { kind: 'add'; termId: string | null } | { kind: 'edit'; offering: Offering };

function suggestedNumber(draft: OfferingDraft, data: OfferingFormData, exceptId?: string): { series: NumberingSeries | undefined; number: string | null } {
  const series = seriesForKind(draft.kind, data.series);
  if (!series) return { series, number: null };
  const term = data.terms.find(t => t.id === draft.termId) ?? null;
  const termId = draft.termId || null;
  try {
    return { series, number: nextNumber(series, term, usedNumbers(data.offerings, termId, series.perTerm, exceptId)) };
  } catch {
    return { series, number: null }; // a broken pattern: the Terms & numbering page explains it
  }
}

/**
 * Optional fields the person cleared (set to undefined) that the store kept:
 * a patch cannot remove a field in every storage mode, so say so instead of
 * pretending it changed.
 */
function notCleared(record: Partial<Offering>, saved: Offering): string[] {
  const out: string[] = [];
  if ('registrationCloses' in record && record.registrationCloses === undefined && saved.registrationCloses !== undefined) {
    out.push('the registration deadline (to follow the school’s rule again)');
  }
  if ('catalogOrder' in record && record.catalogOrder === undefined && saved.catalogOrder !== undefined) {
    out.push('the position in the catalog');
  }
  return out;
}

export function OfferingForm({ mode, data, onClose, onSaved }: {
  mode: OfferingFormMode;
  data: OfferingFormData;
  onClose: () => void;
  onSaved?: (offering: Offering) => void;
}) {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const toast = useToast();
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const canSeeSensitive = usePermission('people.viewContact');
  const settings = data.settings;
  const kinds = settings?.offeringKinds ?? [];
  const customDefs = useMemo(() => customFieldsFor(settings, 'offering', canSeeSensitive), [settings, canSeeSensitive]);

  const [base, setBase] = useState<Offering | null>(mode.kind === 'edit' ? mode.offering : null);
  const [start, setStart] = useState<OfferingDraft>(() => {
    if (mode.kind === 'edit') return draftFromOffering(mode.offering, customDefs);
    const kind = kinds[0];
    const draft = newOfferingDraft({ termId: mode.termId, kind: kind?.key ?? '', recurring: !!kind?.recurring, number: '', customDefs });
    return { ...draft, number: suggestedNumber(draft, data).number ?? '' };
  });
  const [draft, setDraft] = useState<OfferingDraft>(start);
  const [errors, setErrors] = useState<OfferingErrors>({});
  const [scheduleErrors, setScheduleErrors] = useState<ScheduleErrors>({});
  const [customErrors, setCustomErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [picture, setPicture] = useState(() => pictureOfOffering(mode.kind === 'edit' ? mode.offering : null));
  const [preparing, setPreparing] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const set = <K extends keyof OfferingDraft>(key: K, value: OfferingDraft[K]) => setDraft(d => ({ ...d, [key]: value }));
  const text = (key: keyof OfferingDraft) => (e: { target: { value: string } }) => set(key, e.target.value as never);

  // Number suggestion; a new offering follows the suggestion until someone types their own number.
  const suggestion = suggestedNumber(draft, data, base?.id);
  const lastAuto = useRef(start.number);
  useEffect(() => {
    if (base || suggestion.number === null) return;
    const previous = lastAuto.current;
    const next = suggestion.number;
    setDraft(d => (d.number === previous ? { ...d, number: next } : d));
    lastAuto.current = next;
  }, [base, suggestion.number]);

  // After a refused save, put the cursor on the first box with a problem.
  useEffect(() => {
    if (attempt === 0) return;
    const target = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
      ?? formRef.current?.querySelector<HTMLElement>('[data-form-error]');
    target?.focus();
  }, [attempt]);

  const termId = draft.termId || null;
  const clash = draft.number.trim() !== '' && numberTaken(draft.number, termId, data.offerings, base?.id);
  const enrolled = base ? data.enrolledCount(base.id) : 0;
  const capacityNow = Number(draft.capacity.trim());
  const belowEnrolled = base !== null && draft.capacity.trim() !== '' && Number.isInteger(capacityNow) && capacityNow < enrolled;

  const venue = data.venues.find(v => v.id === draft.venueId) ?? null;
  const roomTooSmall = venue?.capacity && Number.isInteger(capacityNow) && capacityNow > venue.capacity ? venue.capacity : null;
  const preview = scheduleFromDraft(draft.schedule).schedule;
  const candidate = useMemo<Offering | null>(() => (preview && draft.venueId
    ? { ...(base ?? {}), id: base?.id ?? '__new__', number: draft.number, title: draft.title || 'This offering', status: draft.status, venueId: draft.venueId, schedule: preview } as Offering
    : null), [preview && JSON.stringify(preview), draft.venueId, draft.number, draft.title, draft.status, base]);

  const rules = settings?.registration ?? null;
  const showDeadline = rules?.deadlineMode === 'per-offering' || (base !== null && base.registrationCloses !== undefined);
  const ruleText = (() => {
    if (!rules || rules.deadlineMode === 'none') return 'Follow the school’s rule: no deadline';
    if (rules.deadlineMode === 'term') return 'Follow the term’s registration deadline';
    const first = preview ? firstSessionDate(preview) : null;
    const days = Math.max(0, rules.daysBeforeFirstSession);
    const when = first ? ` (${formatShortDate(addDays(first, -days))})` : '';
    return `Follow the school’s rule: close ${days} day${days === 1 ? '' : 's'} before the first meeting${when}`;
  })();

  const firstPresenter = data.presenters.find(p => p.id === draft.presenterIds[0]);
  const statusChoices: OfferingStatus[] = base ? [base.status, ...STATUS_NEXT[base.status]] : ['draft', 'published'];
  const dirty = draftChanged(draft, start) || !!picture.file || picture.attachmentId !== (base?.imageAttachmentId ?? null);

  const doSave = async () => {
    const result = offeringFromDraft(draft, { customDefs, offerings: data.offerings, existing: base });
    if (!result.record) return;
    const record = result.record;
    setSaving(true);
    setFormError(null);
    setConflict(false);
    let isConflict = false;
    const statusChanged = base !== null && base.status !== record.status;
    const out = await save(async () => {
      try {
        if (base) {
          const saved = await saveWithPicture(store, picture, { purpose: 'image', offeringId: base.id }, base.imageAttachmentId,
            at => store.collection('offerings').update(base.id, { ...record, ...pictureFields(at, base) }, { expectedVersion: base.version }));
          await recordAudit(store, user, {
            action: 'update', collection: 'offerings', recordId: saved.id,
            summary: `Edited offering ${offeringLabel(saved)}${statusChanged ? ` (${statusChangeText(base.status, saved.status)})` : ''}.`,
          });
          return saved;
        }
        const saved = await saveWithPicture(store, picture, { purpose: 'image' }, null,
          at => store.collection('offerings').insert({ ...record, ...pictureFields(at, null) }));
        await recordAudit(store, user, {
          action: 'create', collection: 'offerings', recordId: saved.id, summary: `Added offering ${offeringLabel(saved)}.`,
        });
        return saved;
      } catch (e) {
        isConflict = e instanceof ConflictError;
        throw e;
      }
    }, saved => (base ? `Saved the changes to ${offeringLabel(saved)}.` : `Added ${offeringLabel(saved)}.`));
    setSaving(false);
    if (out.ok && out.value) {
      const kept = base ? notCleared(record, out.value) : [];
      if (kept.length) {
        toast.info(`Saved, but this kind of storage could not clear ${kept.join(' or ')}; it is unchanged. `
          + 'Choose another setting for it instead.');
      }
      onSaved?.(out.value);
      onClose();
      return;
    }
    setConflict(isConflict);
    setFormError(out.error ?? 'Nothing was saved.');
    setAttempt(n => n + 1);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const result = offeringFromDraft(draft, { customDefs, offerings: data.offerings, existing: base });
    setErrors(result.errors);
    setScheduleErrors(result.scheduleErrors);
    setCustomErrors(result.customErrors);
    if (!result.record) {
      setFormError(null);
      setAttempt(n => n + 1);
      return;
    }
    if (base && base.status !== 'cancelled' && result.record.status === 'cancelled' && enrolled > 0) {
      setConfirmCancel(true);
      return;
    }
    void doSave();
  };

  const reload = async () => {
    if (!base) return;
    const latest = await store.collection('offerings').get(base.id).catch(() => null);
    if (!latest) {
      setFormError('This offering could not be loaded again. It may have been deleted by someone else. Close this window.');
      return;
    }
    const fresh = draftFromOffering(latest, customDefs);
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

  const title = base ? `Edit ${offeringLabel(base)}` : 'Add an offering';
  const errorCount = Object.keys(errors).length + Object.keys(scheduleErrors).length + Object.keys(customErrors).length;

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
            <button type="submit" form={formId} className="btn-primary" disabled={saving || preparing}>
              {saving ? 'Saving…' : preparing ? 'Preparing the picture…' : base ? 'Save changes' : 'Add offering'}
            </button>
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
              <Notice tone="danger" title="This offering was not saved.">{formError}</Notice>
            </div>
          )}
          {attempt > 0 && errorCount > 0 && !formError && (
            <div role="alert" className="text-base font-semibold text-red-800">
              Please fix the {errorCount === 1 ? 'box' : `${errorCount} boxes`} marked in red, then save again.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <SelectField label="Term" value={draft.termId} onChange={text('termId')} error={errors.termId}>
              <option value="">Not in a term</option>
              {termsByTime(data.terms).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </SelectField>
            <SelectField label="Kind of offering" value={draft.kind} onChange={text('kind')} error={errors.kind}>
              {!draft.kind && <option value="">Choose…</option>}
              {kinds.map(k => <option key={k.key} value={k.key}>{k.label}</option>)}
              {draft.kind && !kinds.some(k => k.key === draft.kind) && <option value={draft.kind}>{draft.kind}</option>}
            </SelectField>
            <div>
              <TextField
                label="Number"
                optional
                help="The catalog number, such as 105."
                value={draft.number}
                onChange={text('number')}
                error={errors.number}
                autoComplete="off"
              />
              {suggestion.number && suggestion.number !== draft.number.trim() && (
                <p className="text-base text-gray-800 mt-1">
                  Next free number{suggestion.series ? ` in “${suggestion.series.name}”` : ''}: <strong>{suggestion.number}</strong>{' '}
                  <button type="button" className="btn-ghost" onClick={() => set('number', suggestion.number ?? '')}>Use {suggestion.number}</button>
                </p>
              )}
              {suggestion.series && suggestion.number === null && (
                <p className="text-base text-gray-800 mt-1">The “{suggestion.series.name}” series has no free numbers left in this term.</p>
              )}
              {clash && !errors.number && (
                <p role="alert" className="field-error">
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Another offering in this term already has number {draft.number.trim()}.
                </p>
              )}
            </div>
          </div>

          <TextField label="Title" value={draft.title} onChange={text('title')} error={errors.title} autoComplete="off" data-autofocus />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <TextField className="sm:col-span-2" label="Subtitle" optional value={draft.subtitle} onChange={text('subtitle')} autoComplete="off" />
            <div>
              <TextField label="Category" optional help="For example Arts or History." value={draft.category} onChange={text('category')} list={`${formId}-categories`} autoComplete="off" />
              <datalist id={`${formId}-categories`}>{(settings?.categories ?? []).map(c => <option key={c} value={c} />)}</datalist>
            </div>
          </div>
          <SelectField label="Status" className="max-w-md" value={draft.status} onChange={text('status')}
            help={base ? undefined : 'A draft is not shown to the public. Publish it when it is ready.'}>
            {statusChoices.map(s => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
          </SelectField>
          {base && draft.status === 'cancelled' && base.status !== 'cancelled' && enrolled > 0 && <EnrolledWarning enrolled={enrolled} />}

          <TextAreaField label="Description" optional rows={5} value={draft.description} onChange={text('description')} />
          <TextAreaField label="Short catalog text" optional help="A sentence or two for the catalog and posters. If blank, the description is used." value={draft.catalogBlurb} onChange={text('catalogBlurb')} />

          <PresenterPicker presenters={data.presenters} selected={draft.presenterIds} onChange={ids => set('presenterIds', ids)} />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <SelectField label="Host" optional help="The organization or person hosting it." value={draft.hostId} onChange={text('hostId')}>
              <option value="">No host</option>
              {data.hosts.filter(h => h.active || h.id === draft.hostId).map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
            </SelectField>
            <SelectField label="Venue" optional value={draft.venueId} onChange={text('venueId')}>
              <option value="">No venue yet</option>
              {data.venues.filter(v => v.active || v.id === draft.venueId).map(v => (
                <option key={v.id} value={v.id}>{v.name}{v.room ? `, ${v.room}` : ''}</option>
              ))}
            </SelectField>
            <TextField label="Where to go" optional help="For example “Meet at the front gate”." value={draft.locationNote} onChange={text('locationNote')} autoComplete="off" />
          </div>

          <ScheduleEditor draft={draft.schedule} onChange={s => set('schedule', s)} errors={scheduleErrors} daysOff={settings?.daysOff} />
          <TopicsEditor schedule={preview} topics={draft.topics} onChange={t => set('topics', t)} />

          <RoomClashNotice candidate={candidate} offerings={data.offerings}
            advice="You can still save; change the venue or the time if this is a mistake." />

          <fieldset className="border border-gray-300 rounded-xl p-4">
            <legend className="px-1 text-base font-semibold text-gray-900">Seats and money</legend>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <TextField label="Most people who can enroll" optional help="Leave blank for no limit." inputMode="numeric" autoComplete="off" value={draft.capacity} onChange={text('capacity')} error={errors.capacity} />
                {belowEnrolled && <p className="text-base text-amber-900 mt-1">{enrolled} people are already enrolled, more than this limit. Nobody is removed; new registrations will wait.</p>}
                {roomTooSmall && <p className="text-base text-amber-900 mt-1">The venue holds {roomTooSmall} people.</p>}
              </div>
              <TextField label="Fewest people it is held for" optional help="Leave blank if it is held anyway." inputMode="numeric" autoComplete="off" value={draft.minimum} onChange={text('minimum')} error={errors.minimum} />
              <MoneyField label="Fee" help="Enter 0 if it is free." value={draft.fee} onChange={text('fee')} error={errors.fee} />
              <MoneyField label="Member fee" optional help="Leave blank to charge members the same fee." value={draft.memberFee} onChange={text('memberFee')} error={errors.memberFee} />
              <MoneyField label="Price at the door" optional help="Leave blank if people cannot pay at the door." value={draft.doorPrice} onChange={text('doorPrice')} error={errors.doorPrice} />
              <div>
                <MoneyField label="Presenter’s fee" optional help="What the presenter will be paid. Once a presenter fee is recorded under Expenses, that amount is used instead." value={draft.presenterFee} onChange={text('presenterFee')} error={errors.presenterFee} />
                {firstPresenter && firstPresenter.defaultFeeCents > 0 && !draft.presenterFee.trim() && (
                  <button type="button" className="btn-ghost" onClick={() => set('presenterFee', centsToDecimal(firstPresenter.defaultFeeCents))}>
                    Use {firstPresenter.name}&rsquo;s usual fee ({formatCents(firstPresenter.defaultFeeCents)})
                  </button>
                )}
              </div>
              <MoneyField label="Other costs" optional help="Room hire, materials and so on." value={draft.otherCost} onChange={text('otherCost')} error={errors.otherCost} />
            </div>
          </fieldset>

          {showDeadline && (
            <fieldset className="border border-gray-300 rounded-xl p-4 space-y-2">
              <legend className="px-1 text-base font-semibold text-gray-900">When registration closes</legend>
              {(['follow', 'date', 'none'] as const).map(m => (
                <label key={m} className="flex items-center gap-3 min-h-[44px] text-base cursor-pointer">
                  <input type="radio" name={`${formId}-closes`} className="checkbox rounded-full" checked={draft.closesMode === m} onChange={() => set('closesMode', m)} />
                  {m === 'follow' ? ruleText : m === 'date' ? 'Close on a date I choose' : 'No deadline for this offering'}
                </label>
              ))}
              {draft.closesMode === 'date' && (
                <TextField className="ml-9 max-w-xs" label="Last day to register" type="date" value={draft.closesOn} onChange={text('closesOn')} error={errors.closesOn} />
              )}
            </fieldset>
          )}

          <fieldset className="border border-gray-300 rounded-xl p-4">
            <legend className="px-1 text-base font-semibold text-gray-900">Catalog</legend>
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

          <CustomFieldInputs
            defs={customDefs}
            draft={draft.custom}
            onChange={(key, value) => setDraft(d => ({ ...d, custom: { ...d.custom, [key]: value } }))}
            errors={customErrors}
            idPrefix={formId}
          />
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
          <p>You have changed this offering but not saved it. If you close now, the changes are lost.</p>
        </ConfirmDialog>
      )}
      {confirmCancel && base && (
        <ConfirmDialog
          title={`Cancel ${offeringLabel(base)}?`}
          confirmLabel="Yes, cancel the offering"
          cancelLabel="Do not cancel it"
          destructive
          onConfirm={() => { setConfirmCancel(false); void doSave(); }}
          onCancel={() => setConfirmCancel(false)}
        >
          <p>{enrolled} {enrolled === 1 ? 'person is' : 'people are'} enrolled; they will need to be told.</p>
          <p>Schola does not send cancellation notices yet. Please contact each person yourself.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
