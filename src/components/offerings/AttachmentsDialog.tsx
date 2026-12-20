import { useCallback, useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { AlertCircle, CheckCircle2, Download, FileText, Trash2 } from 'lucide-react';
import { describeError } from '../../domain/errors';
import type { Attachment, Course } from '../../domain/types';
import {
  deleteAttachment, getAttachmentBlob, listAttachments, MAX_ATTACHMENT_BYTES, saveAttachment,
} from '../../store/attachments';
import { ConfirmDialog, Modal, Notice } from '../../ui';
import { formatBytes } from './shared';

type Load =
  | { state: 'loading' }
  | { state: 'ready'; items: Attachment[] }
  | { state: 'failed'; message: string };

interface Report {
  /** Names of files the device confirmed it stored (or removed). */
  done: string[];
  /** One sentence per file that was refused or failed. */
  problems: string[];
  verb: 'Attached' | 'Deleted';
}

/** Why a file operation failed, in words a volunteer can act on. */
function why(err: unknown): string {
  const text = describeError(err);
  return text && text !== 'Something went wrong. Nothing was saved.'
    ? text
    : 'this device would not store or read the file (its storage may be full, or private browsing may be on)';
}

interface Props {
  course: Course;
  onClose: () => void;
  /** Told the new number of files whenever the stored list is re-read. */
  onCountChange?: (courseId: string, count: number) => void;
}

/**
 * Files attached to one offering (handouts, syllabi, slides). The list on
 * screen always comes from what the device says it holds: a file appears only
 * after the device confirmed it was stored.
 */
export function AttachmentsDialog({ course, onClose, onCountChange }: Props) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const reportRef = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  const notifyCount = useRef(onCountChange);
  notifyCount.current = onCountChange;

  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [busy, setBusy] = useState<string | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [toDelete, setToDelete] = useState<Attachment | null>(null);
  const [dragOver, setDragOver] = useState(false);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  /** Read the list back from the device. Returns false when it could not be read. */
  const refresh = useCallback(async (): Promise<boolean> => {
    try {
      const items = await listAttachments(course.id);
      if (!alive.current) return true;
      setLoad({ state: 'ready', items });
      notifyCount.current?.(course.id, items.length);
      return true;
    } catch (err) {
      if (alive.current) setLoad({ state: 'failed', message: why(err) });
      return false;
    }
  }, [course.id]);

  useEffect(() => { void refresh(); }, [refresh]);

  const addFiles = async (files: File[]) => {
    if (files.length === 0 || busy) return;
    const done: string[] = [];
    const problems: string[] = [];
    setReport(null);
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (alive.current) setBusy(files.length === 1 ? `Attaching “${file.name}”…` : `Attaching file ${i + 1} of ${files.length}…`);
      try {
        await saveAttachment(course.id, file);
        done.push(file.name);
      } catch (err) {
        // The data layer's own refusal (too large) already names the file.
        const text = why(err);
        problems.push(text.includes(file.name) ? text : `“${file.name}” was not attached: ${text}`);
      }
    }
    const listed = await refresh();
    if (!alive.current) return;
    if (!listed && done.length > 0) {
      problems.push('The list of files could not be read back from this device, so it may be out of date. Close this window and open it again to check.');
    }
    setBusy(null);
    setReport({ done, problems, verb: 'Attached' });
    if (inputRef.current) inputRef.current.value = '';
    reportRef.current?.focus();
  };

  const download = async (a: Attachment) => {
    setReport(null);
    try {
      const blob = await getAttachmentBlob(a.id, a.type);
      if (!blob) {
        if (alive.current) setReport({ done: [], verb: 'Attached', problems: [`“${a.name}” is listed, but its contents are missing from this device, so it cannot be downloaded.`] });
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = a.name;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Give the browser time to start the download before the address is withdrawn.
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      if (alive.current) setReport({ done: [], verb: 'Attached', problems: [`“${a.name}” could not be downloaded: ${why(err)}`] });
    }
  };

  const confirmDelete = async () => {
    const a = toDelete;
    if (!a) return;
    setToDelete(null);
    setReport(null);
    setBusy(`Deleting “${a.name}”…`);
    let deleted = false;
    const problems: string[] = [];
    try {
      await deleteAttachment(a.id);
      deleted = true;
    } catch (err) {
      problems.push(`“${a.name}” was not deleted: ${why(err)}`);
    }
    const listed = await refresh();
    if (!alive.current) return;
    if (!listed && deleted) problems.push('The list of files could not be read back from this device, so it may be out of date.');
    setBusy(null);
    setReport({ done: deleted ? [a.name] : [], problems, verb: 'Deleted' });
    reportRef.current?.focus();
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer?.files?.length) void addFiles(Array.from(e.dataTransfer.files));
  };

  const items = load.state === 'ready' ? load.items : [];
  const totalBytes = items.reduce((n, a) => n + a.size, 0);
  const maxMb = Math.round(MAX_ATTACHMENT_BYTES / 1024 / 1024);

  return (
    <>
      <Modal
        title={`Files for “${course.title}”`}
        size="lg"
        onClose={onClose}
        footer={<button type="button" className="btn-primary" onClick={onClose}>Done</button>}
      >
        <div className="space-y-5">
          <p className="text-base text-gray-800">
            Handouts, syllabi, slides or recordings for this offering. Files are kept on this device only.
          </p>

          <div
            onDragOver={e => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            className={`rounded-xl border-2 border-dashed p-4 ${dragOver ? 'border-blue-700 bg-blue-50' : 'border-gray-400 bg-gray-50'}`}
          >
            <label htmlFor={inputId} className="field-label">Add files</label>
            <p id={`${inputId}-help`} className="field-help">
              Choose one or more files, or drag them onto this box. Each file can be up to {maxMb} MB.
            </p>
            <input
              ref={inputRef}
              id={inputId}
              type="file"
              multiple
              disabled={busy !== null}
              aria-describedby={`${inputId}-help`}
              onChange={e => { void addFiles(Array.from(e.target.files ?? [])); }}
              className="block w-full text-base text-gray-900 rounded-lg
                         file:mr-3 file:min-h-[44px] file:px-4 file:py-2 file:rounded-lg file:border file:border-solid file:border-gray-500
                         file:bg-white file:text-gray-900 file:font-semibold file:cursor-pointer hover:file:bg-gray-100
                         disabled:opacity-60"
            />
          </div>

          <div ref={reportRef} tabIndex={-1} className="outline-none space-y-2">
            <div role="status" aria-live="polite">
              {busy && <p className="text-base font-semibold text-gray-900">{busy}</p>}
              {!busy && report && report.done.length > 0 && (
                <p className="text-base text-green-900 font-semibold flex items-start gap-2">
                  <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    {report.verb} {report.done.length === 1 ? `“${report.done[0]}”` : `${report.done.length} files`}.
                  </span>
                </p>
              )}
            </div>
            {!busy && report && report.problems.length > 0 && (
              <div role="alert" className="border border-red-400 bg-red-50 text-red-950 rounded-xl px-4 py-3 text-base">
                <p className="font-semibold flex items-center gap-2">
                  <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
                  {report.problems.length === 1 ? 'There was a problem.' : `There were ${report.problems.length} problems.`}
                </p>
                <ul className="mt-1 list-disc pl-6 space-y-1">
                  {report.problems.map((p, i) => <li key={i}>{p}</li>)}
                </ul>
              </div>
            )}
          </div>

          <section aria-labelledby={`${inputId}-list`}>
            <h3 id={`${inputId}-list`} className="text-lg font-semibold text-gray-900">
              Attached files
              {load.state === 'ready' && items.length > 0 && (
                <span className="font-normal text-base text-gray-700">
                  {' '}— {items.length} {items.length === 1 ? 'file' : 'files'}, {formatBytes(totalBytes)} in total
                </span>
              )}
            </h3>

            {load.state === 'loading' && <p className="mt-2 text-base text-gray-800">Looking for attached files…</p>}

            {load.state === 'failed' && (
              <div className="mt-2">
                <Notice
                  tone="danger"
                  title="The files for this offering could not be read."
                  action={<button type="button" className="btn-secondary" onClick={() => { setLoad({ state: 'loading' }); void refresh(); }}>Try again</button>}
                >
                  {load.message} Files cannot be listed or added until this works.
                </Notice>
              </div>
            )}

            {load.state === 'ready' && items.length === 0 && (
              <p className="mt-2 text-base text-gray-800">
                No files are attached to this offering yet. Use “Add files” above to attach a handout or syllabus.
              </p>
            )}

            {load.state === 'ready' && items.length > 0 && (
              <ul className="mt-2 divide-y divide-gray-200 border border-gray-200 rounded-xl">
                {items.map(a => (
                  <li key={a.id} className="p-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                    <FileText className="w-6 h-6 shrink-0 text-gray-700" aria-hidden="true" />
                    <div className="flex-1 min-w-[10rem]">
                      <p className="text-base font-semibold text-gray-900 break-words">{a.name}</p>
                      <p className="text-sm text-gray-700">
                        {formatBytes(a.size)} · added {new Date(a.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={busy !== null}
                        onClick={() => { void download(a); }}
                        aria-label={`Download ${a.name}`}
                      >
                        <Download className="w-5 h-5" aria-hidden="true" />Download
                      </button>
                      <button
                        type="button"
                        className="btn-secondary text-red-800"
                        disabled={busy !== null}
                        onClick={() => setToDelete(a)}
                        aria-label={`Delete ${a.name}`}
                      >
                        <Trash2 className="w-5 h-5" aria-hidden="true" />Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </Modal>

      {toDelete && (
        <ConfirmDialog
          title="Delete this file?"
          confirmLabel="Delete file"
          destructive
          onConfirm={() => { void confirmDelete(); }}
          onCancel={() => setToDelete(null)}
        >
          <p>
            “{toDelete.name}” will be removed from this device. This cannot be undone. Copies you already
            downloaded or handed out are not affected.
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}
