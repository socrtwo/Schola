/** Add or edit a host (an organization or person hosting offerings) or a venue (a room). */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { recordAudit } from '../../../core/audit';
import { ConflictError } from '../../../core/errors';
import type { Host, NewRecord, Venue } from '../../../core/model';
import { useAuth, useStore } from '../../../core/react';
import { isValidEmail } from '../../../core/text';
import { CheckboxField, ConfirmDialog, Modal, Notice, SelectField, TextAreaField, TextField, useSave } from '../../../ui';
import { parseWhole } from '../offerings/shared';

type Coll = 'hosts' | 'venues';

/**
 * Shared save logic for both forms: insert or update with the version the
 * person started from, audit entry, honest result, conflict detection.
 */
function useRecordSave<C extends Coll>(collection: C, noun: string) {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  return async (base: (C extends 'hosts' ? Host : Venue) | null, record: NewRecord<C extends 'hosts' ? Host : Venue>) => {
    let isConflict = false;
    const col = store.collection(collection) as unknown as {
      insert(r: typeof record): Promise<{ id: string; name: string }>;
      update(id: string, r: typeof record, o: { expectedVersion: number }): Promise<{ id: string; name: string }>;
    };
    const out = await save(async () => {
      try {
        const saved = base ? await col.update(base.id, record, { expectedVersion: base.version }) : await col.insert(record);
        await recordAudit(store, user, {
          action: base ? 'update' : 'create', collection, recordId: saved.id,
          summary: `${base ? 'Edited' : 'Added'} ${noun} ${saved.name}.`,
        });
        return saved;
      } catch (e) {
        isConflict = e instanceof ConflictError;
        throw e;
      }
    }, saved => (base ? `Saved the changes to ${saved.name}.` : `Added ${saved.name}.`));
    return { ...out, conflict: isConflict };
  };
}

function FormShell({ title, formId, saving, dirty, onClose, onSubmit, conflict, formError, onReload, children, submitLabel, formRef }: {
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

function useFocusFirstProblem(attempt: number) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (attempt === 0) return;
    (ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? ref.current?.querySelector<HTMLElement>('[data-form-error]'))?.focus();
  }, [attempt]);
  return ref;
}

// ── Hosts ────────────────────────────────────────────────────────────────────

interface HostDraft { name: string; kind: Host['kind']; contactName: string; email: string; phone: string; notes: string; active: boolean }
const hostDraft = (h: Host | null): HostDraft => ({
  name: h?.name ?? '', kind: h?.kind ?? 'organization', contactName: h?.contactName ?? '', email: h?.email ?? '',
  phone: h?.phone ?? '', notes: h?.notes ?? '', active: h?.active ?? true,
});

