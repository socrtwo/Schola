import { useState } from 'react';
import { Contact, Lock, Users } from 'lucide-react';
import { rosterTable, type Roster, type RosterRow } from '../../../core/attendance';
import type { Offering } from '../../../core/model';
import { useSettings } from '../../../core/react';
import { fileSlug } from '../../../core/text';
import { CheckboxField, EmptyState, TableBox, useToast } from '../../../ui';
import { PDF_TYPE, useSaveFile } from '../../../ui/download';
import { ExportButton, offeringLabel, TD, TH, useCsvExport } from '../reports/shared';

interface Props {
  offering: Offering;
  roster: Roster;
  /** Blank columns this device adds to printed sheets and CSV files. */
  extraColumns: readonly string[];
}

/** Who is in the class: enrolled people by last name, then the waitlist on its own. */
export function ClassList({ offering, roster, extraColumns }: Props) {
  const exportCsv = useCsvExport();
  const saveFile = useSaveFile();
  const toast = useToast();
  const settings = useSettings();
  const [withWaitlist, setWithWaitlist] = useState(true);
  const title = offeringLabel(offering);
  const count = roster.enrolled.length;
  const capacity = offering.capacity;

  const download = () => {
    exportCsv(`class-list-${fileSlug(offering.number || offering.title)}`, rosterTable(roster, { includeWaitlist: withWaitlist, extraColumns }));
  };

  const nameTags = async () => {
    const failed = 'The name tags could not be made. Nothing was saved. Reload the page and try again.';
    try {
      const { nameTagsPdf } = await import('../../../files/labels');
      const tags = roster.enrolled.filter(r => !r.missingPerson).map(r => {
        // "Sample, Jr., Pat": the first name comes after the last comma.
        const at = r.lastFirst.lastIndexOf(', ');
        return { first: at < 0 ? '' : r.lastFirst.slice(at + 2), last: at < 0 ? r.lastFirst : r.lastFirst.slice(0, at), line: offering.title };
      });
      await saveFile(`name-tags-${fileSlug(offering.number || offering.title)}.pdf`, nameTagsPdf(tags, settings.data?.org.name ?? ''), PDF_TYPE, { failed });
    } catch {
      toast.error(failed);
    }
  };

  return (
    <div className="space-y-6">
      <section className="card space-y-4" aria-labelledby="class-list-heading">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="class-list-heading" className="text-xl font-semibold text-gray-900 flex items-center gap-2">
              <Users className="w-6 h-6 text-gray-700" aria-hidden="true" />Class list: {title}
            </h2>
            <p className="text-base text-gray-800 mt-1">
              {count === 0 ? 'Nobody is enrolled yet.' : `${count} ${count === 1 ? 'person is' : 'people are'} enrolled`}
              {count > 0 && (capacity === null ? ' (no limit on places).' : ` out of ${capacity} ${capacity === 1 ? 'place' : 'places'}.`)}
              {roster.waitlisted.length > 0 && ` ${roster.waitlisted.length} waiting for a place.`}
            </p>
            {!roster.contactVisible && (
              <p className="text-base text-gray-700 mt-1">
                {roster.emailVisible
                  ? 'Addresses and phone numbers are not shown: your account may see only email addresses.'
                  : 'Addresses, phone numbers and email addresses are not shown: your account is not allowed to see contact details.'}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <ExportButton onClick={download} label="Download class list (CSV)" />
            {count > 0 && (
              <button type="button" className="btn-secondary" onClick={() => void nameTags()} title="Eight to a sheet, 2⅓ by 3⅜ inches (Avery 5395)">
                <Contact className="w-5 h-5" aria-hidden="true" />Name tags (PDF)
              </button>
            )}
            {roster.waitlisted.length > 0 && (
              <CheckboxField label="Include the waitlist in the file" checked={withWaitlist} onChange={e => setWithWaitlist(e.target.checked)} />
            )}
          </div>
        </div>

        {count === 0 ? (
          <EmptyState title="Nobody is enrolled in this offering yet">
            People appear here once they register online, on a paper form, or at the desk.
          </EmptyState>
        ) : (
          <RosterTable roster={roster} rows={roster.enrolled} caption={`People enrolled in ${title}, by last name`} numberHeader="No." />
        )}
      </section>

      {roster.waitlisted.length > 0 && (
        <section className="card space-y-3" aria-labelledby="waitlist-heading">
          <h2 id="waitlist-heading" className="text-xl font-semibold text-gray-900">Waitlist (not enrolled)</h2>
          <p className="text-base text-gray-800">
            These people asked for a place when the offering was full. They are not on the sign-in sheet and are not
            counted as enrolled. Check with the registrar before letting them in.
          </p>
          <RosterTable roster={roster} rows={roster.waitlisted} caption={`Waitlist for ${title}, in order`} numberHeader="Place in line" waitlist />
        </section>
      )}
    </div>
  );
}

function RosterTable({ roster, rows, caption, numberHeader, waitlist = false }: {
  roster: Roster; rows: RosterRow[]; caption: string; numberHeader: string; waitlist?: boolean;
}) {
  return (
    <TableBox className="-mx-2" role="region" aria-label={caption} tabIndex={0}>
      <table className="w-full">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-gray-50">
          <tr>
            <th scope="col" className={`${TH} w-20`}>{numberHeader}</th>
            <th scope="col" className={TH}>Name</th>
            {roster.contactVisible && <th scope="col" className={TH}>Address</th>}
            {roster.contactVisible && <th scope="col" className={TH}>Phone</th>}
            {roster.emailVisible && <th scope="col" className={TH}>Email</th>}
            {roster.columns.map(c => (
              <th key={c.key} scope="col" className={TH}>
                {c.label}
                {c.sensitive && (
                  <span className="ml-1 inline-flex items-center gap-1 normal-case font-normal text-gray-700">
                    <Lock className="w-4 h-4" aria-hidden="true" />(private)
                  </span>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-200">
          {rows.map((r, i) => (
            <tr key={r.enrollmentId}>
              <td className={`${TD} tabular-nums`}>{waitlist ? r.waitlistPosition ?? i + 1 : i + 1}</td>
              <th scope="row" className={`${TD} text-left font-semibold`}>
                {r.lastFirst}
                {r.missingPerson && <span className="block text-sm font-normal text-amber-900">The person record is missing. Check the registration.</span>}
              </th>
              {roster.contactVisible && <td className={TD}>{r.contact?.address || <NotOnFile />}</td>}
              {roster.contactVisible && <td className={`${TD} whitespace-nowrap`}>{r.contact?.phone || <NotOnFile />}</td>}
              {roster.emailVisible && <td className={`${TD} break-all`}>{r.contact?.email || <NotOnFile />}</td>}
              {roster.columns.map(c => <td key={c.key} className={TD}>{r.custom[c.key] ?? ''}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </TableBox>
  );
}

function NotOnFile() {
  return <span className="text-gray-600">Not on file</span>;
}
