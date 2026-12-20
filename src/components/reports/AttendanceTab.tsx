import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardCheck } from 'lucide-react';
import { centsToDecimal, sumCents } from '../../domain/money';
import { formatDate } from '../../domain/text';
import type { Cell } from '../../io/csv';
import { attendanceCsv, attendanceDetailCsv } from '../../io/exports';
import { attendanceByCourse, attendanceByStudent, type CourseAttendanceRow } from '../../reports/attendance';
import { EmptyState, SelectField } from '../../ui';
import {
  asOfFileSlug, ClassCell, classLabel, ExportButton, fileSafe, LINK, Money, NotApplicable, PersonCell, PrintButton,
  ReportHeading, ROW_HEAD, TableCard, TD_NUM, TH, TH_NUM, todayLabel, TOTAL_ROW, useCsvExport, type ReportProps,
} from './shared';

const rateWords = (row: CourseAttendanceRow): string => (row.rate === null ? '' : `${Math.round(row.rate * 100)}%`);
const averageWords = (row: CourseAttendanceRow): string => (row.sessions === 0 ? '' : row.averagePresent.toFixed(1));
const sessionsWord = (n: number): string => (n === 1 ? 'session' : 'sessions');

export function AttendanceTab({ db, orgName, demoData, top }: ReportProps) {
  const exportCsv = useCsvExport();
  const [chosenId, setChosenId] = useState('');
  const rows = attendanceByCourse(db);
  const withSessions = rows.filter(r => r.sessions > 0);
  const chosen = withSessions.find(r => r.course.id === chosenId);
  const people = chosen ? attendanceByStudent(db, chosen.course.id) : [];
  const totalsOnly = chosen
    ? db.attendance.filter(a => a.courseId === chosen.course.id && !a.individualsRecorded).length
    : 0;

  const covers = `Every session recorded so far (as of ${todayLabel()})`;

  if (db.attendance.length === 0) {
    return (
      <div className="space-y-5">
        <ReportHeading title="Attendance" covers={covers} orgName={orgName} demoData={demoData} />
        {top}
        <EmptyState icon={<ClipboardCheck className="w-10 h-10" />} title="No attendance recorded yet"
          action={<Link to="/rosters" className="btn-primary">Take attendance</Link>}>
          {db.courses.length === 0
            ? 'Add classes on Offerings first. Then take attendance on Rosters & Attendance after each meeting, and the totals appear here.'
            : 'Take attendance on Rosters & Attendance after each class meeting, and the totals appear here.'}
        </EmptyState>
      </div>
    );
  }

  const total = {
    sessions: rows.reduce((n, r) => n + r.sessions, 0),
    present: rows.reduce((n, r) => n + r.presentTotal, 0),
    doorCount: rows.reduce((n, r) => n + r.doorCount, 0),
    doorCents: sumCents(rows.map(r => r.doorRevenueCents)),
    donationsCents: sumCents(rows.map(r => r.donationsCents)),
  };

  const summaryRows = (): Cell[][] => [
    ['Class code', 'Class', 'Status', 'Sessions', 'Enrolled present', 'Attendance rate', 'Average present',
      'Walk-ins', 'Total attending', 'Door money', 'Donations', 'Last session'],
    ...rows.map(r => [
      r.course.code, r.course.title, r.course.archived ? 'Archived' : 'Active', r.sessions, r.presentTotal,
      rateWords(r), averageWords(r), r.doorCount, r.presentTotal + r.doorCount, centsToDecimal(r.doorRevenueCents),
      centsToDecimal(r.donationsCents), r.lastSessionDate ?? '',
    ]),
    ['', 'Total', '', total.sessions, total.present, '', '', total.doorCount, total.present + total.doorCount,
      centsToDecimal(total.doorCents), centsToDecimal(total.donationsCents), ''],
  ];

  return (
    <div className="space-y-5">
      <ReportHeading title="Attendance" covers={covers} orgName={orgName} demoData={demoData}
        actions={<><ExportButton onClick={() => exportCsv(`attendance-sessions_${asOfFileSlug()}.csv`, attendanceCsv(db))} /><PrintButton /></>} />
      {top}
      <p className="text-base text-gray-800 max-w-3xl print:hidden">
        &ldquo;Export (CSV)&rdquo; lists every session, one line for each class meeting. The dates chosen on the money
        reports do not apply here.
      </p>

      <TableCard title="Attendance by class"
        description="“Enrolled present” counts enrolled people marked present, once for each session they came to. “Walk-ins” are people who paid at the door. The attendance rate is the share of roster places that were filled."
        actions={<ExportButton label="Export this summary (CSV)" onClick={() => exportCsv(`attendance-by-class_${asOfFileSlug()}.csv`, summaryRows())} />}>
        <table className="w-full text-sm">
          <caption className="sr-only">Attendance by class, every session recorded so far</caption>
          <thead className="bg-gray-50 border-b border-gray-200 print:bg-white">
            <tr>
              <th scope="col" className={TH}>Class</th>
              <th scope="col" className={TH_NUM}>Sessions</th>
              <th scope="col" className={TH_NUM}>Enrolled present</th>
              <th scope="col" className={TH_NUM}>Attendance rate</th>
              <th scope="col" className={TH_NUM}>Average present</th>
              <th scope="col" className={TH_NUM}>Walk-ins</th>
              <th scope="col" className={TH_NUM}>Total attending</th>
              <th scope="col" className={TH_NUM}>Door money</th>
              <th scope="col" className={TH_NUM}>Donations</th>
              <th scope="col" className={TH_NUM}>Last session</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map(r => (
              <tr key={r.course.id}>
                <th scope="row" className={`${ROW_HEAD} min-w-[12rem]`}><ClassCell course={r.course} /></th>
                <td className={TD_NUM}>{r.sessions}</td>
                <td className={TD_NUM}>{r.presentTotal}</td>
                <td className={TD_NUM}>{rateWords(r) || <NotApplicable label="Nothing recorded" />}</td>
                <td className={TD_NUM}>{averageWords(r) || <NotApplicable label="Nothing recorded" />}</td>
                <td className={TD_NUM}>{r.doorCount}</td>
                <td className={TD_NUM}>{r.presentTotal + r.doorCount}</td>
                <td className={TD_NUM}><Money cents={r.doorRevenueCents} /></td>
                <td className={TD_NUM}><Money cents={r.donationsCents} /></td>
                <td className={TD_NUM}>{r.lastSessionDate ? formatDate(r.lastSessionDate) : <NotApplicable label="No session yet" />}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className={TOTAL_ROW}>
              <th scope="row" className={`${ROW_HEAD} font-semibold`}>Total</th>
              <td className={TD_NUM}>{total.sessions}</td>
              <td className={TD_NUM}>{total.present}</td>
              <td className={TD_NUM}><NotApplicable /></td>
              <td className={TD_NUM}><NotApplicable /></td>
              <td className={TD_NUM}>{total.doorCount}</td>
              <td className={TD_NUM}>{total.present + total.doorCount}</td>
              <td className={TD_NUM}><Money cents={total.doorCents} /></td>
              <td className={TD_NUM}><Money cents={total.donationsCents} /></td>
              <td className={TD_NUM}><NotApplicable /></td>
            </tr>
          </tfoot>
        </table>
      </TableCard>

      <section className="space-y-4" aria-labelledby="attendance-people-heading">
        <h3 id="attendance-people-heading" className={`text-lg font-semibold text-gray-900 ${chosen ? '' : 'print:hidden'}`}>Who attended</h3>
        <SelectField label="Choose a class" className="max-w-xl print:hidden" value={chosen ? chosenId : ''}
          onChange={e => setChosenId(e.target.value)} help="Only classes with at least one recorded session are listed.">
          <option value="">Choose a class…</option>
          {withSessions.map(r => (
            <option key={r.course.id} value={r.course.id}>
              {classLabel(r.course)}{r.course.archived ? ' (Archived)' : ''} — {r.sessions} {sessionsWord(r.sessions)}
            </option>
          ))}
        </SelectField>

        <div aria-live="polite">
          {chosen && people.length > 0 && (
            <p className="text-base text-gray-800">
              {people.length} {people.length === 1 ? 'person' : 'people'} on the roster of {chosen.course.title}.
            </p>
          )}
        </div>

        {chosen && (
          <TableCard title={`Attendance for ${classLabel(chosen.course)}`}
            description={totalsOnly > 0
              ? `${totalsOnly} older ${sessionsWord(totalsOnly)} recorded totals only, not who attended, so ${totalsOnly === 1 ? 'it is' : 'they are'} not counted here.`
              : 'Each person is counted for the sessions held while they were on the roster.'}
            actions={people.length > 0 && (
              <ExportButton label="Export who attended (CSV)"
                onClick={() => exportCsv(
                  `attendance-who-attended_${fileSafe(chosen.course.code || chosen.course.title, 'class')}_${asOfFileSlug()}.csv`,
                  attendanceDetailCsv(db, chosen.course.id))} />
            )}>
            {people.length === 0 ? (
              <p className="px-4 md:px-6 py-6 text-base text-gray-800">
                No session of this class has recorded who attended. Take attendance on{' '}
                <Link to="/rosters" className={LINK}>Rosters &amp; Attendance</Link>{' '}
                to mark each person present or absent.
              </p>
            ) : (
              <table className="w-full text-sm">
                <caption className="sr-only">How many sessions each person attended in {chosen.course.title}</caption>
                <thead className="bg-gray-50 border-b border-gray-200 print:bg-white">
                  <tr>
                    <th scope="col" className={TH}>Person</th>
                    <th scope="col" className={TH}>Attended</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {people.map(p => (
                    <tr key={p.student.id}>
                      <th scope="row" className={ROW_HEAD}><PersonCell student={p.student} /></th>
                      <td className="table-cell tabular-nums">
                        Attended {p.attended} of {p.sessions} {sessionsWord(p.sessions)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </TableCard>
        )}
      </section>
    </div>
  );
}
