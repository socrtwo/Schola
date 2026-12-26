/** The council's records (#/admin/records): minutes, agendas, notices, bylaws, job descriptions, old catalogs. Staff only. */
import { useState } from 'react';
import { FolderOpen, Plus, Printer } from 'lucide-react';
import { recordAudit } from '../../core/audit';
import type { CouncilDocument, DocumentKind } from '../../core/model';
import { useAuth, usePermission, useQuery, useSettings, useStore } from '../../core/react';
import { safeWebAddress } from '../../core/site';
import { formatDate, isISODate } from '../../core/text';
import { ConfirmDialog, EmptyState, Modal, PageHeader, SelectField, TextAreaField, TextField, useSave, useToast } from '../../ui';
import { FormShell } from '../shared/forms/FormShell';
import { useRecordForm } from '../shared/forms/useRecordForm';
import { PolicyText } from '../shared/registration/PolicyText';
import { LoadError, TableCard, TD, TH } from './reports/shared';
import { PRINT_DOC_CLASS, PrintStyles, startPrint } from './rosters/print';

const KINDS: Record<DocumentKind, string> = {
  minutes: 'Minutes', agenda: 'Agenda', notice: 'Meeting notice', decision: 'Decision', bylaws: 'Bylaws', 'job-description': 'Job description',
  report: 'Report', correspondence: 'Correspondence', catalog: 'Past catalog', other: 'Other',
};
const kindNames = Object.keys(KINDS) as DocumentKind[];

