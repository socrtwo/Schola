/** One report, ready-made or kept, with its terms and period, and its files. */
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Pencil, SlidersHorizontal, Trash2 } from 'lucide-react';
import { recordAudit } from '../../../core/audit';
import { useAuth, usePermission, useQuery, useStore } from '../../../core/react';
import { PERIODS } from '../../../core/reports/choose';
import { leftOut, READY } from '../../../core/reports/ready';
import type { ReportDefinition, TermChoice } from '../../../core/reports/types';
import { subjectOf } from '../../../core/reports/subjects';
import { ConfirmDialog, Notice, PageHeader, useSave } from '../../../ui';
import { buildLink, REPORTS } from './links';
import { ReportFiles } from './ReportFiles';
import { ReportView } from './ReportView';
import { mayChange, maySee, partsOf, whose } from './saved';
import { LoadError } from './shared';
import { useReport } from './useReport';
import { useReporting } from './useRecords';
import { PeriodField, TermsField, termWords, type PeriodChoice } from './WhichRecords';

const NONE: ReportDefinition[] = [];
const one = <T,>(list: T[]): T | null => (new Set(list.map(x => JSON.stringify(x))).size === 1 ? list[0] : null);

export function OneReport({ id }: { id: string }) {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const canExport = usePermission('reports.export');
  const reporting = useReporting();
  const saved = useQuery('savedReports');
  const ready = READY.find(r => r.key === id) ?? null;
  const record = ready ? null : saved.data.find(r => r.id === id && maySee(r, user)) ?? null;
  const parts = useMemo(() => ready?.parts ?? (record ? partsOf(record) : NONE), [ready, record]);
  const title = ready?.title ?? record?.name ?? 'Report';
  const asked = params.get('term');
  const [terms, setTerms] = useState<TermChoice | null>(asked ? { mode: 'chosen', ids: [asked] } : null);
  const [period, setPeriod] = useState<PeriodChoice | null>(null);
  const [deleting, setDeleting] = useState(false);
  const report = useReport({ title, parts, ready, terms, period }, reporting);
  const { doc, cx } = report;

  const back = <Link to={REPORTS} className="btn-ghost -ml-3"><ArrowLeft className="w-5 h-5" aria-hidden="true" />All reports</Link>;
  if (!ready && !record) {
    return (
      <div className="space-y-4">
        {back}
        <PageHeader title="Report" />
        {saved.loading ? <p role="status" className="text-base text-gray-800">Opening the report…</p>
          : saved.error ? <LoadError what="the kept reports" error={saved.error} />
            : <Notice tone="warning">This report is not here. It was deleted, or it is not shared with you.</Notice>}
      </div>
    );
  }

  const byTerm = parts.filter(p => p.terms.mode !== 'all' && subjectOf(p.subject).terms);
  const byPeriod = parts.filter(p => p.period);
  const usualTerms = one(byTerm.map(p => p.terms));
  const usualPeriod = one(byPeriod.map(p => p.period!.preset));
  const own = !!record && mayChange(record, user);
  const missing = leftOut(parts, reporting.catalogOf, reporting.viewer);

  const remove = async () => {
    const out = await save(async () => {
      await store.collection('savedReports').remove(record!.id);
      await recordAudit(store, user, { action: 'delete', collection: 'savedReports', recordId: record!.id, summary: `Deleted the report “${record!.name}”.` });
    }, `Deleted “${record!.name}”.`);
    if (out.ok) navigate(REPORTS, { replace: true });
    else setDeleting(false);
  };

  return (
    <div className="space-y-6">
      {back}
      <PageHeader
        title={title}
        description={<>{ready?.about ?? record?.description}{record && whose(record, user) && <span className="block text-sm mt-1">{whose(record, user)}</span>}</>}
        actions={(
          <>
            <Link to={buildLink(id)} className="btn-secondary">
              {own ? <Pencil className="w-5 h-5" aria-hidden="true" /> : <SlidersHorizontal className="w-5 h-5" aria-hidden="true" />}{own ? 'Change this report' : 'Make my own version'}
            </Link>
            {own && <button type="button" className="btn-secondary" onClick={() => setDeleting(true)}><Trash2 className="w-5 h-5" aria-hidden="true" />Delete</button>}
          </>
        )}
      />
      <div className="card space-y-4 print:hidden">
        {(byTerm.length > 0 || byPeriod.length > 0) && (
          <div className="grid gap-4 md:grid-cols-2">
            {byTerm.length > 0 && <TermsField terms={cx.termsInOrder()} value={terms} onChange={setTerms} usual={usualTerms ? termWords(usualTerms, cx.termsInOrder()) : 'The usual for this report'} />}
            {byPeriod.length > 0 && <PeriodField value={period} onChange={setPeriod} usual={usualPeriod ? PERIODS[usualPeriod] : 'The usual for this report'} />}
          </div>
        )}
        {canExport && <div className="flex flex-wrap gap-2"><ReportFiles doc={doc} disabled={report.loading} /></div>}
        <p className="text-sm text-gray-700">{canExport ? 'The PDF is ready to print or send. The Excel file has the charts, and figures you can go on working with.' : 'Your account may read reports, but not download them.'}</p>
      </div>
      {report.error && <LoadError what={report.error.what} error={report.error.message} />}
      {report.loading && <p role="status" className="text-base text-gray-800">Working out the figures…</p>}
      {report.unfinished.length > 0 && <Notice>{report.unfinished.map(u => <p key={u}>{u}</p>)}</Notice>}
      {!doc && !report.loading && !report.error && !report.unfinished.length && <Notice tone="warning" title="This report cannot be made for you.">{missing.length ? missing.map(m => <p key={m}>{m}</p>) : 'It has no parts that this version of Schola knows.'}</Notice>}
      {doc && <ReportView doc={doc} />}
      {deleting && (
        <ConfirmDialog title={`Delete “${record!.name}”?`} confirmLabel="Yes, delete it" destructive onConfirm={remove} onCancel={() => setDeleting(false)}>
          <p>The report is taken off the list{record!.shared ? ' for everybody' : ''}. The records it was made from are not touched.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
