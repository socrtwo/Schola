import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { OfferingKind } from '../../../core/model';
import { keyFromLabel, type FieldErrors } from '../../../core/settingsRules';
import { CheckboxField, TextField } from '../../../ui';

/**
 * The kinds of offering (course, lecture…) and the subjects used to group
 * offerings in the catalog. A kind's key never changes once made, because
 * offerings and numbering series refer to it.
 */
export function KindsCategoriesEditor({ kinds, categories, onKinds, onCategories, kindErrors = {}, categoryErrors = {} }: {
  kinds: OfferingKind[];
  categories: string[];
  onKinds: (next: OfferingKind[]) => void;
  onCategories: (next: string[]) => void;
  kindErrors?: FieldErrors;
  categoryErrors?: FieldErrors;
}) {
  const [newKind, setNewKind] = useState('');
  const [newRecurring, setNewRecurring] = useState(false);
  const [newCategory, setNewCategory] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [addCatError, setAddCatError] = useState<string | null>(null);

  const setKind = (i: number, patch: Partial<OfferingKind>) => onKinds(kinds.map((k, j) => (j === i ? { ...k, ...patch } : k)));

  const addKind = () => {
    const label = newKind.trim();
    if (!label) { setAddError('Type the name of the new kind first.'); return; }
    if (kinds.some(k => k.label.trim().toLowerCase() === label.toLowerCase())) { setAddError('That kind is already listed.'); return; }
    onKinds([...kinds, { key: keyFromLabel(label, kinds.map(k => k.key)), label, recurring: newRecurring }]);
    setNewKind('');
    setNewRecurring(false);
    setAddError(null);
  };

  const addCategory = () => {
    const c = newCategory.trim();
    if (!c) { setAddCatError('Type the subject first.'); return; }
    if (categories.some(x => x.trim().toLowerCase() === c.toLowerCase())) { setAddCatError('That subject is already listed.'); return; }
    onCategories([...categories, c]);
    setNewCategory('');
    setAddCatError(null);
  };

  return (
    <div className="space-y-8">
      <section aria-labelledby="kinds-heading" className="space-y-3">
        <h3 id="kinds-heading" className="text-xl font-semibold text-gray-900">Kinds of offering</h3>
        <p className="text-base text-gray-700">
          For example courses that meet several times, and one-time lectures or trips. Removing a kind does not change
          offerings that already use it.
        </p>
        {kindErrors.list && <p role="alert" className="field-error">{kindErrors.list}</p>}
        <ul className="space-y-3">
          {kinds.map((k, i) => (
            <li key={k.key + i} className="border border-gray-300 rounded-xl p-4 space-y-3 bg-white">
              <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
                <TextField
                  className="flex-1"
                  label={`Kind ${i + 1}: name`}
                  value={k.label}
                  onChange={e => setKind(i, { label: e.target.value })}
                  error={kindErrors[`${i}.label`] ?? kindErrors[`${i}.key`]}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => onKinds(kinds.filter((_, j) => j !== i))}
                  aria-label={`Remove the kind ${k.label || i + 1}`}
                >
                  <Trash2 className="w-5 h-5" aria-hidden="true" /> Remove
                </button>
              </div>
              <CheckboxField
                label="Meets more than once (like a course)"
                checked={k.recurring}
                onChange={e => setKind(i, { recurring: e.target.checked })}
              />
              <CheckboxField
                label="Show in color in the registration list"
                help="So that, for example, performances stand out among the lectures."
                checked={!!k.highlight}
                onChange={e => setKind(i, { highlight: e.target.checked || undefined })}
              />
            </li>
          ))}
        </ul>
        <div className="border border-dashed border-gray-400 rounded-xl p-4 space-y-3">
          <TextField
            label="Add a kind"
            optional
            help="For example Field trip or Discussion group."
            value={newKind}
            onChange={e => setNewKind(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addKind(); } }}
            error={addError}
          />
          <CheckboxField label="The new kind meets more than once" checked={newRecurring} onChange={e => setNewRecurring(e.target.checked)} />
          <button type="button" className="btn-secondary" onClick={addKind}>
            <Plus className="w-5 h-5" aria-hidden="true" /> Add this kind
          </button>
        </div>
      </section>

      <section aria-labelledby="categories-heading" className="space-y-3">
        <h3 id="categories-heading" className="text-xl font-semibold text-gray-900">Subjects</h3>
        <p className="text-base text-gray-700">Used to group offerings in the catalog, for example Arts or History.</p>
        <ul className="space-y-2">
          {categories.map((c, i) => (
            <li key={i} className="flex flex-col sm:flex-row gap-3 sm:items-end">
              <TextField
                className="flex-1"
                label={`Subject ${i + 1}`}
                value={c}
                onChange={e => onCategories(categories.map((x, j) => (j === i ? e.target.value : x)))}
                error={categoryErrors[String(i)]}
              />
              <button
                type="button"
                className="btn-secondary"
                onClick={() => onCategories(categories.filter((_, j) => j !== i))}
                aria-label={`Remove the subject ${c || i + 1}`}
              >
                <Trash2 className="w-5 h-5" aria-hidden="true" /> Remove
              </button>
            </li>
          ))}
        </ul>
        <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
          <TextField
            className="flex-1"
            label="Add a subject"
            optional
            value={newCategory}
            onChange={e => setNewCategory(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addCategory(); } }}
            error={addCatError}
          />
          <button type="button" className="btn-secondary" onClick={addCategory}>
            <Plus className="w-5 h-5" aria-hidden="true" /> Add this subject
          </button>
        </div>
      </section>
    </div>
  );
}
