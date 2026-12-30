/**
 * Presenters (#/admin/presenters): the people who teach, lecture and lead
 * trips, with biography, photo, contact details, usual fee, tax form and
 * the offerings they present.
 */
import { useMemo, useState } from 'react';
import { Mic, Plus, Search } from 'lucide-react';
import { recordAudit } from '../../core/audit';
import { DomainError } from '../../core/errors';
import type { Presenter } from '../../core/model';
import { formatCents } from '../../core/money';
import { useAuth, usePermission, useQuery, useSettings, useStore } from '../../core/react';
import { withinPresenters } from '../../core/catalog/limits';
import { useCatalogLimits } from '../../core/catalog/useLimits';
import { formatPhone, normalizeName } from '../../core/text';
import { CheckboxField, ConfirmDialog, EmptyState, Notice, PageHeader, TableBox, useSave } from '../../ui';
import { PresenterForm } from './presenters/PresenterForm';

export default function Presenters() {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const canEdit = usePermission('presenters.edit');
  // A catalog editor with limits corrects only the presenters of the offerings they look after.
  const { limits, loading: limitsLoading } = useCatalogLimits('presenters.edit');
  const whole = !limits && !limitsLoading;
  const settingsQ = useSettings();
  const presentersQ = useQuery('presenters');
  const offeringsQ = useQuery('offerings');
  const termsQ = useQuery('terms');
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<{ presenter: Presenter | null } | null>(null);
  const [deleting, setDeleting] = useState<Presenter | null>(null);

  const countBy = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of offeringsQ.data) for (const id of new Set(o.presenterIds)) m.set(id, (m.get(id) ?? 0) + 1);
    return m;
  }, [offeringsQ.data]);

  const shown = useMemo(() => {
    const q = normalizeName(search);
    return presentersQ.data
      .filter(p => showInactive || p.active)
      .filter(p => !q || normalizeName(`${p.name} ${p.sortName ?? ''} ${p.email ?? ''} ${p.bio}`).includes(q))
      .sort((a, b) => (a.sortName || a.name).localeCompare(b.sortName || b.name));
  }, [presentersQ.data, search, showInactive]);

  const remove = async (p: Presenter) => {
    const out = await save(async () => {
      const used = countBy.get(p.id) ?? 0;
      const paid = await store.collection('expenses').count({ where: { presenterId: p.id } });
      if (used || paid) {
        throw new DomainError('in-use', `${p.name} cannot be deleted because ${[
          used && `${used} offering${used === 1 ? ' lists' : 's list'} them`,
          paid && `${paid} expense${paid === 1 ? ' is' : 's are'} recorded for them`,
        ].filter(Boolean).join(' and ')}. Untick “Active” instead.`);
      }
      await store.collection('presenters').remove(p.id, { expectedVersion: p.version });
      await recordAudit(store, user, { action: 'delete', collection: 'presenters', recordId: p.id, summary: `Deleted presenter ${p.name}.` });
    }, `Deleted ${p.name}.`);
    if (out.ok) setDeleting(null);
  };

  if (!canEdit) {
    return (
      <div className="space-y-5">
        <PageHeader title="Presenters" />
        <Notice tone="warning">Your account is not allowed to manage presenters. Ask an administrator if you need to.</Notice>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Presenters"
        description="The people who teach, lecture and lead trips. Their biography and photo appear in the catalog."
        actions={whole && <button type="button" className="btn-primary" onClick={() => setEditing({ presenter: null })}><Plus className="w-5 h-5" aria-hidden="true" />Add a presenter</button>}
      />
      {limits && <Notice title="You may change some of the presenters">Those of the offerings an administrator chose for you. The others are here to read.</Notice>}
      <div className="card flex flex-col sm:flex-row sm:items-end gap-4">
        <div className="flex-1">
          <label htmlFor="presenters-search" className="field-label">Search</label>
          <div className="relative">
            <Search className="w-5 h-5 text-gray-600 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input id="presenters-search" type="search" className="input pl-10" value={search} onChange={e => setSearch(e.target.value)} placeholder="Name, email or biography" autoComplete="off" />
          </div>
        </div>
        <div className="sm:pb-2">
          <CheckboxField label="Show presenters who are no longer active" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} />
        </div>
      </div>

      {presentersQ.error && <Notice tone="danger" title="The presenters could not be loaded.">{presentersQ.error}</Notice>}
      {presentersQ.loading ? (
        <p role="status" className="text-base text-gray-800">Loading presenters…</p>
      ) : shown.length === 0 ? (
        <EmptyState icon={<Mic className="w-10 h-10" />} title={search ? 'No presenter matches your search.' : 'No presenters yet.'}
          action={!search && whole && <button type="button" className="btn-primary" onClick={() => setEditing({ presenter: null })}>Add a presenter</button>}>
          {!search && whole && 'Add the people who present your offerings. You can then choose them on each offering.'}
        </EmptyState>
      ) : (
        <TableBox className="card p-0">
          <table className="min-w-full text-base">
            <caption className="sr-only">Presenters</caption>
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                {['Name', 'Contact', 'Usual fee', 'W-9 on file', 'Offerings'].map(h => (
                  <th key={h} scope="col" className="text-left text-base font-semibold text-gray-800 px-4 py-3">{h}</th>
                ))}
                <th scope="col" className="px-4 py-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {shown.map(p => (
                <tr key={p.id} className="align-top">
                  <td className="px-4 py-3">
                    <span className="font-semibold text-gray-900">{p.name}</span>
                    {!p.active && <span className="block text-base text-gray-700">No longer active</span>}
                  </td>
                  <td className="px-4 py-3">
                    {p.email && <span className="block">{p.email}</span>}
                    {p.phone && <span className="block">{formatPhone(p.phone)}</span>}
                    {!p.email && !p.phone && '—'}
                  </td>
                  <td className="px-4 py-3 tabular-nums">{formatCents(p.defaultFeeCents)}</td>
                  <td className="px-4 py-3">{p.taxFormOnFile ? 'Yes' : <span className="font-semibold text-amber-900">Not yet</span>}</td>
                  <td className="px-4 py-3 tabular-nums">{countBy.get(p.id) ?? 0}</td>
                  <td className="px-2 py-1">
                    <div className="flex flex-wrap gap-1 justify-end">
                      {!limitsLoading && withinPresenters(limits, p.id, offeringsQ.data) && <button type="button" className="btn-ghost" onClick={() => setEditing({ presenter: p })} aria-label={`Edit ${p.name}`}>Edit</button>}
                      {whole && <button type="button" className="btn-ghost text-red-800" onClick={() => setDeleting(p)} aria-label={`Delete ${p.name}`}>Delete</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableBox>
      )}

      {editing && (
        <PresenterForm presenter={editing.presenter} settings={settingsQ.data} offerings={offeringsQ.data} terms={termsQ.data} onClose={() => setEditing(null)} />
      )}
      {deleting && (
        <ConfirmDialog title={`Delete ${deleting.name}?`} confirmLabel="Yes, delete" cancelLabel="Keep them" destructive
          onConfirm={() => remove(deleting)} onCancel={() => setDeleting(null)}>
          <p>Their record is removed for good. Presenters listed on an offering or paid through Expenses cannot be deleted; untick “Active” instead.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
