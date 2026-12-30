/**
 * Offerings (#/admin/offerings): every lecture, workshop, course, performance
 * and trip in a term, with search and filters, and the forms to add, edit,
 * publish, cancel, copy and export them. Catalog editors, who may not change
 * offerings otherwise, get a form for the catalog text and pictures only.
 */
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BookOpen, CopyPlus, Plus, Search } from 'lucide-react';
import type { Offering, OfferingStatus } from '../../core/model';
import { formatCents } from '../../core/money';
import { compareOfferingNumbers } from '../../core/offeringGrid';
import { useAuth, usePermission, useQuery, useSettings, useStore } from '../../core/react';
import { withinKinds } from '../../core/catalog/limits';
import { useCatalogLimits } from '../../core/catalog/useLimits';
import { normalizeName } from '../../core/text';
import { termsByTime } from '../../core/termOrder';
import { ConfirmDialog, EmptyState, Notice, PageHeader, SelectField, TableBox, useSave } from '../../ui';
import { deleteOffering, offeringLabel } from './offerings/actions';
import { CatalogTextForm } from './offerings/CatalogTextForm';
import { CopyDialog } from './offerings/CopyDialog';
import { CopyTermDialog } from './offerings/CopyTermDialog';
import { GridExportButton } from './offerings/GridExport';
import { OfferingDetails } from './offerings/OfferingDetails';
import { OfferingForm, type OfferingFormData, type OfferingFormMode } from './offerings/OfferingForm';
import {
  datesText, defaultTermId, kindLabel, seesOnlyOwnOfferings, STATUS_BADGE, STATUS_SHORT, TERM_ALL, TERM_NONE,
  visibleOfferings,
} from './offerings/shared';
import { StatusDialog } from './offerings/StatusDialog';

type Dialog =
  | { kind: 'form'; mode: OfferingFormMode }
  | { kind: 'status'; offering: Offering }
  | { kind: 'copy'; offering: Offering }
  | { kind: 'copy-term' }
  | { kind: 'details'; offering: Offering }
  | { kind: 'catalog'; offering: Offering }
  | { kind: 'delete'; offering: Offering };

