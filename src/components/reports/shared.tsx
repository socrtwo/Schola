import { useCallback, type ReactNode } from 'react';
import { CheckCircle2, Download, Printer } from 'lucide-react';
import { formatCents, sumCents } from '../../domain/money';
import { formatDate, formatPhone, fullName, localISODate } from '../../domain/text';
import {
  PAYMENT_CATEGORIES, PAYMENT_METHODS,
  type Cents, type Course, type Db, type PaymentCategory, type Student,
} from '../../domain/types';
import { downloadCSV, type Cell } from '../../io/csv';
import type { DateRange, ReconciliationCheck } from '../../reports/finance';
import { DemoBadge, Notice, useToast } from '../../ui';

/** What every report tab is given. */
export interface ReportProps {
  db: Db;
  /** Organisation name for the printed heading ('' when not set). */
  orgName: string;
  /** True while the database is the built-in demonstration data; printed reports say so. */
  demoData: boolean;
  /** Shown directly under the report heading: whether the reports add up to the ledger. */
  top?: ReactNode;
}

export interface MoneyReportProps extends ReportProps {
  /** Dates the report covers; undefined means every date. */
  range: DateRange | undefined;
  /** The same dates in words, e.g. "All dates". */
  rangeLabel: string;
  /** Part of a file name that identifies the dates, e.g. "all-dates". */
  rangeSlug: string;
  onShowAllDates: () => void;
}

/* ---------- Words for dates ---------- */

export function describeRange(range: DateRange | undefined): string {
  if (range?.from && range.to) return `${formatDate(range.from)} to ${formatDate(range.to)}`;
  if (range?.from) return `From ${formatDate(range.from)} onwards`;
  if (range?.to) return `Up to ${formatDate(range.to)}`;
  return 'All dates';
}

export function rangeFileSlug(range: DateRange | undefined): string {
  if (range?.from && range.to) return `${range.from}_to_${range.to}`;
  if (range?.from) return `from_${range.from}`;
  if (range?.to) return `up_to_${range.to}`;
  return 'all-dates';
}

/** "July 2025" for "2025-07". Anything else is shown as it is stored. */
export function monthLabel(month: string, style: 'long' | 'short' = 'long'): string {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return month || 'No date';
  const monthIndex = Number(m[2]) - 1;
  if (monthIndex < 0 || monthIndex > 11) return month;
  return new Date(Number(m[1]), monthIndex, 1).toLocaleDateString('en-US', { month: style, year: 'numeric' });
}

export const todayLabel = (): string => formatDate(localISODate());

/** For the file name of a report that is always "as of now": "as-of_2025-09-02". */
export const asOfFileSlug = (): string => `as-of_${localISODate()}`;

/** A class code or title made safe to use inside a file name. */
export function fileSafe(text: string, fallback: string): string {
  return text.trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || fallback;
}

/* ---------- Words for records ---------- */

export function classLabel(course: Course): string {
  return course.code ? `${course.code} · ${course.title}` : course.title;
}

/**
 * Class code and title, with "Archived" spelled out when it applies. The
 * spaces between the parts are text of their own (not inside a styled span),
 * so the parts never run together when the cell is read out or copied.
 */
export function ClassCell({ course }: { course: Course }) {
  return (
    <>
      {course.code && <><span className="font-mono text-gray-700 print:text-black">{course.code}</span>{' '}</>}
      <span className="font-medium">{course.title}</span>
      {course.archived && (
        <>{' '}<span className="badge bg-gray-200 text-gray-900 border border-gray-500">Archived</span></>
      )}
    </>
  );
}

/** A second detail that tells apart two people with the same name. */
export function personDetail(student: Student): string {
  return [student.email, formatPhone(student.phone), student.city].filter(Boolean).join(' · ')
    || 'No contact details on file';
}

export function PersonCell({ student }: { student: Student }) {
  return (
    <>
      <span className="font-medium">{fullName(student) || 'Name not recorded'}</span>
      {student.demo && <> <DemoBadge /></>}
      <span className="block text-sm font-normal text-gray-700 print:text-black">{personDetail(student)}</span>
    </>
  );
}

/**
 * Every key of a by-category breakdown, in ledger order. Keys that are not a
 * known category (from damaged or hand-edited data) are listed too, so no
 * money is ever left off a table.
 */
export function categoryKeys(record: Record<string, Cents>): string[] {
  const known: readonly string[] = PAYMENT_CATEGORIES;
  return [...known, ...Object.keys(record).filter(k => !known.includes(k))];
}

export function methodKeys(record: Record<string, Cents>): string[] {
  const known: readonly string[] = PAYMENT_METHODS;
  return [...known, ...Object.keys(record).filter(k => !known.includes(k))];
}

/** Categories that have their own column in the revenue-by-class table. */
export const OWN_COLUMN_CATEGORIES: readonly PaymentCategory[] = ['Course Fee', 'Door', 'Materials', 'Donation'];

/** The categories that share the "Other" column (memberships, fees and anything else), added together. */
export function otherCategoriesCents(byCategory: Record<string, Cents>): Cents {
  const own: readonly string[] = OWN_COLUMN_CATEGORIES;
  return sumCents(categoryKeys(byCategory).filter(k => !own.includes(k)).map(k => byCategory[k] ?? 0));
}

/* ---------- Small pieces of layout ---------- */

export function Money({ cents }: { cents: Cents }) {
  return <span className="tabular-nums whitespace-nowrap">{formatCents(cents)}</span>;
}

