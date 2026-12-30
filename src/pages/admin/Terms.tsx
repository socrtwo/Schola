/**
 * Terms & numbering (#/admin/terms, permission terms.edit): the school's terms
 * with their registration dates, the current term, and the numbering series
 * that suggest offering numbers.
 */
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Archive, CalendarPlus, Hash, Pencil, Plus, RotateCcw, Star, Trash2 } from 'lucide-react';
import { recordAudit } from '../../core/audit';
import type { NumberingSeries, Settings, Term } from '../../core/model';
import { SETTINGS_ID } from '../../core/model';
import { usePermission, useAuth, useQuery, useSettings, useStore } from '../../core/react';
import { formatShortDate } from '../../core/schedule';
import { localISODate } from '../../core/text';
import { inferQuarterNaming, nextTermDraft, termSystemLabel, type SeriesDraft } from '../../core/termTemplates';
import { termsByTime } from '../../core/termOrder';
import { ConfirmDialog, EmptyState, Notice, PageHeader, SelectField } from '../../ui';
import { useSaveWithConflict } from './settings/saving';
import { DaysOff } from './terms/DaysOff';
import { SeriesForm } from './terms/SeriesForm';
import { SeriesPreview } from './terms/SeriesFields';
import { SeriesWarnings } from './terms/SeriesWarnings';
import { TermForm } from './terms/TermForm';
import { TERM_STATUS_LABELS, type TermValues } from './terms/TermFields';

const termValues = (t: Term): TermValues => ({
  name: t.name, code: t.code, sequence: t.sequence, startDate: t.startDate, endDate: t.endDate,
  registrationOpens: t.registrationOpens, registrationCloses: t.registrationCloses, status: t.status, notes: t.notes,
});

const seriesValues = (s: NumberingSeries): SeriesDraft => ({
  name: s.name, pattern: s.pattern, start: s.start, end: s.end, kinds: [...s.kinds], perTerm: s.perTerm, active: s.active,
});

function dateRange(t: Pick<Term, 'startDate' | 'endDate'>): string {
  if (t.startDate && t.endDate) return `${formatShortDate(t.startDate)} to ${formatShortDate(t.endDate)}`;
  if (t.startDate) return `From ${formatShortDate(t.startDate)}`;
  if (t.endDate) return `Until ${formatShortDate(t.endDate)}`;
  return 'No dates yet';
}

function registrationText(t: Term, settings: Settings | null): string {
  const opens = t.registrationOpens ? `Registration opens ${formatShortDate(t.registrationOpens)}` : 'Registration opens when offerings are published';
  const mode = settings?.registration.deadlineMode ?? 'none';
  if (mode === 'none') return `${opens}; no deadline`;
  if (mode === 'per-offering') return `${opens}; each offering has its own deadline`;
  return `${opens}; ${t.registrationCloses ? `closes ${formatShortDate(t.registrationCloses)}` : 'no deadline'}`;
}

type TermEdit = { mode: 'new'; initial: TermValues; title: string } | { mode: 'edit'; term: Term };
type SeriesEdit = { mode: 'new' } | { mode: 'edit'; series: NumberingSeries };

