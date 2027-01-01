/** PDF files, finishing the catalog, and what has changed since it was printed. */
import { useState } from 'react';
import { BookOpen, Copy, Download, FileCheck2, LockOpen, Send } from 'lucide-react';
import { recordAudit } from '../../../core/audit';
import { changesAsText, changesSince } from '../../../core/catalog/changes';
import { changeCatalog } from '../../../core/catalog/change';
import { printedOffering, type CatalogRecords } from '../../../core/catalog/layout';
import type { CatalogCheck } from '../../../core/catalog/checks';
import { describeError } from '../../../core/errors';
import type { Catalog, Offering } from '../../../core/model';
import { dropFile, storeFile } from '../../../core/pictures';
import { useAuth, useSettings, useStore } from '../../../core/react';
import { fileSlug, formatDate, localISODate } from '../../../core/text';
import { CheckboxField, ConfirmDialog, Notice, useToast } from '../../../ui';
import { PDF_TYPE, useSaveFile } from '../../../ui/download';
import type { Pictures } from '../../../ui/usePictures';
import { useSaveWithConflict } from '../settings/saving';
import { PrinterDialog } from '../mail/PrinterDialog';
import type { ReadableCatalog } from './data';
import { catalogPdf, LARGE_PRINT, type Edition } from './pdf';

const FILES: { edition: Edition; label: string; about: string; end: string }[] = [
  { edition: 'normal', label: 'Save the catalog as a PDF', about: 'For the print shop, for email, or to print here.', end: '' },
  { edition: 'large', label: 'Large print', about: `The same catalog with letters of ${LARGE_PRINT} points, for people who see less well. It has more pages.`, end: '-large-print' },
  { edition: 'booklet', label: 'As a booklet', about: 'Two pages on each side of letter paper. Print on both sides, “flip on short edge”, then fold and staple.', end: '-booklet' },
];

