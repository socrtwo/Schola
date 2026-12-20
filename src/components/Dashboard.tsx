import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, BookOpen, ClipboardCheck, Coins, CreditCard, HardDriveDownload, Scale, UserPlus, Users,
} from 'lucide-react';
import { formatCents, sumCents } from '../domain/money';
import { formatDate, fullName } from '../domain/text';
import type { Cents, Course, Db } from '../domain/types';
import { balanceTotals, ledgerTotals, type LedgerTotals } from '../reports/finance';
import { activeCourses, enrolledCount } from '../store/enrollments';
import { useDb } from '../store/hooks';
import { sortedPayments } from '../store/payments';
import { sortedRegistrations } from '../store/registrations';
import { studentById } from '../store/students';
import { DemoBadge, EmptyState, PageHeader, Stat } from '../ui';
import { ConfirmationsToSend, recordedWhen, registrationClasses } from './dashboard/ConfirmationsToSend';
import { GettingStarted } from './dashboard/GettingStarted';
import { NeedsAttention, unsentConfirmations } from './dashboard/NeedsAttention';
import { MIN_BARS, MoneyBarChart, type MoneyBar } from './reports/charts';
import {
  categoryKeys, ClassCell, classLabel, Money, ROW_HEAD, TD, TD_NUM, TH, TH_NUM, TOTAL_ROW,
} from './reports/shared';

const LINK = 'inline-flex items-center gap-1 min-h-[44px] font-semibold text-blue-800 underline underline-offset-2 hover:text-blue-950 rounded';

function More({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className={LINK}>
      {children}<ArrowRight className="w-4 h-4" aria-hidden="true" />
    </Link>
  );
}

function Section({ id, title, more, children }: { id: string; title: string; more?: ReactNode; children: ReactNode }) {
  return (
    <section className="card p-0 overflow-hidden" aria-labelledby={id}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 px-4 md:px-6 py-2 border-b border-gray-200">
        <h2 id={id} className="text-lg font-semibold text-gray-900 py-2">{title}</h2>
        {more}
      </div>
      {children}
    </section>
  );
}

function seatsInWords(enrolled: number, capacity: number): string {
  const left = capacity - enrolled;
  if (left > 1) return `${left} seats left`;
  if (left === 1) return '1 seat left';
  if (left === 0) return 'Full';
  return `Over capacity by ${-left}`;
}

/** What the "Money received" figure is made of, in words: how many entries, and any refunds or voided entries. */
function moneyInWords(ledger: LedgerTotals): string {
  const parts = [`Ledger total for all dates: ${ledger.count} ${ledger.count === 1 ? 'entry' : 'entries'}`];
  if (ledger.refundedCents > 0) parts.push(`${formatCents(ledger.refundedCents)} of refunds taken off`);
  if (ledger.voidedCount > 0) {
    parts.push(`${ledger.voidedCount} voided ${ledger.voidedCount === 1 ? 'entry counts' : 'entries count'} as ${formatCents(0)}`);
  }
  return parts.join('; ');
}

/**
 * The staff home page. Every figure is read from the database when the page
 * is shown. The money figures are exactly what the report functions return
 * (`ledgerTotals`, `balanceTotals`), so they always equal the Reports page.
 */