/** For a cell where a figure would make no sense. */
export function NotApplicable({ label = 'Does not apply' }: { label?: string }) {
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{label}</span>
    </>
  );
}

export const TH = 'table-header';
export const TH_NUM = 'table-header text-right';
export const TD = 'table-cell';
export const TD_NUM = 'table-cell text-right tabular-nums whitespace-nowrap';
export const ROW_HEAD = 'table-cell text-left font-normal';
export const TOTAL_ROW = 'bg-gray-50 border-t-2 border-gray-400 font-semibold print:bg-white';
export const LINK = 'font-semibold text-blue-800 underline underline-offset-2 hover:text-blue-950';

/** A titled card holding one table. Prints as a plain block with no shadow or clipping. */
export function TableCard({ title, description, actions, children }: {
  title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode;
}) {
  return (
    <section className="card p-0 overflow-hidden print:overflow-visible print:shadow-none print:border-0 print:rounded-none">
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 md:px-6 py-4 border-b border-gray-200 print:px-0 print:py-2 print:border-black">
        <div>
          <h3 className="text-lg font-semibold text-gray-900">{title}</h3>
          {description && <p className="text-sm text-gray-700 mt-0.5 max-w-3xl print:text-black">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2 print:hidden">{actions}</div>}
      </div>
      <div className="overflow-x-auto print:overflow-visible">{children}</div>
    </section>
  );
}

/**
 * Heading of one report: its title and, in words, what it covers. On paper it
 * also carries the organisation name and the date it was printed, and says so
 * when the figures are the built-in demonstration data (on screen the banner
 * at the top of every page says that, and the banner is not printed).
 */
export function ReportHeading({ title, covers, orgName, demoData, actions }: {
  title: string; covers: string; orgName: string; demoData: boolean; actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        {orgName && <p className="hidden print:block text-lg font-bold text-black">{orgName}</p>}
        <h2 className="text-xl font-bold text-gray-900 print:text-black">{title}</h2>
        <p className="text-base text-gray-800 print:text-black">{covers}</p>
        <p className="hidden print:block text-sm text-black">Printed {todayLabel()}</p>
        {demoData && (
          <p className="hidden print:block text-sm font-semibold text-black">
            Demonstration data: the people, classes and payments in this report are made up.
          </p>
        )}
      </div>
      {actions && <div className="flex flex-wrap gap-2 print:hidden">{actions}</div>}
    </div>
  );
}

/* ---------- Export and print ---------- */

/** Start a CSV download and say truthfully whether it started. */
export function useCsvExport(): (fileName: string, rows: Cell[][]) => void {
  const toast = useToast();
  return useCallback((fileName: string, rows: Cell[][]) => {
    if (downloadCSV(fileName, rows)) {
      toast.success(`Exported ${fileName}. Look for it with your downloaded files.`);
    } else {
      toast.error('The export file could not be created on this device. Try again, or use Print instead.');
    }
  }, [toast]);
}

export function ExportButton({ onClick, label = 'Export (CSV)' }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" className="btn-secondary" onClick={onClick}>
      <Download className="w-5 h-5" aria-hidden="true" />{label}
    </button>
  );
}

/**
 * Prints the report that is open. Everything that is not part of the report
 * (menu, page title, tabs, date controls, buttons) is marked `print:hidden`,
 * so only the report reaches the paper.
 */
export function PrintButton() {
  return (
    <button type="button" className="btn-secondary" onClick={() => window.print()}>
      <Printer className="w-5 h-5" aria-hidden="true" />Print this report
    </button>
  );
}

/* ---------- Reconciliation ---------- */

export interface Reconciliation { ok: boolean; ledgerCents: Cents; checks: ReconciliationCheck[] }

/**
 * Says whether the reports add up to the ledger. A failure is never hidden:
 * it is shown as an alert that lists each check that did not agree.
 */
export function ReconciliationStatus({ result, covers, quietWhenOk = false }: {
  result: Reconciliation; covers: string;
  /** Show nothing when the reports agree (for tabs that are not about money). */
  quietWhenOk?: boolean;
}) {
  if (result.ok) {
    if (quietWhenOk) return null;
    return (
      <p role="status" className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-base text-green-950 bg-green-50 border border-green-600 rounded-lg px-4 py-2 print:bg-white print:border-black print:text-black">
        <CheckCircle2 className="w-5 h-5 shrink-0 text-green-800 print:hidden" aria-hidden="true" />
        <span>These reports add up to the ledger: <strong className="tabular-nums">{formatCents(result.ledgerCents)}</strong></span>
        {' '}
        <span className="text-sm text-gray-800 print:text-black">({covers})</span>
      </p>
    );
  }
  const failed = result.checks.filter(c => !c.ok);
  return (
    <Notice tone="danger" title="These reports do not add up to the ledger">
      <p>
        Do not rely on the figures on this page until this is fixed. Please report the problem to whoever looks after
        Schola for your organisation, and pass on the amounts below. Your records have not been changed.
      </p>
      <p className="mt-2">Ledger total ({covers}): <strong className="tabular-nums">{formatCents(result.ledgerCents)}</strong></p>
      <ul className="mt-2 list-disc pl-6 space-y-1">
        {failed.map(c => (
          <li key={c.name}>
            <strong>{c.name}:</strong> expected <span className="tabular-nums">{formatCents(c.expectedCents)}</span>,
            but the report shows <span className="tabular-nums">{formatCents(c.actualCents)}</span>.
          </li>
        ))}
        {failed.length === 0 && <li>The check failed without naming a report.</li>}
      </ul>
    </Notice>
  );
}
