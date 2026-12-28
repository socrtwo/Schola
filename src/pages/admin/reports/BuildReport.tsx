/** Putting a report together, with the result next to it, and keeping it. */
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowLeft, ArrowUp, Plus, Save, Trash2 } from 'lucide-react';
import { recordAudit } from '../../../core/audit';
import type { SavedReport } from '../../../core/model';
import { useAuth, usePermission, useQuery, useStore } from '../../../core/react';
import { startDefinition } from '../../../core/reports/definition';
import { possibleParts, partProblem, READY, type ReadyReport } from '../../../core/reports/ready';
import { suggestTitle } from '../../../core/reports/run';
import { subjectsFor } from '../../../core/reports/subjects';
import type { ReportDefinition } from '../../../core/reports/types';
import { CheckboxField, ConfirmDialog, Notice, PageHeader, SelectField, TextField, useSave } from '../../../ui';
import { moved } from './ColumnsEditor';
import { reportLink, REPORTS } from './links';
import { PartEditor, Step } from './PartEditor';
import { ReportFiles } from './ReportFiles';
import { ReportView } from './ReportView';
import { mayChange, maySee, ownerOf, partsOf } from './saved';
import { LoadError } from './shared';
import { useReport } from './useReport';
import { useReporting, type Reporting } from './useRecords';

interface Draft { name: string; description: string; shared: boolean; parts: ReportDefinition[] }

/** `from`: 'new', the key of a ready-made report, or the id of a kept one. */
export function BuildReport({ from }: { from: string }) {
  const { user } = useAuth();
  const reporting = useReporting();
  const saved = useQuery('savedReports');
  const ready = READY.find(r => r.key === from) ?? null;
  const record = ready || from === 'new' ? null : saved.data.find(r => r.id === from && maySee(r, user)) ?? null;
  const { catalogOf, viewer, settings } = reporting;

  if (settings.loading || (saved.loading && !ready && from !== 'new')) return <p role="status" className="text-base text-gray-800">Getting ready…</p>;
  const first = subjectsFor(viewer)[0];
  if (!first) return <Notice tone="warning">Your account does not show any records a report could be made from.</Notice>;
  if (from !== 'new' && !ready && !record) return saved.error ? <LoadError what="the kept reports" error={saved.error} /> : <Notice tone="warning">This report is not here. It was deleted, or it is not shared with you.</Notice>;

  const own = !!record && mayChange(record, user);
  const parts = ready ? possibleParts(ready.parts, catalogOf, viewer) : record ? partsOf(record) : [];
  const draft: Draft = {
    name: ready ? `${ready.title} (my version)` : record ? (own ? record.name : `${record.name} (my version)`) : '',
    description: ready?.about ?? record?.description ?? '',
    shared: own ? record.shared : false,
    parts: parts.length ? parts : [startDefinition(first.key, catalogOf(first.key))],
  };
  return <Builder key={from} start={draft} record={own ? record : null} ready={ready} reporting={reporting} />;
}