export default function Offerings() {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const canEdit = usePermission('offerings.edit');
  // The catalog editor: the catalog text and pictures of an offering only (CatalogTextForm).
  const canEditCatalog = usePermission('catalog.edit');
  const canEditCatalogDetails = usePermission('catalog.details.edit');
  // An administrator can limit a catalog editor to some kinds of offerings.
  const { limits: catalogLimits, loading: limitsLoading } = useCatalogLimits();
  // Online, the database hides enrollments from other roles, so a count of 0 would be wrong for them.
  const seesRegistrations = usePermission('registrations.view');
  const seesRosters = usePermission('rosters.view');
  const canExport = usePermission('reports.export');

  const settingsQ = useSettings();
  const termsQ = useQuery('terms');
  const offeringsQ = useQuery('offerings');
  const seriesQ = useQuery('series');
  const presentersQ = useQuery('presenters');
  const hostsQ = useQuery('hosts');
  const venuesQ = useQuery('venues');
  const enrollmentsQ = useQuery('enrollments', { where: { status: 'enrolled' } });

  const settings = settingsQ.data;
  const terms = useMemo(() => termsByTime(termsQ.data), [termsQ.data]);
  // ?find=…&term=… opens the page on certain offerings, e.g. from "Things to check".
  const [params] = useSearchParams();
  const [termChoice, setTermChoice] = useState<string | null>(params.get('term') ?? (params.get('find') ? TERM_ALL : null));
  const [search, setSearch] = useState(params.get('find') ?? '');
  const [kind, setKind] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState<'' | OfferingStatus>('');
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const termValue = termChoice ?? defaultTermId(settings, terms) ?? TERM_ALL;
  const termName = termValue === TERM_ALL ? null : termValue === TERM_NONE ? 'not in a term' : terms.find(t => t.id === termValue)?.name ?? null;

  const enrolledBy = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of enrollmentsQ.data) m.set(e.offeringId, (m.get(e.offeringId) ?? 0) + 1);
    return m;
  }, [enrollmentsQ.data]);
  const presenterById = useMemo(() => new Map(presentersQ.data.map(p => [p.id, p])), [presentersQ.data]);

  const scoped = seesOnlyOwnOfferings(user);
  const mine = useMemo(() => visibleOfferings(offeringsQ.data, user), [offeringsQ.data, user]);
  const inTerm = useMemo(() => mine.filter(o => termValue === TERM_ALL
    || (termValue === TERM_NONE ? o.termId === null : o.termId === termValue)), [mine, termValue]);
  const categories = useMemo(
    () => [...new Set([...(settings?.categories ?? []), ...inTerm.map(o => o.category).filter(Boolean)])].sort(),
    [settings, inTerm],
  );
  const kinds = useMemo(() => {
    const known = settings?.offeringKinds ?? [];
    const extra = [...new Set(inTerm.map(o => o.kind))].filter(k => !known.some(x => x.key === k)).map(k => ({ key: k, label: k, recurring: false }));
    return [...known, ...extra];
  }, [settings, inTerm]);

  const shown = useMemo(() => {
    const q = normalizeName(search);
    return inTerm
      .filter(o => (status ? o.status === status : o.status !== 'archived'))
      .filter(o => !kind || o.kind === kind)
      .filter(o => !category || o.category === category)
      .filter(o => {
        if (!q) return true;
        const names = o.presenterIds.map(id => presenterById.get(id)?.name ?? '').join(' ');
        return normalizeName(`${o.number} ${o.title} ${o.subtitle ?? ''} ${o.description} ${o.category} ${names}`).includes(q);
      })
      .sort((a, b) => compareOfferingNumbers(a.number, b.number) || a.title.localeCompare(b.title));
  }, [inTerm, status, kind, category, search, presenterById]);

  const formData: OfferingFormData = {
    settings, terms, series: seriesQ.data, offerings: offeringsQ.data, presenters: presentersQ.data,
    hosts: hostsQ.data, venues: venuesQ.data, enrolledCount: id => enrolledBy.get(id) ?? 0,
  };
  const enrolledKnown = !enrollmentsQ.error && (seesRegistrations || seesRosters);
  const termForNew = termValue === TERM_ALL || termValue === TERM_NONE ? (termValue === TERM_NONE ? null : defaultTermId(settings, terms)) : termValue;

  const remove = async (o: Offering) => {
    const out = await save(() => deleteOffering(store, user, o), `Deleted ${offeringLabel(o)}.`);
    if (out.ok) setDialog(null);
  };

  const filtersOn = !!(search || kind || category || status);
  return (
    <div className="space-y-5">
      <PageHeader
        title="Offerings"
        description="Lectures, workshops, courses, performances and trips. Choose a term, then add or change offerings."
        actions={
          <>
            {canExport && <GridExportButton offerings={shown} label={termName} />}
            {canEdit && offeringsQ.data.length > 0 && terms.length > 0 && (
              <button type="button" className="btn-secondary" onClick={() => setDialog({ kind: 'copy-term' })}>
                <CopyPlus className="w-5 h-5" aria-hidden="true" />Copy a whole term
              </button>
            )}
            {canEdit && (
              <button type="button" className="btn-primary" onClick={() => setDialog({ kind: 'form', mode: { kind: 'add', termId: termForNew } })}>
                <Plus className="w-5 h-5" aria-hidden="true" />Add an offering
              </button>
            )}
          </>
        }
      />

      {scoped && !user?.presenterId && (
        <Notice tone="warning" title="Your account is not linked to a presenter.">
          You see only your own offerings, but your account has not been matched to a presenter record yet.
          Ask an administrator to link it on Users &amp; roles.
        </Notice>
      )}
      {scoped && user?.presenterId && <Notice>You are seeing only the offerings you present.</Notice>}
      {!canEdit && canEditCatalog && catalogLimits && (
        <Notice title="You may change some parts of the catalog">
          {catalogLimits.kinds.length
            ? `You can edit the catalog entries of: ${kinds.filter(k => catalogLimits.kinds.includes(k.key)).map(k => k.label).join(', ') || 'kinds that are not in this term'}. The others are here to read.`
            : 'The offerings are here to read. An administrator chose other parts of the catalog for you.'}
        </Notice>
      )}

      <div className="card grid grid-cols-[repeat(auto-fit,minmax(min(100%,9.5rem),1fr))] gap-4 print:hidden" role="search" aria-label="Find offerings">
        <SelectField label="Term" value={termValue} onChange={e => setTermChoice(e.target.value)}>
          {terms.map(t => <option key={t.id} value={t.id}>{t.name}{t.id === settings?.currentTermId ? ' (current)' : ''}</option>)}
          <option value={TERM_ALL}>All terms</option>
          {mine.some(o => o.termId === null) && <option value={TERM_NONE}>Not in a term</option>}
        </SelectField>
        <div className="lg:col-span-1">
          <label htmlFor="offerings-search" className="field-label">Search</label>
          <div className="relative">
            <Search className="w-5 h-5 text-gray-600 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input id="offerings-search" type="search" className="input pl-10" value={search} onChange={e => setSearch(e.target.value)}
              placeholder="Title, number or presenter" autoComplete="off" />
          </div>
        </div>
        <SelectField label="Kind" value={kind} onChange={e => setKind(e.target.value)}>
          <option value="">All kinds</option>
          {kinds.map(k => <option key={k.key} value={k.key}>{k.label}</option>)}
        </SelectField>
        <SelectField label="Category" value={category} onChange={e => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {categories.map(c => <option key={c} value={c}>{c}</option>)}
        </SelectField>
        <SelectField label="Status" value={status} onChange={e => setStatus(e.target.value as '' | OfferingStatus)}>
          <option value="">All but archived</option>
          {(['draft', 'published', 'cancelled', 'archived'] as const).map(s => <option key={s} value={s}>{STATUS_SHORT[s]}</option>)}
        </SelectField>
      </div>

      {offeringsQ.error && <Notice tone="danger" title="The offerings could not be loaded.">{offeringsQ.error}</Notice>}
      {offeringsQ.loading ? (
        <p role="status" className="text-base text-gray-800">Loading offerings…</p>
      ) : shown.length === 0 && !offeringsQ.error ? (
        <EmptyState
          icon={<BookOpen className="w-10 h-10" />}
          title={filtersOn ? 'No offerings match what you chose.' : `No offerings${termName ? ` in ${termName}` : ''} yet.`}
          action={filtersOn
            ? <button type="button" className="btn-secondary" onClick={() => { setSearch(''); setKind(''); setCategory(''); setStatus(''); }}>Clear the search and filters</button>
            : canEdit && <button type="button" className="btn-primary" onClick={() => setDialog({ kind: 'form', mode: { kind: 'add', termId: termForNew } })}>Add an offering</button>}
        >
          {!filtersOn && canEdit && 'Add the first one, or choose another term above.'}
        </EmptyState>
      ) : (
        <>
          <p className="text-base text-gray-800" aria-live="polite">
            {shown.length} offering{shown.length === 1 ? '' : 's'}{termName ? ` in ${termName}` : ''}, by number.
          </p>
          <TableBox className="card p-0">
            <table className="min-w-full text-base">
              <caption className="sr-only">Offerings{termName ? ` in ${termName}` : ''}</caption>
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  {['Number', 'Title', 'Kind', 'Dates', 'Presenters', 'Enrolled', 'Fee', 'Status'].map(h => (
                    <th key={h} scope="col" className="text-left text-base font-semibold text-gray-800 px-2.5 py-3">{h}</th>
                  ))}
                  <th scope="col" className="px-2.5 py-3"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {shown.map(o => {
                  const n = enrolledBy.get(o.id) ?? 0;
                  const full = o.capacity !== null && n >= o.capacity;
                  return (
                    <tr key={o.id} className="align-top">
                      <td className="px-2.5 py-3 font-semibold tabular-nums whitespace-nowrap">{o.number || '—'}</td>
                      <td data-main className="px-2.5 py-3 min-w-[10rem]">
                        <span className="font-semibold text-gray-900">{o.title}</span>
                        {o.category && <span className="block text-base text-gray-700">{o.category}</span>}
                      </td>
                      <td className="px-2.5 py-3">{kindLabel(o.kind, settings?.offeringKinds)}</td>
                      <td className="px-2.5 py-3 min-w-[7.5rem]">{datesText(o)}</td>
                      <td className="px-2.5 py-3">{o.presenterIds.map(id => presenterById.get(id)?.name).filter(Boolean).join(', ') || '—'}</td>
                      <td className="px-2.5 py-3 tabular-nums whitespace-nowrap">
                        {enrolledKnown ? (o.capacity === null ? `${n} (no limit)` : `${n} of ${o.capacity}`) : '—'}
                        {enrolledKnown && full && <span className="block text-base font-semibold text-amber-900">Full</span>}
                      </td>
                      <td className="px-2.5 py-3 tabular-nums whitespace-nowrap">{o.feeCents === 0 ? 'Free' : formatCents(o.feeCents)}</td>
                      <td className="px-2.5 py-3"><span className={`badge text-base ${STATUS_BADGE[o.status]}`}>{STATUS_SHORT[o.status]}</span></td>
                      <td className="px-2 py-1">
                        <div className="flex flex-wrap gap-1 justify-end">
                          {canEdit ? (
                            <>
                              <button type="button" className="btn-ghost" onClick={() => setDialog({ kind: 'form', mode: { kind: 'edit', offering: o } })}
                                aria-label={`Edit ${offeringLabel(o)}`}>Edit</button>
                              <button type="button" className="btn-ghost" onClick={() => setDialog({ kind: 'status', offering: o })}
                                aria-label={`Change the status of ${offeringLabel(o)}`}>Status</button>
                              <button type="button" className="btn-ghost" onClick={() => setDialog({ kind: 'copy', offering: o })}
                                aria-label={`Copy ${offeringLabel(o)} to another term`}>Copy</button>
                              {o.status === 'draft' && (
                                <button type="button" className="btn-ghost text-red-800" onClick={() => setDialog({ kind: 'delete', offering: o })}
                                  aria-label={`Delete ${offeringLabel(o)}`}>Delete</button>
                              )}
                            </>
                          ) : (
                            <>
                              {canEditCatalog && !limitsLoading && withinKinds(catalogLimits, o) && (
                                <button type="button" className="btn-ghost" onClick={() => setDialog({ kind: 'catalog', offering: o })}
                                  aria-label={`Edit the catalog ${canEditCatalogDetails ? 'entry' : 'text'} of ${offeringLabel(o)}`}>
                                  {canEditCatalogDetails ? 'Catalog entry' : 'Catalog text'}
                                </button>
                              )}
                              <button type="button" className="btn-ghost" onClick={() => setDialog({ kind: 'details', offering: o })}
                                aria-label={`Details of ${offeringLabel(o)}`}>Details</button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableBox>
        </>
      )}

      {dialog?.kind === 'form' && <OfferingForm mode={dialog.mode} data={formData} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'status' && (
        <StatusDialog offering={dialog.offering} enrolled={enrolledBy.get(dialog.offering.id) ?? 0} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'copy-term' && (
        <CopyTermDialog terms={terms} series={seriesQ.data} offerings={offeringsQ.data} fromTermId={termValue}
          onClose={() => setDialog(null)} onCopied={id => { setTermChoice(id); setSearch(''); setKind(''); setCategory(''); setStatus(''); }} />
      )}
      {dialog?.kind === 'copy' && (
        <CopyDialog offering={dialog.offering} terms={terms} series={seriesQ.data} offerings={offeringsQ.data} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'details' && (
        <OfferingDetails offering={dialog.offering} settings={settings} terms={terms} presenters={presentersQ.data}
          hosts={hostsQ.data} venues={venuesQ.data} enrolled={enrolledKnown ? enrolledBy.get(dialog.offering.id) ?? 0 : null}
          onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'catalog' && (
        <CatalogTextForm offering={dialog.offering} settings={settings} offerings={offeringsQ.data}
          enrolled={enrolledKnown ? enrolledBy.get(dialog.offering.id) ?? 0 : null} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'delete' && (
        <ConfirmDialog
          title={`Delete ${offeringLabel(dialog.offering)}?`}
          confirmLabel="Yes, delete it"
          cancelLabel="Keep it"
          destructive
          onConfirm={() => remove(dialog.offering)}
          onCancel={() => setDialog(null)}
        >
          <p>The draft is removed for good. If anyone has enrolled, paid or attended, it cannot be deleted; archive it instead.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
