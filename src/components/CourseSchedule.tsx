import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, ClipboardList, FolderOpen, Pencil, Printer } from 'lucide-react';
import { formatPrice } from '../domain/money';
import { formatDate, localISODate } from '../domain/text';
import type { Course, Db } from '../domain/types';
import { activeCourses, enrolledCount, seatsLeft } from '../store/enrollments';
import { useDb } from '../store/hooks';
import { DemoBadge, EmptyState, PageHeader, SelectField, TextField } from '../ui';
import { PRINT_DOC, PrintDocumentStyles, printNow } from './offerings/printing';
import { byTitle, DAY_OTHER, DAY_TBA, scheduleDaysOf, seatsText, timeRank, WEEKDAYS } from './offerings/shared';

type View = 'list' | 'grid';

interface DayGroup {
  /** A weekday name, DAY_OTHER or DAY_TBA. */
  day: string;
  courses: Course[];
}

/** Every heading the schedule can have, in the order they are listed. */
const HEADINGS: string[] = [...WEEKDAYS, DAY_OTHER, DAY_TBA];

/** Background tints for the category tag. The category is always written out as well. */
const CATEGORY_TINT: Record<string, string> = {
  'Current Events': 'bg-blue-100 text-blue-900 border-blue-300',
  'Writing': 'bg-violet-100 text-violet-900 border-violet-300',
  'History': 'bg-amber-100 text-amber-900 border-amber-300',
  'Arts': 'bg-pink-100 text-pink-900 border-pink-300',
  'Music': 'bg-emerald-100 text-emerald-900 border-emerald-300',
  'Technology': 'bg-cyan-100 text-cyan-900 border-cyan-300',
  'Finance': 'bg-green-100 text-green-900 border-green-300',
  'Health': 'bg-red-100 text-red-900 border-red-300',
};

/** The headings a class is listed under: each weekday it meets, or one of the two catch-alls. */
const daysOf = (c: Course): string[] => scheduleDaysOf(c.day);

function seatsFor(db: Db, c: Course): string {
  return seatsText(enrolledCount(db, c.id), c.capacity, seatsLeft(db, c));
}