export default function Dashboard() {
  const db = useDb();
  const attentionHeading = useRef<HTMLHeadingElement>(null);
  const confirmationsHeading = useRef<HTMLHeadingElement>(null);
  // After a confirmation is ticked off its button is gone; put keyboard focus back on a heading.
  const [refocus, setRefocus] = useState(false);
  useEffect(() => {
    if (!refocus) return;
    (confirmationsHeading.current ?? attentionHeading.current)?.focus();
    setRefocus(false);
  }, [refocus]);

  const { orgName, termLabel } = db.settings;
  const subtitle = [orgName.trim(), termLabel.trim()].filter(Boolean).join(' · ')
    || 'Today’s picture of people, classes and money.';

  // Nothing recorded at all: guidance instead of a row of zeros and empty tables.
  const isEmpty = db.students.length === 0 && db.courses.length === 0 && db.payments.length === 0
    && db.registrations.length === 0 && db.attendance.length === 0;
  if (isEmpty) {
    return (
      <div className="space-y-6">
        <PageHeader title="Dashboard" description={subtitle} />
        <GettingStarted />
      </div>
    );
  }

  const classes = activeCourses(db).map(course => ({ course, enrolled: enrolledCount(db, course.id) }));
  const archived = db.courses.length - classes.length;
  const seatsFilled = classes.reduce((n, c) => n + c.enrolled, 0);
  const seatsTotal = classes.reduce((n, c) => n + c.course.capacity, 0);
  const ledger = ledgerTotals(db);
  const balances = balanceTotals(db);

  return (
    <div className="space-y-6">
      <PageHeader title="Dashboard" description={subtitle} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
        <Stat label="People in the directory" value={db.students.length} icon={<Users className="w-6 h-6" />}
          hint={<More to="/students">Open Students</More>} />
        <Stat label="Active classes" value={classes.length} icon={<BookOpen className="w-6 h-6" />}
          hint={<>
            {archived > 0 && <>{archived} archived {archived === 1 ? 'class is' : 'classes are'} not counted<br /></>}
            <More to="/offerings">Open Offerings</More>
          </>} />
        <Stat label="Seats filled" icon={<ClipboardCheck className="w-6 h-6" />}
          value={seatsTotal > 0 ? `${seatsFilled} of ${seatsTotal}` : seatsFilled}
          hint={<>
            {classes.length > 0 ? 'seats filled in active classes' : 'There are no active classes to fill yet'}<br />
            <More to="/rosters">Open Rosters &amp; Attendance</More>
          </>} />
        <Stat label="Money received" value={formatCents(ledger.totalCents)} icon={<Coins className="w-6 h-6" />}
          hint={<>{moneyInWords(ledger)}<br /><More to="/reports">See the breakdown on Reports</More></>} />
        <Stat label="Fees outstanding" value={formatCents(balances.outstandingCents)} icon={<Scale className="w-6 h-6" />}
          hint={<>course fees charged and not yet paid<br /><More to="/reports?tab=balances">See who owes on Reports</More></>} />
      </div>

      <NeedsAttention db={db} headingRef={attentionHeading}
        onShowConfirmations={() => {
          confirmationsHeading.current?.scrollIntoView?.({ block: 'start' });
          confirmationsHeading.current?.focus();
        }} />

      <section aria-labelledby="quick-actions-heading" className="card">
        <h2 id="quick-actions-heading" className="text-lg font-semibold text-gray-900">Quick actions</h2>
        <div className="mt-3 flex flex-wrap gap-3">
          <Link to="/register?mode=paper" className="btn-primary">
            <UserPlus className="w-5 h-5" aria-hidden="true" />Register someone (paper form)
          </Link>
          <Link to="/rosters" className="btn-secondary">
            <ClipboardCheck className="w-5 h-5" aria-hidden="true" />Take attendance
          </Link>
          <Link to="/transactions" className="btn-secondary">
            <CreditCard className="w-5 h-5" aria-hidden="true" />Record a payment
          </Link>
          <Link to="/data" className="btn-secondary">
            <HardDriveDownload className="w-5 h-5" aria-hidden="true" />Back up now
          </Link>
          <Link to="/register" target="_blank" rel="noopener noreferrer" className="btn-secondary">
            <span>Open the self-service registration page <span className="font-normal">(opens in a new tab)</span></span>
          </Link>
        </div>
      </section>

      {unsentConfirmations(db).length > 0 && (
        <ConfirmationsToSend db={db} headingRef={confirmationsHeading} onMarked={() => setRefocus(true)} />
      )}

      <ClassesSection classes={classes} />
      <RecentRegistrations db={db} />
      <MoneyByCategory byCategory={ledger.byCategory} entries={ledger.count + ledger.voidedCount} />
      <RecentPayments db={db} />
    </div>
  );
}

/* ---------- Classes ---------- */

