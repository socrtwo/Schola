import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, Upload, UserPlus, Users } from 'lucide-react';
import { formatCents } from '../domain/money';
import { formatPhone, normalizeName } from '../domain/text';
import type { Enrollment, Student } from '../domain/types';
import { downloadCSV } from '../io/csv';
import { courseLabel, studentsCsv } from '../io/exports';
import { studentBalances, type BalanceRow } from '../reports/finance';
import { useDb } from '../store/hooks';
import { possibleDuplicates, sortedStudents, studentById } from '../store/students';
import {
  CheckboxField, DemoBadge, EmptyState, Notice, PageHeader, SelectField, TabPanel, Tabs, TextField, useToast,
  type TabDef,
} from '../ui';
import { PaymentForm } from './ledger/PaymentForm';
import { DuplicatesPanel } from './people/DuplicatesPanel';
import { ImportPeople } from './people/ImportPeople';
import { PersonDetail } from './people/PersonDetail';
import { PersonForm } from './people/PersonForm';
import { datedFileName, matchesPerson, personDetail, personName, plural, useFocusRequest } from './people/shared';

type View = 'directory' | 'duplicates';

type Dialog =
  | null
  | { kind: 'add' }
  | { kind: 'import' }
  | { kind: 'detail'; id: string }
  // Both of these are opened from a person's record and return to it afterwards.
  | { kind: 'edit'; id: string }
  | { kind: 'payment'; id: string };

/** Rows shown before "Show more" is needed, so a large directory stays quick to scroll. */
const PAGE = 100;

type SortBy = 'last' | 'first' | 'city' | 'newest' | 'owes' | 'classes';
const SORTS: { id: SortBy; label: string }[] = [
  { id: 'last', label: 'Last name (A to Z)' },
  { id: 'first', label: 'First name (A to Z)' },
  { id: 'city', label: 'City (A to Z)' },
  { id: 'newest', label: 'Most recently added first' },
  { id: 'owes', label: 'Largest balance owed first' },
  { id: 'classes', label: 'Most classes first' },
];

/** A to Z, with people who have nothing recorded at the end rather than the start. */
function blanksLast(a: string | undefined, b: string | undefined): number {
  const x = normalizeName(a ?? '');
  const y = normalizeName(b ?? '');
  if (!x || !y) return Number(!x) - Number(!y);
  return x.localeCompare(y);
}

function balanceText(row: BalanceRow | undefined): string {
  if (!row || (row.feesCents === 0 && row.paidCents === 0)) return 'No fees';
  if (row.balanceCents > 0) return `Owes ${formatCents(row.balanceCents)}`;
  if (row.creditCents > 0) return `Credit ${formatCents(row.creditCents)}`;
  return 'Paid up';
}

/**
 * People: the directory of everyone the school knows, for registrars. Add and
 * correct people, enroll them, see what they owe, tidy up duplicates, and
 * import or export the list.
 */
