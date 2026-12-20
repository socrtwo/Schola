import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { newId } from '../../../core/ids';
import type { PolicyPage } from '../../../core/model';
import { hasErrors, validatePolicy, type FieldErrors } from '../../../core/settingsRules';
import { CheckboxField, ConfirmDialog, EmptyState, Modal, TextAreaField, TextField } from '../../../ui';
import type { SaveList } from './CustomFieldsEditor';
import { ErrorSummary } from './fields';

/** Renumbers `order` 1, 2, 3 … in the given sequence. */
function renumber(pages: PolicyPage[]): PolicyPage[] {
  return pages.map((p, i) => ({ ...p, order: i + 1 }));
}

/** Policy pages for the catalog (refunds, weather, accessibility…). Each change is saved at once. */
export function PoliciesEditor({ policies, onSave }: { policies: PolicyPage[]; onSave: SaveList<PolicyPage> }) {
  const sorted = [...policies].sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
  const [editing, setEditing] = useState<PolicyPage | null>(null);
  const [removing, setRemoving] = useState<PolicyPage | null>(null);
  const busy = useRef(false);

  const save = async (next: PolicyPage[], summary: string) => {
    if (busy.current) return false;
    busy.current = true;
    try { return await onSave(next, summary); } finally { busy.current = false; }
  };

  const move = (index: number, by: -1 | 1) => {
    const next = [...sorted];
    const [p] = next.splice(index, 1);
    next.splice(index + by, 0, p);
    void save(renumber(next), `Moved the policy "${p.title}" ${by < 0 ? 'up' : 'down'}`);
  };

  return (
    <div className="space-y-4">
      <p className="text-base text-gray-700">
        Pages such as refunds, bad weather, accessibility or privacy. Those marked for the catalog are printed in it,
        in this order.
      </p>
      {sorted.length === 0 ? (
        <EmptyState title="No policy pages yet">Add your refund policy, for example.</EmptyState>
      ) : (
        <ol className="space-y-3">
          {sorted.map((p, i) => (
            <li key={p.id} className="border border-gray-300 rounded-xl p-4 bg-white flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
              <div>
                <p className="text-lg font-semibold text-gray-900">{i + 1}. {p.title}</p>
                <p className="text-base text-gray-700">{p.includeInCatalog ? 'In the catalog' : 'Not in the catalog'}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-secondary" disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp className="w-5 h-5" aria-hidden="true" /> Up<span className="sr-only">: {p.title}</span>
                </button>
                <button type="button" className="btn-secondary" disabled={i === sorted.length - 1} onClick={() => move(i, 1)}>
                  <ArrowDown className="w-5 h-5" aria-hidden="true" /> Down<span className="sr-only">: {p.title}</span>
                </button>
                <button type="button" className="btn-secondary" onClick={() => setEditing({ ...p })}>
                  <Pencil className="w-5 h-5" aria-hidden="true" /> Edit{' '}<span className="sr-only">{p.title}</span>
                </button>
                <button type="button" className="btn-secondary" onClick={() => setRemoving(p)}>
                  <Trash2 className="w-5 h-5" aria-hidden="true" /> Remove{' '}<span className="sr-only">{p.title}</span>
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
      <button
        type="button"
        className="btn-primary"
        onClick={() => setEditing({ id: newId(), title: '', body: '', includeInCatalog: true, order: sorted.length + 1 })}
      >
        <Plus className="w-5 h-5" aria-hidden="true" /> Add a policy page
      </button>

      {editing && (
        <PolicyForm
          initial={editing}
          isNew={!policies.some(p => p.id === editing.id)}
          onCancel={() => setEditing(null)}
          onSubmit={async page => {
            const exists = policies.some(p => p.id === page.id);
            const next = exists ? policies.map(p => (p.id === page.id ? page : p)) : [...policies, page];
            const ok = await save(next, `${exists ? 'Changed' : 'Added'} the policy "${page.title}"`);
            if (ok) setEditing(null);
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          title={`Remove the policy "${removing.title}"?`}
          confirmLabel="Remove the policy"
          destructive
          onCancel={() => setRemoving(null)}
          onConfirm={async () => {
            const target = removing;
            const ok = await save(renumber(sorted.filter(p => p.id !== target.id)), `Removed the policy "${target.title}"`);
            if (ok) setRemoving(null);
          }}
        >
          <p>Its text will be deleted. Copy it somewhere first if you may need it again.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

function PolicyForm({ initial, isNew, onCancel, onSubmit }: {
  initial: PolicyPage;
  isNew: boolean;
  onCancel: () => void;
  onSubmit: (page: PolicyPage) => Promise<void>;
}) {
  const [page, setPage] = useState(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const final = { ...page, title: page.title.trim() };
    const e = validatePolicy(final);
    setErrors(e);
    if (hasErrors(e)) return;
    setBusy(true);
    try { await onSubmit(final); } finally { setBusy(false); }
  };
  return (
    <Modal
      title={isNew ? 'Add a policy page' : `Change "${initial.title}"`}
      onClose={onCancel}
      dismissible={!busy}
      size="xl"
      footer={(
        <>
          <button type="button" className="btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="button" className="btn-primary" onClick={submit} disabled={busy}>{busy ? 'Saving…' : 'Save policy'}</button>
        </>
      )}
    >
      <form noValidate className="space-y-4" onSubmit={e => { e.preventDefault(); void submit(); }}>
        <ErrorSummary errors={Object.values(errors)} />
        <TextField label="Title" data-autofocus value={page.title} onChange={e => setPage({ ...page, title: e.target.value })} error={errors.title} />
        <TextAreaField
          label="Text"
          help="Start a new paragraph with an empty line. A line starting with - becomes a bullet point."
          rows={12}
          value={page.body}
          onChange={e => setPage({ ...page, body: e.target.value })}
          error={errors.body}
        />
        <CheckboxField
          label="Print this page in the catalog"
          checked={page.includeInCatalog}
          onChange={e => setPage({ ...page, includeInCatalog: e.target.checked })}
        />
      </form>
    </Modal>
  );
}
