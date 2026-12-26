/**
 * State and saving for a form about one record: add or change, with the
 * version the person started from, an audit entry, and an honest result.
 * Use with FormShell:
 *
 *   const f = useRecordForm({ collection: 'videos', noun: 'video', record, draft, check, build, nameOf: v => v.title, onClose });
 *   <FormShell {...f.shell}><TextField label="Title" value={f.d.title} onChange={f.text('title')} error={f.errors.title} />…
 */
import { useId, useState, type FormEvent } from 'react';
import { recordAudit } from '../../../core/audit';
import { ConflictError } from '../../../core/errors';
import type { CollectionName, NewRecord, RecordPatch, RecordTypes } from '../../../core/model';
import { useAuth, useStore } from '../../../core/react';
import { useSave } from '../../../ui';
import { useFocusFirstProblem } from './FormShell';

export type FieldErrors<D> = Partial<Record<keyof D, string>>;

export interface RecordFormOptions<K extends CollectionName, D extends object> {
  collection: K;
  /** "booking", for the title, the button and the messages. */
  noun: string;
  /** null = a new record. */
  record: RecordTypes[K] | null;
  draft: (record: RecordTypes[K] | null) => D;
  check: (draft: D) => FieldErrors<D>;
  /** The record to keep. In a change, a field set to undefined is removed. */
  build: (draft: D, base: RecordTypes[K] | null) => NewRecord<RecordTypes[K]> | RecordPatch<RecordTypes[K]>;
  nameOf: (record: RecordTypes[K]) => string;
  /** Left out of the audit entry and messages when the name itself is private. */
  private?: boolean;
  onClose: () => void;
}

export function useRecordForm<K extends CollectionName, D extends object>(o: RecordFormOptions<K, D>) {
  type R = RecordTypes[K];
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const formId = useId();
  const [base, setBase] = useState<R | null>(o.record);
  const [start, setStart] = useState<D>(() => o.draft(o.record));
  const [d, setD] = useState<D>(start);
  const [errors, setErrors] = useState<FieldErrors<D>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const formRef = useFocusFirstProblem(attempt);
  const named = (r: R) => (o.private ? `the ${o.noun}` : o.nameOf(r));

  const set = <F extends keyof D>(field: F, value: D[F]) => setD(x => ({ ...x, [field]: value }));
  const text = (field: keyof D) => (e: { target: { value: string } }) => setD(x => ({ ...x, [field]: e.target.value }));

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const found = Object.fromEntries(Object.entries(o.check(d)).filter(([, v]) => v)) as FieldErrors<D>;
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length) { setAttempt(n => n + 1); return; }
    setSaving(true);
    let isConflict = false;
    const out = await save(async () => {
      const col = store.collection(o.collection);
      try {
        const built = o.build(d, base);
        const saved = base
          ? await col.update(base.id, built as RecordPatch<R>, { expectedVersion: base.version })
          : await col.insert(Object.fromEntries(Object.entries(built).filter(([, v]) => v !== undefined)) as unknown as NewRecord<R>);
        await recordAudit(store, user, {
          action: base ? 'update' : 'create', collection: o.collection, recordId: saved.id,
          summary: o.private ? `${base ? 'Changed' : 'Added'} ${/^[aeiou]/.test(o.noun) ? 'an' : 'a'} ${o.noun}.` : `${base ? 'Changed' : 'Added'} the ${o.noun} ${o.nameOf(saved as R)}.`,
        });
        return saved as R;
      } catch (err) {
        isConflict = err instanceof ConflictError;
        throw err;
      }
    }, saved => (base ? `Saved the changes to ${named(saved)}.` : `Added ${named(saved)}.`));
    setSaving(false);
    if (out.ok) { o.onClose(); return; }
    setConflict(isConflict);
    setFormError(out.error ?? 'Nothing was saved.');
    setAttempt(n => n + 1);
  };

  const onReload = async () => {
    if (!base) return;
    const latest = await store.collection(o.collection).get(base.id).catch(() => null) as R | null;
    if (!latest) { setConflict(false); setFormError('This record could not be loaded again. It may have been deleted.'); return; }
    const fresh = o.draft(latest);
    setBase(latest); setStart(fresh); setD(fresh); setConflict(false); setFormError(null); setErrors({});
  };

  return {
    d, set, text, errors, base,
    shell: {
      title: base ? `Change ${named(base)}` : `Add ${/^[aeiou]/.test(o.noun) ? 'an' : 'a'} ${o.noun}`,
      formId, saving, dirty: JSON.stringify(d) !== JSON.stringify(start), onClose: o.onClose, onSubmit, conflict, formError, onReload,
      submitLabel: base ? 'Save changes' : `Add ${o.noun}`, formRef,
    },
  };
}
