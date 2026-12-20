import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Archive, ArchiveRestore, Copy, Download, FolderOpen, MoreHorizontal, Paperclip, Pencil, Plus, Trash2,
} from 'lucide-react';
import { DomainError, describeError } from '../domain/errors';
import { formatPrice } from '../domain/money';
import type { Course } from '../domain/types';
import { downloadCSV } from '../io/csv';
import { coursesCsv } from '../io/exports';
import { deleteAttachment, listAttachments } from '../store/attachments';
import { courseUsage, deleteCourse, setCourseArchived } from '../store/courses';
import { courseById, enrolledCount, seatsLeft } from '../store/enrollments';
import { tryMutate, useDb } from '../store/hooks';
import {
  ConfirmDialog, DemoBadge, EmptyState, Modal, Notice, PageHeader, SelectField, TextField, useSave, useToast,
} from '../ui';
import { AttachmentsDialog } from './offerings/AttachmentsDialog';
import { OfferingForm, type OfferingFormMode } from './offerings/OfferingForm';
import { OfferingPicture } from './offerings/OfferingPicture';
import { byTitle, dayTimeLabel, FORMAT_LABELS } from './offerings/shared';

type StatusFilter = 'active' | 'archived' | 'all';
const NO_TERM = '\u0000none';

type Dialog =
  | { kind: 'form'; mode: OfferingFormMode }
  | { kind: 'files'; courseId: string }
  | { kind: 'more'; courseId: string }
  | { kind: 'delete'; courseId: string }
  | { kind: 'cannot-delete'; courseId: string; message: string }
  | null;

