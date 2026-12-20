import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, GraduationCap, Plus, ReceiptText, Upload } from 'lucide-react';
import { formatCents } from '../domain/money';
import { formatDate, normalizeName } from '../domain/text';
import { PAYMENT_CATEGORIES, PAYMENT_METHODS, type Db, type Payment } from '../domain/types';
import { downloadCSV } from '../io/csv';
import { offeringsCell, paymentsCsv } from '../io/exports';
import { inRange, ledgerTotals } from '../reports/finance';
import { useDb } from '../store/hooks';
import { paymentsNeedingReview, sortedPayments, unvoidPayment } from '../store/payments';
import { studentById } from '../store/students';
import {
  CheckboxField, DemoBadge, EmptyState, Notice, PageHeader, SelectField, Stat, TabPanel, Tabs, TextField,
  useSave, useToast, type TabDef,
} from '../ui';
import { ImportPayments } from './ledger/ImportPayments';
import { NeedsReview } from './ledger/NeedsReview';
import { PaymentForm, type PaymentPreset } from './ledger/PaymentForm';
import { batchOf, lockOf, payerLabel } from './ledger/paymentText';
import { VoidDialog } from './ledger/VoidDialog';
import { datedFileName, personDetail, personName, plural, useFocusRequest } from './people/shared';

type View = 'entries' | 'review';

type Dialog =
  | null
  | { kind: 'add' }
  | { kind: 'import' }
  | { kind: 'edit'; id: string }
  | { kind: 'refund'; id: string }
  | { kind: 'void'; id: string };

/** Rows shown before "Show more" is needed, so a long ledger stays quick to scroll. */
const PAGE = 100;

/** "Class" filter choice for entries that belong to no class at all. */
const NO_CLASS = '__none__';

/** True when any part of the entry belongs to the class (a voided entry keeps its class). */
function inClass(p: Payment, choice: string): boolean {
  if (choice === NO_CLASS) return !p.courseId && !p.allocations?.length;
  return p.courseId === choice || !!p.allocations?.some(a => a.courseId === choice);
}

/** Starting values for a refund of an existing entry: same payer and class, the amount reversed. */
function refundPreset(p: Payment): PaymentPreset {
  return {
    studentId: p.studentId,
    payerName: p.payerName,
    category: p.category,
    method: p.method,
    amountCents: -Math.abs(p.amountCents),
    courseId: p.courseId,
    allocations: p.courseId ? undefined : p.allocations?.map(a => ({ courseId: a.courseId, amountCents: -Math.abs(a.amountCents) })),
    description: `Refund of ${p.description || p.category.toLowerCase()} (${formatDate(p.date)})`,
    refundOf: p,
  };
}

function matchesText(db: Db, p: Payment, query: string): boolean {
  const words = normalizeName(query).split(' ').filter(Boolean);
  if (words.length === 0) return true;
  const student = studentById(db, p.studentId);
  const text = normalizeName([
    p.payerName, student ? personName(student) : '', p.description, p.checkNumber ?? '', p.category, p.method,
  ].join(' '));
  return words.every(w => text.includes(w));
}

/**
 * Payments Ledger: every payment received, for the treasurer and registrars.
 * Entries are corrected or voided, never deleted. Every total on this page
 * comes from `ledgerTotals` run on exactly the entries listed, so the page
 * cannot disagree with the reports.
 */