export function PrintTab({ catalog, read, records, all, registerUrl, pictures, checks, mayFinish }: {
  catalog: Catalog;
  read: ReadableCatalog;
  records: CatalogRecords;
  /** Every offering of the term that is not archived. */
  all: readonly Offering[];
  registerUrl: string;
  pictures: Pictures;
  checks: readonly CatalogCheck[];
  /** The whole catalog, not only parts of it. */
  mayFinish: boolean;
}) {
  const store = useStore();
  const settings = useSettings();
  const { user } = useAuth();
  const save = useSaveWithConflict();
  const saveFile = useSaveFile();
  const toast = useToast();
  const [insides, setInsides] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [toPrinter, setToPrinter] = useState(false);
  const [onWebsite, setOnWebsite] = useState(catalog.printed?.onWebsite ?? true);
  const name = fileSlug(catalog.name, 'catalog');
  const make = (edition: Edition) => catalogPdf(read, records, registerUrl, pictures, edition, insides, catalog.name);
  const fix = checks.filter(c => c.level === 'fix').length;
  const { printed } = catalog;
  const changes = printed ? changesSince(printed, all, records) : [];

  const download = async (edition: Edition, end: string) => {
    setBusy(edition);
    try {
      const { bytes } = await make(edition);
      await saveFile(`${name}${end}.pdf`, bytes, PDF_TYPE);
    } catch (err) { toast.error(`The PDF could not be made: ${describeError(err)}`); }
    setBusy(null);
  };

  const finish = async () => {
    setAsking(false);
    setBusy('finish');
    const before = printed?.attachmentId ?? null;
    const r = await save(async () => {
      const { bytes, pages } = await make('normal');
      const file = store.blobs ? await storeFile(store, new Blob([bytes as BlobPart], { type: PDF_TYPE }), { name: `${name}.pdf`, purpose: 'catalog' }) : null;
      try {
        return await changeCatalog(store, catalog.id, () => ({
          status: 'final',
          printed: { on: localISODate(), byName: user?.displayName || user?.email || 'Staff', pages, attachmentId: file?.id ?? null, offerings: records.offerings.map(o => printedOffering(o, records)), onWebsite: onWebsite && !!file },
        }));
      } catch (err) {
        if (file) await dropFile(store, file.id);
        throw err;
      }
    }, 'The catalog is finished, and its PDF is kept.');
    if (r.ok) {
      if (before) await dropFile(store, before);
      await recordAudit(store, user, { action: 'update', collection: 'catalogs', recordId: catalog.id, summary: `Finished the ${catalog.name}.` });
    }
    setBusy(null);
  };
  const set = async (patch: Partial<Catalog>, done: string, summary: string) => {
    setBusy('set');
    const r = await save(() => changeCatalog(store, catalog.id, () => patch), done);
    if (r.ok) await recordAudit(store, user, { action: 'update', collection: 'catalogs', recordId: catalog.id, summary });
    setBusy(null);
  };
  const keptFile = async () => {
    const meta = await store.collection('attachments').get(printed!.attachmentId!);
    const blob = meta && await store.blobs?.get(meta.blobKey);
    if (blob) return { name: meta!.name, bytes: new Uint8Array(await blob.arrayBuffer()) };
    toast.error('The kept copy cannot be found.');
    return null;
  };
  const keptCopy = async () => {
    setBusy('copy');
    try {
      const file = await keptFile();
      if (file) await saveFile(file.name, file.bytes, PDF_TYPE);
    } catch (err) { toast.error(describeError(err)); }
    setBusy(null);
  };

  return (
    <div className="space-y-6">
      <section aria-labelledby="pdf-heading" className="card space-y-4">
        <h2 id="pdf-heading" className="text-xl font-bold text-gray-900">PDF files</h2>
        <ul className="space-y-4">
          {FILES.map(f => (
            <li key={f.edition} className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <button type="button" className={f.edition === 'normal' ? 'btn-primary' : 'btn-secondary'} disabled={busy !== null} onClick={() => void download(f.edition, f.end)}>
                {f.edition === 'booklet' ? <BookOpen className="w-5 h-5" aria-hidden="true" /> : <Download className="w-5 h-5" aria-hidden="true" />}{busy === f.edition ? 'Making the PDF…' : f.label}
              </button>
              <span className="text-base text-gray-800 flex-1 min-w-[min(100%,14rem)]">{f.about}</span>
            </li>
          ))}
        </ul>
        <CheckboxField label="Leave the insides of the covers empty" help="Right for printing on both sides of the paper: page 1 is then a right-hand page. Untick it for a file that is only read on a screen." checked={insides} onChange={e => setInsides(e.target.checked)} />
        {pictures.unprintable.size > 0 && <Notice tone="warning">{pictures.unprintable.size === 1 ? 'One picture is' : `${pictures.unprintable.size} pictures are`} on websites that do not let Schola copy them. They are missing from the PDF; see “Things to check”.</Notice>}
      </section>

      <section aria-labelledby="finish-heading" className="card space-y-4">
        <h2 id="finish-heading" className="text-xl font-bold text-gray-900">{catalog.status === 'final' ? 'This catalog is finished' : 'When it goes to the printer'}</h2>
        {printed && (
          <p className="text-base text-gray-800">
            Finished by {printed.byName} on {formatDate(printed.on)}, with {printed.pages} pages and {printed.offerings.length} offerings.{' '}
            {catalog.status === 'draft' && 'It has been opened again since then.'}
          </p>
        )}
        {catalog.status === 'draft' && <p className="text-base text-gray-800">“Finish the catalog” keeps the PDF as it is now, with this term’s officers and policies, and locks it against changes by accident. From then on this page shows what has changed in the program since. You can open it again at any time.</p>}
        <div className="flex flex-wrap gap-3">
          {mayFinish && catalog.status === 'draft' && <button type="button" className="btn-primary" disabled={busy !== null} onClick={() => setAsking(true)}><FileCheck2 className="w-5 h-5" aria-hidden="true" />{busy === 'finish' ? 'Finishing…' : 'Finish the catalog'}</button>}
          {printed?.attachmentId && <button type="button" className="btn-secondary" disabled={busy !== null} onClick={() => void keptCopy()}><Download className="w-5 h-5" aria-hidden="true" />Get the finished copy</button>}
          {mayFinish && settings.data && <button type="button" className="btn-secondary" disabled={busy !== null} onClick={() => setToPrinter(true)}><Send className="w-5 h-5" aria-hidden="true" />Send to the printer…</button>}
          {mayFinish && catalog.status === 'final' && <button type="button" className="btn-secondary" disabled={busy !== null} onClick={() => void set({ status: 'draft' }, 'The catalog can be changed again.', `Opened the ${catalog.name} again.`)}><LockOpen className="w-5 h-5" aria-hidden="true" />Open it again</button>}
        </div>
        {printed?.attachmentId && (
          <CheckboxField label="Visitors of the website can download the finished copy" checked={printed.onWebsite} disabled={!mayFinish || busy !== null}
            onChange={e => void set({ printed: { ...printed, onWebsite: e.target.checked } }, e.target.checked ? 'Visitors can download it now.' : 'It is no longer on the website.', `${e.target.checked ? 'Put' : 'Took'} the ${catalog.name} ${e.target.checked ? 'on' : 'off'} the website.`)} />
        )}
      </section>

      {printed && (
        <section aria-labelledby="changes-heading" className="card space-y-4">
          <h2 id="changes-heading" className="text-xl font-bold text-gray-900">Changed since it was finished ({changes.length})</h2>
          {changes.length === 0 ? <p className="text-base text-gray-800">Nothing: the finished copy still says what is planned.</p> : (
            <>
              <p className="text-base text-gray-800">For a sheet to put into the catalog, an email or an announcement. The website shows the new details by itself.</p>
              <ul className="space-y-3">
                {changes.map(c => (
                  <li key={c.id}><p className="font-semibold text-base">{[c.number, c.title].filter(Boolean).join(' ')}</p>{c.lines.map(l => <p key={l} className="text-base">{l}</p>)}</li>
                ))}
              </ul>
              <button type="button" className="btn-secondary" onClick={() => {
                navigator.clipboard?.writeText(`Changes to the ${catalog.name}\n\n${changesAsText(changes)}`).then(() => toast.success('Copied. Paste it into an email or a document.'), () => toast.error('This device did not allow copying. Select the list and copy it yourself.'));
              }}><Copy className="w-5 h-5" aria-hidden="true" />Copy the list</button>
            </>
          )}
        </section>
      )}

      {toPrinter && settings.data && (
        <PrinterDialog what={`the ${catalog.name}`} settings={settings.data} kept={catalog.status === 'final' ? printed?.attachmentId : null} onClose={() => setToPrinter(false)}
          file={async () => (catalog.status === 'final' && printed?.attachmentId ? keptFile() : { name: `${name}.pdf`, bytes: (await make('normal')).bytes })} />
      )}

      {asking && (
        <ConfirmDialog title={`Finish the ${catalog.name}?`} confirmLabel="Finish it" cancelLabel="Not yet" onConfirm={finish} onCancel={() => setAsking(false)}>
          {fix > 0 && <p className="font-semibold text-amber-900">“Things to check” still lists {fix} {fix === 1 ? 'thing' : 'things'} to put right.</p>}
          {printed?.attachmentId && <p>The copy kept on {formatDate(printed.on)} is replaced.</p>}
          {store.blobs
            ? <CheckboxField label="Visitors of the website can download it" checked={onWebsite} onChange={e => setOnWebsite(e.target.checked)} />
            : <p>The storage this school uses cannot keep files. Save the PDF yourself as well.</p>}
        </ConfirmDialog>
      )}
    </div>
  );
}
