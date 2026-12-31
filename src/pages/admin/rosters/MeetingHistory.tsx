import { History } from 'lucide-react';
import { formatRate, meetingAttendance, offeringAttendance } from '../../../core/attendance';
import type { Attendance, ISODate, Offering, SessionLog } from '../../../core/model';
import { noMeetings, sessionDates } from '../../../core/schedule';
import { TD, TD_NUM, TH, TH_NUM } from '../reports/shared';
import { longDate } from './AttendanceForm';
import { TableBox } from '../../../ui';

/**
 * Every meeting of the offering with what has been saved for it, so gaps are
 * easy to spot. "Open" switches the attendance form to that meeting.
 */
export function MeetingHistory({ offering, sessions, attendance, openDate, onOpen }: {
  offering: Offering;
  sessions: readonly SessionLog[];
  attendance: readonly Attendance[];
  openDate: ISODate | null;
  onOpen?: (date: ISODate) => void;
}) {
  const summary = offeringAttendance(offering, sessions, attendance);
  const scheduled = sessionDates(offering.schedule);
  const dates = [...new Set([...scheduled, ...summary.meetings.map(m => m.date)])].sort();

  return (
    <section className="card p-0 overflow-hidden" aria-labelledby="meeting-history-heading">
      <div className="px-4 md:px-6 py-4 border-b border-gray-200">
        <h2 id="meeting-history-heading" className="text-xl font-semibold text-gray-900 flex items-center gap-2">
          <History className="w-6 h-6 text-gray-700" aria-hidden="true" />Attendance so far
        </h2>
        <p className="text-base text-gray-800 mt-1">
          {summary.meetingsRecorded} of {summary.scheduledMeetings} {summary.scheduledMeetings === 1 ? 'meeting' : 'meetings'} recorded
          {summary.meetingsCancelled > 0 && `, ${summary.meetingsCancelled} not held`}.
          {' '}Overall attendance: {formatRate(summary.rate)}. Walk-ins: {summary.walkIns}.
        </p>
      </div>
      {dates.length === 0 ? (
        <p className="px-6 py-4 text-base text-gray-800">{noMeetings(offering.schedule) ? 'This offering has no meetings.' : 'This offering’s dates are to be announced, so there are no meetings to list yet.'}</p>
      ) : (
        <TableBox>
          <table className="w-full">
            <caption className="sr-only">Attendance at each meeting of {offering.title}</caption>
            <thead className="bg-gray-50">
              <tr>
                <th scope="col" className={TH}>Meeting</th>
                <th scope="col" className={TH}>What was saved</th>
                <th scope="col" className={TH_NUM}>Present</th>
                <th scope="col" className={TH_NUM}>Rate</th>
                <th scope="col" className={TH_NUM}>Walk-ins</th>
                {onOpen && <th scope="col" className={TH}><span className="sr-only">Action</span></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {dates.map(d => {
                const m = meetingAttendance(offering.id, d, sessions, attendance);
                const status = m.held === false ? 'Not held (cancelled)' : m.recorded ? 'Recorded' : 'Not recorded yet';
                return (
                  <tr key={d} className={d === openDate ? 'bg-blue-50' : undefined}>
                    <th scope="row" className={`${TD} text-left font-semibold whitespace-nowrap`}>
                      {longDate(d)}
                      {!scheduled.includes(d) && <span className="block text-sm font-normal text-gray-700">Not in the schedule</span>}
                    </th>
                    <td className={TD}>{status}</td>
                    <td className={TD_NUM}>{m.held === false || !m.recorded ? '—' : `${m.present} of ${m.present + m.absent}`}</td>
                    <td className={TD_NUM}>{m.held === false ? '—' : formatRate(m.rate, '—')}</td>
                    <td className={TD_NUM}>{m.held === false || !m.recorded ? '—' : m.walkIns}</td>
                    {onOpen && (
                      <td className={TD}>
                        {d === openDate ? <span className="text-base font-semibold text-blue-900">Open above</span> : (
                          <button type="button" className="btn-ghost" onClick={() => onOpen(d)} aria-label={`Open ${longDate(d)}`}>
                            Open
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableBox>
      )}
    </section>
  );
}
