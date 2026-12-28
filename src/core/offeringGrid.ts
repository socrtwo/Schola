/**
 * The offerings grid: one row per offering with the columns the school keeps
 * in its spreadsheet, ready to open in Excel. Pure: give it the records, get
 * rows back. All money is integer cents until the very last step (the CSV),
 * where it becomes a plain decimal such as 85.00 so that Excel reads a number.
 *
 * Definitions:
 *  - Number registered: the offering's enrollments with status 'enrolled'
 *    (waitlisted and cancelled enrollments are not counted).
 *  - Walk-ins: SessionLog.walkInCount ("people who came without registering")
 *    added up over the offering's meetings that were held (held = true). Someone
 *    who walks in to three meetings is counted three times, once per meeting.
 *  - Number paying at the door: the walk-ins, when the offering has a door
 *    price above zero. With no door price (null) or a door price of 0 the
 *    walk-ins came free, so the number paying is 0.
 *  - Total attending: Attendance records marked present, on meetings not
 *    recorded as cancelled, plus all walk-ins. Like walk-ins it counts
 *    attendances (one per person per meeting), not different people.
 *  - Registration income: the sum of priceCents of the 'enrolled' enrollments,
 *    i.e. what each person was charged (member or non-member price).
 *  - Door income: number paying at the door × door price.
 *  - Presenter's pay: the planned fee (Offering.presenterFeeCents) until a
 *    'presenter-fee' Expense is recorded for the offering, paid or not yet
 *    paid. From then on it is the sum of those expenses, and the planned fee is
 *    not counted. (The school's decision, December 2026.) With several
 *    presenters the first one recorded already replaces the whole planned fee.
 *  - Linked expenses: the offering's other Expense records.
 *  - Profit or loss = registration income + door income
 *                     − presenter's pay
 *                     − other cost (Offering.otherCostCents)
 *                     − linked expenses.
 *
 * Someone whose role may not see expenses, or meetings and attendance, passes
 * null for them. Figures that need those records are then null and left blank
 * in the file, never worked out from half the records.
 */
import type {
  Attendance, Cents, Enrollment, Expense, Host, ID, Offering, Presenter, SessionLog,
} from './model';
import { plainValue } from './reports/format';
import type { CellValue, ReportDoc, ValueType } from './reports/types';

export interface OfferingGridInput {
  offerings: readonly Offering[];
  presenters: readonly Presenter[];
  hosts: readonly Host[];
  enrollments: readonly Enrollment[];
  /** null = this viewer may not see meetings. */
  sessions: readonly SessionLog[] | null;
  /** null = this viewer may not see attendance. */
  attendance: readonly Attendance[] | null;
  /** null = this viewer may not see expenses. */
  expenses: readonly Expense[] | null;
}

export interface OfferingGridRow {
  offeringId: ID;
  number: string;
  title: string;
  description: string;
  /** Presenter names in the order listed on the offering, joined with "; ". */
  presenterNames: string;
  /** One biography; with several presenters, "Name: biography" paragraphs. */
  presenterBios: string;
  host: string;
  imageUrl: string;
  /** What a registrant pays (Offering.feeCents). */
  costCents: Cents;
  /** The presenter-fee expenses once any is recorded, otherwise the planned fee. */
  presenterPayCents: Cents;
  registered: number;
  /** null = no enrollment limit. */
  capacity: number | null;
  /** null here and below = needs records this viewer may not see. */
  walkIns: number | null;
  doorPayers: number | null;
  /** null = no door admission. */
  doorPriceCents: Cents | null;
  totalAttending: number | null;
  registrationIncomeCents: Cents;
  doorIncomeCents: Cents | null;
  otherCostCents: Cents;
  /** Linked expenses other than presenter fees (those are in presenterPayCents). */
  expensesCents: Cents | null;
  profitCents: Cents | null;
}

/** Natural order for offering numbers: "9" < "10" < "105" < "ART-2" < "ART-10". */
export function compareOfferingNumbers(a: string, b: string): number {
  return a.trim().localeCompare(b.trim(), 'en', { numeric: true, sensitivity: 'base' });
}

function groupBy<T>(items: readonly T[], key: (t: T) => string | null): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    if (k === null) continue;
    const list = out.get(k);
    if (list) list.push(item); else out.set(k, [item]);
  }
  return out;
}

const sumCents = (list: readonly Expense[]): Cents => list.reduce((sum, e) => sum + e.amountCents, 0);

