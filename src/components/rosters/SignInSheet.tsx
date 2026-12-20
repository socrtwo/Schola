import { formatPrice } from '../../domain/money';
import { formatDate, formatPhone, localISODate } from '../../domain/text';
import type { Course, Student } from '../../domain/types';
import { lastFirst, longDate } from './people';
import { PRINT_DOC_CLASS, PrintScope } from './PrintScope';

/** Blank lines printed for people who pay at the door. */
const WALK_IN_LINES = 8;

interface Props {
  orgName: string;
  course: Course;
  /** Meeting the sheet is for; a blank line is printed when it is not a real date. */
  sessionDate: string;
  /** Everyone enrolled, already in last-name order. */
  people: Student[];
  /** Detail that tells apart people who share a name (student id → text). */
  details: Map<string, string>;
  /** Instructor's copy: also print phone and email. Off for a sheet that is passed around the class. */
  includeContact: boolean;
}

/**
 * The class roster as a sign-in sheet. It exists only on paper: hidden on
 * screen, and the only thing on the page when printing.
 */
export default function SignInSheet({ orgName, course, sessionDate, people, details, includeContact }: Props) {
  const when = [course.day, course.time].filter(Boolean).join(', ');
  const meeting = longDate(sessionDate);
  const cell = 'border border-black px-2 py-1 align-middle';
  const head = `${cell} text-left font-bold`;

  return (
    <section className={`${PRINT_DOC_CLASS} hidden print:block text-black bg-white text-[11pt] leading-snug`} aria-label="Sign-in sheet (prints on paper)">
      <PrintScope />
      <header className="border-b-2 border-black pb-2 mb-3">
        {orgName && <p className="text-[14pt] font-extrabold">{orgName}</p>}
        <h2 className="text-[13pt] font-bold">Sign-in sheet: {course.title}{course.code ? ` (${course.code})` : ''}</h2>
        <dl className="mt-1 grid grid-cols-2 gap-x-6 gap-y-0.5">
          {course.instructor && <div><dt className="inline font-semibold">Instructor: </dt><dd className="inline">{course.instructor}</dd></div>}
          {when && <div><dt className="inline font-semibold">Meets: </dt><dd className="inline">{when}</dd></div>}
          {course.location && <div><dt className="inline font-semibold">Location: </dt><dd className="inline">{course.location}</dd></div>}
          <div>
            <dt className="inline font-semibold">Date: </dt>
            <dd className="inline">{meeting || '______________________________'}</dd>
          </div>
        </dl>
      </header>

      <p className="mb-2">Please sign or initial next to your name.</p>
      <table className="w-full border-collapse">
        <caption className="sr-only">People enrolled in {course.title}, in order of last name</caption>
        <thead>
          <tr>
            <th scope="col" className={`${head} w-[0.4in]`}>No.</th>
            <th scope="col" className={head}>Name</th>
            {includeContact && <th scope="col" className={head}>Phone</th>}
            {includeContact && <th scope="col" className={head}>Email</th>}
            <th scope="col" className={`${head} ${includeContact ? 'w-[1.9in]' : 'w-[3.2in]'}`}>Signature or initials</th>
          </tr>
        </thead>
        <tbody>
          {people.map((s, i) => (
            <tr key={s.id} className="h-[0.36in]">
              <td className={cell}>{i + 1}</td>
              <td className={`${cell} font-semibold`}>
                {lastFirst(s)}
                {details.has(s.id) && <>{' '}<span className="font-normal">({details.get(s.id)})</span></>}
              </td>
              {includeContact && <td className={`${cell} whitespace-nowrap`}>{formatPhone(s.phone)}</td>}
              {includeContact && <td className={`${cell} break-all`}>{s.email}</td>}
              <td className={cell} />
            </tr>
          ))}
          {people.length === 0 && (
            <tr><td className={cell} colSpan={includeContact ? 5 : 3}>Nobody is enrolled in this class yet.</td></tr>
          )}
        </tbody>
      </table>
      <p className="mt-1">Enrolled: {people.length}</p>

      <div className="print-keep mt-4">
        <h3 className="font-bold">
          Walk-ins (paying at the door)
          {course.doorPriceCents > 0 && <>{' '}<span className="font-normal">— {formatPrice(course.doorPriceCents)} per person</span></>}
        </h3>
        <table className="w-full border-collapse mt-1">
          <caption className="sr-only">Blank lines for people who pay at the door</caption>
          <thead>
            <tr>
              <th scope="col" className={`${head} w-[0.4in]`}>No.</th>
              <th scope="col" className={head}>Name (please print)</th>
              <th scope="col" className={`${head} w-[1.5in]`}>Amount paid</th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: WALK_IN_LINES }, (_, i) => (
              <tr key={i} className="h-[0.36in]">
                <td className={cell}>{i + 1}</td>
                <td className={cell} />
                <td className={cell} />
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2">Donations collected: ____________________ &nbsp; Counted by: ______________________________</p>
      </div>

      <p className="mt-3 text-[9pt]">Printed {formatDate(localISODate())}</p>
    </section>
  );
}
