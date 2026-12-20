import { History, Pencil, Trash2, Users } from 'lucide-react';
import { formatCents } from '../../domain/money';
import { fullName } from '../../domain/text';
import type { AttendanceSession, Course, Db } from '../../domain/types';
import { attendanceByCourse, attendanceByStudent } from '../../reports/attendance';
import { presentCount, rosterCount, sessionsFor } from '../../store/attendance';
import { distinguishingDetails, longDate } from './people';

interface HistoryProps {
  db: Db;
  course: Course;
  /** Date of the record currently open in the form above, if any. */
  openDate: string;
  onOpen: (session: AttendanceSession) => void;
  onDelete: (session: AttendanceSession) => void;
}

/** Every meeting recorded for one class, newest first, with totals. */
export function SessionHistory({ db, course, openDate, onOpen, onDelete }: HistoryProps) {
  const sessions = sessionsFor(db, course.id);
  const totals = attendanceByCourse(db).find(r => r.course.id === course.id);

  return (
    <section className="card print:hidden" aria-labelledby="roster-history-heading">
      <h2 id="roster-history-heading" className="text-lg font-semibold text-gray-900 flex items-center gap-2">
        <History className="w-5 h-5 text-gray-700" aria-hidden="true" />
        Meetings recorded for {course.title}
      </h2>
      {sessions.length === 0 ? (
        <p className="text-base text-gray-700 mt-2">
          No attendance has been saved for this class yet. Tick who is present above and press
          “Save attendance”; each meeting you save is listed here so it can be checked or corrected later.
        </p>
      ) : (
        <div className="overflow-x-auto mt-3 -mx-2">
          <table className="w-full min-w-[44rem]">
            <caption className="sr-only">Attendance records for {course.title}, newest first</caption>
            <thead className="bg-gray-50">
              <tr>
                <th scope="col" className="table-header">Date</th>
                <th scope="col" className="table-header">Enrolled people present</th>
                <th scope="col" className="table-header text-right">Walk-ins</th>
                <th scope="col" className="table-header text-right">Door money</th>
                <th scope="col" className="table-header text-right">Donations</th>
                <th scope="col" className="table-header">Notes</th>
                <th scope="col" className="table-header">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {sessions.map(s => {
                const date = longDate(s.sessionDate) || s.sessionDate;
                return (
                  <tr key={s.id} className={s.sessionDate === openDate ? 'bg-blue-50' : undefined}>
                    <th scope="row" className="table-cell text-left font-semibold whitespace-nowrap">
                      {date}
                      {s.sessionDate === openDate && <span className="block text-sm font-normal text-blue-900">Open in the form above</span>}
                    </th>
                    <td className="table-cell">
                      {presentCount(s)} of {rosterCount(s)}
                      {!s.individualsRecorded && (
                        <span className="block text-sm text-gray-700">Totals only: individuals were not recorded in the older version</span>
                      )}
                    </td>
                    <td className="table-cell text-right tabular-nums">{s.doorCount}</td>
                    <td className="table-cell text-right tabular-nums">{formatCents(s.doorRevenueCents)}</td>
                    <td className="table-cell text-right tabular-nums">{formatCents(s.donationsCents)}</td>
                    <td className="table-cell max-w-[16rem] break-words">{s.notes ?? ''}</td>
                    <td className="table-cell">
                      <div className="flex flex-wrap gap-1">
                        <button type="button" className="btn-ghost" onClick={() => onOpen(s)} aria-label={`Open ${date} to correct`}>
                          <Pencil className="w-4 h-4" aria-hidden="true" />Open to correct
                        </button>
                        <button type="button" className="btn-ghost text-red-700 hover:bg-red-50" onClick={() => onDelete(s)} aria-label={`Delete record for ${date}`}>
                          <Trash2 className="w-4 h-4" aria-hidden="true" />Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {totals && (
              <tfoot>
                <tr className="bg-gray-50 border-t-2 border-gray-300 font-semibold">
                  <th scope="row" className="table-cell text-left">
                    Total: {totals.sessions} {totals.sessions === 1 ? 'meeting' : 'meetings'}
                  </th>
                  <td className="table-cell">{totals.presentTotal} of {totals.rosterTotal}</td>
                  <td className="table-cell text-right tabular-nums">{totals.doorCount}</td>
                  <td className="table-cell text-right tabular-nums">{formatCents(totals.doorRevenueCents)}</td>
                  <td className="table-cell text-right tabular-nums">{formatCents(totals.donationsCents)}</td>
                  <td className="table-cell" />
                  <td className="table-cell" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </section>
  );
}

/** How many of the recorded meetings each person came to. */
export function AttendanceByPerson({ db, course }: { db: Db; course: Course }) {
  const rows = attendanceByStudent(db, course.id);
  const totalsOnly = sessionsFor(db, course.id).filter(s => !s.individualsRecorded).length;
  if (rows.length === 0 && totalsOnly === 0) return null;
  const details = distinguishingDetails(rows.map(r => r.student));

  return (
    <section className="card print:hidden" aria-labelledby="roster-person-heading">
      <h2 id="roster-person-heading" className="text-lg font-semibold text-gray-900 flex items-center gap-2">
        <Users className="w-5 h-5 text-gray-700" aria-hidden="true" />
        Attendance by person
      </h2>
      {totalsOnly > 0 && (
        <p className="text-sm text-gray-700 mt-1">
          {totalsOnly === 1 ? '1 older record has' : `${totalsOnly} older records have`} totals only and
          {totalsOnly === 1 ? ' is' : ' are'} not counted here. Open {totalsOnly === 1 ? 'it' : 'them'} above
          and tick who attended to include {totalsOnly === 1 ? 'it' : 'them'}.
        </p>
      )}
      {rows.length === 0 ? (
        <p className="text-base text-gray-700 mt-2">No meeting has a person-by-person record yet.</p>
      ) : (
        <div className="overflow-x-auto mt-3 -mx-2">
          <table className="w-full">
            <caption className="sr-only">Meetings attended by each person in {course.title}</caption>
            <thead className="bg-gray-50">
              <tr>
                <th scope="col" className="table-header">Person</th>
                <th scope="col" className="table-header">Meetings attended</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {rows.map(r => (
                <tr key={r.student.id}>
                  <th scope="row" className="table-cell text-left font-semibold">
                    {fullName(r.student)}
                    {details.has(r.student.id) && <>{' '}<span className="font-normal text-gray-800">({details.get(r.student.id)})</span></>}
                  </th>
                  <td className="table-cell">Attended {r.attended} of {r.sessions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