export default function Terms() {
  const canEdit = usePermission('terms.edit');
  const store = useStore();
  const { user } = useAuth();
  const saveWith = useSaveWithConflict();
  const settingsQ = useSettings();
  const termsQ = useQuery('terms');
  const seriesQ = useQuery('series', { orderBy: [{ field: 'name' }] });
  const offeringsQ = useQuery('offerings');
  const [showArchived, setShowArchived] = useState(false);
  const [termEdit, setTermEdit] = useState<TermEdit | null>(null);
  const [seriesEdit, setSeriesEdit] = useState<SeriesEdit | null>(null);
  const [archiving, setArchiving] = useState<Term | null>(null);
  const [removingSeries, setRemovingSeries] = useState<NumberingSeries | null>(null);
  const [previewTermId, setPreviewTermId] = useState<string | null>(null);
  const [settingsConflict, setSettingsConflict] = useState(false);
  // One quick change at a time, so a double click does not send the same change twice.
  const busy = useRef(false);
  const once = async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
    if (busy.current) return undefined;
    busy.current = true;
    try { return await work(); } finally { busy.current = false; }
  };

  const settings = settingsQ.data;
  const terms = useMemo(() => termsByTime(termsQ.data), [termsQ.data]);
  const series = seriesQ.data;
  const kinds = settings?.offeringKinds ?? [];
  const termSystem = settings?.termSystem ?? 'semesters-2';
  const deadlineMode = settings?.registration.deadlineMode ?? 'none';
  const today = localISODate();
  const visibleTerms = terms.filter(t => showArchived || t.status !== 'archived');
  const archivedCount = terms.filter(t => t.status === 'archived').length;
  const currentTerm = terms.find(t => t.id === settings?.currentTermId) ?? null;
  const previewTerm = terms.find(t => t.id === previewTermId) ?? currentTerm ?? terms.find(t => t.status !== 'archived') ?? null;
  const next = useMemo(
    () => nextTermDraft(termSystem, terms, { deadlineMode, today, quarterNaming: inferQuarterNaming(terms) }),
    [termSystem, terms, deadlineMode, today],
  );

  if (!canEdit) {
    return (
      <div className="space-y-6">
        <PageHeader title="Terms & numbering" />
        <Notice tone="warning" title="Not available to your account">Changing terms and numbering needs the program chair or administrator role.</Notice>
      </div>
    );
  }

  const loadError = settingsQ.error ?? termsQ.error ?? seriesQ.error;

  // ── Terms ────────────────────────────────────────────────────────────────
  const saveTerm = async (values: TermValues) => {
    if (termEdit?.mode === 'edit') {
      const t = termEdit.term;
      const r = await saveWith(() => store.collection('terms').update(t.id, values, { expectedVersion: t.version }), `${values.name} saved.`);
      if (r.ok) {
        await recordAudit(store, user, { action: 'update', collection: 'terms', recordId: t.id, summary: `Changed the term ${values.name}` });
        setTermEdit(null);
      }
      return r;
    }
    const r = await saveWith(() => store.collection('terms').insert(values), `${values.name} added.`);
    if (r.ok && r.value) {
      await recordAudit(store, user, { action: 'create', collection: 'terms', recordId: r.value.id, summary: `Added the term ${values.name}` });
      setTermEdit(null);
    }
    return r;
  };

  const setStatus = async (t: Term, status: Term['status']) => (await once(async () => {
    const r = await saveWith(
      () => store.collection('terms').update(t.id, { status }, { expectedVersion: t.version }),
      status === 'archived' ? `${t.name} archived.` : `${t.name} brought back.`,
    );
    if (r.ok) {
      await recordAudit(store, user, {
        action: 'update', collection: 'terms', recordId: t.id,
        summary: status === 'archived' ? `Archived the term ${t.name}` : `Brought back the term ${t.name}`,
      });
    }
    return r.ok;
  })) ?? false;

  // A term that is brought back returns as "planning" unless it has already ended.
  const statusWhenBroughtBack = (t: Term): Term['status'] => (t.endDate && t.endDate < today ? 'closed' : 'planning');

  const makeCurrent = (t: Term) => once(async () => {
    if (!settings) return;
    const r = await saveWith(
      () => store.collection('settings').update(SETTINGS_ID, { currentTermId: t.id }, { expectedVersion: settings.version }),
      `${t.name} is now the current term.`,
    );
    setSettingsConflict(r.conflict);
    if (r.ok) {
      await recordAudit(store, user, { action: 'settings', collection: 'settings', recordId: SETTINGS_ID, summary: `Made ${t.name} the current term` });
    }
  });

  // ── Series ───────────────────────────────────────────────────────────────
  const saveSeries = async (values: SeriesDraft) => {
    if (seriesEdit?.mode === 'edit') {
      const s = seriesEdit.series;
      const r = await saveWith(() => store.collection('series').update(s.id, values, { expectedVersion: s.version }), `Series "${values.name}" saved.`);
      if (r.ok) {
        await recordAudit(store, user, { action: 'update', collection: 'series', recordId: s.id, summary: `Changed the numbering series "${values.name}" (${values.pattern})` });
        setSeriesEdit(null);
      }
      return r;
    }
    const r = await saveWith(() => store.collection('series').insert(values), `Series "${values.name}" added.`);
    if (r.ok && r.value) {
      await recordAudit(store, user, { action: 'create', collection: 'series', recordId: r.value.id, summary: `Added the numbering series "${values.name}" (${values.pattern})` });
      setSeriesEdit(null);
    }
    return r;
  };

  const removeSeries = (s: NumberingSeries) => once(async () => {
    const r = await saveWith(() => store.collection('series').remove(s.id, { expectedVersion: s.version }), `Series "${s.name}" removed.`);
    if (r.ok) {
      await recordAudit(store, user, { action: 'delete', collection: 'series', recordId: s.id, summary: `Removed the numbering series "${s.name}"` });
      setRemovingSeries(null);
    }
  });

  const kindLabels = (keys: string[]) => (keys.length === 0
    ? 'every kind of offering'
    : keys.map(k => kinds.find(x => x.key === k)?.label ?? k).join(', '));

  const blankTerm = (): TermValues => ({
    name: '', code: '', sequence: terms.reduce((m, t) => Math.max(m, t.sequence), 0) + 1,
    startDate: null, endDate: null, registrationOpens: null, registrationCloses: null, status: 'planning',
  });

  return (
    <div className="space-y-8">
      <PageHeader
        title="Terms & numbering"
        description="The terms your school year is divided into, when registration opens and closes, and how offerings are numbered."
        actions={(
          <>
            <button
              type="button"
              className="btn-primary"
              disabled={!next}
              onClick={() => next && setTermEdit({ mode: 'new', initial: { ...next }, title: `Add the next term: ${next.name}` })}
            >
              <CalendarPlus className="w-5 h-5" aria-hidden="true" /> Add next term
            </button>
            <button type="button" className="btn-secondary" onClick={() => setTermEdit({ mode: 'new', initial: blankTerm(), title: 'Add a term' })}>
              <Plus className="w-5 h-5" aria-hidden="true" /> Add a term
            </button>
          </>
        )}
      />

      {loadError && <Notice tone="danger" title="Could not load everything">{loadError}</Notice>}
      {!settingsQ.loading && !settings && (
        <Notice tone="warning" title="Schola has not been set up yet">
          <Link to="/setup" className="underline font-semibold">Run the setup</Link> first to choose your school&apos;s term system.
        </Notice>
      )}
      {settings && (
        <p className="text-base text-gray-800">
          Term system: <strong>{termSystemLabel(termSystem)}</strong>.{' '}
          {termSystem === 'none' && 'Your school does not group offerings into terms, so "Add next term" is not offered. '}
          <Link to="/admin/settings" className="underline text-blue-800">Change it in Settings</Link>.
        </p>
      )}
      {settingsConflict && (
        <Notice tone="danger" title="The current term was not changed">
          Someone else changed the settings at the same time. Nothing was saved. The page now shows their changes;
          choose the current term again.
        </Notice>
      )}

      <section aria-labelledby="terms-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="terms-heading" className="text-xl font-bold text-gray-900">Terms</h2>
          {archivedCount > 0 && (
            <button type="button" className="btn-ghost" onClick={() => setShowArchived(v => !v)} aria-pressed={showArchived}>
              {showArchived ? 'Hide archived terms' : `Show archived terms (${archivedCount})`}
            </button>
          )}
        </div>
        {termsQ.loading ? <p className="text-base text-gray-700">Loading terms…</p> : visibleTerms.length === 0 ? (
          <EmptyState title="No terms yet">
            {termSystem === 'none' ? 'Your school does not use terms. You can still add one if you need it.' : 'Use "Add next term" to add one with suggested dates.'}
          </EmptyState>
        ) : (
          <ul className="space-y-3">
            {visibleTerms.map(t => {
              const isCurrent = t.id === settings?.currentTermId;
              return (
                <li key={t.id} className={`card flex flex-col lg:flex-row gap-4 lg:items-center lg:justify-between ${isCurrent ? 'ring-2 ring-blue-700' : ''}`}>
                  <div className="space-y-1">
                    <p className="text-lg font-semibold text-gray-900 flex flex-wrap items-center gap-2">
                      {t.name}
                      {isCurrent && <span className="badge bg-blue-100 text-blue-900 border border-blue-300 text-sm">Current term</span>}
                      <span className="badge bg-gray-100 text-gray-800 border border-gray-300 text-sm">{TERM_STATUS_LABELS[t.status]}</span>
                    </p>
                    <p className="text-base text-gray-800">Term {t.sequence} · code {t.code} · {dateRange(t)}</p>
                    <p className="text-base text-gray-700">{registrationText(t, settings)}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn-secondary" onClick={() => setTermEdit({ mode: 'edit', term: t })}>
                      <Pencil className="w-5 h-5" aria-hidden="true" /> Edit{' '}<span className="sr-only">{t.name}</span>
                    </button>
                    {!isCurrent && t.status !== 'archived' && settings && (
                      <button type="button" className="btn-secondary" onClick={() => void makeCurrent(t)}>
                        <Star className="w-5 h-5" aria-hidden="true" /> Make current<span className="sr-only">: {t.name}</span>
                      </button>
                    )}
                    {t.status === 'archived' ? (
                      <button type="button" className="btn-secondary" onClick={() => void setStatus(t, statusWhenBroughtBack(t))}>
                        <RotateCcw className="w-5 h-5" aria-hidden="true" /> Bring back{' '}<span className="sr-only">{t.name}</span>
                      </button>
                    ) : (
                      <button type="button" className="btn-secondary" onClick={() => setArchiving(t)}>
                        <Archive className="w-5 h-5" aria-hidden="true" /> Archive{' '}<span className="sr-only">{t.name}</span>
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {settings && <DaysOff settings={settings} />}

      <section aria-labelledby="series-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="series-heading" className="text-xl font-bold text-gray-900">Numbering series</h2>
          <button type="button" className="btn-primary" onClick={() => setSeriesEdit({ mode: 'new' })}>
            <Hash className="w-5 h-5" aria-hidden="true" /> Add a series
          </button>
        </div>
        <p className="text-base text-gray-700">
          A series suggests the next free number when someone adds an offering. Anyone can still type a number by hand.
        </p>
        {terms.length > 0 && (
          <SelectField
            label="Show the numbers for"
            value={previewTerm?.id ?? ''}
            onChange={e => setPreviewTermId(e.target.value || null)}
            className="max-w-md"
          >
            {terms.map(t => <option key={t.id} value={t.id}>{t.name}{t.id === settings?.currentTermId ? ' (current term)' : ''}</option>)}
          </SelectField>
        )}
        {seriesQ.loading ? <p className="text-base text-gray-700">Loading numbering series…</p> : series.length === 0 ? (
          <EmptyState title="No numbering series">Offering numbers are then typed by hand.</EmptyState>
        ) : (
          <ul className="space-y-3">
            {series.map(s => (
              <li key={s.id} className="card space-y-3">
                <div className="flex flex-col lg:flex-row gap-3 lg:items-start lg:justify-between">
                  <div className="space-y-1">
                    <p className="text-lg font-semibold text-gray-900 flex flex-wrap items-center gap-2">
                      {s.name}
                      {!s.active && <span className="badge bg-gray-100 text-gray-800 border border-gray-300 text-sm">Not in use</span>}
                    </p>
                    <p className="text-base text-gray-800">
                      Pattern <code className="bg-gray-100 px-1 rounded">{s.pattern}</code> · for {kindLabels(s.kinds)}
                      {s.perTerm ? ' · starts again each term' : ' · keeps counting across terms'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn-secondary" onClick={() => setSeriesEdit({ mode: 'edit', series: s })}>
                      <Pencil className="w-5 h-5" aria-hidden="true" /> Edit{' '}<span className="sr-only">{s.name}</span>
                    </button>
                    <button type="button" className="btn-secondary" onClick={() => setRemovingSeries(s)}>
                      <Trash2 className="w-5 h-5" aria-hidden="true" /> Remove{' '}<span className="sr-only">{s.name}</span>
                    </button>
                  </div>
                </div>
                <SeriesPreview series={s} term={previewTerm} />
                <SeriesWarnings series={s} allSeries={series} term={previewTerm} offerings={offeringsQ.data} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {termEdit && (
        <TermForm
          title={termEdit.mode === 'new' ? termEdit.title : `Change ${termEdit.term.name}`}
          initial={termEdit.mode === 'new' ? termEdit.initial : termValues(termEdit.term)}
          others={terms.filter(t => termEdit.mode === 'new' || t.id !== termEdit.term.id)}
          suggestNumber={termEdit.mode === 'new'}
          deadlineMode={deadlineMode}
          onCancel={() => setTermEdit(null)}
          onSubmit={saveTerm}
          onReload={termEdit.mode === 'edit' ? async () => {
            const fresh = await store.collection('terms').get(termEdit.term.id);
            if (fresh) setTermEdit({ mode: 'edit', term: fresh });
            return fresh ? termValues(fresh) : null;
          } : undefined}
        />
      )}
      {seriesEdit && (
        <SeriesForm
          title={seriesEdit.mode === 'new' ? 'Add a numbering series' : `Change the series "${seriesEdit.series.name}"`}
          initial={seriesEdit.mode === 'new'
            ? { name: '', pattern: '{n}', start: 1, end: null, kinds: [], perTerm: termSystem !== 'none', active: true }
            : seriesValues(seriesEdit.series)}
          seriesId={seriesEdit.mode === 'edit' ? seriesEdit.series.id : null}
          allSeries={series}
          kinds={kinds}
          termSystem={termSystem}
          previewTerm={previewTerm}
          offerings={offeringsQ.data}
          onCancel={() => setSeriesEdit(null)}
          onSubmit={saveSeries}
          onReload={seriesEdit.mode === 'edit' ? async () => {
            const fresh = await store.collection('series').get(seriesEdit.series.id);
            if (fresh) setSeriesEdit({ mode: 'edit', series: fresh });
            return fresh ? seriesValues(fresh) : null;
          } : undefined}
        />
      )}
      {archiving && (
        <ConfirmDialog
          title={`Archive ${archiving.name}?`}
          confirmLabel="Archive the term"
          onCancel={() => setArchiving(null)}
          onConfirm={async () => {
            const t = archiving;
            if (await setStatus(t, 'archived')) setArchiving(null);
          }}
        >
          <p>The term is hidden from lists. Its offerings, registrations and payments are kept, and you can bring it back at any time.</p>
          {archiving.id === settings?.currentTermId && <p className="font-semibold">This is the current term. Choose another current term afterwards.</p>}
        </ConfirmDialog>
      )}
      {removingSeries && (
        <ConfirmDialog
          title={`Remove the series "${removingSeries.name}"?`}
          confirmLabel="Remove the series"
          destructive
          onCancel={() => setRemovingSeries(null)}
          onConfirm={() => void removeSeries(removingSeries)}
        >
          <p>Offerings keep the numbers they already have. New offerings will no longer get numbers from this series.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
