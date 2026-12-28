/**
 * Audit trail (#/admin/audit, permission audit.view): who changed what and
 * when, newest first, with filters, paging and a CSV download.
 */
import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, History } from 'lucide-react';
import { recordAudit } from '../../core/audit';
import { useAuth, usePermission, useQuery, useStore } from '../../core/react';
import { EmptyState, Notice, PageHeader, SelectField, TableBox, TextField } from '../../ui';
import { CSV_TYPE, useSaveFile } from '../../ui/download';
import {
  ACTION_LABELS, NO_FILTERS, auditCollections, auditCsv, auditFileName, auditPeople, collectionLabel, filterAudit,
  formatWhen, pageOf, whoLabel, type AuditAction, type AuditFilters,
} from './audit/filter';

export const AUDIT_PAGE_SIZE = 50;

export default function AuditLog() {
  const store = useStore();
  const { user } = useAuth();
  const saveFile = useSaveFile();
  const canExport = usePermission('data.export');
  const audit = useQuery('audit', { orderBy: [{ field: 'at', dir: 'desc' }] });
  const [filters, setFilters] = useState<AuditFilters>(NO_FILTERS);
  const [page, setPage] = useState(1);

  const people = useMemo(() => auditPeople(audit.data), [audit.data]);
  const collections = useMemo(() => auditCollections(audit.data), [audit.data]);
  const matching = useMemo(() => filterAudit(audit.data, filters), [audit.data, filters]);
  const shown = pageOf(matching, page, AUDIT_PAGE_SIZE);
  const filtered = filters !== NO_FILTERS && JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);
  const rangeBackwards = !!filters.from && !!filters.to && filters.from > filters.to;

  const set = <K extends keyof AuditFilters>(key: K, value: AuditFilters[K]) => {
    setFilters(f => ({ ...f, [key]: value }));
    setPage(1);
  };

  const exportCsv = async () => {
    const name = auditFileName();
    const saved = await saveFile(name, auditCsv(matching), CSV_TYPE, {
      done: `Your browser is saving ${name} (usually in your Downloads folder).`,
      failed: 'This device did not let Schola make the file. Nothing was downloaded.',
    });
    if (!saved) return;
    await recordAudit(store, user, {
      action: 'export', collection: 'audit',
      summary: `Downloaded ${matching.length} audit trail ${matching.length === 1 ? 'entry' : 'entries'} as a CSV file${filtered ? ' (filtered)' : ''}.`,
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit trail"
        description="A record of who added, changed or removed things, and when. Newest first."
        actions={canExport && (
          <button type="button" className="btn-secondary" onClick={() => void exportCsv()} disabled={audit.loading || matching.length === 0}>
            <Download className="w-5 h-5" aria-hidden="true" /> Download as CSV
          </button>
        )}
      />

      <form className="card grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Filter the audit trail" onSubmit={e => e.preventDefault()}>
        <SelectField label="What happened" value={filters.action} onChange={e => set('action', e.target.value as AuditAction | '')}>
          <option value="">Anything</option>
          {(Object.keys(ACTION_LABELS) as AuditAction[]).map(a => <option key={a} value={a}>{ACTION_LABELS[a]}</option>)}
        </SelectField>
        <SelectField label="Area" value={filters.collection} onChange={e => set('collection', e.target.value)}>
          <option value="">All areas</option>
          {collections.map(c => <option key={c} value={c}>{collectionLabel(c)}</option>)}
        </SelectField>
        <SelectField label="Who" value={filters.user} onChange={e => set('user', e.target.value)}>
          <option value="">Everyone</option>
          {people.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
        </SelectField>
        <TextField label="From" type="date" required={false} value={filters.from} onChange={e => set('from', e.target.value)} />
        <TextField label="To" type="date" required={false} value={filters.to} onChange={e => set('to', e.target.value)}
          error={rangeBackwards ? 'This is before the "From" date.' : null} />
        <div className="flex items-end">
          <button type="button" className="btn-secondary" disabled={!filtered} onClick={() => { setFilters(NO_FILTERS); setPage(1); }}>
            Clear filters
          </button>
        </div>
      </form>

      {audit.error && <Notice tone="danger" title="The audit trail could not be loaded">{audit.error}</Notice>}

      {audit.loading ? (
        <p role="status" className="text-base text-gray-700">Loading…</p>
      ) : audit.data.length === 0 ? (
        <EmptyState icon={<History className="w-10 h-10" />} title="Nothing has been recorded yet">
          Changes to people, registrations, money, settings and accounts will be listed here.
        </EmptyState>
      ) : matching.length === 0 ? (
        <EmptyState icon={<History className="w-10 h-10" />} title="No entries match these filters"
          action={<button type="button" className="btn-secondary" onClick={() => { setFilters(NO_FILTERS); setPage(1); }}>Clear filters</button>}>
          Try a wider date range or fewer filters.
        </EmptyState>
      ) : (
        <section aria-labelledby="audit-results" className="space-y-3">
          <h2 id="audit-results" className="text-base font-semibold text-gray-800" aria-live="polite">
            Showing {shown.first}–{shown.last} of {shown.total} {shown.total === 1 ? 'entry' : 'entries'}
          </h2>
          <TableBox className="card p-0">
            <table className="min-w-full text-left">
              <caption className="sr-only">Audit trail entries, newest first</caption>
              <thead className="bg-gray-50">
                <tr>
                  <th scope="col" className="px-4 py-3 text-base font-semibold text-gray-900">When</th>
                  <th scope="col" className="px-4 py-3 text-base font-semibold text-gray-900">Who</th>
                  <th scope="col" className="px-4 py-3 text-base font-semibold text-gray-900">What happened</th>
                  <th scope="col" className="px-4 py-3 text-base font-semibold text-gray-900">Details</th>
                </tr>
              </thead>
              <tbody>
                {shown.items.map(e => (
                  <tr key={e.id} className="border-t border-gray-200 align-top">
                    <td className="px-4 py-3 text-base text-gray-900 whitespace-nowrap">{formatWhen(e.at)}</td>
                    <td className="px-4 py-3 text-base text-gray-900">{whoLabel(e)}</td>
                    <td className="px-4 py-3 text-base text-gray-900">
                      {ACTION_LABELS[e.action] ?? e.action}
                      {e.collection && <span className="block text-sm text-gray-700">{collectionLabel(e.collection)}</span>}
                    </td>
                    <td className="px-4 py-3 text-base text-gray-800 min-w-[16rem]">{e.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableBox>
          {shown.pages > 1 && (
            <nav aria-label="Pages of the audit trail" className="flex flex-wrap items-center gap-3">
              <button type="button" className="btn-secondary" disabled={shown.page <= 1} onClick={() => setPage(shown.page - 1)}>
                <ChevronLeft className="w-5 h-5" aria-hidden="true" /> Newer
              </button>
              <span className="text-base text-gray-800">Page {shown.page} of {shown.pages}</span>
              <button type="button" className="btn-secondary" disabled={shown.page >= shown.pages} onClick={() => setPage(shown.page + 1)}>
                Older <ChevronRight className="w-5 h-5" aria-hidden="true" />
              </button>
            </nav>
          )}
        </section>
      )}
    </div>
  );
}
