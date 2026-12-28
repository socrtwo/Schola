import { useMemo } from 'react';
import { ClipboardList, Hourglass, Ticket, Users } from 'lucide-react';
import type { Offering } from '../../../core/model';
import { EmptyState, Stat } from '../../../ui';
import { HBarChart, percentValue } from './charts';
import { fileSlug } from '../../../core/text';
import { enrollmentRows, peopleEnrolled, registrationsBySource, sliceTerm, type ReportData } from './data';
import { NoRows, ReportTable } from './ReportTable';
import { ExportButton, offeringLabel, TableCard, useCsvExport } from './shared';

const share = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

/** "101 · Painting for Beginners (cancelled)" */
export function offeringWithStatus(o: Offering): string {
  return `${offeringLabel(o)}${o.status === 'cancelled' ? ' (cancelled)' : o.status === 'archived' ? ' (archived)' : ''}`;
}

/** Registrations, places and waitlists for one term. */
export function OverviewTab({ data, termKey, termLabel, canExport }: {
  data: ReportData; termKey: string; termLabel: string; canExport: boolean;
}) {
  const exportCsv = useCsvExport();
  const slice = useMemo(() => sliceTerm(data, termKey), [data, termKey]);
  const sources = useMemo(() => registrationsBySource(slice), [slice]);
  const rows = useMemo(() => enrollmentRows(slice), [slice]);
  const people = useMemo(() => peopleEnrolled(slice, data.people), [slice, data.people]);
  const slug = fileSlug(termLabel, 'term');

  if (slice.offerings.length === 0 && slice.registrations.length === 0) {
    return (
      <EmptyState icon={<ClipboardList className="w-10 h-10" />} title={`Nothing to report for ${termLabel} yet`}>
        Figures appear here once offerings are published and people register.
      </EmptyState>
    );
  }

  const taken = rows.reduce((n, r) => n + r.enrolled, 0);
  const waiting = rows.reduce((n, r) => n + r.waitlisted, 0);
  const charted = rows.filter(r => r.fillRate !== null);
  const unlimited = rows.length - charted.length;
  const waitlists = rows.filter(r => r.waitlisted > 0);

  const sourceCsv = () => exportCsv(`registrations-by-source-${slug}`, [
    ['How they came in', 'Registrations', 'Share (%)'],
    ...sources.rows.map(r => [r.label, r.count, share(r.count, sources.total)]),
    ['Total', sources.total, sources.total > 0 ? 100 : 0],
    ['Cancelled (not in the total)', sources.cancelled, ''],
  ]);
  const placesCsv = () => exportCsv(`places-${slug}`, [
    ['Number', 'Offering', 'Status', 'Places', 'Taken', 'Waitlist', 'Cancelled places', 'How full (%)'],
    ...rows.map(r => [
      r.offering.number, r.offering.title, r.offering.status, r.capacity ?? 'No limit', r.enrolled, r.waitlisted, r.cancelled,
      r.fillRate === null ? '' : Math.round(r.fillRate * 100),
    ]),
  ]);
  const waitlistCsv = () => exportCsv(`waitlists-${slug}`, [
    ['Number', 'Offering', 'Waiting', 'Places', 'Taken', 'Places free'],
    ...waitlists.map(r => [
      r.offering.number, r.offering.title, r.waitlisted, r.capacity ?? 'No limit', r.enrolled,
      r.capacity === null ? 'No limit' : Math.max(0, r.capacity - r.enrolled),
    ]),
  ]);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Registrations"
          value={sources.total}
          icon={<ClipboardList className="w-6 h-6" />}
          hint={sources.cancelled > 0 ? `${sources.cancelled} cancelled, not counted` : undefined}
        />
        <Stat label="People with a place" value={people} icon={<Users className="w-6 h-6" />} />
        <Stat label="Places taken" value={taken} icon={<Ticket className="w-6 h-6" />} hint={`In ${rows.length} ${rows.length === 1 ? 'offering' : 'offerings'}`} />
        <Stat label="On waitlists" value={waiting} icon={<Hourglass className="w-6 h-6" />} />
      </div>

      <TableCard
        id="report-sources"
        title="Registrations by how they came in"
        description="Cancelled registrations are left out of these counts."
        actions={canExport && sources.rows.length > 0 && <ExportButton onClick={sourceCsv} label="Download this table (CSV)" />}
      >
        {sources.rows.length === 0 ? <NoRows>No registrations for {termLabel} yet.</NoRows> : (
          <ReportTable
            caption={`Registrations for ${termLabel} by how they came in`}
            columns={[{ label: 'How they came in' }, { label: 'Registrations', numeric: true }, { label: 'Share', numeric: true }]}
            rows={sources.rows.map(r => ({ key: r.key, cells: [r.label, r.count, `${share(r.count, sources.total)}%`] }))}
            foot={['Total', sources.total, '100%']}
          />
        )}
      </TableCard>

      <TableCard
        id="report-places"
        title="How full each offering is"
        description={(
          <>
            Places taken out of the places available.
            {unlimited > 0 && ` ${unlimited} ${unlimited === 1 ? 'offering has' : 'offerings have'} no limit on places, so ${unlimited === 1 ? 'it is' : 'they are'} in the table but not in the chart.`}
          </>
        )}
        actions={canExport && rows.length > 0 && <ExportButton onClick={placesCsv} label="Download this table (CSV)" />}
      >
        {rows.length === 0 ? <NoRows>No offerings are published for {termLabel}.</NoRows> : (
          <>
            {charted.length > 0 && (
              <div className="px-2 md:px-4 pt-4 max-h-[40rem] overflow-y-auto">
                <HBarChart
                  rows={charted.map(r => ({
                    key: r.offering.id,
                    label: offeringLabel(r.offering),
                    values: [Math.round((r.fillRate ?? 0) * 100)],
                    note: `${r.enrolled} of ${r.capacity} places taken${r.waitlisted > 0 ? `, ${r.waitlisted} waiting` : ''}`,
                  }))}
                  series={['How full']}
                  format={percentValue}
                  max={100}
                  reference={{ value: 100, label: 'Full' }}
                  summary={`Bar chart of how full each offering is in ${termLabel}. The same figures are in the table below.`}
                />
              </div>
            )}
            <ReportTable
              caption={`Places in each offering, ${termLabel}`}
              columns={[
                { label: 'Offering' }, { label: 'Places', numeric: true }, { label: 'Taken', numeric: true },
                { label: 'Waitlist', numeric: true }, { label: 'Cancelled', numeric: true }, { label: 'How full', numeric: true },
              ]}
              rows={rows.map(r => ({
                key: r.offering.id,
                cells: [
                  offeringWithStatus(r.offering), r.capacity ?? 'No limit', r.enrolled, r.waitlisted, r.cancelled,
                  r.fillRate === null ? '—' : percentValue(r.fillRate * 100),
                ],
              }))}
              foot={['Total', '', taken, waiting, rows.reduce((n, r) => n + r.cancelled, 0), '']}
            />
          </>
        )}
      </TableCard>

      <TableCard
        id="report-waitlists"
        title="Waitlists"
        description="Where a place is free while people wait, offer it to the first person on that waitlist (on the Rosters screen)."
        actions={canExport && waitlists.length > 0 && <ExportButton onClick={waitlistCsv} label="Download this table (CSV)" />}
      >
        {waitlists.length === 0 ? <NoRows>Nobody is on a waitlist in {termLabel}.</NoRows> : (
          <ReportTable
            caption={`Waitlists in ${termLabel}`}
            columns={[{ label: 'Offering' }, { label: 'Waiting', numeric: true }, { label: 'Places taken', numeric: true }, { label: 'Places free' }]}
            rows={waitlists.map(r => {
              const free = r.capacity === null ? null : Math.max(0, r.capacity - r.enrolled);
              return {
                key: r.offering.id,
                cells: [
                  offeringWithStatus(r.offering), r.waitlisted, r.capacity === null ? r.enrolled : `${r.enrolled} of ${r.capacity}`,
                  free === null ? 'No limit on places' : free === 0 ? 'None (full)' : `${free} free`,
                ],
              };
            })}
          />
        )}
      </TableCard>
    </div>
  );
}
