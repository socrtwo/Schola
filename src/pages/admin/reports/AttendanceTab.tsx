import { useMemo } from 'react';
import { CalendarCheck, Percent, UserPlus } from 'lucide-react';
import { formatRate } from '../../../core/attendance';
import { Stat } from '../../../ui';
import { HBarChart, percentValue } from './charts';
import { fileSlug } from './csv';
import { attendanceRows, sliceTerm, type ReportData } from './data';
import { offeringWithStatus } from './OverviewTab';
import { NoRows, ReportTable } from './ReportTable';
import { ExportButton, offeringLabel, TableCard, useCsvExport } from './shared';

/** How many of the people enrolled came to each offering's meetings, from the attendance taken. */
export function AttendanceTab({ data, termKey, termLabel, canExport }: {
  data: ReportData; termKey: string; termLabel: string; canExport: boolean;
}) {
  const exportCsv = useCsvExport();
  const rows = useMemo(() => attendanceRows(sliceTerm(data, termKey), data.sessions, data.attendance), [data, termKey]);
  const slug = fileSlug(termLabel, 'term');

  const held = rows.reduce((n, r) => n + r.meetingsRecorded, 0);
  const present = rows.reduce((n, r) => n + r.present, 0);
  const marked = rows.reduce((n, r) => n + r.marked, 0);
  const walkIns = rows.reduce((n, r) => n + r.walkIns, 0);
  const charted = rows.filter(r => r.rate !== null);

  const csv = () => exportCsv(`attendance-${slug}`, [
    ['Number', 'Offering', 'Enrolled', 'Meetings in schedule', 'Meetings recorded', 'Meetings not held', 'Present', 'Marks taken', 'Attendance (%)', 'Walk-ins'],
    ...rows.map(r => [
      r.offering.number, r.offering.title, r.enrolled, r.scheduledMeetings, r.meetingsRecorded, r.meetingsCancelled,
      r.present, r.marked, r.rate === null ? '' : Math.round(r.rate * 100), r.walkIns,
    ]),
  ]);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Meetings recorded" value={held} icon={<CalendarCheck className="w-6 h-6" />} />
        <Stat label="Attendance" value={formatRate(marked > 0 ? present / marked : null)} icon={<Percent className="w-6 h-6" />} hint={marked > 0 ? `${present} present out of ${marked} marks` : undefined} />
        <Stat label="Walk-ins" value={walkIns} icon={<UserPlus className="w-6 h-6" />} hint="People who came without registering" />
      </div>

      <TableCard
        id="report-attendance"
        title="Attendance in each offering"
        description="The share of registered people marked present, over the meetings where attendance was taken. Meetings not held are left out."
        actions={canExport && rows.length > 0 ? <ExportButton onClick={csv} label="Download this table (CSV)" /> : undefined}
      >
        {rows.length === 0 ? <NoRows>No offerings are published for {termLabel}.</NoRows> : (
          <>
            {charted.length > 0 ? (
              <div className="px-2 md:px-4 pt-4 max-h-[40rem] overflow-y-auto">
                <HBarChart
                  rows={charted.map(r => ({
                    key: r.offeringId,
                    label: offeringLabel(r.offering),
                    values: [Math.round((r.rate ?? 0) * 100)],
                    note: `${r.present} present out of ${r.marked} marks at ${r.meetingsRecorded} ${r.meetingsRecorded === 1 ? 'meeting' : 'meetings'}`,
                  }))}
                  series={['Attendance']}
                  format={percentValue}
                  max={100}
                  summary={`Bar chart of attendance in each offering in ${termLabel}. The same figures are in the table below.`}
                />
              </div>
            ) : (
              <NoRows>No attendance has been taken for {termLabel} yet. It is taken on the Rosters screen.</NoRows>
            )}
            <ReportTable
              caption={`Attendance in each offering, ${termLabel}`}
              columns={[
                { label: 'Offering' }, { label: 'Enrolled', numeric: true }, { label: 'Meetings recorded', numeric: true },
                { label: 'Not held', numeric: true }, { label: 'Present', numeric: true }, { label: 'Attendance', numeric: true },
                { label: 'Walk-ins', numeric: true },
              ]}
              rows={rows.map(r => ({
                key: r.offeringId,
                cells: [
                  offeringWithStatus(r.offering), r.enrolled, `${r.meetingsRecorded} of ${r.scheduledMeetings}`, r.meetingsCancelled,
                  r.present, formatRate(r.rate), r.walkIns,
                ],
              }))}
              foot={['Total', rows.reduce((n, r) => n + r.enrolled, 0), held, rows.reduce((n, r) => n + r.meetingsCancelled, 0), present, formatRate(marked > 0 ? present / marked : null), walkIns]}
            />
          </>
        )}
      </TableCard>
    </div>
  );
}