export default function Records() {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const toast = useToast();
  const canEdit = usePermission('records.edit');
  const settings = useSettings();
  const documents = useQuery('documents');
  const [kind, setKind] = useState('');
  const [words, setWords] = useState('');
  const [form, setForm] = useState<{ record: CouncilDocument | null } | null>(null);
  const [reading, setReading] = useState<CouncilDocument | null>(null);
  const [removing, setRemoving] = useState<CouncilDocument | null>(null);
  const want = words.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = documents.data
    .filter(d => (!kind || d.kind === kind) && want.every(w => `${d.title} ${d.body} ${d.keptAt ?? ''}`.toLowerCase().includes(w)))
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.title.localeCompare(b.title));
  const link = reading ? safeWebAddress(reading.link) : null;

  return (
    <div className="space-y-6">
      <PageHeader title="Council records" description="Minutes, agendas, notices, bylaws, job descriptions and past catalogs. Only staff with the right role see them; what the public should read goes on the Website screen."
        actions={canEdit && <button type="button" className="btn-primary" onClick={() => setForm({ record: null })}><Plus className="w-5 h-5" aria-hidden="true" />Add a record</button>} />
      {documents.error && <LoadError what="the records" error={documents.error} />}
      <div className="card grid gap-4 sm:grid-cols-2">
        <SelectField label="Show" value={kind} onChange={e => setKind(e.target.value)}>
          <option value="">Everything</option>
          {kindNames.map(k => <option key={k} value={k}>{KINDS[k]}</option>)}
        </SelectField>
        <TextField label="Find words" optional type="search" value={words} onChange={e => setWords(e.target.value)} help="Searches titles and text." />
      </div>
      {documents.loading ? <p role="status">Loading the records…</p> : list.length === 0 ? (
        <EmptyState icon={<FolderOpen className="w-10 h-10" />} title={documents.data.length ? 'Nothing matches' : 'No records yet'}>
          {documents.data.length ? 'Try fewer words, or show everything.' : 'Type or paste the text, or give the web address of a file kept elsewhere, or write down where the paper is.'}
        </EmptyState>
      ) : (
        <TableCard id="records-table" title={`${list.length} ${list.length === 1 ? 'record' : 'records'}`}>
          <table className="min-w-full">
            <caption className="sr-only">Council records, newest first</caption>
            <thead className="bg-gray-50"><tr>{['Date', 'Kind', 'Title'].map(h => <th key={h} scope="col" className={TH}>{h}</th>)}<th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody className="divide-y divide-gray-200">
              {list.map(d => (
                <tr key={d.id}>
                  <td className={`${TD} whitespace-nowrap`}>{d.date ? formatDate(d.date) : ''}</td>
                  <td className={TD}>{KINDS[d.kind] ?? d.kind}{d.status === 'draft' && <span className="block text-amber-900 font-semibold">Draft</span>}</td>
                  <td data-main className={`${TD} font-semibold`}>{d.title}</td>
                  <td className={TD}>
                    <div className="flex flex-wrap gap-2 justify-end">
                      <button type="button" className="btn-secondary" onClick={() => setReading(d)}>Read<span className="sr-only"> {d.title}</span></button>
                      {canEdit && <button type="button" className="btn-secondary" onClick={() => setForm({ record: d })}>Change<span className="sr-only"> {d.title}</span></button>}
                      {canEdit && <button type="button" className="btn-ghost" onClick={() => setRemoving(d)}>Delete<span className="sr-only"> {d.title}</span></button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableCard>
      )}
      {reading && (
        <>
          <PrintStyles size="letter portrait" margin="0.75in" />
          <Modal title={reading.title} size="xl" onClose={() => setReading(null)}
            footer={<>
              <button type="button" className="btn-secondary" onClick={() => { if (!startPrint()) toast.error("Printing could not be started. Use your browser's own Print command."); }}><Printer className="w-5 h-5" aria-hidden="true" />Print</button>
              <button type="button" className="btn-primary" onClick={() => setReading(null)}>Close</button>
            </>}>
            <div className="space-y-4 text-lg">
              <p className="text-gray-700">{KINDS[reading.kind]}{reading.date ? `, ${formatDate(reading.date)}` : ''}{reading.status === 'draft' ? ' (draft)' : ''}</p>
              {link && <p><a className="underline text-blue-800 font-semibold break-all" href={link} target="_blank" rel="noopener noreferrer">Open the file: {link}</a></p>}
              {reading.keptAt && <p>The original is kept here: {reading.keptAt}</p>}
              {reading.body ? <PolicyText body={reading.body} page /> : <p className="text-gray-700">No text was entered.</p>}
            </div>
          </Modal>
          <div className={`${PRINT_DOC_CLASS} hidden print:block text-[12pt]`} data-testid="print-document">
            <p>{settings.data?.org.name}</p>
            <h1 className="text-[18pt] font-bold">{reading.title}</h1>
            <p className="mb-4">{KINDS[reading.kind]}{reading.date ? `, ${formatDate(reading.date)}` : ''}{reading.status === 'draft' ? ' (draft)' : ''}</p>
            <PolicyText body={reading.body} page />
          </div>
        </>
      )}
      {form && <RecordForm record={form.record} onClose={() => setForm(null)} />}
      {removing && (
        <ConfirmDialog title={`Delete “${removing.title}”?`} confirmLabel="Delete it" destructive onCancel={() => setRemoving(null)}
          onConfirm={async () => {
            const out = await save(async () => {
              await store.collection('documents').remove(removing.id, { expectedVersion: removing.version });
              await recordAudit(store, user, { action: 'delete', collection: 'documents', recordId: removing.id, summary: `Deleted the record ${removing.title}.` });
            }, `Deleted “${removing.title}”.`);
            if (out.ok) setRemoving(null);
          }}>
          <p>Its text is gone for good unless you have a backup.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

interface Draft { title: string; kind: DocumentKind; date: string; body: string; link: string; keptAt: string; status: CouncilDocument['status'] }

function RecordForm({ record, onClose }: { record: CouncilDocument | null; onClose: () => void }) {
  const f = useRecordForm<'documents', Draft>({
    collection: 'documents', noun: 'record', record, nameOf: d => `“${d.title}”`, onClose,
    draft: r => ({ title: r?.title ?? '', kind: r?.kind ?? 'minutes', date: r?.date ?? '', body: r?.body ?? '', link: r?.link ?? '', keptAt: r?.keptAt ?? '', status: r?.status ?? 'draft' }),
    check: d => ({
      title: d.title.trim() ? undefined : 'Enter a title, for example Minutes of the September meeting.',
      date: d.date && !isISODate(d.date) ? 'Enter a real date, or leave it blank.' : undefined,
      link: d.link.trim() && !safeWebAddress(d.link) ? 'Enter a complete web address that starts with https://' : undefined,
      body: d.body.trim() || d.link.trim() || d.keptAt.trim() ? undefined : 'Enter the text, a web address, or where the paper is kept.',
    }),
    build: d => ({
      title: d.title.trim(), kind: d.kind, date: d.date || null, body: d.body.trim(), link: d.link.trim() || undefined, keptAt: d.keptAt.trim() || undefined, status: d.status,
    }),
  });
  const { d, text, errors } = f;
  return (
    <FormShell {...f.shell}>
      <TextField label="Title" value={d.title} onChange={text('title')} error={errors.title} autoComplete="off" data-autofocus />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <SelectField label="Kind" value={d.kind} onChange={text('kind')}>{kindNames.map(k => <option key={k} value={k}>{KINDS[k]}</option>)}</SelectField>
        <TextField label="Date" optional type="date" value={d.date} onChange={text('date')} error={errors.date} />
        <SelectField label="Status" value={d.status} onChange={text('status')}><option value="draft">Draft</option><option value="final">Final</option></SelectField>
      </div>
      <TextAreaField label="Text" optional rows={12} value={d.body} onChange={text('body')} error={errors.body} help="Start a new paragraph with an empty line. A line starting with # becomes a heading; one starting with - becomes a bullet point." />
      <TextField label="Web address of the file" optional type="url" value={d.link} onChange={text('link')} error={errors.link} autoComplete="off" />
      <TextField label="Where the paper is kept" optional value={d.keptAt} onChange={text('keptAt')} autoComplete="off" />
    </FormShell>
  );
}