export default function StudentDirectory() {
  const db = useDb();
  const toast = useToast();
  const [params, setParams] = useSearchParams();

  const [view, setView] = useState<View>(() => (params.get('tab') === 'duplicates' ? 'duplicates' : 'directory'));
  const [dialog, setDialog] = useState<Dialog>(() => {
    const id = params.get('person');
    return id && studentById(db, id) ? { kind: 'detail', id } : null;
  });
  const [query, setQuery] = useState('');
  const [courseFilter, setCourseFilter] = useState('');
  const [genderFilter, setGenderFilter] = useState('');
  const [owesOnly, setOwesOnly] = useState(false);
  const [duplicatesOnly, setDuplicatesOnly] = useState(false);
  const [sortBy, setSortBy] = useState<SortBy>('last');
  const [limit, setLimit] = useState(PAGE);
  const [downloadFailed, setDownloadFailed] = useState(false);
  const [countRef, focusCount] = useFocusRequest<HTMLParagraphElement>();
  const [duplicatesHeading, focusDuplicates] = useFocusRequest<HTMLHeadingElement>();

  // A link such as /students?person=… opens that record once; do not reopen it on refresh.
  useEffect(() => {
    if (params.has('person') || params.has('tab')) {
      const next = new URLSearchParams(params);
      next.delete('person');
      next.delete('tab');
      setParams(next, { replace: true });
    }
  }, [params, setParams]);

  const students = useMemo(() => sortedStudents(db), [db]);
  const balances = useMemo(() => new Map(studentBalances(db).map(r => [r.student.id, r])), [db]);
  const duplicateGroups = useMemo(() => possibleDuplicates(db), [db]);
  const duplicateIds = useMemo(() => new Set(duplicateGroups.flat().map(s => s.id)), [duplicateGroups]);
  const enrollmentsByStudent = useMemo(() => {
    const map = new Map<string, Enrollment[]>();
    for (const e of db.enrollments) {
      if (e.status !== 'enrolled') continue;
      map.set(e.studentId, [...(map.get(e.studentId) ?? []), e]);
    }
    return map;
  }, [db.enrollments]);
  const genders = useMemo(
    () => [...new Set(db.students.map(s => s.gender ?? '').filter(Boolean))].sort(),
    [db.students],
  );

  const filtered = useMemo(() => students.filter(s => {
    if (!matchesPerson(s, query)) return false;
    if (courseFilter && !(enrollmentsByStudent.get(s.id) ?? []).some(e => e.courseId === courseFilter)) return false;
    if (genderFilter && (s.gender ?? '') !== genderFilter) return false;
    if (owesOnly && !((balances.get(s.id)?.balanceCents ?? 0) > 0)) return false;
    if (duplicatesOnly && !duplicateIds.has(s.id)) return false;
    return true;
  }), [students, query, courseFilter, genderFilter, owesOnly, duplicatesOnly, enrollmentsByStudent, balances, duplicateIds]);

  // `students` is already in last-name order, and the sort is stable, so ties stay in that order.
  const sorted = useMemo(() => {
    if (sortBy === 'last') return filtered;
    const owed = (s: Student) => balances.get(s.id)?.balanceCents ?? 0;
    const classes = (s: Student) => enrollmentsByStudent.get(s.id)?.length ?? 0;
    const compare: Record<Exclude<SortBy, 'last'>, (a: Student, b: Student) => number> = {
      first: (a, b) => blanksLast(a.firstName, b.firstName),
      city: (a, b) => blanksLast(a.city, b.city),
      newest: (a, b) => b.createdAt - a.createdAt,
      owes: (a, b) => owed(b) - owed(a),
      classes: (a, b) => classes(b) - classes(a),
    };
    return [...filtered].sort(compare[sortBy]);
  }, [filtered, sortBy, balances, enrollmentsByStudent]);

  const filtering = !!(query.trim() || courseFilter || genderFilter || owesOnly || duplicatesOnly);
  const clearFilters = () => {
    setQuery(''); setCourseFilter(''); setGenderFilter(''); setOwesOnly(false); setDuplicatesOnly(false); setLimit(PAGE);
  };
  const visible = sorted.slice(0, limit);
  const sortLabel = SORTS.find(o => o.id === sortBy)?.label ?? '';
  const ariaSort = (...ids: SortBy[]): 'ascending' | 'descending' | undefined =>
    (!ids.includes(sortBy) ? undefined : sortBy === 'owes' || sortBy === 'classes' ? 'descending' : 'ascending');

  const showDuplicates = () => { setDialog(null); setView('duplicates'); focusDuplicates(); };

  const exportPeople = () => {
    if (db.students.length === 0) { toast.info('There is no one in the directory to export yet.'); return; }
    const fileName = datedFileName('schola-people');
    if (downloadCSV(fileName, studentsCsv(db))) {
      setDownloadFailed(false);
      toast.info(`Download started: ${fileName} (${plural(db.students.length, 'person', 'people')}). Look in your Downloads folder.`);
    } else {
      setDownloadFailed(true);
    }
  };

  const editing = dialog?.kind === 'edit' ? studentById(db, dialog.id) : undefined;

  const tabs: TabDef<View>[] = [
    { id: 'directory', label: `Directory (${db.students.length})` },
    { id: 'duplicates', label: `Possible duplicates (${duplicateGroups.length})` },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Students"
        description="The directory of everyone the school knows: students, and anyone who has registered or paid. Open a person to see their classes, what they owe and their payments."
        actions={
          <>
            <button type="button" className="btn-primary" onClick={() => setDialog({ kind: 'add' })}>
              <UserPlus className="w-5 h-5" aria-hidden="true" />Add a person
            </button>
            <button type="button" className="btn-secondary" onClick={() => setDialog({ kind: 'import' })}>
              <Upload className="w-5 h-5" aria-hidden="true" />Import people (CSV)
            </button>
            <button type="button" className="btn-secondary" onClick={exportPeople}>
              <Download className="w-5 h-5" aria-hidden="true" />Export people (CSV)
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
          This device or browser did not let Schola create the file. Nothing in the directory was changed.
          Try again, or try a different browser.
        </Notice>
      )}

      <Tabs tabs={tabs} value={view} onChange={setView} label="Students" idBase="people" />

      {view === 'directory' && (
        <TabPanel idBase="people" id="directory">
          <div className="space-y-4">
            {db.students.length === 0 ? (
              <EmptyState
                icon={<Users className="w-10 h-10" />}
                title="No one is in the directory yet"
                action={
                  <>
                    <button type="button" className="btn-primary" onClick={() => setDialog({ kind: 'add' })}>Add a person</button>
                    <button type="button" className="btn-secondary" onClick={() => setDialog({ kind: 'import' })}>Import people (CSV)</button>
                  </>
                }
              >
                Add people one at a time, or import a list from a CSV file such as a member directory.
                People are also added automatically when they register for a class.
              </EmptyState>
            ) : (
              <>
                {duplicateGroups.length > 0 && (
                  <Notice
                    tone="warning"
                    title={duplicateGroups.length === 1 ? 'One name appears more than once' : `${duplicateGroups.length} names appear more than once`}
                    action={<button type="button" className="btn-secondary" onClick={showDuplicates}>Review possible duplicates</button>}
                  >
                    They may be the same person entered twice, or different people who share a name.
                  </Notice>
                )}

                <section aria-label="Search and filters" className="card space-y-4">
                  <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                    <TextField
                      label="Search people" type="search" required={false} value={query} autoComplete="off"
                      onChange={e => { setQuery(e.target.value); setLimit(PAGE); }}
                      help="By name, email, phone or city."
                      className="md:col-span-2 lg:col-span-1"
                    />
                    <SelectField
                      label="Enrolled in" value={courseFilter}
                      onChange={e => { setCourseFilter(e.target.value); setLimit(PAGE); }}
                      help="Show only people in one class."
                    >
                      <option value="">Any class, or none</option>
                      {db.courses.map(c => (
                        <option key={c.id} value={c.id}>
                          {c.code ? `${c.code} — ${c.title}` : c.title}{c.archived ? ' (archived)' : ''}
                        </option>
                      ))}
                    </SelectField>
                    {genders.length > 0 && (
                      <SelectField
                        label="Gender" value={genderFilter}
                        onChange={e => { setGenderFilter(e.target.value); setLimit(PAGE); }}
                        help="As recorded on each person."
                      >
                        <option value="">Any</option>
                        {genders.map(g => <option key={g} value={g}>{g}</option>)}
                      </SelectField>
                    )}
                    <SelectField
                      label="Sort by" value={sortBy}
                      onChange={e => { setSortBy(e.target.value as SortBy); setLimit(PAGE); }}
                      help="The order of the list below."
                    >
                      {SORTS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                    </SelectField>
                  </div>
                  <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-8">
                    <CheckboxField
                      label="Owes a balance" checked={owesOnly}
                      onChange={e => { setOwesOnly(e.target.checked); setLimit(PAGE); }}
                    />
                    <CheckboxField
                      label="Possible duplicates only" checked={duplicatesOnly}
                      onChange={e => { setDuplicatesOnly(e.target.checked); setLimit(PAGE); }}
                    />
                    {filtering && (
                      <button type="button" className="btn-ghost sm:ml-auto" onClick={clearFilters}>Clear search and filters</button>
                    )}
                  </div>
                </section>

                <p ref={countRef} tabIndex={-1} aria-live="polite" className="text-base text-gray-900 font-medium outline-none">
                  {filtering
                    ? `Showing ${filtered.length} of ${plural(db.students.length, 'person', 'people')}`
                    : `${plural(db.students.length, 'person', 'people')} in the directory`}
                  {filtered.length > visible.length ? ` (first ${visible.length} listed)` : ''}
                  {sortBy !== 'last' && filtered.length > 1 ? `. Sorted by: ${sortLabel.toLowerCase()}` : ''}
                </p>

                {filtered.length === 0 ? (
                  <EmptyState
                    title="No one matches"
                    action={<button type="button" className="btn-secondary" onClick={clearFilters}>Clear search and filters</button>}
                  >
                    Check the spelling, or search for less (part of a name is enough). If the person is new,
                    use “Add a person”.
                  </EmptyState>
                ) : (
                  <div className="card p-0 overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full">
                        <caption className="sr-only">
                          People in the directory, with contact details, classes and balance. Sorted by: {sortLabel.toLowerCase()}.
                          Choose a name to open the record.
                        </caption>
                        <thead className="bg-gray-50 border-b border-gray-200">
                          <tr>
                            <th scope="col" className="table-header" aria-sort={ariaSort('last', 'first')}>Name</th>
                            <th scope="col" className="table-header">Email</th>
                            <th scope="col" className="table-header">Phone</th>
                            <th scope="col" className="table-header" aria-sort={ariaSort('city')}>City</th>
                            <th scope="col" className="table-header hidden lg:table-cell">Education</th>
                            <th scope="col" className="table-header" aria-sort={ariaSort('classes')}>Classes</th>
                            <th scope="col" className="table-header" aria-sort={ariaSort('owes')}>Balance</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200">
                          {visible.map(s => {
                            const enrolled = enrollmentsByStudent.get(s.id) ?? [];
                            const balance = balances.get(s.id);
                            return (
                              <tr key={s.id} className="hover:bg-gray-50">
                                <th scope="row" className="table-cell text-left font-normal">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setDialog({ kind: 'detail', id: s.id })}
                                      aria-label={`${personName(s)}, ${personDetail(s)}: open record`}
                                      className="min-h-[40px] text-left text-base font-semibold text-blue-800 underline underline-offset-2
                                                 rounded hover:text-blue-950 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-300"
                                    >
                                      {personName(s)}
                                    </button>
                                    {s.demo && <DemoBadge />}
                                    {duplicateIds.has(s.id) && (
                                      <span className="badge bg-amber-100 text-amber-900 border border-amber-300">Shares a name</span>
                                    )}
                                  </div>
                                  {/* Right beside the name, so two people who share it cannot be mistaken even on a narrow screen. */}
                                  {duplicateIds.has(s.id) && (
                                    <span className="block text-sm text-gray-800 break-words">{personDetail(s)}</span>
                                  )}
                                </th>
                                <td className="table-cell break-all">{s.email}</td>
                                <td className="table-cell whitespace-nowrap">{formatPhone(s.phone)}</td>
                                <td className="table-cell">{s.city}</td>
                                <td className="table-cell hidden lg:table-cell">{s.education}</td>
                                <td className="table-cell">
                                  {enrolled.length === 0
                                    ? 'None'
                                    : `${enrolled.length}: ${enrolled.map(e => courseLabel(db, e.courseId)).join(', ')}`}
                                </td>
                                <td className={`table-cell whitespace-nowrap ${(balance?.balanceCents ?? 0) > 0 ? 'font-semibold' : ''}`}>
                                  {balanceText(balance)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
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

      {view === 'duplicates' && (
        <TabPanel idBase="people" id="duplicates">
          <DuplicatesPanel db={db} headingRef={duplicatesHeading} onOpenPerson={id => setDialog({ kind: 'detail', id })} />
        </TabPanel>
      )}

      {dialog?.kind === 'add' && (
        <PersonForm
          db={db}
          onClose={() => setDialog(null)}
          onSaved={s => setDialog({ kind: 'detail', id: s.id })}
          onOpenExisting={id => setDialog({ kind: 'detail', id })}
        />
      )}
      {dialog?.kind === 'edit' && editing && (
        <PersonForm
          db={db}
          student={editing}
          onClose={() => setDialog({ kind: 'detail', id: dialog.id })}
          onSaved={() => setDialog({ kind: 'detail', id: dialog.id })}
        />
      )}
      {/* If the record vanished while its form was open (merged or deleted in another window), the record view says so. */}
      {(dialog?.kind === 'detail' || (dialog?.kind === 'edit' && !editing)) && (
        <PersonDetail
          key={dialog.id}
          db={db}
          studentId={dialog.id}
          onClose={() => setDialog(null)}
          onEdit={() => setDialog({ kind: 'edit', id: dialog.id })}
          onRecordPayment={() => setDialog({ kind: 'payment', id: dialog.id })}
          onDeleted={() => { setDialog(null); if (view === 'duplicates') focusDuplicates(); else focusCount(); }}
          onShowDuplicates={showDuplicates}
        />
      )}
      {dialog?.kind === 'payment' && (
        <PaymentForm
          db={db}
          preset={{ studentId: dialog.id }}
          onClose={() => setDialog({ kind: 'detail', id: dialog.id })}
          onSaved={() => setDialog({ kind: 'detail', id: dialog.id })}
        />
      )}
      {dialog?.kind === 'import' && (
        <ImportPeople db={db} onClose={() => setDialog(null)} onShowDuplicates={showDuplicates} />
      )}
    </div>
  );
}