export function HostForm({ host, onClose }: { host: Host | null; onClose: () => void }) {
  const store = useStore();
  const formId = useId();
  const saveRecord = useRecordSave('hosts', 'host');
  const [base, setBase] = useState(host);
  const [start, setStart] = useState(() => hostDraft(host));
  const [d, setD] = useState(start);
  const [errors, setErrors] = useState<{ name?: string; email?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const formRef = useFocusFirstProblem(attempt);
  const text = (k: keyof HostDraft) => (e: { target: { value: string } }) => setD(x => ({ ...x, [k]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found: typeof errors = {};
    if (!d.name.trim()) found.name = 'Enter the host’s name.';
    if (d.email.trim() && !isValidEmail(d.email)) found.email = 'That email address does not look right. It should look like name@example.org.';
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length) { setAttempt(n => n + 1); return; }
    setSaving(true);
    const out = await saveRecord(base, {
      name: d.name.trim(), kind: d.kind, contactName: d.contactName.trim(), email: d.email.trim(), phone: d.phone.trim(),
      notes: d.notes.trim(), active: d.active,
    });
    setSaving(false);
    if (out.ok) { onClose(); return; }
    setConflict(out.conflict);
    setFormError(out.error ?? 'Nothing was saved.');
    setAttempt(n => n + 1);
  };
  const reload = async () => {
    if (!base) return;
    const latest = await store.collection('hosts').get(base.id).catch(() => null);
    if (!latest) { setConflict(false); setFormError('This host could not be loaded again. It may have been deleted.'); return; }
    const fresh = hostDraft(latest);
    setBase(latest); setStart(fresh); setD(fresh); setConflict(false); setFormError(null);
  };

  return (
    <FormShell title={base ? `Edit ${base.name}` : 'Add a host'} formId={formId} saving={saving} dirty={JSON.stringify(d) !== JSON.stringify(start)}
      onClose={onClose} onSubmit={submit} conflict={conflict} formError={formError} onReload={reload} submitLabel={base ? 'Save changes' : 'Add host'} formRef={formRef}>
      <TextField label="Name" value={d.name} onChange={text('name')} error={errors.name} autoComplete="off" data-autofocus />
      <SelectField label="This host is" value={d.kind} onChange={text('kind')}>
        <option value="organization">An organization</option>
        <option value="person">A person</option>
      </SelectField>
      <TextField label="Contact person" optional value={d.contactName} onChange={text('contactName')} autoComplete="off" />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <TextField label="Email" optional type="email" value={d.email} onChange={text('email')} error={errors.email} autoComplete="off" />
        <TextField label="Phone" optional type="tel" value={d.phone} onChange={text('phone')} autoComplete="off" />
      </div>
      <TextAreaField label="Notes" optional value={d.notes} onChange={text('notes')} />
      <CheckboxField label="Active" help="Untick to stop offering this host for new offerings." checked={d.active} onChange={e => setD(x => ({ ...x, active: e.target.checked }))} />
    </FormShell>
  );
}

// ── Venues ───────────────────────────────────────────────────────────────────

interface VenueDraft {
  name: string; room: string; street: string; city: string; state: string; zip: string; capacity: string;
  accessibilityNotes: string; directions: string; active: boolean;
}
const venueDraft = (v: Venue | null): VenueDraft => ({
  name: v?.name ?? '', room: v?.room ?? '', street: v?.street ?? '', city: v?.city ?? '', state: v?.state ?? '', zip: v?.zip ?? '',
  capacity: v?.capacity === null || v?.capacity === undefined ? '' : String(v.capacity),
  accessibilityNotes: v?.accessibilityNotes ?? '', directions: v?.directions ?? '', active: v?.active ?? true,
});

export function VenueForm({ venue, onClose }: { venue: Venue | null; onClose: () => void }) {
  const store = useStore();
  const formId = useId();
  const saveRecord = useRecordSave('venues', 'venue');
  const [base, setBase] = useState(venue);
  const [start, setStart] = useState(() => venueDraft(venue));
  const [d, setD] = useState(start);
  const [errors, setErrors] = useState<{ name?: string; capacity?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const formRef = useFocusFirstProblem(attempt);
  const text = (k: keyof VenueDraft) => (e: { target: { value: string } }) => setD(x => ({ ...x, [k]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found: typeof errors = {};
    if (!d.name.trim()) found.name = 'Enter the venue’s name.';
    let capacity: number | null = null;
    if (d.capacity.trim()) {
      const n = parseWhole(d.capacity);
      if (n === null || n < 1) found.capacity = 'Enter how many people the room holds, a whole number such as 40, or leave it blank.';
      else capacity = n;
    }
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length) { setAttempt(n => n + 1); return; }
    setSaving(true);
    const out = await saveRecord(base, {
      name: d.name.trim(), room: d.room.trim(), street: d.street.trim(), city: d.city.trim(), state: d.state.trim(), zip: d.zip.trim(),
      capacity, accessibilityNotes: d.accessibilityNotes.trim(), directions: d.directions.trim(), active: d.active,
    });
    setSaving(false);
    if (out.ok) { onClose(); return; }
    setConflict(out.conflict);
    setFormError(out.error ?? 'Nothing was saved.');
    setAttempt(n => n + 1);
  };
  const reload = async () => {
    if (!base) return;
    const latest = await store.collection('venues').get(base.id).catch(() => null);
    if (!latest) { setConflict(false); setFormError('This venue could not be loaded again. It may have been deleted.'); return; }
    const fresh = venueDraft(latest);
    setBase(latest); setStart(fresh); setD(fresh); setConflict(false); setFormError(null);
  };

  return (
    <FormShell title={base ? `Edit ${base.name}` : 'Add a venue'} formId={formId} saving={saving} dirty={JSON.stringify(d) !== JSON.stringify(start)}
      onClose={onClose} onSubmit={submit} conflict={conflict} formError={formError} onReload={reload} submitLabel={base ? 'Save changes' : 'Add venue'} formRef={formRef}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <TextField label="Name" help="The building or place." value={d.name} onChange={text('name')} error={errors.name} autoComplete="off" data-autofocus />
        <TextField label="Room" optional help="Each room is its own venue, so room clashes can be found." value={d.room} onChange={text('room')} autoComplete="off" />
        <TextField className="sm:col-span-2" label="Street address" optional value={d.street} onChange={text('street')} autoComplete="off" />
        <TextField label="City" optional value={d.city} onChange={text('city')} autoComplete="off" />
        <div className="grid grid-cols-2 gap-4">
          <TextField label="State" optional value={d.state} onChange={text('state')} autoComplete="off" />
          <TextField label="ZIP code" optional value={d.zip} onChange={text('zip')} autoComplete="off" />
        </div>
        <TextField label="How many people it holds" optional help="Leave blank if you do not know." inputMode="numeric" value={d.capacity} onChange={text('capacity')} error={errors.capacity} autoComplete="off" />
      </div>
      <TextAreaField label="Accessibility" optional help="Step-free entrance, lift, hearing loop, accessible restrooms, parking…" value={d.accessibilityNotes} onChange={text('accessibilityNotes')} />
      <TextAreaField label="Directions" optional value={d.directions} onChange={text('directions')} />
      <CheckboxField label="Active" help="Untick to stop offering this venue for new offerings." checked={d.active} onChange={e => setD(x => ({ ...x, active: e.target.checked }))} />
    </FormShell>
  );
}