/** "3 enrollments, 2 payments and 1 attendance record" — only the kinds that exist. */
function usageInWords(u: ReturnType<typeof courseUsage>): string {
  const parts = [
    u.enrollments && `${u.enrollments} ${u.enrollments === 1 ? 'enrollment' : 'enrollments'}`,
    u.registrations && `${u.registrations} ${u.registrations === 1 ? 'registration' : 'registrations'}`,
    u.payments && `${u.payments} ${u.payments === 1 ? 'payment' : 'payments'}`,
    u.sessions && `${u.sessions} attendance ${u.sessions === 1 ? 'record' : 'records'}`,
  ].filter((p): p is string => Boolean(p));
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** The class catalog: add, edit, copy, archive and delete offerings, and manage their files. */
export default function OfferingsManager() {
  const db = useDb();
  const save = useSave();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [status, setStatus] = useState<StatusFilter>('active');
  const [term, setTerm] = useState('all');
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [downloadProblem, setDownloadProblem] = useState(false);
  /** Number of attached files per offering; null until read (or when it cannot be read). */
  const [fileCounts, setFileCounts] = useState<Record<string, number> | null>(null);
  const resultsRef = useRef<HTMLParagraphElement>(null);

  // How many files each offering has, for the "Files" buttons. Not essential: without it the buttons show no number.
  useEffect(() => {
    let alive = true;
    listAttachments()
      .then(all => {
        if (!alive) return;
        const counts: Record<string, number> = {};
        for (const a of all) counts[a.courseId] = (counts[a.courseId] ?? 0) + 1;
        setFileCounts(counts);
      })
      .catch(() => { if (alive) setFileCounts(null); });
    return () => { alive = false; };
  }, []);

  const onCountChange = useCallback((courseId: string, count: number) => {
    setFileCounts(prev => ({ ...(prev ?? {}), [courseId]: count }));
  }, []);

  // A link such as /offerings?edit=<id> (from the schedule) opens that offering's form straight away.
  const editId = searchParams.get('edit');
  const [missingEdit, setMissingEdit] = useState(false);
  const dbRef = useRef(db);
  dbRef.current = db;
  useEffect(() => {
    if (!editId) return;
    const course = courseById(dbRef.current, editId);
    if (course) setDialog({ kind: 'form', mode: { kind: 'edit', course } });
    else setMissingEdit(true);
    setSearchParams({}, { replace: true });
  }, [editId, setSearchParams]);

  const terms = useMemo(
    () => [...new Set(db.courses.map(c => c.term.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [db.courses],
  );
  const anyWithoutTerm = db.courses.some(c => !c.term.trim());
  const activeTotal = db.courses.filter(c => !c.archived).length;
  const archivedTotal = db.courses.length - activeTotal;

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return db.courses
      .filter(c => status === 'all' || (status === 'archived') === Boolean(c.archived))
      .filter(c => term === 'all' || (term === NO_TERM ? !c.term.trim() : c.term.trim() === term))
      .filter(c => !q || [c.code, c.title, c.instructor, c.category, c.location, c.term, c.day, c.time, FORMAT_LABELS[c.format]]
        .some(v => String(v ?? '').toLowerCase().includes(q)))
      .sort(byTitle);
  }, [db.courses, status, term, query]);

  /** When the button that had the cursor has gone (its row left the list), put the cursor on the result count. */
  const refocusIfLost = () => {
    setTimeout(() => {
      if (!document.activeElement || document.activeElement === document.body) resultsRef.current?.focus();
    }, 0);
  };

  const close = () => setDialog(null);
  const dialogCourse = dialog && 'courseId' in dialog ? courseById(db, dialog.courseId) : undefined;

  const archive = (c: Course, archived: boolean) => {
    const out = save(
      draft => setCourseArchived(draft, c.id, archived),
      archived
        ? `Archived “${c.title}”. Its history is kept and it no longer appears on the registration form. To see it here, choose “Archived” under Show.`
        : `Restored “${c.title}”. It is active again and appears on the registration form.`,
    );
    if (out.ok) { close(); refocusIfLost(); }
  };

  const askDelete = (c: Course) => {
    // Try it on a copy first, so nobody is asked "are you sure?" about something that will be refused.
    try {
      deleteCourse(structuredClone(db), c.id);
      setDialog({ kind: 'delete', courseId: c.id });
    } catch (err) {
      setDialog({ kind: 'cannot-delete', courseId: c.id, message: describeError(err) });
    }
  };

  const confirmDelete = (c: Course) => {
    const out = tryMutate(draft => deleteCourse(draft, c.id));
    if (!out.ok) {
      if (out.cause instanceof DomainError) setDialog({ kind: 'cannot-delete', courseId: c.id, message: out.error });
      else { close(); toast.error(out.error); }
      return;
    }
    close();
    toast.success(`Deleted “${c.title}”.`);
    refocusIfLost();
    // Its files have no offering to belong to any more.
    void (async () => {
      try {
        for (const file of await listAttachments(c.id)) await deleteAttachment(file.id);
        setFileCounts(prev => {
          if (!prev) return prev;
          const next = { ...prev };
          delete next[c.id];
          return next;
        });
      } catch {
        toast.info(`“${c.title}” was deleted, but its attached files could not be removed from this device's file storage.`);
      }
    })();
  };

  const exportList = () => {
    const ok = downloadCSV('schola-offerings.csv', coursesCsv(db));
    setDownloadProblem(!ok);
    if (ok) toast.info('The list of offerings was downloaded as a spreadsheet file (CSV).');
  };

  const resetFilters = () => { setStatus('all'); setTerm('all'); setQuery(''); };

  const addButton = (
    <button type="button" className="btn-primary" onClick={() => setDialog({ kind: 'form', mode: { kind: 'add' } })}>
      <Plus className="w-5 h-5" aria-hidden="true" />Add an offering
    </button>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Offerings"
        description="The catalog of classes, lectures, workshops and performances. Add next term's offerings here, change details and fees, attach handouts, and archive offerings that have finished."
        actions={
          <>
            {db.courses.length > 0 && (
              <button type="button" className="btn-secondary" onClick={exportList}>
                <Download className="w-5 h-5" aria-hidden="true" />Download list (CSV)
              </button>
            )}
            {addButton}
          </>
        }
      />

      {downloadProblem && (
        <p role="alert" className="field-error">
          The download could not be started on this device. Nothing was changed.
        </p>
      )}

      {missingEdit && (
        <Notice tone="warning" title="That offering could not be opened.">
          It is no longer in the catalog; it may have been deleted in another window.
        </Notice>
      )}

      {db.courses.length === 0 ? (
        <EmptyState
          icon={<FolderOpen className="w-10 h-10" />}
          title="No offerings yet"
          action={addButton}
        >
          Add your first class, lecture or workshop. People can register for it as soon as it is added.
        </EmptyState>
      ) : (
        <>
          <div className="card">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <TextField
                label="Search"
                optional
                type="search"
                help="Title, code, instructor or place."
                value={query}
                onChange={e => setQuery(e.target.value)}
                autoComplete="off"
              />
              <SelectField
                label="Show"
                help="Archived offerings are finished ones kept for the record."
                value={status}
                onChange={e => setStatus(e.target.value as StatusFilter)}
              >
                <option value="active">Active ({activeTotal})</option>
                <option value="archived">Archived ({archivedTotal})</option>
                <option value="all">Active and archived ({db.courses.length})</option>
              </SelectField>
              <SelectField label="Term" help="Narrow the list to one term." value={term} onChange={e => setTerm(e.target.value)}>
                <option value="all">All terms</option>
                {terms.map(t => <option key={t} value={t}>{t}</option>)}
                {anyWithoutTerm && <option value={NO_TERM}>No term set</option>}
              </SelectField>
            </div>
          </div>

          <p ref={resultsRef} tabIndex={-1} role="status" aria-live="polite" className="text-base text-gray-800 outline-none">
            Showing {shown.length} of {db.courses.length} {db.courses.length === 1 ? 'offering' : 'offerings'}.
          </p>

          {shown.length === 0 ? (
            <EmptyState
              title={status === 'active' && activeTotal === 0 && !query.trim() && term === 'all'
                ? 'There are no active offerings'
                : 'No offerings match'}
              action={<button type="button" className="btn-secondary" onClick={resetFilters}>Show all offerings</button>}
            >
              {status === 'active' && activeTotal === 0 && !query.trim() && term === 'all'
                ? `All ${archivedTotal} ${archivedTotal === 1 ? 'offering is' : 'offerings are'} archived. Add a new one, or show the archived ones to restore or copy them.`
                : 'Nothing fits the search, the term and the “Show” choice above. Change them, or show everything.'}
            </EmptyState>
          ) : (
            <div className="card p-0 overflow-hidden">
              <div className="overflow-x-auto" role="region" aria-label="Offerings table" tabIndex={0}>
                <table className="w-full min-w-[64rem]">
                  <caption className="sr-only">
                    Offerings, with instructor, day and time, term, fee, door price, seats taken and left, and status
                  </caption>
                  <thead className="bg-gray-50 border-b border-gray-200">
                    <tr>
                      <th scope="col" className="table-header">Offering</th>
                      <th scope="col" className="table-header">Instructor</th>
                      <th scope="col" className="table-header">Day and time</th>
                      <th scope="col" className="table-header">Term</th>
                      <th scope="col" className="table-header text-right">Fee</th>
                      <th scope="col" className="table-header text-right">Door price</th>
                      <th scope="col" className="table-header">Seats</th>
                      <th scope="col" className="table-header">Status</th>
                      <th scope="col" className="table-header">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {shown.map(c => {
                      const enrolled = enrolledCount(db, c.id);
                      const left = seatsLeft(db, c);
                      const files = fileCounts?.[c.id] ?? 0;
                      return (
                        <tr key={c.id} className="align-top">
                          <th scope="row" className="table-cell text-left font-normal">
                            <div className="flex items-start gap-3">
                              <OfferingPicture
                                url={c.imageUrl}
                                title={c.title}
                                alt=""
                                compact
                                className="w-14 h-14 rounded-lg shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="font-semibold text-base text-gray-900">{c.title}</div>
                                <div className="text-sm text-gray-700 flex flex-wrap items-center gap-x-2 gap-y-1">
                                  {c.code && <span>Code {c.code}</span>}
                                  <span>{[FORMAT_LABELS[c.format], c.category].filter(Boolean).join(' · ')}</span>
                                  {c.demo && <DemoBadge />}
                                </div>
                              </div>
                            </div>
                          </th>
                          <td className="table-cell">{c.instructor || <span className="text-gray-700">Not set</span>}</td>
                          <td className="table-cell">{dayTimeLabel(c) || <span className="text-gray-700">To be announced</span>}</td>
                          <td className="table-cell">{c.term || <span className="text-gray-700">Not set</span>}</td>
                          <td className="table-cell text-right tabular-nums">{formatPrice(c.feeCents)}</td>
                          <td className="table-cell text-right tabular-nums">{formatPrice(c.doorPriceCents)}</td>
                          <td className="table-cell whitespace-nowrap">
                            <div>{enrolled} of {c.capacity} enrolled</div>
                            {left > 0 ? (
                              <div className="text-gray-800">{left} {left === 1 ? 'seat' : 'seats'} left</div>
                            ) : (
                              <div>
                                <span className="badge bg-amber-100 text-amber-950 border border-amber-500 font-semibold">Full</span>
                                {enrolled > c.capacity && (
                                  <span className="ml-2 text-gray-900">{enrolled - c.capacity} over capacity</span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="table-cell">
                            {c.archived
                              ? <span className="badge bg-gray-200 text-gray-900 border border-gray-400">Archived</span>
                              : <span className="badge bg-green-100 text-green-900 border border-green-500">Active</span>}
                          </td>
                          <td className="table-cell">
                            <div className="flex flex-wrap gap-1">
                              <button
                                type="button"
                                className="btn-ghost"
                                aria-label={`Edit ${c.title}`}
                                onClick={() => setDialog({ kind: 'form', mode: { kind: 'edit', course: c } })}
                              >
                                <Pencil className="w-4 h-4" aria-hidden="true" />Edit
                              </button>
                              <button
                                type="button"
                                className="btn-ghost"
                                aria-label={`Files${fileCounts ? ` (${files})` : ''} for ${c.title}`}
                                onClick={() => setDialog({ kind: 'files', courseId: c.id })}
                              >
                                <Paperclip className="w-4 h-4" aria-hidden="true" />Files{fileCounts ? ` (${files})` : ''}
                              </button>
                              <button
                                type="button"
                                className="btn-ghost"
                                aria-label={`More actions for ${c.title}`}
                                aria-haspopup="dialog"
                                onClick={() => setDialog({ kind: 'more', courseId: c.id })}
                              >
                                <MoreHorizontal className="w-4 h-4" aria-hidden="true" />More
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {dialog?.kind === 'form' && (
        <OfferingForm mode={dialog.mode} onClose={close} onSaved={close} />
      )}

      {dialog?.kind === 'files' && dialogCourse && (
        <AttachmentsDialog course={dialogCourse} onClose={close} onCountChange={onCountChange} />
      )}

      {dialog?.kind === 'more' && dialogCourse && (
        <Modal
          title={`More actions for “${dialogCourse.title}”`}
          onClose={close}
          footer={<button type="button" className="btn-secondary" onClick={close} data-autofocus>Close</button>}
        >
          <ul className="space-y-5">
            <li>
              <button
                type="button"
                className="btn-secondary w-full sm:w-auto"
                aria-describedby="more-copy-help"
                onClick={() => setDialog({ kind: 'form', mode: { kind: 'copy', source: dialogCourse } })}
              >
                <Copy className="w-5 h-5" aria-hidden="true" />Copy as a new offering
              </button>
              <p id="more-copy-help" className="text-base text-gray-800 mt-1.5">
                Opens the Add form filled in with this offering's details, ready to adjust for the next term.
                Nothing is added until you save.
              </p>
            </li>
            <li>
              {dialogCourse.archived ? (
                <>
                  <button
                    type="button"
                    className="btn-secondary w-full sm:w-auto"
                    aria-describedby="more-archive-help"
                    onClick={() => archive(dialogCourse, false)}
                  >
                    <ArchiveRestore className="w-5 h-5" aria-hidden="true" />Restore this offering
                  </button>
                  <p id="more-archive-help" className="text-base text-gray-800 mt-1.5">
                    Makes it active again: it returns to the registration form and the schedule, and people can be enrolled in it.
                  </p>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn-secondary w-full sm:w-auto"
                    aria-describedby="more-archive-help"
                    onClick={() => archive(dialogCourse, true)}
                  >
                    <Archive className="w-5 h-5" aria-hidden="true" />Archive this offering
                  </button>
                  <p id="more-archive-help" className="text-base text-gray-800 mt-1.5">
                    For an offering that has finished. An archived offering keeps all its history — enrollments,
                    payments and attendance stay on record and in reports — but it disappears from the registration
                    form and the schedule, and nobody new can be enrolled. You can restore it at any time.
                  </p>
                </>
              )}
            </li>
            <li>
              <button
                type="button"
                className="btn-secondary w-full sm:w-auto text-red-800"
                aria-describedby="more-delete-help"
                onClick={() => askDelete(dialogCourse)}
              >
                <Trash2 className="w-5 h-5" aria-hidden="true" />Delete this offering…
              </button>
              <p id="more-delete-help" className="text-base text-gray-800 mt-1.5">
                Removes it completely. Only possible for an offering that was added by mistake and has no enrollments,
                payments or attendance. You will be asked to confirm.
              </p>
            </li>
          </ul>
        </Modal>
      )}

      {dialog?.kind === 'delete' && dialogCourse && (
        <ConfirmDialog
          title={`Delete “${dialogCourse.title}”?`}
          confirmLabel="Delete offering"
          destructive
          onConfirm={() => confirmDelete(dialogCourse)}
          onCancel={close}
        >
          <p>
            This offering has no enrollments, payments or attendance, so it can be deleted. It will be removed
            from the catalog completely. This cannot be undone.
          </p>
          {(fileCounts?.[dialogCourse.id] ?? 0) > 0 && (
            <p>
              Its {fileCounts?.[dialogCourse.id] === 1 ? 'attached file' : `${fileCounts?.[dialogCourse.id]} attached files`} will
              be deleted from this device too.
            </p>
          )}
        </ConfirmDialog>
      )}

      {dialog?.kind === 'cannot-delete' && dialogCourse && (
        <Modal
          title={`“${dialogCourse.title}” cannot be deleted`}
          onClose={close}
          footer={
            <>
              <button type="button" className="btn-secondary" onClick={close} data-autofocus>Close</button>
              {!dialogCourse.archived && (
                <button type="button" className="btn-primary" onClick={() => archive(dialogCourse, true)}>
                  <Archive className="w-5 h-5" aria-hidden="true" />Archive it instead
                </button>
              )}
            </>
          }
        >
          <div className="text-base text-gray-800 space-y-3">
            <p role="alert" className="font-semibold text-gray-900">{dialog.message}</p>
            {usageInWords(courseUsage(db, dialogCourse.id)) && (
              <p>On record for it: {usageInWords(courseUsage(db, dialogCourse.id))}.</p>
            )}
            {dialogCourse.archived ? (
              <p>It is already archived, so it no longer appears on the registration form or the schedule.</p>
            ) : (
              <p>
                Archiving keeps that history and takes the offering off the registration form and the schedule.
                You can restore it later.
              </p>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