function Builder({ start: given, record, ready, reporting }: { start: Draft; record: SavedReport | null; ready: ReadyReport | null; reporting: Reporting }) {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const navigate = useNavigate();
  const canExport = usePermission('reports.export');
  const { catalogOf, viewer } = reporting;
  const [start] = useState(given);
  const [draft, setDraft] = useState<Draft>(start);
  const [at, setAt] = useState(0);
  const [whole, setWhole] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [nameMissing, setNameMissing] = useState(false);
  const result = useRef<HTMLElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  // On a narrow screen the result comes after all the choices.
  const go = (to: HTMLElement | null) => { to?.scrollIntoView(); to?.focus({ preventScroll: true }); };
  const { parts } = draft;
  const part = parts[Math.min(at, parts.length - 1)];
  const several = parts.length > 1;
  const accounts = ownerOf(user) !== null;

  const set = (patch: Partial<Draft>) => setDraft(d => ({ ...d, ...patch }));
  const setPart = (p: ReportDefinition) => set({ parts: parts.map((x, i) => (i === at ? p : x)) });
  const titleOf = (p: ReportDefinition) => p.title.trim() || suggestTitle(p, catalogOf(p.subject));

  const shownParts = useMemo(() => (whole ? parts : [part]), [whole, parts, part]);
  // Typing stays quick while a long report is worked out again.
  const asked = useDeferredValue(shownParts);
  const title = draft.name.trim() || titleOf(parts[0]);
  const report = useReport({ title: whole || !several ? title : titleOf(part), parts: asked }, reporting);
  const unfinished = whole ? [] : [partProblem(part, catalogOf, viewer)].filter(p => p !== null);

  const dirty = JSON.stringify(draft) !== JSON.stringify(start);
  useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [dirty]);
  const back = record ? reportLink(record.id) : ready ? reportLink(ready.key) : REPORTS;
  const leave = () => (dirty ? setLeaving(true) : navigate(back));

  const keep = async (asNew: boolean) => {
    if (saving) return;
    setNameMissing(!draft.name.trim());
    if (!draft.name.trim()) { setProblem('Give the report a name.'); return; }
    const wrong = parts.map((p, i) => ({ i, why: partProblem(p, catalogOf, viewer) })).find(x => x.why);
    // Somebody else's fields may be in a report that was shared; those are no reason not to keep a change of the name.
    if (wrong && (asNew || JSON.stringify(parts) !== JSON.stringify(start.parts))) {
      setAt(wrong.i);
      setProblem(several ? `Part ${wrong.i + 1} is not finished. ${wrong.why}` : wrong.why);
      return;
    }
    setProblem(null);
    setSaving(true);
    const fields = { name: draft.name.trim(), description: draft.description.trim() || undefined, shared: accounts ? draft.shared : true, parts };
    const out = await save(async () => {
      const kept = asNew || !record
        ? await store.collection('savedReports').insert({ ...fields, ownerUserId: ownerOf(user), ownerName: user?.displayName })
        : await store.collection('savedReports').update(record.id, fields, { expectedVersion: record.version });
      await recordAudit(store, user, { action: asNew || !record ? 'create' : 'update', collection: 'savedReports', recordId: kept.id, summary: `${asNew || !record ? 'Made' : 'Changed'} the report “${kept.name}”.` });
      return kept;
    }, kept => `Saved “${kept.name}”.`);
    setSaving(false);
    if (out.ok) navigate(reportLink(out.value!.id), { replace: true });
    else setProblem(out.error ?? 'The report was not saved.');
  };

  return (
    <div className="space-y-6">
      <button type="button" className="btn-ghost -ml-3" onClick={leave}><ArrowLeft className="w-5 h-5" aria-hidden="true" />{record || ready ? 'Back to the report' : 'All reports'}</button>
      <PageHeader
        title={record ? `Change “${record.name}”` : 'Build a report'}
        description="Choose what it is about and what it shows. The result is worked out again with every change. Nothing you do here changes the records."
      />
      {ready?.figures && <Notice>The figures at the top of the ready-made report are not part of your own version. All its tables and charts are.</Notice>}
      <div className="grid gap-6 items-start wide:grid-cols-[24rem_minmax(0,1fr)]">
        <div ref={choices} tabIndex={-1} role="group" aria-label="What the report shows" className="space-y-4 scroll-mt-4 focus:outline-none">
          <button type="button" className="btn-secondary w-full wide:hidden" onClick={() => go(result.current)}><ArrowDown className="w-5 h-5" aria-hidden="true" />See the result</button>
          <section className="card space-y-3" aria-label="Parts of the report">
            {several && (
              <ol className="space-y-2">
                {parts.map((p, i) => (
                  <li key={i}>
                    <button type="button" aria-pressed={i === at} onClick={() => setAt(i)}
                      className={`w-full min-h-[44px] rounded-lg border px-3 py-2 text-left text-base ${i === at ? 'border-blue-700 bg-blue-50 font-semibold text-blue-900' : 'border-gray-400 text-gray-900 hover:bg-gray-100'}`}>
                      {i + 1}. {titleOf(p)}
                    </button>
                  </li>
                ))}
              </ol>
            )}
            {several && (
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-secondary" disabled={at === 0} onClick={() => { set({ parts: moved(parts, at, at - 1) }); setAt(at - 1); }}><ArrowUp className="w-5 h-5" aria-hidden="true" />Earlier</button>
                <button type="button" className="btn-secondary" disabled={at === parts.length - 1} onClick={() => { set({ parts: moved(parts, at, at + 1) }); setAt(at + 1); }}><ArrowDown className="w-5 h-5" aria-hidden="true" />Later</button>
                <button type="button" className="btn-secondary" onClick={() => { set({ parts: parts.filter((_, i) => i !== at) }); setAt(Math.max(0, at - 1)); }}><Trash2 className="w-5 h-5" aria-hidden="true" />Remove</button>
              </div>
            )}
            {!several && <p className="text-base text-gray-800">A report can have several parts, each with its own table and chart.</p>}
            <button type="button" className="btn-secondary" onClick={() => { set({ parts: [...parts, startDefinition(part.subject, catalogOf(part.subject))] }); setAt(parts.length); setWhole(false); }}><Plus className="w-5 h-5" aria-hidden="true" />Add {several ? 'another' : 'a'} part</button>
          </section>

          <PartEditor key={at} def={part} onChange={setPart} reporting={reporting} cx={report.cx} />

          <Step title="Name and keep it">
            {several && <TextField label="Heading of this part" optional value={part.title} placeholder={suggestTitle({ ...part, title: '' }, catalogOf(part.subject))} onChange={e => setPart({ ...part, title: e.target.value })} />}
            <TextField label="Name of the report" value={draft.name} placeholder={titleOf(parts[0])} error={nameMissing && !draft.name.trim() ? 'Give the report a name.' : undefined} onChange={e => set({ name: e.target.value })} />
            <TextField label="What it is for" optional value={draft.description} onChange={e => set({ description: e.target.value })} />
            {accounts && <CheckboxField label="Share it with everybody who sees reports" help="Each of them still sees only the records their own account shows." checked={draft.shared} onChange={e => set({ shared: e.target.checked })} />}
            {problem && <Notice tone="danger" title="Not saved.">{problem}</Notice>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary" disabled={saving} onClick={() => void keep(false)}><Save className="w-5 h-5" aria-hidden="true" />{saving ? 'Saving…' : record ? 'Save changes' : 'Save this report'}</button>
              {record && <button type="button" className="btn-secondary" disabled={saving} onClick={() => void keep(true)}>Save as a new report</button>}
            </div>
          </Step>
        </div>

        <section ref={result} tabIndex={-1} aria-label="The result" className="space-y-4 min-w-0 scroll-mt-4 focus:outline-none">
          <button type="button" className="btn-secondary w-full wide:hidden" onClick={() => go(choices.current)}><ArrowUp className="w-5 h-5" aria-hidden="true" />Back to the choices</button>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-xl font-bold text-gray-900">{report.doc?.title ?? title}</h2>
            {canExport && <div className="flex flex-wrap gap-2"><ReportFiles doc={report.doc} disabled={report.loading || unfinished.length > 0} /></div>}
          </div>
          {several && (
            <SelectField label="Show here" className="max-w-xs" value={whole ? 'all' : 'part'} onChange={e => setWhole(e.target.value === 'all')}>
              <option value="part">The part I am working on</option>
              <option value="all">The whole report</option>
            </SelectField>
          )}
          {unfinished.map(u => <Notice key={u} title="Not finished yet">{u}</Notice>)}
          {report.error && <LoadError what={report.error.what} error={report.error.message} />}
          {report.loading && <p role="status" className="text-base text-gray-800">Working out the figures…</p>}
          {report.doc && !unfinished.length && <ReportView doc={report.doc} />}
        </section>
      </div>
      {leaving && (
        <ConfirmDialog title="Leave without saving?" confirmLabel="Yes, leave" cancelLabel="Stay here" destructive onConfirm={() => navigate(back)} onCancel={() => setLeaving(false)}>
          <p>You have not saved this report. If you leave now, what you put together is lost.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
