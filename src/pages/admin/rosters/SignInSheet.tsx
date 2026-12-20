import type { Roster, RosterRow } from '../../../core/attendance';
import type { ISODate, Offering } from '../../../core/model';
import { formatPrice } from '../../../core/money';
import { describeSchedule, formatShortDate, formatTime } from '../../../core/schedule';
import { localISODate } from '../../../core/text';
import { offeringLabel } from '../reports/shared';
import { longDate } from './AttendanceForm';
import { PRINT_PAGE_CLASS } from './print';

export interface SheetOptions {
  includeContact: boolean;
  includeWaitlist: boolean;
  extraColumns: readonly string[];
  walkInLines: number;
}

interface Props extends SheetOptions {
  orgName: string;
  offering: Offering;
  /** The meeting; null prints a blank line to write the date on. */
  date: ISODate | null;
  meeting: { number: number; of: number } | null;
  presenterNames: string[];
  place: string;
  roster: Roster;
}

const cell = 'border border-black px-2 py-1 align-middle';
const head = `${cell} text-left font-bold text-[12pt]`;

/**
 * One printed sign-in sheet (one offering, one meeting) in large type. It
 * fills one page; long classes continue on the next page with the column
 * headings repeated.
 */
export function SignInSheet({
  orgName, offering, date, meeting, presenterNames, place, roster,
  includeContact, includeWaitlist, extraColumns, walkInLines,
}: Props) {
  const contact = includeContact && roster.contactVisible;
  const extras = extraColumns.map(c => c.trim()).filter(Boolean);
  const time = offering.schedule.kind !== 'tba' && offering.schedule.start
    ? `${formatTime(offering.schedule.start)}${offering.schedule.end ? `–${formatTime(offering.schedule.end)}` : ''}` : '';
  const columnCount = 2 + (contact ? 3 : 0) + roster.columns.length + extras.length + 1;

  const header = (
    <tr>
      <th scope="col" className={`${head} w-[0.45in]`}>No.</th>
      <th scope="col" className={head}>Name</th>
      {contact && <th scope="col" className={head}>Address</th>}
      {contact && <th scope="col" className={head}>Phone</th>}
      {contact && <th scope="col" className={head}>Email</th>}
      {roster.columns.map(c => <th key={c.key} scope="col" className={head}>{c.label}</th>)}
      {extras.map((c, i) => <th key={`x${i}`} scope="col" className={`${head} min-w-[0.9in]`}>{c}</th>)}
      <th scope="col" className={`${head} ${contact ? 'w-[1.8in]' : 'w-[2.6in]'}`}>Signature or initials</th>
    </tr>
  );

  const line = (r: RosterRow, n: number | string) => (
    <tr key={r.enrollmentId} className="h-[0.42in]">
      <td className={`${cell} text-[13pt]`}>{n}</td>
      <td className={`${cell} text-[14pt] font-bold`}>{r.lastFirst}</td>
      {contact && <td className={`${cell} text-[11pt]`}>{r.contact?.address}</td>}
      {contact && <td className={`${cell} text-[11pt] whitespace-nowrap`}>{r.contact?.phone}</td>}
      {contact && <td className={`${cell} text-[11pt] break-all`}>{r.contact?.email}</td>}
      {roster.columns.map(c => <td key={c.key} className={`${cell} text-[12pt]`}>{r.custom[c.key] ?? ''}</td>)}
      {extras.map((_, i) => <td key={`x${i}`} className={cell} />)}
      <td className={cell} />
    </tr>
  );

  return (
    <section className={`${PRINT_PAGE_CLASS} bg-white text-black text-[13pt] leading-snug`} aria-label={`Sign-in sheet for ${offering.title}${date ? `, ${longDate(date)}` : ''}`}>
      <header className="border-b-2 border-black pb-2 mb-3">
        {orgName && <p className="text-[15pt] font-extrabold">{orgName}</p>}
        <h2 className="text-[20pt] font-bold leading-tight">Sign-in sheet: {offeringLabel(offering)}</h2>
        <dl className="mt-1 grid grid-cols-2 gap-x-6 gap-y-0.5 text-[13pt]">
          <div>
            <dt className="inline font-semibold">Date: </dt>
            <dd className="inline">
              {date ? longDate(date) : '______________________________'}
              {meeting && ` (meeting ${meeting.number} of ${meeting.of})`}
            </dd>
          </div>
          {time && <div><dt className="inline font-semibold">Time: </dt><dd className="inline">{time}</dd></div>}
          {place && <div><dt className="inline font-semibold">Place: </dt><dd className="inline">{place}</dd></div>}
          {presenterNames.length > 0 && (
            <div><dt className="inline font-semibold">Presenter: </dt><dd className="inline">{presenterNames.join(', ')}</dd></div>
          )}
          {!date && <div><dt className="inline font-semibold">Schedule: </dt><dd className="inline">{describeSchedule(offering.schedule)}</dd></div>}
        </dl>
      </header>

      <p className="mb-2">Please sign or initial next to your name.</p>
      <table className="w-full border-collapse">
        <thead>{header}</thead>
        <tbody>
          {roster.enrolled.map((r, i) => line(r, i + 1))}
          {roster.enrolled.length === 0 && (
            <tr><td className={cell} colSpan={columnCount}>Nobody is enrolled yet.</td></tr>
          )}
        </tbody>
      </table>
      <p className="mt-1">Enrolled: {roster.enrolled.length}</p>

      {includeWaitlist && roster.waitlisted.length > 0 && (
        <div className="print-keep mt-4">
          <h3 className="text-[14pt] font-bold">Waitlist — not enrolled; check with the registrar before admitting</h3>
          <table className="w-full border-collapse mt-1">
            <thead>
              <tr>
                <th scope="col" className={`${head} w-[0.8in]`}>Place in line</th>
                <th scope="col" className={head}>Name</th>
                {contact && <th scope="col" className={head}>Phone</th>}
              </tr>
            </thead>
            <tbody>
              {roster.waitlisted.map((r, i) => (
                <tr key={r.enrollmentId} className="h-[0.42in]">
                  <td className={cell}>{r.waitlistPosition ?? i + 1}</td>
                  <td className={`${cell} text-[14pt] font-bold`}>{r.lastFirst}</td>
                  {contact && <td className={`${cell} whitespace-nowrap`}>{r.contact?.phone}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {walkInLines > 0 && (
        <div className="print-keep mt-4">
          <h3 className="text-[14pt] font-bold">
            Walk-ins (not registered)
            {offering.doorPriceCents !== null && offering.doorPriceCents > 0 && (
              <span className="font-normal"> — {formatPrice(offering.doorPriceCents)} at the door</span>
            )}
          </h3>
          <table className="w-full border-collapse mt-1">
            <thead>
              <tr>
                <th scope="col" className={`${head} w-[0.45in]`}>No.</th>
                <th scope="col" className={head}>Name (please print)</th>
                <th scope="col" className={`${head} w-[2.2in]`}>Phone or email (optional)</th>
                <th scope="col" className={`${head} w-[1.3in]`}>Amount paid</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: walkInLines }, (_, i) => (
                <tr key={i} className="h-[0.42in]">
                  <td className={cell}>{i + 1}</td>
                  <td className={cell} />
                  <td className={cell} />
                  <td className={cell} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="mt-3 text-[10pt]">Printed {formatShortDate(localISODate())}</p>
    </section>
  );
}