function ClassesSection({ classes }: { classes: { course: Course; enrolled: number }[] }) {
  if (classes.length === 0) {
    return (
      <section aria-labelledby="classes-heading" className="space-y-3">
        <h2 id="classes-heading" className="text-lg font-semibold text-gray-900">Classes</h2>
        <EmptyState title="No active classes" action={<Link to="/offerings" className="btn-primary">Add a class on Offerings</Link>}>
          Add a class (or bring an archived one back) so that people can be registered for it.
        </EmptyState>
      </section>
    );
  }

  // Enrollment grouped by the category given to each class.
  const byCategory = new Map<string, { classes: number; enrolled: number; capacity: number }>();
  for (const { course, enrolled } of classes) {
    const key = course.category.trim() || 'No category';
    const row = byCategory.get(key) ?? { classes: 0, enrolled: 0, capacity: 0 };
    row.classes += 1;
    row.enrolled += enrolled;
    row.capacity += course.capacity;
    byCategory.set(key, row);
  }

  return (
    <Section id="classes-heading" title="Classes" more={<More to="/schedule">Open the Class Schedule</More>}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Active classes: people enrolled, capacity and seats left</caption>
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              <th scope="col" className={TH}>Class</th>
              <th scope="col" className={TH}>Enrolled</th>
              <th scope="col" className={TH}>Seats left</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {classes.map(({ course, enrolled }) => {
              const filled = course.capacity > 0 ? Math.min(100, Math.round((enrolled / course.capacity) * 100)) : 100;
              return (
                <tr key={course.id}>
                  <th scope="row" className={`${ROW_HEAD} min-w-[12rem]`}><ClassCell course={course} /></th>
                  <td className={`${TD} min-w-[9rem]`}>
                    <span className="tabular-nums">{enrolled} of {course.capacity}</span>
                    {/* A picture of the same two numbers; the words carry the meaning. */}
                    <span className="mt-1 block h-2 w-full max-w-[10rem] rounded-full bg-blue-100" aria-hidden="true">
                      <span className="block h-2 rounded-full bg-blue-700" style={{ width: `${filled}%` }} />
                    </span>
                  </td>
                  <td className={`${TD} whitespace-nowrap ${enrolled >= course.capacity ? 'font-bold' : ''}`}>
                    {seatsInWords(enrolled, course.capacity)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h3 className="px-4 md:px-6 pt-5 pb-2 text-base font-semibold text-gray-900 border-t border-gray-200">
        Enrollment by category
      </h3>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Active classes grouped by category: classes, people enrolled and capacity</caption>
          <thead className="bg-gray-50 border-y border-gray-200">
            <tr>
              <th scope="col" className={TH}>Category</th>
              <th scope="col" className={TH_NUM}>Classes</th>
              <th scope="col" className={TH_NUM}>Enrolled</th>
              <th scope="col" className={TH_NUM}>Capacity</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {[...byCategory].map(([name, row]) => (
              <tr key={name}>
                <th scope="row" className={ROW_HEAD}>{name}</th>
                <td className={TD_NUM}>{row.classes}</td>
                <td className={TD_NUM}>{row.enrolled}</td>
                <td className={TD_NUM}>{row.capacity}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

/* ---------- Recent registrations ---------- */

function RecentRegistrations({ db }: { db: Db }) {
  const latest = sortedRegistrations(db).slice(0, 5);
  if (latest.length === 0) {
    return (
      <section aria-labelledby="registrations-heading" className="space-y-3">
        <h2 id="registrations-heading" className="text-lg font-semibold text-gray-900">Recent registrations</h2>
        <EmptyState title="No registrations yet">
          Registrations entered from paper forms, and those people make themselves on the registration page, are
          listed here as they arrive. Use &ldquo;Register someone (paper form)&rdquo; under Quick actions to enter
          the first one.
        </EmptyState>
      </section>
    );
  }
  return (
    <Section id="registrations-heading" title="Recent registrations">
      <p className="px-4 md:px-6 py-2 text-sm text-gray-800">
        The {latest.length === 1 ? 'latest registration' : `latest ${latest.length} registrations`}, newest first.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">The latest registrations, newest first</caption>
          <thead className="bg-gray-50 border-y border-gray-200">
            <tr>
              <th scope="col" className={TH}>Name</th>
              <th scope="col" className={TH}>Classes</th>
              <th scope="col" className={TH}>When</th>
              <th scope="col" className={TH}>How</th>
              <th scope="col" className={TH_NUM}>Amount enclosed</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {latest.map(reg => {
              const student = studentById(db, reg.studentId);
              return (
                <tr key={reg.id} className="align-top">
                  <th scope="row" className={`${ROW_HEAD} min-w-[11rem]`}>
                    <span className="font-medium">{reg.studentName}</span>
                    {student?.demo && <> <DemoBadge /></>}
                    <span className="block text-sm text-gray-700">
                      {reg.email || reg.phone || student?.city || 'No contact details on the form'}
                    </span>
                    {reg.cancelledAt !== undefined && <span className="block text-sm font-semibold text-red-800">Cancelled</span>}
                  </th>
                  <td className={`${TD} min-w-[12rem]`}>{registrationClasses(db, reg).join(', ')}</td>
                  <td className={`${TD} whitespace-nowrap`}>{recordedWhen(reg)}</td>
                  <td className={`${TD} whitespace-nowrap`}>{reg.mode === 'paper' ? 'Paper form' : 'Self-service'}</td>
                  <td className={TD_NUM}><Money cents={reg.amountEnclosedCents} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

/* ---------- Money by category ---------- */

function MoneyByCategory({ byCategory, entries }: { byCategory: Record<string, Cents>; entries: number }) {
  if (entries === 0) {
    return (
      <section aria-labelledby="money-heading" className="space-y-3">
        <h2 id="money-heading" className="text-lg font-semibold text-gray-900">Money by category</h2>
        <EmptyState title="No money recorded yet">
          Payments recorded on the Payments Ledger, money enclosed with registrations and door money saved with
          attendance all appear here. Use &ldquo;Record a payment&rdquo; under Quick actions to enter the first one.
        </EmptyState>
      </section>
    );
  }
  const rows = categoryKeys(byCategory).map(name => ({ name, cents: byCategory[name] ?? 0 }));
  const total = sumCents(rows.map(r => r.cents));
  // The picture shows only the categories with money in them; the table lists every category.
  const bars: MoneyBar[] = rows.filter(r => r.cents !== 0).map(r => ({ label: r.name, cents: r.cents }));
  const showChart = bars.length >= MIN_BARS;
  const summary = `Bar chart of money on the ledger by category. ${bars.map(b => `${b.label}: ${formatCents(b.cents)}`).join('; ')}. `
    + `Total ${formatCents(total)}. The same figures are in the table that follows.`;
  return (
    <Section id="money-heading" title="Money by category" more={<More to="/reports">See the full Reports</More>}>
      <p className="px-4 md:px-6 py-2 text-sm text-gray-800">
        Everything on the ledger, all dates.{showChart ? ' The chart and the table show the same figures.' : ''}
      </p>
      <div className={showChart ? 'grid gap-4 lg:grid-cols-2 lg:items-start' : ''}>
        {showChart && (
          <div className="px-2">
            <MoneyBarChart data={bars} direction="rows" seriesName="On the ledger" summary={summary} />
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Ledger totals by category, all dates</caption>
            <thead className="bg-gray-50 border-y border-gray-200">
              <tr>
                <th scope="col" className={TH}>Category</th>
                <th scope="col" className={TH_NUM}>Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map(r => (
                <tr key={r.name}>
                  <th scope="row" className={ROW_HEAD}>{r.name}</th>
                  <td className={TD_NUM}><Money cents={r.cents} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className={TOTAL_ROW}>
                <th scope="row" className={`${ROW_HEAD} font-semibold`}>Total</th>
                <td className={TD_NUM}><Money cents={total} /></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </Section>
  );
}

/* ---------- Recent payments ---------- */

function RecentPayments({ db }: { db: Db }) {
  const latest = sortedPayments(db).slice(0, 5);
  // With no payments at all, "Money by category" above already explains what to do.
  if (latest.length === 0) return null;
  return (
    <Section id="payments-heading" title="Recent payments" more={<More to="/transactions">Open the Payments Ledger</More>}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">The latest ledger entries, newest first</caption>
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              <th scope="col" className={TH}>Date</th>
              <th scope="col" className={TH}>Payer</th>
              <th scope="col" className={TH}>Category</th>
              <th scope="col" className={TH_NUM}>Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {latest.map(p => {
              const student = studentById(db, p.studentId);
              const course = p.courseId ? db.courses.find(c => c.id === p.courseId) : undefined;
              return (
                <tr key={p.id} className="align-top">
                  <td className={`${TD} whitespace-nowrap`}>{formatDate(p.date)}</td>
                  <th scope="row" className={`${ROW_HEAD} min-w-[11rem]`}>
                    <span className="font-medium">{(student ? fullName(student) : p.payerName.trim()) || 'Not recorded'}</span>
                    {p.demo && <> <DemoBadge /></>}
                    {student && (student.email || student.phone || student.city) && (
                      <span className="block text-sm text-gray-700">{student.email || student.phone || student.city}</span>
                    )}
                  </th>
                  <td className={TD}>
                    {p.category}
                    {course && <span className="block text-sm text-gray-700">{classLabel(course)}</span>}
                  </td>
                  <td className={TD_NUM}>
                    {p.voided ? (
                      <>
                        <s><Money cents={p.amountCents} /></s>
                        <span className="block text-sm font-semibold">Voided: counts as {formatCents(0)}</span>
                      </>
                    ) : <Money cents={p.amountCents} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