export default function Transactions() {
  const db = useDb();
  const save = useSave();
  const toast = useToast();
  const [params, setParams] = useSearchParams();

  const [view, setView] = useState<View>(() => (params.get('tab') === 'review' ? 'review' : 'entries'));
  const [personFilter, setPersonFilter] = useState<string>(() => params.get('person') ?? '');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [category, setCategory] = useState('');
  const [method, setMethod] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [query, setQuery] = useState('');
  const [showVoided, setShowVoided] = useState(true);
  const [order, setOrder] = useState<'newest' | 'oldest'>('newest');
  const [limit, setLimit] = useState(PAGE);
  const [downloadFailed, setDownloadFailed] = useState(false);
  const [reviewHeading, focusReview] = useFocusRequest<HTMLHeadingElement>();
  const tableRef = useRef<HTMLTableElement>(null);
  const countRef = useRef<HTMLParagraphElement>(null);
  // After an entry is voided or restored its buttons change; put the keyboard back on that row.
  const [rowFocus, setRowFocus] = useState<{ id: string; tick: number } | null>(null);

  useEffect(() => {
    if (!rowFocus) return;
    const row = [...(tableRef.current?.querySelectorAll<HTMLElement>('tr[data-payment]') ?? [])]
      .find(tr => tr.dataset.payment === rowFocus.id);
    (row?.querySelector<HTMLElement>('td:last-child button, td:last-child a') ?? countRef.current)?.focus();
  }, [rowFocus]);
  const focusRow = (id: string) => setRowFocus(prev => ({ id, tick: (prev?.tick ?? 0) + 1 }));

  // A link such as /transactions?person=… applies once; the address is then tidied.
  useEffect(() => {
    if (params.has('person') || params.has('tab')) {
      const next = new URLSearchParams(params);
      next.delete('person');
      next.delete('tab');
      setParams(next, { replace: true });
    }
  }, [params, setParams]);

  const wholeLedger = useMemo(() => ledgerTotals(db), [db]);
  const all = useMemo(() => sortedPayments(db), [db]);
  const reviewCount = useMemo(() => paymentsNeedingReview(db).length, [db]);
  const filterPerson = studentById(db, personFilter);
  const badRange = !!from && !!to && from > to;

  const filtered = useMemo(() => {
    const rows = all.filter(p =>
      (showVoided || !p.voided)
      && inRange(p, { from: from || undefined, to: to || undefined })
      && (!category || p.category === category)
      && (!method || p.method === method)
      && (!classFilter || inClass(p, classFilter))
      && (!personFilter || p.studentId === personFilter)
      && matchesText(db, p, query));
    return order === 'oldest' ? [...rows].reverse() : rows;
  }, [all, db, showVoided, from, to, category, method, classFilter, personFilter, query, order]);

  // The same report function the rest of Schola uses, run on exactly the entries listed
  // (a voided entry counts as nothing), so the figures here always agree with the ledger.
  const totals = useMemo(() => ledgerTotals({ ...db, payments: filtered }), [db, filtered]);
  const voidedShown = totals.voidedCount;
  const visible = filtered.slice(0, limit);
  const filtering = !!(from || to || category || method || classFilter || query.trim() || personFilter || !showVoided);
  // Entries shared with another class are listed (and counted) whole when one class is chosen.
  const sharedWithOtherClasses = classFilter && classFilter !== NO_CLASS
    ? filtered.filter(p => !p.voided && (p.allocations?.length ?? 0) > 0
      && p.allocations!.reduce((n, a) => (a.courseId === classFilter ? n + a.amountCents : n), 0) !== p.amountCents).length
    : 0;

  const clearFilters = () => {
    setFrom(''); setTo(''); setCategory(''); setMethod(''); setClassFilter(''); setQuery('');
    setShowVoided(true); setPersonFilter(''); setLimit(PAGE);
  };

  const exportLedger = () => {
    if (filtered.length === 0) { toast.info('There are no ledger entries to export with these filters.'); return; }
    const fileName = datedFileName('schola-ledger');
    if (downloadCSV(fileName, paymentsCsv(db, filtered))) {
      setDownloadFailed(false);
      toast.info(`Download started: ${fileName} (${plural(filtered.length, 'entry', 'entries')}${filtering ? ', filtered' : ''}). Look in your Downloads folder.`);
    } else {
      setDownloadFailed(true);
    }
  };

  const restore = (p: Payment) => {
    const out = save(d => unvoidPayment(d, p.id), `Restored the ${formatCents(p.amountCents)} entry for ${payerLabel(db, p)}. It counts again.`);
    if (out.ok) focusRow(p.id);
  };

  const dialogPayment = dialog && 'id' in dialog ? db.payments.find(p => p.id === dialog.id) : undefined;
  const byCategory = PAYMENT_CATEGORIES.filter(c => totals.byCategory[c] !== 0);
  const byMethod = PAYMENT_METHODS.filter(m => totals.byMethod[m] !== 0);

  const tabs: TabDef<View>[] = [
    { id: 'entries', label: `All entries (${all.length})` },
    { id: 'review', label: `Needs review (${reviewCount})` },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payments Ledger"
        description="Every payment received. This ledger is the one place money is recorded: every report is added up from it. Entries are corrected or voided, never deleted, so the record stays complete."
        actions={
          <>
            <button type="button" className="btn-primary" onClick={() => setDialog({ kind: 'add' })}>
              <Plus className="w-5 h-5" aria-hidden="true" />Record a payment
            </button>
            <button type="button" className="btn-secondary" onClick={() => setDialog({ kind: 'import' })}>
              <Upload className="w-5 h-5" aria-hidden="true" />Import payments (CSV)
            </button>
            <button type="button" className="btn-secondary" onClick={exportLedger}>
              <Download className="w-5 h-5" aria-hidden="true" />Export ledger (CSV)
            </button>
          </>
        }
      />

      {downloadFailed && (
        <Notice
          tone="danger"
          title="The download could not start"
          action={<button type="button" className="btn-secondary" onClick={() => setDownloadFailed(false)}>Dismiss</button>}
        >
          This device or browser did not let Schola create the file. Nothing on the ledger was changed.
          Try again, or try a different browser.
        </Notice>
      )}

      <Tabs tabs={tabs} value={view} onChange={setView} label="Payments Ledger" idBase="ledger" />

      {view === 'entries' && (
        <TabPanel idBase="ledger" id="entries">
          <div className="space-y-4">
            {reviewCount > 0 && (
              <Notice
                tone="warning"
                title={`${plural(reviewCount, 'payment needs', 'payments need')} a person to check who paid`}
                action={
                  <button type="button" className="btn-secondary" onClick={() => { setView('review'); focusReview(); }}>
                    Open “Needs review”
                  </button>
                }
              >
                They were linked to a person by name during an import, or are course fees not linked to anyone.
              </Notice>
            )}

            {all.length === 0 ? (
              <EmptyState
                icon={<ReceiptText className="w-10 h-10" />}
                title="The ledger is empty"
                action={
                  <>
                    <button type="button" className="btn-primary" onClick={() => setDialog({ kind: 'add' })}>Record a payment</button>
                    <button type="button" className="btn-secondary" onClick={() => setDialog({ kind: 'import' })}>Import payments (CSV)</button>
                  </>
                }
              >
                Payments appear here when they are recorded on this page, come in with a registration,
                are entered as door money on a class roster, or are imported from a CSV file.
              </EmptyState>
            ) : (
              <>
                {personFilter && (
                  <Notice
                    tone="info"
                    title={filterPerson ? `Showing only payments from ${personName(filterPerson)}` : 'Showing only one person’s payments'}
                    action={<button type="button" className="btn-secondary" onClick={() => setPersonFilter('')}>Show everyone’s payments</button>}
                  >
                    {filterPerson ? personDetail(filterPerson) : 'That person is no longer in the directory.'}
                  </Notice>
                )}

                <section aria-label="Search and filters" className="card space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <TextField
                      label="From date" type="date" required={false} value={from} max={to || undefined}
                      onChange={e => { setFrom(e.target.value); setLimit(PAGE); }}
                    />
                    <TextField
                      label="To date" type="date" required={false} value={to} min={from || undefined}
                      error={badRange ? 'This date is before the “from” date, so nothing can match.' : null}
                      onChange={e => { setTo(e.target.value); setLimit(PAGE); }}
                    />
                    <SelectField label="Category" value={category} onChange={e => { setCategory(e.target.value); setLimit(PAGE); }}>
                      <option value="">All categories</option>
                      {PAYMENT_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                    </SelectField>
                    <SelectField label="How it was paid" value={method} onChange={e => { setMethod(e.target.value); setLimit(PAGE); }}>
                      <option value="">All methods</option>
                      {PAYMENT_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
                    </SelectField>
                    <SelectField
                      label="Class" value={classFilter} onChange={e => { setClassFilter(e.target.value); setLimit(PAGE); }}
                      help="Entries for one class."
                    >
                      <option value="">All classes, or none</option>
                      {db.courses.map(c => (
                        <option key={c.id} value={c.id}>
                          {c.code ? `${c.code} — ${c.title}` : c.title}{c.archived ? ' (archived)' : ''}
                        </option>
                      ))}
                      <option value={NO_CLASS}>Not tied to a class</option>
                    </SelectField>
                    <TextField
                      label="Search the ledger" type="search" required={false} value={query} autoComplete="off"
                      onChange={e => { setQuery(e.target.value); setLimit(PAGE); }}
                      help="By payer, description or check number."
                      className="sm:col-span-2"
                    />
                    <SelectField
                      label="Order" value={order} onChange={e => setOrder(e.target.value === 'oldest' ? 'oldest' : 'newest')}
                      help="By the date the money was received."
                    >
                      <option value="newest">Newest first</option>
                      <option value="oldest">Oldest first</option>
                    </SelectField>
                  </div>
                  <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-8">
                    <CheckboxField
                      label="Show voided entries" checked={showVoided}
                      onChange={e => { setShowVoided(e.target.checked); setLimit(PAGE); }}
                      help="Voided entries are crossed out and count as $0.00 either way."
                    />
                    {filtering && (
                      <button type="button" className="btn-ghost sm:ml-auto" onClick={clearFilters}>Clear search and filters</button>
                    )}
                  </div>
                </section>

                <section aria-labelledby="ledger-totals" className="grid gap-4 lg:grid-cols-3">
                  <h2 id="ledger-totals" className="sr-only">{filtering ? 'Totals of the entries shown' : 'Ledger totals'}</h2>
                  <Stat
                    label={filtering ? 'Total of the entries shown' : 'Ledger total'}
                    value={formatCents(totals.totalCents)}
                    hint={
                      <>
                        {plural(totals.count, 'entry counts', 'entries count')}
                        {totals.voidedCount > 0 ? `; ${plural(totals.voidedCount, 'voided entry', 'voided entries')} (counted as $0.00)` : ''}.
                        {totals.refundedCents > 0
                          ? ` Received ${formatCents(totals.receivedCents)}, refunded ${formatCents(totals.refundedCents)}.`
                          : ''}
                        {filtering ? ` The whole ledger is ${formatCents(wholeLedger.totalCents)}.` : ''}
                      </>
                    }
                    icon={<ReceiptText className="w-6 h-6" />}
                  />
                  <Stat
                    label="Course fees received"
                    value={formatCents(totals.byCategory['Course Fee'])}
                    hint={filtering
                      ? `The “Course Fee” part of the entries shown. The whole ledger has ${formatCents(wholeLedger.byCategory['Course Fee'])}.`
                      : 'The “Course Fee” part of the ledger total, refunds taken off.'}
                    icon={<GraduationCap className="w-6 h-6" />}
                  />
                  <div className="card grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
                    <Breakdown title="By category" rows={byCategory.map(c => [c, totals.byCategory[c]])} />
                    <Breakdown title="By how it was paid" rows={byMethod.map(m => [m, totals.byMethod[m]])} />
                  </div>
                </section>

                <p ref={countRef} tabIndex={-1} aria-live="polite" className="text-base text-gray-900 font-medium outline-none">
                  Showing {filtered.length} of {plural(all.length, 'entry', 'entries')}.
                  {' '}Total of the entries shown: {formatCents(totals.totalCents)}
                  {voidedShown > 0 ? ` (${plural(voidedShown, 'voided entry counts', 'voided entries count')} as $0.00)` : ''}.
                </p>

                {sharedWithOtherClasses > 0 && (
                  <Notice tone="info">
                    {plural(sharedWithOtherClasses, 'entry here is', 'entries here are')} split with other classes or only
                    partly for this class. Each is listed and counted in full, so this total can be more than the class
                    received. For the amount that belongs to one class alone, see “Revenue” on the Reports page.
                  </Notice>
                )}

                {filtered.length === 0 ? (
                  <EmptyState
                    title="No entries match"
                    action={<button type="button" className="btn-secondary" onClick={clearFilters}>Clear search and filters</button>}
                  >
                    Widen the dates, set the category, method and class back to “All”, or search for less.
                  </EmptyState>
                ) : (
                  <div className="card p-0 overflow-hidden">
                    <div className="overflow-x-auto">
                      <table ref={tableRef} className="w-full">
                        <caption className="sr-only">
                          Ledger entries{filtering ? ' that match the search and filters' : ''}, {order === 'newest' ? 'newest' : 'oldest'} first,
                          with a total at the end.
                        </caption>
                        <thead className="bg-gray-50 border-b border-gray-200">
                          <tr>
                            <th scope="col" className="table-header">Date</th>
                            <th scope="col" className="table-header">Payer</th>
                            <th scope="col" className="table-header">Description</th>
                            <th scope="col" className="table-header">Category</th>
                            <th scope="col" className="table-header">Class</th>
                            <th scope="col" className="table-header">Method</th>
                            <th scope="col" className="table-header">Check no.</th>
                            <th scope="col" className="table-header text-right">Amount</th>
                            <th scope="col" className="table-header">Status</th>
                            <th scope="col" className="table-header">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200">
                          {visible.map(p => (
                            <LedgerRow
                              key={p.id}
                              db={db}
                              payment={p}
                              onEdit={() => setDialog({ kind: 'edit', id: p.id })}
                              onVoid={() => setDialog({ kind: 'void', id: p.id })}
                              onRefund={() => setDialog({ kind: 'refund', id: p.id })}
                              onRestore={() => restore(p)}
                            />
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="bg-gray-50 border-t-2 border-gray-300">
                            <th scope="row" colSpan={7} className="table-cell text-left font-semibold">
                              Total of the {plural(filtered.length, 'entry', 'entries')} shown
                              {filtered.length > visible.length ? ` (including ${filtered.length - visible.length} further down)` : ''}
                            </th>
                            <td className="table-cell text-right font-bold tabular-nums whitespace-nowrap">{formatCents(totals.totalCents)}</td>
                            <td colSpan={2} className="table-cell">
                              {voidedShown > 0 ? `${plural(voidedShown, 'voided entry', 'voided entries')} counted as $0.00` : ''}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                    {filtered.length > visible.length && (
                      <div className="border-t border-gray-200 p-3 text-center">
                        <button type="button" className="btn-secondary" onClick={() => setLimit(n => n + PAGE)}>
                          Show {Math.min(PAGE, filtered.length - visible.length)} more ({filtered.length - visible.length} not shown)
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </TabPanel>
      )}

      {view === 'review' && (
        <TabPanel idBase="ledger" id="review">
          <NeedsReview db={db} headingRef={reviewHeading} onEdit={id => setDialog({ kind: 'edit', id })} />
        </TabPanel>
      )}

      {dialog?.kind === 'add' && (
        <PaymentForm db={db} onClose={() => setDialog(null)} onSaved={() => setDialog(null)} />
      )}
      {dialog?.kind === 'edit' && dialogPayment && (
        <PaymentForm key={dialogPayment.id} db={db} payment={dialogPayment} onClose={() => setDialog(null)} onSaved={() => setDialog(null)} />
      )}
      {dialog?.kind === 'refund' && dialogPayment && (
        <PaymentForm
          key={`refund-${dialogPayment.id}`} db={db} preset={refundPreset(dialogPayment)}
          onClose={() => setDialog(null)} onSaved={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'void' && dialogPayment && (
        <VoidDialog
          db={db} payment={dialogPayment} onClose={() => setDialog(null)}
          onVoided={() => { setDialog(null); focusRow(dialogPayment.id); }}
        />
      )}
      {dialog?.kind === 'import' && (
        <ImportPayments
          db={db} onClose={() => setDialog(null)}
          onReview={() => { setDialog(null); setView('review'); focusReview(); }}
        />
      )}
    </div>
  );
}

interface RowProps {
  db: Db;
  payment: Payment;
  onEdit: () => void;
  onVoid: () => void;
  onRefund: () => void;
  onRestore: () => void;
}

function LedgerRow({ db, payment: p, onEdit, onVoid, onRefund, onRestore }: RowProps) {
  const student = studentById(db, p.studentId);
  const lock = lockOf(db, p);
  const batch = batchOf(db, p);
  const strike = p.voided ? 'line-through decoration-2' : '';
  const who = student ? personName(student) : p.payerName || 'No name given';
  // Enough to tell this entry from every other one when a screen reader lists the buttons.
  const about = `${who}, ${formatCents(p.amountCents)}, ${formatDate(p.date)}`;
  const writtenDifferently = !!student && !!p.payerName && normalizeName(p.payerName) !== normalizeName(personName(student));

  return (
    <tr data-payment={p.id} className={p.voided ? 'bg-gray-50' : 'hover:bg-gray-50'}>
      <td className={`table-cell whitespace-nowrap ${strike}`}>{formatDate(p.date)}</td>
      <td className="table-cell min-w-[11rem]">
        {student ? (
          <Link
            to={`/students?person=${encodeURIComponent(student.id)}`}
            className={`font-semibold text-blue-800 underline underline-offset-2 hover:text-blue-950 ${strike}`}
          >
            {who}<span className="sr-only">: open this person’s record</span>
          </Link>
        ) : (
          <span className={`font-semibold ${strike}`}>{who}</span>
        )}
        <span className="block text-sm text-gray-800 break-words">
          {student ? personDetail(student) : 'Not linked to a person in the directory'}
        </span>
        {writtenDifferently && <span className="block text-sm text-gray-800 break-words">Written as “{p.payerName}”</span>}
        {p.matchBasis === 'name-unique' && !p.voided && (
          <span className="badge mt-1 bg-amber-100 text-amber-900 border border-amber-300">Linked by name: needs review</span>
        )}
      </td>
      <td className={`table-cell min-w-[12rem] break-words ${strike}`}>{p.description}</td>
      <td className={`table-cell whitespace-nowrap ${strike}`}>{p.category}</td>
      <td className={`table-cell ${strike}`}>{offeringsCell(db, p)}</td>
      <td className={`table-cell whitespace-nowrap ${strike}`}>{p.method}</td>
      <td className={`table-cell whitespace-nowrap ${strike}`}>{p.checkNumber ?? ''}</td>
      <td className="table-cell text-right tabular-nums whitespace-nowrap">
        <span className={`font-semibold ${strike}`}>{formatCents(p.amountCents)}</span>
        {p.voided && <span className="block text-sm text-gray-800">counts as $0.00</span>}
      </td>
      <td className="table-cell min-w-[10rem]">
        <span className="font-semibold">{p.voided ? 'Voided' : p.amountCents < 0 ? 'Refund' : 'Recorded'}</span>
        {p.voided && (
          <span className="block text-sm text-gray-800 break-words">
            Reason: {p.voidReason || 'none given'}
            {p.voidedAt ? ` (${new Date(p.voidedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })})` : ''}
          </span>
        )}
        {p.sessionId && <span className="block text-sm text-gray-800">From attendance</span>}
        {batch && (
          <span className="block text-sm text-gray-800 break-words">
            In deposit “{batch.label}”{batch.status === 'reconciled' ? ' (reconciled)' : ''}
          </span>
        )}
        {p.demo && <span className="block mt-1"><DemoBadge /></span>}
      </td>
      <td className="table-cell min-w-[13rem]">
        {lock?.kind === 'attendance' ? (
          <p className="text-sm text-gray-800">
            Read-only here: it comes from an attendance record. Change the door money or donations
            on <Link to="/rosters" className="text-blue-800 underline font-semibold">Rosters &amp; Attendance</Link>.
          </p>
        ) : p.voided ? (
          <button type="button" className="btn-ghost" onClick={onRestore} aria-label={`Restore the voided entry: ${about}`}>Restore</button>
        ) : (
          <>
            {lock?.kind === 'reconciled' ? (
              <p className="text-sm text-gray-800">
                Locked: its deposit has been reconciled. To change it, reopen the deposit
                on <Link to="/batches" className="text-blue-800 underline font-semibold">Deposits</Link>.
              </p>
            ) : (
              <>
                <button type="button" className="btn-ghost" onClick={onEdit} aria-label={`Edit the entry: ${about}`}>Edit</button>
                <button type="button" className="btn-ghost" onClick={onVoid} aria-label={`Void the entry: ${about}`}>Void</button>
              </>
            )}
            {p.amountCents > 0 && (
              <button type="button" className="btn-ghost" onClick={onRefund} aria-label={`Record refund for the entry: ${about}`}>Record refund</button>
            )}
          </>
        )}
      </td>
    </tr>
  );
}

/** A short list of amounts under a small heading, for the totals card. */
function Breakdown({ title, rows }: { title: string; rows: [string, number][] }) {
  return (
    <div>
      <h3 className="text-sm font-medium text-gray-700">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-base text-gray-800 mt-1">Nothing counted.</p>
      ) : (
        <dl className="mt-1">
          {rows.map(([label, cents]) => (
            <div key={label} className="flex items-baseline justify-between gap-3 border-b border-gray-200 py-1">
              <dt className="text-base text-gray-900">{label}</dt>
              <dd className="text-base font-semibold text-gray-900 tabular-nums">{formatCents(cents)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