/** Read-only weekly schedule of the active offerings, grouped by day, with a printable version. */
export default function CourseSchedule() {
  const db = useDb();
  const [view, setView] = useState<View>('list');
  const [term, setTerm] = useState('all');
  const [category, setCategory] = useState('all');
  const [day, setDay] = useState('all');
  const [query, setQuery] = useState('');
  const [printProblem, setPrintProblem] = useState(false);

  const active = useMemo(() => activeCourses(db), [db]);
  const terms = useMemo(() => distinct(active.map(c => c.term)), [active]);
  const categories = useMemo(() => distinct(active.map(c => c.category)), [active]);
  const daysInUse = useMemo(() => {
    const used = new Set(active.flatMap(daysOf));
    return HEADINGS.filter(d => used.has(d));
  }, [active]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return active
      .filter(c => term === 'all' || c.term.trim() === term)
      .filter(c => category === 'all' || c.category.trim() === category)
      .filter(c => day === 'all' || daysOf(c).includes(day))
      .filter(c => !q || [c.title, c.code, c.instructor, c.location, c.category, c.term, c.day, c.time]
        .some(v => String(v ?? '').toLowerCase().includes(q)));
  }, [active, term, category, day, query]);

  const groups = useMemo<DayGroup[]>(() => {
    // With one day chosen, a class that meets on two days is listed under that day only.
    return HEADINGS
      .filter(d => day === 'all' || d === day)
      .map(d => ({
        day: d,
        courses: shown.filter(c => daysOf(c).includes(d)).sort((a, b) => timeRank(a.time) - timeRank(b.time) || byTitle(a, b)),
      }))
      .filter(g => g.courses.length > 0);
  }, [shown, day]);

  const filtered = term !== 'all' || category !== 'all' || day !== 'all' || query.trim() !== '';
  const clearFilters = () => { setTerm('all'); setCategory('all'); setDay('all'); setQuery(''); };

  // Term named on the printed sheet: the one chosen, or the one every listed class shares.
  const shownTerms = distinct(shown.map(c => c.term));
  const printTerm = term !== 'all' ? term : shownTerms.length === 1 ? shownTerms[0] : '';
  const printFilters = [
    day !== 'all' && day,
    category !== 'all' && category,
    query.trim() && `search “${query.trim()}”`,
  ].filter((v): v is string => Boolean(v));

  const print = () => setPrintProblem(!printNow());

  if (active.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="Class Schedule" description="The weekly schedule of active offerings." />
        <EmptyState
          icon={<CalendarDays className="w-10 h-10" />}
          title="Nothing is on the schedule"
          action={<Link to="/offerings" className="btn-primary">Go to Offerings</Link>}
        >
          {db.courses.length === 0
            ? 'No offerings have been added yet. Add classes on the Offerings page and they will appear here.'
            : `All ${db.courses.length} ${db.courses.length === 1 ? 'offering is' : 'offerings are'} archived. Add a new offering, or restore an archived one, on the Offerings page.`}
        </EmptyState>
      </div>
    );
  }

  const glance = view === 'grid' && shown.length > 0;

  return (
    <div className="space-y-6">
      <PrintDocumentStyles />
      <PageHeader
        title="Class Schedule"
        description={`${active.length} active ${active.length === 1 ? 'offering' : 'offerings'}, by day of the week. Archived offerings are not shown.`}
        actions={
          <>
            <Link to="/offerings" className="btn-secondary">
              <FolderOpen className="w-5 h-5" aria-hidden="true" />Manage offerings
            </Link>
            <button type="button" className="btn-primary" onClick={print}>
              <Printer className="w-5 h-5" aria-hidden="true" />Print schedule
            </button>
          </>
        }
      />

      {printProblem && (
        <p role="alert" className="field-error print:hidden">
          Printing could not be started from this button on this device. Use your browser's own Print command instead.
        </p>
      )}

      <div className="card print:hidden space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <TextField
            label="Search"
            optional
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            autoComplete="off"
          />
          <SelectField label="Term" value={term} onChange={e => setTerm(e.target.value)}>
            <option value="all">All terms</option>
            {terms.map(t => <option key={t} value={t}>{t}</option>)}
          </SelectField>
          <SelectField label="Category" value={category} onChange={e => setCategory(e.target.value)}>
            <option value="all">All categories</option>
            {categories.map(c => <option key={c} value={c}>{c}</option>)}
          </SelectField>
          <SelectField label="Day" value={day} onChange={e => setDay(e.target.value)}>
            <option value="all">All days</option>
            {daysInUse.map(d => <option key={d} value={d}>{d}</option>)}
          </SelectField>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p role="status" aria-live="polite" className="text-base text-gray-800">
            Showing {shown.length} of {active.length} active {active.length === 1 ? 'offering' : 'offerings'}.
          </p>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="How to show the schedule">
            <button
              type="button"
              aria-pressed={view === 'list'}
              onClick={() => setView('list')}
              className={view === 'list' ? 'btn-primary' : 'btn-secondary'}
            >
              Full details
            </button>
            <button
              type="button"
              aria-pressed={view === 'grid'}
              onClick={() => setView('grid')}
              className={view === 'grid' ? 'btn-primary' : 'btn-secondary'}
            >
              Week at a glance
            </button>
          </div>
        </div>
      </div>

      {glance && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4 print:hidden">
          {groups.map(g => (
            <section key={g.day} aria-labelledby={`glance-${slug(g.day)}`} className="card p-4">
              <h2 id={`glance-${slug(g.day)}`} className="text-lg font-bold text-gray-900 border-b border-gray-300 pb-2">
                {g.day}
              </h2>
              <ul className="mt-3 space-y-3">
                {g.courses.map(c => (
                  <li key={c.id} className="text-base">
                    <p className="font-semibold text-gray-900">{whenOn(c, g.day)}</p>
                    <p className="text-gray-900">{c.title}</p>
                    <p className="text-sm text-gray-800">{seatsFor(db, c)}</p>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {/* The detailed list is also what goes on paper, whichever view is on screen. */}
      <div className={`${PRINT_DOC} print:text-black ${glance ? 'hidden print:block' : ''}`}>
        <div className="hidden print:block mb-4 border-b-2 border-black pb-2">
          {db.settings.orgName && <p className="text-xl font-bold">{db.settings.orgName}</p>}
          <p className="text-lg font-semibold">Class schedule{printTerm ? ` — ${printTerm}` : ''}</p>
          {printFilters.length > 0 && <p className="text-sm">Showing only: {printFilters.join(', ')}</p>}
          <p className="text-sm">Printed {formatDate(localISODate())}</p>
        </div>

        {shown.length === 0 && (
          <EmptyState
            title="No classes match"
            action={filtered
              ? <button type="button" className="btn-secondary print:hidden" onClick={clearFilters}>Show the whole schedule</button>
              : undefined}
          >
            Nothing on the schedule fits the search, term, category and day chosen above.
          </EmptyState>
        )}

        <div className="space-y-8 print:space-y-4">
          {groups.map(g => (
            <section key={g.day} aria-labelledby={`day-${slug(g.day)}`}>
              <h2
                id={`day-${slug(g.day)}`}
                className="text-xl font-bold text-gray-900 border-b-2 border-schola-navy pb-1 mb-3 print:text-lg print:border-black print:mb-1 print:break-after-avoid"
              >
                {g.day}
                <span className="font-normal text-base text-gray-800 print:hidden">
                  {' '}— {g.courses.length} {g.courses.length === 1 ? 'class' : 'classes'}
                </span>
              </h2>
              {g.day === DAY_TBA && (
                <p className="text-base text-gray-800 mb-3 print:text-sm print:mb-1">
                  These offerings have no day set yet. Set one on the Offerings page.
                </p>
              )}
              {g.day === DAY_OTHER && (
                <p className="text-base text-gray-800 mb-3 print:text-sm print:mb-1">
                  The day of these offerings is written in words that do not name a weekday, so they are listed here.
                </p>
              )}
              <ul className="space-y-3 print:space-y-0">
                {g.courses.map(c => (
                  <li
                    key={c.id}
                    className="card print:shadow-none print:rounded-none print:border-0 print:border-b print:border-gray-500 print:px-0 print:py-2 print:break-inside-avoid"
                  >
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-lg font-semibold text-gray-900 print:text-base">{c.title}</h3>
                          {c.category && (
                            <span className={`badge border print:border-0 print:p-0 ${CATEGORY_TINT[c.category] ?? 'bg-gray-100 text-gray-900 border-gray-300'}`}>
                              {c.category}
                            </span>
                          )}
                          {c.demo && <span className="print:hidden"><DemoBadge /></span>}
                        </div>
                        <dl className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-1 text-base text-gray-900 print:grid-cols-2 print:text-sm print:mt-1">
                          <Detail label="Time">{whenOn(c, g.day)}</Detail>
                          <Detail label="Instructor">{c.instructor || 'To be announced'}</Detail>
                          <Detail label="Location">{c.location || 'To be announced'}</Detail>
                          {c.term && <Detail label="Term">{c.term}</Detail>}
                          <Detail label="Fee">{c.feeCents === 0 ? 'Free' : formatPrice(c.feeCents)}</Detail>
                          <Detail label="Seats">{seatsFor(db, c)}</Detail>
                        </dl>
                      </div>
                      <div className="flex flex-wrap gap-2 shrink-0 print:hidden">
                        <Link
                          to={`/rosters?course=${encodeURIComponent(c.id)}`}
                          className="btn-secondary"
                          aria-label={`Roster for ${c.title}`}
                        >
                          <ClipboardList className="w-5 h-5" aria-hidden="true" />Roster
                        </Link>
                        <Link
                          to={`/offerings?edit=${encodeURIComponent(c.id)}`}
                          className="btn-secondary"
                          aria-label={`Edit ${c.title}`}
                        >
                          <Pencil className="w-5 h-5" aria-hidden="true" />Edit
                        </Link>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * The time of a class as shown under one day's heading. A class that meets on
 * more than one day, or whose day is not a weekday, has its days written out too.
 */
function whenOn(c: Course, heading: string): string {
  const time = c.time.trim() || 'Time to be announced';
  const days = daysOf(c);
  if (heading === DAY_OTHER || days.length > 1) return `${time} (${c.day.trim()})`;
  return time;
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="inline font-semibold">{label}: </dt>
      <dd className="inline">{children}</dd>
    </div>
  );
}

function distinct(values: string[]): string[] {
  return [...new Set(values.map(v => v.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

const slug = (text: string): string => text.toLowerCase().replace(/[^a-z]+/g, '-');