/** One row per offering, sorted by offering number. */
export function offeringGridRows(input: OfferingGridInput): OfferingGridRow[] {
  const presenters = new Map(input.presenters.map(p => [p.id, p]));
  const hosts = new Map(input.hosts.map(h => [h.id, h]));
  const enrollments = groupBy(input.enrollments, e => (e.status === 'enrolled' ? e.offeringId : null));
  const sessions = input.sessions && groupBy(input.sessions, s => s.offeringId);
  const attendance = input.attendance && groupBy(input.attendance, a => (a.present ? a.offeringId : null));
  const expenses = input.expenses && groupBy(input.expenses, e => e.offeringId);

  const rows = input.offerings.map((o): OfferingGridRow => {
    const people = o.presenterIds.map(id => presenters.get(id)).filter((p): p is Presenter => !!p);
    const enrolled = enrollments.get(o.id) ?? [];
    const logs = sessions?.get(o.id) ?? [];
    const notHeld = new Set(logs.filter(s => !s.held).map(s => s.date));
    const walkIns = sessions
      ? logs.filter(s => s.held).reduce((n, s) => n + Math.max(0, Math.floor(s.walkInCount || 0)), 0)
      : null;
    const present = (attendance?.get(o.id) ?? []).filter(a => !notHeld.has(a.date)).length;
    const doorPrice = o.doorPriceCents;
    const doorPayers = doorPrice !== null && doorPrice > 0 ? walkIns : 0;
    const registrationIncomeCents = enrolled.reduce((sum, e) => sum + e.priceCents, 0);
    const doorIncomeCents = doorPayers === null ? null : doorPayers * (doorPrice ?? 0);
    const linked = expenses?.get(o.id) ?? [];
    const fees = linked.filter(e => e.kind === 'presenter-fee');
    const presenterPayCents = fees.length > 0 ? sumCents(fees) : o.presenterFeeCents;
    const expensesCents = expenses ? sumCents(linked.filter(e => e.kind !== 'presenter-fee')) : null;
    const profitCents = doorIncomeCents === null || expensesCents === null ? null
      : registrationIncomeCents + doorIncomeCents - presenterPayCents - o.otherCostCents - expensesCents;
    return {
      offeringId: o.id,
      number: o.number,
      title: o.title,
      description: o.description,
      presenterNames: people.map(p => p.name).join('; '),
      presenterBios: people.length === 1
        ? people[0].bio
        : people.filter(p => p.bio.trim()).map(p => `${p.name}: ${p.bio}`).join('\n\n'),
      host: o.hostId ? hosts.get(o.hostId)?.name ?? '' : '',
      imageUrl: o.imageUrl ?? '',
      costCents: o.feeCents,
      presenterPayCents,
      registered: enrolled.length,
      capacity: o.capacity,
      walkIns,
      doorPayers,
      doorPriceCents: doorPrice,
      totalAttending: attendance && walkIns !== null ? present + walkIns : null,
      registrationIncomeCents,
      doorIncomeCents,
      otherCostCents: o.otherCostCents,
      expensesCents,
      profitCents,
    };
  });
  return rows.sort((a, b) => compareOfferingNumbers(a.number, b.number) || a.title.localeCompare(b.title));
}

interface GridColumn { label: string; type: ValueType; cell: (r: OfferingGridRow) => CellValue }
/** The grid's columns, in the order the school asked for. */
export const OFFERING_GRID_COLUMNS: readonly GridColumn[] = [
  { label: 'Offering number', type: 'text', cell: r => r.number },
  { label: 'Title', type: 'text', cell: r => r.title },
  { label: 'Description', type: 'longtext', cell: r => r.description },
  { label: 'Presenter name', type: 'text', cell: r => r.presenterNames },
  { label: 'Presenter biography', type: 'longtext', cell: r => r.presenterBios },
  { label: 'Host', type: 'text', cell: r => r.host },
  { label: 'Image link', type: 'text', cell: r => r.imageUrl },
  { label: 'Cost', type: 'money', cell: r => r.costCents },
  { label: "Presenter's remuneration", type: 'money', cell: r => r.presenterPayCents },
  { label: 'Number registered', type: 'count', cell: r => r.registered },
  { label: 'Enrollment maximum', type: 'count', cell: r => r.capacity },
  { label: 'Number paying at the door', type: 'count', cell: r => r.doorPayers },
  { label: 'Door price', type: 'money', cell: r => r.doorPriceCents },
  { label: 'Total attending', type: 'count', cell: r => r.totalAttending },
  { label: 'Profit or loss', type: 'money', cell: r => r.profitCents },
];

/** Header row plus one row per offering, as spreadsheet cells. */
export function offeringGridTable(rows: readonly OfferingGridRow[]): (string | number)[][] {
  return [
    OFFERING_GRID_COLUMNS.map(c => c.label),
    ...rows.map(r => OFFERING_GRID_COLUMNS.map(c => plainValue(c.cell(r), c.type))),
  ];
}

/** The grid as a report, for the Excel file: amounts stay numbers there. */
export function offeringGridDoc(rows: readonly OfferingGridRow[], about: { school: string; covers: string | null; notes: string[] }, madeAt = new Date().toISOString()): ReportDoc {
  return {
    title: 'Offerings grid', school: about.school, covers: about.covers ? [about.covers] : [], notes: about.notes, madeAt,
    sections: [{
      title: 'Offerings',
      table: {
        columns: OFFERING_GRID_COLUMNS.map((c, i) => ({ key: `c${i}`, label: c.label, type: c.type })),
        rows: rows.map(r => OFFERING_GRID_COLUMNS.map(c => (c.cell(r) === '' ? null : c.cell(r)))),
      },
    }],
  };
}

/** Byte-order mark: tells Excel the file is UTF-8 (otherwise "é" and "–" come out garbled). */
export const CSV_BOM = '\uFEFF';

const NUMERIC = /^-?\d+(\.\d+)?$/;

/**
 * One CSV cell (RFC 4180). Text a spreadsheet would run as a formula (starting
 * with = + - @, tab or carriage return) gets a leading apostrophe, because
 * titles and biographies are typed by people and must never be executed.
 * Plain numbers, including negative amounts like -12.50, pass through.
 */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let s = String(value);
  if (typeof value !== 'number' && !NUMERIC.test(s) && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV text with Windows line endings (what Excel expects). No byte-order mark. */
export function toCsv(table: readonly (readonly (string | number | null | undefined)[])[]): string {
  return table.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** The whole file: byte-order mark, header and rows. */
export function offeringGridCsv(rows: readonly OfferingGridRow[]): string {
  return CSV_BOM + toCsv(offeringGridTable(rows));
}

/** e.g. "offerings-fall-2026.csv". */
export function offeringGridFileName(label?: string | null, ending: 'csv' | 'xlsx' = 'csv'): string {
  const slug = (label ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `offerings${slug ? `-${slug}` : ''}.${ending}`;
}
