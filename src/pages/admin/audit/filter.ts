/** Filtering, paging and CSV export of the audit trail (pure functions, tested). */
import Papa from 'papaparse';
import type { AuditEntry, ISODate } from '../../../core/model';
import { localISODate } from '../../../core/text';

export type AuditAction = AuditEntry['action'];

export const ACTION_LABELS: Record<AuditAction, string> = {
  create: 'Added',
  update: 'Changed',
  delete: 'Deleted',
  import: 'Imported',
  export: 'Exported',
  restore: 'Restored a backup',
  'switch-storage': 'Moved the data',
  'sign-in': 'Signed in',
  'sign-out': 'Signed out',
  settings: 'Settings or sign-in',
};

const COLLECTION_LABELS: Record<string, string> = {
  settings: 'Settings', users: 'User accounts', terms: 'Terms', series: 'Numbering', offerings: 'Offerings',
  presenters: 'Presenters', hosts: 'Hosts', venues: 'Venues', people: 'People', registrations: 'Registrations',
  enrollments: 'Enrollments', payments: 'Payments', expenses: 'Expenses', batches: 'Deposit batches',
  sessions: 'Meetings', attendance: 'Attendance', messages: 'Messages', audit: 'Audit trail', attachments: 'Files',
  bookings: 'Bookings', documents: 'Council records', awards: 'Awards', videos: 'Recordings', savedReports: 'Saved reports', catalogs: 'Catalogs', reports: 'Reports',
};

export function collectionLabel(name: string | undefined): string {
  if (!name) return '—';
  return COLLECTION_LABELS[name] ?? name;
}

export interface AuditFilters {
  action: AuditAction | '';
  collection: string;
  /** userKey() of the person, or '' for everyone. */
  user: string;
  /** Inclusive local dates, '' = open. */
  from: ISODate | '';
  to: ISODate | '';
}

export const NO_FILTERS: AuditFilters = { action: '', collection: '', user: '', from: '', to: '' };

/** The day an entry happened, in this device's time zone. */
export function auditDay(at: string): ISODate {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? '' : localISODate(d);
}

const NOBODY = 'nobody';

/** Identifies who made an entry: their user id, else their name, else nobody (e.g. the lock-removal page). */
export function userKey(e: Pick<AuditEntry, 'userId' | 'userName'>): string {
  if (e.userId) return `id:${e.userId}`;
  if (e.userName) return `name:${e.userName}`;
  return NOBODY;
}

export function whoLabel(e: Pick<AuditEntry, 'userId' | 'userName'>): string {
  return e.userName || (e.userId ? 'Unknown account' : 'Nobody signed in');
}

/** Newest first; only entries matching every filter that is set. */
export function filterAudit(entries: readonly AuditEntry[], f: AuditFilters): AuditEntry[] {
  return entries
    .filter(e => !f.action || e.action === f.action)
    .filter(e => !f.collection || (e.collection ?? '') === f.collection)
    .filter(e => !f.user || userKey(e) === f.user)
    .filter(e => {
      if (!f.from && !f.to) return true;
      const day = auditDay(e.at);
      if (!day) return false;
      if (f.from && day < f.from) return false;
      if (f.to && day > f.to) return false;
      return true;
    })
    .slice()
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

/** The people who appear in the trail, for the "Who" filter. */
export function auditPeople(entries: readonly AuditEntry[]): { key: string; label: string }[] {
  const seen = new Map<string, string>();
  for (const e of [...entries].sort((a, b) => (a.at < b.at ? 1 : -1))) {
    const k = userKey(e);
    if (!seen.has(k)) seen.set(k, whoLabel(e));
  }
  return [...seen.entries()].map(([key, label]) => ({ key, label })).sort((a, b) => a.label.localeCompare(b.label));
}

export function auditCollections(entries: readonly AuditEntry[]): string[] {
  return [...new Set(entries.map(e => e.collection).filter((c): c is string => !!c))]
    .sort((a, b) => collectionLabel(a).localeCompare(collectionLabel(b)));
}

export interface Page<T> {
  items: T[];
  /** 1-based, clamped to the pages that exist. */
  page: number;
  pages: number;
  first: number;
  last: number;
  total: number;
}

export function pageOf<T>(items: readonly T[], page: number, size: number): Page<T> {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const p = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  const start = (p - 1) * size;
  const slice = items.slice(start, start + size);
  return { items: slice, page: p, pages, first: slice.length ? start + 1 : 0, last: start + slice.length, total: items.length };
}

export function formatWhen(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  return d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** CSV of the given entries. Cells that look like formulas are escaped so spreadsheets show them as text. */
export function auditCsv(entries: readonly AuditEntry[]): string {
  return Papa.unparse(
    entries.map(e => ({
      'Date and time (UTC)': e.at,
      Day: auditDay(e.at),
      Who: whoLabel(e),
      Action: ACTION_LABELS[e.action] ?? e.action,
      Area: collectionLabel(e.collection),
      'Record id': e.recordId ?? '',
      Details: e.summary,
    })),
    { escapeFormulae: true, columns: ['Date and time (UTC)', 'Day', 'Who', 'Action', 'Area', 'Record id', 'Details'] },
  );
}

export function auditFileName(date: Date = new Date()): string {
  return `schola-audit-trail-${localISODate(date)}.csv`;
}
