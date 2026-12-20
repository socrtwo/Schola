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
 *  - Linked expenses: Expense records whose offeringId is the offering.
 *  - Profit or loss = registration income + door income
 *                     − presenter fee (Offering.presenterFeeCents, the planned pay)
 *                     − other cost (Offering.otherCostCents)
 *                     − linked expenses.
 *    If the presenter's pay is ALSO entered as an Expense linked to the
 *    offering, it is subtracted twice: record it in one place only.
 */
import type {
  Attendance, Cents, Enrollment, Expense, Host, ID, Offering, Presenter, SessionLog,
} from './model';
import { centsToDecimal } from './money';

export interface OfferingGridInput {
  offerings: readonly Offering[];
  presenters: readonly Presenter[];
  hosts: readonly Host[];
  enrollments: readonly Enrollment[];
  sessions: readonly SessionLog[];
  attendance: readonly Attendance[];
  expenses: readonly Expense[];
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
  /** Planned presenter pay (Offering.presenterFeeCents). */
  presenterPayCents: Cents;
  registered: number;
  /** null = no enrollment limit. */
  capacity: number | null;
  walkIns: number;
  doorPayers: number;
  /** null = no door admission. */
  doorPriceCents: Cents | null;
  totalAttending: number;
  registrationIncomeCents: Cents;
  doorIncomeCents: Cents;
  otherCostCents: Cents;
  expensesCents: Cents;
  profitCents: Cents;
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

/** One row per offering, sorted by offering number. */
export function offeringGridRows(input: OfferingGridInput): OfferingGridRow[] {
  const presenters = new Map(input.presenters.map(p => [p.id, p]));
  const hosts = new Map(input.hosts.map(h => [h.id, h]));
  const enrollments = groupBy(input.enrollments, e => (e.status === 'enrolled' ? e.offeringId : null));
  const sessions = groupBy(input.sessions, s => s.offeringId);
  const attendance = groupBy(input.attendance, a => (a.present ? a.offeringId : null));
  const expenses = groupBy(input.expenses, e => e.offeringId);

  const rows = input.offerings.map((o): OfferingGridRow => {
    const people = o.presenterIds.map(id => presenters.get(id)).filter((p): p is Presenter => !!p);
    const enrolled = enrollments.get(o.id) ?? [];
    const logs = sessions.get(o.id) ?? [];
    const notHeld = new Set(logs.filter(s => !s.held).map(s => s.date));
    const walkIns = logs.filter(s => s.held).reduce((n, s) => n + Math.max(0, Math.floor(s.walkInCount || 0)), 0);
    const present = (attendance.get(o.id) ?? []).filter(a => !notHeld.has(a.date)).length;
    const doorPrice = o.doorPriceCents;
    const doorPayers = doorPrice !== null && doorPrice > 0 ? walkIns : 0;
    const registrationIncomeCents = enrolled.reduce((sum, e) => sum + e.priceCents, 0);
    const doorIncomeCents = doorPayers * (doorPrice ?? 0);
    const expensesCents = (expenses.get(o.id) ?? []).reduce((sum, e) => sum + e.amountCents, 0);
    const profitCents = registrationIncomeCents + doorIncomeCents
      - o.presenterFeeCents - o.otherCostCents - expensesCents;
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
      presenterPayCents: o.presenterFeeCents,
      registered: enrolled.length,
      capacity: o.capacity,
      walkIns,
      doorPayers,
      doorPriceCents: doorPrice,
      totalAttending: present + walkIns,
      registrationIncomeCents,
      doorIncomeCents,
      otherCostCents: o.otherCostCents,
      expensesCents,
      profitCents,
    };
  });
  return rows.sort((a, b) => compareOfferingNumbers(a.number, b.number) || a.title.localeCompare(b.title));
}

/** The grid's columns, in the order the school asked for. */
export const OFFERING_GRID_COLUMNS: readonly { label: string; value: (r: OfferingGridRow) => string | number }[] = [
  { label: 'Offering number', value: r => r.number },
  { label: 'Title', value: r => r.title },
  { label: 'Description', value: r => r.description },
  { label: 'Presenter name', value: r => r.presenterNames },
  { label: 'Presenter biography', value: r => r.presenterBios },
  { label: 'Host', value: r => r.host },
  { label: 'Image link', value: r => r.imageUrl },
  { label: 'Cost', value: r => centsToDecimal(r.costCents) },
  { label: "Presenter's remuneration", value: r => centsToDecimal(r.presenterPayCents) },
  { label: 'Number registered', value: r => r.registered },
  { label: 'Enrollment maximum', value: r => (r.capacity === null ? '' : r.capacity) },
  { label: 'Number paying at the door', value: r => r.doorPayers },
  { label: 'Door price', value: r => (r.doorPriceCents === null ? '' : centsToDecimal(r.doorPriceCents)) },
  { label: 'Total attending', value: r => r.totalAttending },
  { label: 'Profit or loss', value: r => centsToDecimal(r.profitCents) },
];

/** Header row plus one row per offering, as spreadsheet cells. */
export function offeringGridTable(rows: readonly OfferingGridRow[]): (string | number)[][] {
  return [
    OFFERING_GRID_COLUMNS.map(c => c.label),
    ...rows.map(r => OFFERING_GRID_COLUMNS.map(c => c.value(r))),
  ];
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
export function offeringGridFileName(label?: string | null): string {
  const slug = (label ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `offerings${slug ? `-${slug}` : ''}.csv`;
}
