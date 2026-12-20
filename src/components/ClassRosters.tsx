import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ClipboardCheck, ClipboardList, Download, Printer, Save, UserPlus, Users } from 'lucide-react';
import { DomainError } from '../domain/errors';
import { centsToDecimal, formatCents, formatPrice, parseMoney, sumCents } from '../domain/money';
import { isISODate, localISODate, sortKey } from '../domain/text';
import type { AttendanceSession, Course, Db } from '../domain/types';
import { downloadCSV } from '../io/csv';
import { attendanceDetailCsv, rosterCsv } from '../io/exports';
import { deleteSession, findSession, presentCount, rosterCount, saveSession } from '../store/attendance';
import { courseById, enrolledCount, rosterFor } from '../store/enrollments';
import { tryMutate, useDb } from '../store/hooks';
import {
  CheckboxField, ConfirmDialog, DemoBadge, EmptyState, MoneyField, Notice, PageHeader, SelectField,
  TabPanel, Tabs, TextAreaField, TextField, useToast, type TabDef,
} from '../ui';
import AttendanceChecklist, { type AttendanceRow } from './rosters/AttendanceChecklist';
import ClassList from './rosters/ClassList';
import { dateOnly, distinguishingDetails, fileSlug, longDate, savedAt, weekdayOf } from './rosters/people';
import { AttendanceByPerson, SessionHistory } from './rosters/SessionHistory';
import SignInSheet from './rosters/SignInSheet';

/** What is on the attendance form. Amounts are kept as typed until the form is saved. */
interface SessionForm {
  present: ReadonlySet<string>;
  doorCount: string;
  doorMoney: string;
  donations: string;
  notes: string;
}

type FieldName = 'date' | 'doorCount' | 'doorMoney' | 'donations';
type View = 'attendance' | 'list';

const PAGE_TITLE = 'Rosters & Attendance';
const TABS_ID = 'rosters';

function formFrom(session: AttendanceSession | undefined): SessionForm {
  return {
    // Records from the older version list only the people it could identify; they come back ticked.
    present: new Set(session?.presentStudentIds ?? []),
    doorCount: session && session.doorCount > 0 ? String(session.doorCount) : '',
    doorMoney: session && session.doorRevenueCents > 0 ? centsToDecimal(session.doorRevenueCents) : '',
    donations: session && session.donationsCents > 0 ? centsToDecimal(session.donationsCents) : '',
    notes: session?.notes ?? '',
  };
}

/** Whole number of people; an empty box means none. null = not a whole number. */
function parseCount(text: string): number | null {
  const t = text.trim();
  if (t === '') return 0;
  return /^\d{1,6}$/.test(t) ? Number(t) : null;
}

/** Amount of money in cents; an empty box means none. null = not an amount (never treated as 0). */
function parseAmount(text: string): number | null {
  return text.trim() === '' ? 0 : parseMoney(text);
}

/** Two forms with the same fingerprint would save the same record. */
function fingerprint(f: SessionForm): string {
  return JSON.stringify([
    [...f.present].sort(),
    parseCount(f.doorCount) ?? `?${f.doorCount}`,
    parseAmount(f.doorMoney) ?? `?${f.doorMoney}`,
    parseAmount(f.donations) ?? `?${f.donations}`,
    f.notes.trim(),
  ]);
}

function startingCourse(db: Db, wanted: string | null): string {
  if (wanted && courseById(db, wanted)) return wanted;
  return (db.courses.find(c => !c.archived) ?? db.courses[0])?.id ?? '';
}

function courseOption(c: Course): string {
  const when = [c.day, c.time].filter(Boolean).join(', ');
  return [c.code, c.title, when && `(${when})`].filter(Boolean).join(' ');
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** A gentle warning when the chosen date is not the day this class usually meets. */
function wrongDayHint(course: Course, iso: string): string | null {
  const weekday = weekdayOf(iso);
  const usual = course.day.trim().toLowerCase().replace(/s$/, '');
  if (!weekday || !WEEKDAYS.includes(usual) || usual === weekday.toLowerCase()) return null;
  return `This date is a ${weekday}. The class normally meets on ${usual[0].toUpperCase()}${usual.slice(1)}.`;
}

export default function ClassRosters() {
  const db = useDb();
  const toast = useToast();
  const [params] = useSearchParams();
  const page = useRef<HTMLDivElement>(null);
  const formHeading = useRef<HTMLHeadingElement>(null);

  const [courseId, setCourseId] = useState(() => startingCourse(db, params.get('course')));
  const [sessionDate, setSessionDate] = useState(() => {
    const wanted = params.get('date');
    return wanted && isISODate(wanted) ? wanted : localISODate();
  });
  const [form, setForm] = useState<SessionForm>(() => formFrom(findSession(db, courseId, sessionDate)));
  const [baseline, setBaseline] = useState(() => fingerprint(form));
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [saveError, setSaveError] = useState<{ text: string; code?: string } | null>(null);
  const [historyError, setHistoryError] = useState<{ text: string; code?: string } | null>(null);
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState<{ courseId: string; date: string; focusForm: boolean } | null>(null);
  const [toDelete, setToDelete] = useState<AttendanceSession | null>(null);
  const [includeContact, setIncludeContact] = useState(false);
  const [focusInvalid, setFocusInvalid] = useState(0);
  const [focusForm, setFocusForm] = useState(0);
  const [view, setView] = useState<View>('attendance');
  const [focusAdd, setFocusAdd] = useState(0);

  const course = courseById(db, courseId);
  const saved = course && isISODate(sessionDate) ? findSession(db, course.id, sessionDate) : undefined;
  const dirty = fingerprint(form) !== baseline;

  const roster = useMemo(() => rosterFor(db, courseId), [db, courseId]);
  // On paper that is passed around the class, people who share a name are told apart by city where
  // that is enough; on screen, by email or phone.
  const rosterDetails = useMemo(() => distinguishingDetails(roster.map(r => r.student), 'place'), [roster]);
  const listDetails = useMemo(() => distinguishingDetails(roster.map(r => r.student)), [roster]);

  // A saved record remembers who was on the roster at the time. The form for it lists:
  //  - everyone on that record, including people who have since left the class (correcting an old
  //    record must not silently drop them), and
  //  - people who joined the class afterwards, marked as such: they are not counted as absent for a
  //    meeting they were not enrolled for, but can be ticked if they were in fact there.
  // Records from the older version stored no roster, so today's roster stands in for it.
  const rows = useMemo<AttendanceRow[]>(() => {
    const onRecord = saved?.individualsRecorded
      ? new Set([...saved.rosterStudentIds, ...saved.presentStudentIds])
      : null;
    const list: AttendanceRow[] = roster.map(r => (!onRecord || onRecord.has(r.student.id)
      ? { student: r.student, standing: 'roster' }
      : { student: r.student, standing: 'joined-later', enrolledOn: dateOnly(r.enrollment.enrolledAt) }));
    if (saved) {
      const listed = new Set(list.map(r => r.student.id));
      const byId = new Map(db.students.map(s => [s.id, s]));
      for (const id of [...saved.rosterStudentIds, ...saved.presentStudentIds]) {
        const student = byId.get(id);
        if (student && !listed.has(id)) { list.push({ student, standing: 'left' }); listed.add(id); }
      }
    }
    return list.sort((a, b) => sortKey(a.student).localeCompare(sortKey(b.student)) || a.student.id.localeCompare(b.student.id));
  }, [db, roster, saved]);
  const rowDetails = useMemo(() => distinguishingDetails(rows.map(r => r.student)), [rows]);
  const presentIds = rows.filter(r => form.present.has(r.student.id)).map(r => r.student.id);
  // People who joined after the record was saved count for this meeting only once they are ticked.
  const joinedLater = rows.filter(r => r.standing === 'joined-later' && !form.present.has(r.student.id)).length;
  const countedRows = rows.length - joinedLater;

  // The stored record changed underneath this form (deleted below, or saved in another window).
  // Follow it, unless that would throw away something the person has typed.
  const savedStamp = saved ? JSON.stringify([saved.id, saved.updatedAt, saved.presentStudentIds, saved.rosterStudentIds]) : '';
  useEffect(() => {
    if (dirty) return;
    const next = formFrom(saved);
    if (fingerprint(next) !== baseline) { setForm(next); setBaseline(fingerprint(next)); }
    // Runs only when the stored record changes, not on every keystroke.
  }, [savedStamp]);

  useEffect(() => {
    if (focusInvalid > 0) page.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusInvalid]);
  useEffect(() => {
    if (focusForm > 0) formHeading.current?.focus();
  }, [focusForm]);

  /** Show the stored record (or a blank form) for a class and date. Anything unsaved is replaced. */
  const show = (nextCourse: string, nextDate: string, thenFocusForm: boolean) => {
    const next = formFrom(isISODate(nextDate) ? findSession(db, nextCourse, nextDate) : undefined);
    if (nextCourse !== courseId) setHistoryError(null);
    setCourseId(nextCourse);
    setSessionDate(nextDate);
    setForm(next);
    setBaseline(fingerprint(next));
    setErrors({});
    setSaveError(null);
    setNotice('');
    setPending(null);
    if (thenFocusForm) setFocusForm(n => n + 1);
  };

  /** The person asked for another class or date. Ask first if that would discard unsaved work. */
  const requestChange = (nextCourse: string, nextDate: string, thenFocusForm = false) => {
    if (nextCourse === courseId && nextDate === sessionDate) {
      if (thenFocusForm) setFocusForm(n => n + 1);
      return;
    }
    if (!dirty) { show(nextCourse, nextDate, thenFocusForm); return; }
    const target = isISODate(nextDate) ? findSession(db, nextCourse, nextDate) : undefined;
    if (nextCourse === courseId && !saved && !target) {
      // A new record that has not been saved yet: its date is just one of its fields, so
      // correcting the date keeps the ticks and amounts. Nothing is discarded.
      setSessionDate(nextDate);
      setErrors(e => ({ ...e, date: undefined }));
      setNotice(isISODate(nextDate)
        ? `Date changed. Your unsaved entries were kept and now apply to ${longDate(nextDate)}.`
        : 'Your unsaved entries were kept. Choose the date of the meeting before saving.');
      if (thenFocusForm) setFocusForm(n => n + 1);
      return;
    }
    setPending({ courseId: nextCourse, date: nextDate, focusForm: thenFocusForm });
  };

  const edit = (patch: Partial<SessionForm>, field?: FieldName) => {
    setForm(f => ({ ...f, ...patch }));
    if (field && errors[field]) setErrors(e => ({ ...e, [field]: undefined }));
  };
  const toggle = (studentId: string) => {
    const present = new Set(form.present);
    if (!present.delete(studentId)) present.add(studentId);
    edit({ present });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!course) return;
    const doorCount = parseCount(form.doorCount);
    const doorMoney = parseAmount(form.doorMoney);
    const donations = parseAmount(form.donations);
    const problems: Partial<Record<FieldName, string>> = {};
    if (!isISODate(sessionDate)) problems.date = 'Choose the date of the class meeting.';
    if (doorCount === null) problems.doorCount = 'Enter a whole number of people, such as 3, or leave it empty if there were none.';
    if (doorMoney === null) problems.doorMoney = 'This is not an amount of money. Enter it like 45.00, or leave it empty if none was collected.';
    if (donations === null) problems.donations = 'This is not an amount of money. Enter it like 20.00, or leave it empty if there were none.';
    if (doorCount === null || doorMoney === null || donations === null || problems.date) {
      setErrors(problems);
      setSaveError(null);
      setFocusInvalid(n => n + 1);
      return;
    }
    const out = tryMutate(d => {
      const before = findSession(d, course.id, sessionDate);
      const session = saveSession(d, {
        courseId: course.id, sessionDate, presentStudentIds: presentIds,
        doorCount, doorRevenueCents: doorMoney, donationsCents: donations, notes: form.notes,
      });
      // saveSession puts everyone enrolled today on the roster of the record it saves. When an
      // existing record is corrected, that would turn people who joined the class later into
      // absentees of a meeting held before they enrolled. Keep the roster the record already had,
      // plus anyone ticked present now.
      if (before?.individualsRecorded) {
        const keep = new Set([...before.rosterStudentIds, ...session.presentStudentIds]);
        session.rosterStudentIds = session.rosterStudentIds.filter(id => keep.has(id));
      }
      return session;
    });
    if (!out.ok) {
      // Nothing was stored: keep every tick and amount exactly as entered.
      const code = out.cause instanceof DomainError ? out.cause.code : undefined;
      if (code === 'bad-date') { setErrors({ date: out.error }); setFocusInvalid(n => n + 1); return; }
      if (code === 'bad-count') { setErrors({ doorCount: out.error }); setFocusInvalid(n => n + 1); return; }
      setSaveError({ text: out.error, code });
      return;
    }
    const next = formFrom(out.value);
    setForm(next);
    setBaseline(fingerprint(next));
    setErrors({});
    setSaveError(null);
    setNotice('');
    toast.success(
      `Attendance saved for ${course.title}, ${longDate(sessionDate)}: ` +
      `${out.value.presentStudentIds.length} of ${out.value.rosterStudentIds.length} present.`);
  };

  const confirmDelete = () => {
    const session = toDelete;
    if (!session) return;
    setToDelete(null);
    const out = tryMutate(d => deleteSession(d, session.id));
    if (out.ok) {
      setHistoryError(null);
      toast.success(`The attendance record for ${longDate(session.sessionDate) || session.sessionDate} was deleted.`);
    } else {
      setHistoryError({ text: out.error, code: out.cause instanceof DomainError ? out.cause.code : undefined });
    }
  };

  /** Someone was taken out of the class: an unsaved tick for a person who is no longer listed goes with them. */
  const enrollmentRemoved = (studentId: string) => {
    const onRecord = saved && (saved.rosterStudentIds.includes(studentId) || saved.presentStudentIds.includes(studentId));
    if (onRecord || !form.present.has(studentId)) return;
    const present = new Set(form.present);
    present.delete(studentId);
    setForm(f => ({ ...f, present }));
  };

  const openClassList = () => {
    setView('list');
    setFocusAdd(n => n + 1);
  };

  const exportRoster = () => {
    if (!course) return;
    if (roster.length === 0) { toast.info('Nobody is enrolled in this class yet, so there is no roster to export.'); return; }
    const file = `${fileSlug(course.code || course.title, 'class')}-roster.csv`;
    if (downloadCSV(file, rosterCsv(db, course.id))) toast.success(`Roster exported to ${file}. Look in your Downloads folder.`);
    else toast.error('The roster file could not be created on this device.');
  };
  const exportAttendance = () => {
    if (!course) return;
    const table = attendanceDetailCsv(db, course.id);
    if (table.length <= 1) {
      toast.info('No meeting of this class has a person-by-person attendance record yet, so there is nothing to export.');
      return;
    }
    const file = `${fileSlug(course.code || course.title, 'class')}-attendance.csv`;
    if (downloadCSV(file, table)) toast.success(`Attendance exported to ${file}. Look in your Downloads folder.`);
    else toast.error('The attendance file could not be created on this device.');
  };

  if (db.courses.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title={PAGE_TITLE} description="See who is enrolled in each class and record attendance at each meeting." />
        <EmptyState
          icon={<ClipboardList className="w-10 h-10" />}
          title="There are no classes yet"
          action={<Link to="/offerings" className="btn-primary">Go to Offerings</Link>}
        >
          Rosters and attendance belong to a class. Add your first class on the Offerings page, then come back here.
        </EmptyState>
      </div>
    );
  }

  const current = db.courses.filter(c => !c.archived);
  const archived = db.courses.filter(c => c.archived);
  const enrolled = course ? enrolledCount(db, course.id) : 0;
  const seats = course ? course.capacity - enrolled : 0;
  const meetingName = longDate(sessionDate);
  const countNow = parseCount(form.doorCount);
  const moneyNow = parseAmount(form.doorMoney);
  const donationsNow = parseAmount(form.donations);
  const dayHint = course ? wrongDayHint(course, sessionDate) : null;
  const pendingCourse = pending ? courseById(db, pending.courseId) : undefined;
  const tabs: TabDef<View>[] = [
    { id: 'attendance', label: dirty ? 'Attendance (unsaved changes)' : 'Attendance', icon: <ClipboardCheck className="w-5 h-5" aria-hidden="true" /> },
    { id: 'list', label: `Class list (${roster.length})`, icon: <Users className="w-5 h-5" aria-hidden="true" /> },
  ];

  let doorHelp = 'Cash and checks taken at the door for this meeting.';
  if (course && course.doorPriceCents > 0) {
    doorHelp = countNow !== null && countNow > 0
      ? `Suggested: ${countNow} × ${formatPrice(course.doorPriceCents)} = ${formatCents(countNow * course.doorPriceCents)}. Enter the amount actually collected.`
      : `The door price for this class is ${formatPrice(course.doorPriceCents)} per person.`;
  }

  return (
    <div className="space-y-6" ref={page}>
      <PageHeader
        title={PAGE_TITLE}
        description="See who is enrolled in each class, add or remove people, and record who came to each meeting, walk-ins who paid at the door and donations collected."
      />

      <section className="card print:hidden" aria-label="Class and meeting date">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <SelectField
            className="md:col-span-2"
            label="Class"
            value={course ? courseId : ''}
            onChange={e => requestChange(e.target.value, sessionDate)}
          >
            {!course && <option value="">Choose a class</option>}
            {current.length > 0 && (
              <optgroup label="Current classes">
                {current.map(c => <option key={c.id} value={c.id}>{courseOption(c)}</option>)}
              </optgroup>
            )}
            {archived.length > 0 && (
              <optgroup label="Archived classes (history)">
                {archived.map(c => <option key={c.id} value={c.id}>{courseOption(c)}</option>)}
              </optgroup>
            )}
          </SelectField>
          <TextField
            label="Meeting date"
            type="date"
            value={sessionDate}
            onChange={e => requestChange(courseId, e.target.value)}
            error={errors.date}
            help={dayHint ?? (meetingName ? `${meetingName}${sessionDate > localISODate() ? ' (in the future)' : ''}` : 'The day the class met.')}
          />
        </div>
        {notice && <p role="status" className="mt-3 text-base text-blue-950 bg-blue-50 border border-blue-300 rounded-lg px-3 py-2">{notice}</p>}
      </section>

      {!course ? (
        <EmptyState icon={<ClipboardList className="w-10 h-10" />} title="Choose a class">
          The class that was open is no longer in the list. Pick another class above.
        </EmptyState>
      ) : (
        <>
          <section className="card print:hidden" aria-labelledby="roster-class-heading">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0">
                <h2 id="roster-class-heading" className="text-xl font-bold text-gray-900 flex flex-wrap items-center gap-2">
                  {course.title}
                  {course.archived && <span className="badge text-sm bg-gray-200 text-gray-900 border border-gray-400">Archived</span>}
                  {course.demo && <DemoBadge />}
                </h2>
                <p className="text-base text-gray-800 mt-1">
                  {[course.instructor, [course.day, course.time].filter(Boolean).join(', '), course.location].filter(Boolean).join(' · ')
                    || 'No instructor, day or location has been entered for this class.'}
                </p>
                <p className="text-base text-gray-900 mt-1">
                  <strong>{enrolled} enrolled</strong> of {course.capacity} {course.capacity === 1 ? 'place' : 'places'}
                  {seats > 0 && ` (${seats} left)`}
                  {seats === 0 && ' — the class is full'}
                  {seats < 0 && ` — ${-seats} over capacity`}
                </p>
              </div>
              <div className="flex flex-col gap-3 lg:items-end">
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-secondary" onClick={() => window.print()}>
                    <Printer className="w-5 h-5" aria-hidden="true" />Print sign-in sheet
                  </button>
                  <button type="button" className="btn-secondary" onClick={exportRoster}>
                    <Download className="w-5 h-5" aria-hidden="true" />Export roster (CSV)
                  </button>
                  <button type="button" className="btn-secondary" onClick={exportAttendance}>
                    <Download className="w-5 h-5" aria-hidden="true" />Export attendance (CSV)
                  </button>
                </div>
                <CheckboxField
                  label="Print phone numbers and email addresses on the sign-in sheet"
                  help="For the instructor's own copy. Leave unticked for a sheet that is passed around the class."
                  checked={includeContact}
                  onChange={e => setIncludeContact(e.target.checked)}
                />
              </div>
            </div>
          </section>

          <Tabs tabs={tabs} value={view} onChange={setView} label={`${course.title}: attendance or class list`} idBase={TABS_ID} />

          {view === 'list' && (
            <TabPanel idBase={TABS_ID} id="list">
              <ClassList
                key={course.id}
                db={db}
                course={course}
                roster={roster}
                details={listDetails}
                onRemoved={enrollmentRemoved}
                focusSearch={focusAdd}
              />
            </TabPanel>
          )}

          {view === 'attendance' && (
            <TabPanel idBase={TABS_ID} id="attendance">
              <div className="space-y-6">
                <div className="print:hidden">
                  <Notice tone="info" title="Door money and donations go to the Payments Ledger automatically">
                    When you save a meeting, the door money and donations entered here appear on
                    the <Link to="/transactions" className="underline font-semibold">Payments Ledger</Link> by themselves.
                    Do not enter them there again, or they would be counted twice.
                  </Notice>
                </div>

                <form className="card print:hidden space-y-5" onSubmit={submit} noValidate aria-labelledby="roster-form-heading">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <h2 id="roster-form-heading" ref={formHeading} tabIndex={-1} className="text-lg font-semibold text-gray-900">
                      {meetingName ? `Attendance for ${meetingName}` : 'Attendance'}
                    </h2>
                    <p role="status" className="text-sm">
                      {dirty ? (
                        <span className="badge text-sm bg-amber-100 text-amber-950 border border-amber-500 gap-1.5">
                          <AlertTriangle className="w-4 h-4" aria-hidden="true" />Unsaved changes
                        </span>
                      ) : saved ? (
                        <span className="badge text-sm bg-green-100 text-green-950 border border-green-600 gap-1.5">
                          <CheckCircle2 className="w-4 h-4" aria-hidden="true" />Saved, no unsaved changes
                        </span>
                      ) : null}
                    </p>
                  </div>

                  {saved && (
                    <Notice tone="warning" title={`You are correcting the record saved on ${savedAt(saved.updatedAt)}.`}>
                      Saving again updates this one record for {meetingName}; it does not add a second one.
                    </Notice>
                  )}
                  {saved && !saved.individualsRecorded && (
                    <Notice tone="info" title="This record has totals only">
                      {presentCount(saved)} of {rosterCount(saved)} present (individuals were not recorded in the older version).
                      Tick the people who were there and save to record who attended.
                      {saved.presentStudentIds.length > 0 && ' People the older record could identify are already ticked.'}
                    </Notice>
                  )}

                  {rows.length === 0 ? (
                    <EmptyState
                      icon={<UserPlus className="w-10 h-10" />}
                      title={`Nobody is enrolled in ${course.title} yet`}
                      action={
                        <>
                          <button type="button" className="btn-primary" onClick={openClassList}>Add people to this class</button>
                          <Link to="/register?mode=paper" className="btn-secondary">Register someone</Link>
                        </>
                      }
                    >
                      People appear here once they are enrolled. Add someone who is already in the directory under
                      “Class list”, or register a new person from their paper form. You can still record walk-ins
                      and donations below.
                    </EmptyState>
                  ) : (
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                        <div>
                          <p id="roster-present-label" className="text-base font-semibold text-gray-900">Who is present? Tick each person who is here.</p>
                          <p aria-live="polite" aria-atomic="true" className="text-base text-gray-900">
                            <strong>{presentIds.length} of {countedRows} present</strong>
                          </p>
                          {joinedLater > 0 && (
                            <p className="text-sm text-gray-800">
                              {joinedLater === 1 ? '1 person' : `${joinedLater} people`} joined the class after this meeting
                              was recorded and {joinedLater === 1 ? 'is' : 'are'} not counted as absent.
                            </p>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => edit({
                              // "Everyone" is everyone on this meeting's roster; later joiners stay as they are.
                              present: new Set(rows.filter(r => r.standing !== 'joined-later' || form.present.has(r.student.id)).map(r => r.student.id)),
                            })}
                          >
                            Mark everyone present
                          </button>
                          <button type="button" className="btn-secondary" onClick={() => edit({ present: new Set() })}>
                            Clear all
                          </button>
                        </div>
                      </div>
                      <AttendanceChecklist rows={rows} details={rowDetails} present={form.present} onToggle={toggle} labelledBy="roster-present-label" />
                    </div>
                  )}

                  <fieldset className="border-t border-gray-300 pt-4">
                    <legend className="text-base font-semibold text-gray-900 pr-2">Walk-ins and donations</legend>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-2">
                      <TextField
                        label="Walk-ins who paid at the door"
                        optional
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder="0"
                        help="People who are not on the roster. Leave empty if there were none."
                        value={form.doorCount}
                        onChange={e => edit({ doorCount: e.target.value }, 'doorCount')}
                        error={errors.doorCount}
                      />
                      <MoneyField
                        label="Door money collected"
                        optional
                        help={doorHelp}
                        value={form.doorMoney}
                        onChange={e => edit({ doorMoney: e.target.value }, 'doorMoney')}
                        error={errors.doorMoney}
                      />
                      <MoneyField
                        label="Donations collected"
                        optional
                        help="Money given at this meeting on top of any fees."
                        value={form.donations}
                        onChange={e => edit({ donations: e.target.value }, 'donations')}
                        error={errors.donations}
                      />
                    </div>
                    <TextAreaField
                      className="mt-4"
                      label="Notes"
                      optional
                      rows={2}
                      help="Anything worth remembering about this meeting, for example a guest speaker."
                      value={form.notes}
                      onChange={e => edit({ notes: e.target.value })}
                    />
                  </fieldset>

                  {saveError && (
                    <Notice
                      tone="danger"
                      title="Not saved"
                      action={saveError.code === 'batch-reconciled' ? <Link to="/batches" className="btn-secondary">Go to Deposits</Link> : undefined}
                    >
                      {saveError.text} Your ticks and amounts are still here.
                    </Notice>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-300 pt-4">
                    <p className="text-base text-gray-900">
                      {countNow !== null && (
                        <>This meeting: <strong>{presentIds.length + countNow} people</strong> ({presentIds.length} enrolled, {countNow} {countNow === 1 ? 'walk-in' : 'walk-ins'})</>
                      )}
                      {countNow !== null && moneyNow !== null && donationsNow !== null && (
                        <> · <strong>{formatCents(sumCents([moneyNow, donationsNow]))}</strong> collected</>
                      )}
                    </p>
                    <button type="submit" className="btn-primary">
                      <Save className="w-5 h-5" aria-hidden="true" />{saved ? 'Save corrections' : 'Save attendance'}
                    </button>
                  </div>
                </form>

                {historyError && (
                  <div className="print:hidden">
                    <Notice
                      tone="danger"
                      title="The record was not deleted"
                      action={historyError.code === 'batch-reconciled' ? <Link to="/batches" className="btn-secondary">Go to Deposits</Link> : undefined}
                    >
                      {historyError.text}
                    </Notice>
                  </div>
                )}

                <SessionHistory
                  db={db}
                  course={course}
                  openDate={saved ? sessionDate : ''}
                  onOpen={s => requestChange(course.id, s.sessionDate, true)}
                  onDelete={s => { setHistoryError(null); setToDelete(s); }}
                />
                <AttendanceByPerson db={db} course={course} />
              </div>
            </TabPanel>
          )}

          <SignInSheet
            orgName={db.settings.orgName}
            course={course}
            sessionDate={sessionDate}
            people={roster.map(r => r.student)}
            details={rosterDetails}
            includeContact={includeContact}
          />
        </>
      )}

      {pending && (
        <ConfirmDialog
          title="Discard unsaved changes?"
          confirmLabel="Discard changes"
          cancelLabel="Keep editing"
          destructive
          onConfirm={() => show(pending.courseId, pending.date, pending.focusForm)}
          onCancel={() => setPending(null)}
        >
          <p>
            You have ticked attendance or entered amounts for {course?.title ?? 'this class'}
            {meetingName ? ` on ${meetingName}` : ''} that have not been saved.
          </p>
          <p>
            If you open {pending.courseId !== courseId ? (pendingCourse?.title ?? 'another class') : (longDate(pending.date) || 'another date')} now,
            those entries are lost. To keep them, choose “Keep editing” and press
            “{saved ? 'Save corrections' : 'Save attendance'}” first.
          </p>
        </ConfirmDialog>
      )}

      {toDelete && (
        <ConfirmDialog
          title={`Delete the attendance record for ${longDate(toDelete.sessionDate) || toDelete.sessionDate}?`}
          confirmLabel="Delete record"
          destructive
          onConfirm={confirmDelete}
          onCancel={() => setToDelete(null)}
        >
          <p>The record of who attended {course?.title ?? 'this class'} at this meeting will be removed.</p>
          <p>
            The door money ({formatCents(toDelete.doorRevenueCents)}) and donations ({formatCents(toDelete.donationsCents)}) entered
            with this record will also be removed from the ledger.
          </p>
          <p>This cannot be undone.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
