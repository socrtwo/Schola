/**
 * Schola record <-> Supabase row, driven only by the field tables in fields.ts.
 *
 * Rows keep every scalar field in a real, typed column (so SQL reports work)
 * and nested objects and arrays in jsonb. Storage modes must be able to copy
 * data between each other and verify it afterwards, so the mapping is exact:
 * whatever goes in comes back out, including the difference between a
 * missing field and null. A value that does not fit its column (a field the
 * model says is a date holding some other text, null in a field that is
 * never null, a field the model does not know yet) is kept in the row's
 * `extra` jsonb column instead, under the column name (or "+field" for
 * fields the model does not know), and wins over the column when read back.
 *
 * Updates send `extra` as a small instruction ({"$patch": true, set, unset})
 * that the table's trigger applies to the stored value, so one request
 * changes a record without overwriting other parts of `extra`.
 */
import { ValidationError } from '../../core/errors';
import type { BaseRecord } from '../../core/model';
import { isISODate } from '../../core/text';
import type { ColumnSpec, ColumnType, TableSpec } from './fields';

export type Row = Record<string, unknown>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const INT_MIN = -2147483648;
const INT_MAX = 2147483647;

/** Marks, in `extra`, a field that is missing although its column would read back as null. */
export const UNDEFINED_MARKER = Object.freeze({ $undefined: true });
const UNKNOWN_PREFIX = '+';

/** Lower-case canonical UUID, as PostgreSQL prints it. */
export function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID_RE.test(v);
}

/** An ISO timestamp exactly as Date.prototype.toISOString() writes it (so it reads back unchanged). */
export function isCanonicalTimestamp(v: unknown): v is string {
  if (typeof v !== 'string' || !TIMESTAMP_RE.test(v)) return false;
  const t = Date.parse(v);
  return Number.isFinite(t) && new Date(t).toISOString() === v;
}

const NO = Symbol('does not fit the column');

/** The value as the column stores it, or NO when the column cannot hold it exactly. */
export function toColumnValue(type: ColumnType, v: unknown): unknown {
  switch (type) {
    case 'uuid': return isUuid(v) ? v : NO;
    case 'text': return typeof v === 'string' && !v.includes('\u0000') ? v : NO;
    case 'int': return typeof v === 'number' && Number.isInteger(v) && v >= INT_MIN && v <= INT_MAX ? v : NO;
    case 'bigint': return typeof v === 'number' && Number.isSafeInteger(v) ? v : NO;
    case 'bool': return typeof v === 'boolean' ? v : NO;
    case 'date': return isISODate(v) ? v : NO;
    case 'timestamptz': return isCanonicalTimestamp(v) ? v : NO;
    case 'jsonb': return v === undefined || v === null ? NO : v;
  }
}

export function fitsColumn(type: ColumnType, v: unknown): boolean {
  return toColumnValue(type, v) !== NO;
}

/** A column value as PostgREST returns it, turned back into the record's form. */
export function fromColumnValue(type: ColumnType, v: unknown): unknown {
  switch (type) {
    case 'timestamptz': {
      const t = Date.parse(String(v));
      return Number.isFinite(t) ? new Date(t).toISOString() : v;
    }
    case 'int':
    case 'bigint':
      return typeof v === 'string' ? Number(v) : v;
    case 'date':
      return typeof v === 'string' ? v.slice(0, 10) : v;
    default:
      return v;
  }
}

function clone<T>(v: T): T {
  return v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T);
}

interface Placed { column: unknown; extra?: { value: unknown } }

/** Where a field's value goes: the column, `extra`, or both (column NULL + a note in extra). */
function place(spec: ColumnSpec, v: unknown): Placed {
  if (v === undefined) {
    // Optional and required-non-null fields read a NULL column back as "missing";
    // a nullable field would read it back as null, so it needs the marker.
    return spec.nullable && !spec.optional ? { column: null, extra: { value: UNDEFINED_MARKER } } : { column: null };
  }
  if (v === null) {
    return spec.nullable && !spec.optional ? { column: null } : { column: null, extra: { value: null } };
  }
  const col = toColumnValue(spec.type, v);
  return col === NO ? { column: null, extra: { value: clone(v) } } : { column: clone(col) };
}

const BASE_KEYS = new Set(['id', 'createdAt', 'updatedAt', 'version']);

/**
 * A whole record as a row, for insert and putMany. `withBase` also writes
 * version and the timestamps (putMany keeps them exactly; insert leaves them
 * to the database).
 */
export function recordToRow(spec: TableSpec, record: Record<string, unknown>, opts: { withBase: boolean }): Row {
  const row: Row = { id: record.id };
  const extra: Record<string, unknown> = {};
  for (const col of spec.columns) {
    const p = place(col, record[col.field]);
    row[col.column] = p.column;
    if (p.extra) extra[col.column] = p.extra.value;
  }
  const known = new Set(spec.columns.map(c => c.field));
  for (const [k, v] of Object.entries(record)) {
    if (BASE_KEYS.has(k) || known.has(k) || v === undefined) continue;
    extra[UNKNOWN_PREFIX + k] = clone(v);
  }
  if (opts.withBase) {
    const version = record.version;
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 0 || version > INT_MAX) {
      throw new ValidationError('A record could not be copied because its version number is not a whole number.', { version: 'Not a whole number.' });
    }
    row.version = version;
    for (const [field, column] of [['createdAt', 'created_at'], ['updatedAt', 'updated_at']] as const) {
      const v = record[field];
      if (isCanonicalTimestamp(v)) {
        row[column] = v;
      } else {
        // Keep the original text; store a usable time in the column.
        const t = typeof v === 'string' ? Date.parse(v) : NaN;
        row[column] = Number.isFinite(t) ? new Date(t).toISOString() : '1970-01-01T00:00:00.000Z';
        extra[column] = v === undefined ? UNDEFINED_MARKER : clone(v);
      }
    }
  }
  row.extra = extra;
  return row;
}

export interface ExtraPatch {
  $patch: true;
  set: Record<string, unknown>;
  unset: string[];
}

/**
 * A patch as the columns to set, plus the instruction for `extra`. A key
 * present with the value undefined removes that field: its column becomes
 * NULL and the field reads back missing (place() keeps a marker in `extra`
 * where a NULL column would otherwise read back as null). id, createdAt,
 * updatedAt and version are never changed.
 */
export function patchToRow(spec: TableSpec, patch: Record<string, unknown>): Row {
  const row: Row = {};
  const set: Record<string, unknown> = {};
  const unset: string[] = [];
  const byField = new Map(spec.columns.map(c => [c.field, c]));
  for (const [k, v] of Object.entries(patch)) {
    if (BASE_KEYS.has(k)) continue;
    const col = byField.get(k);
    if (!col) {
      if (v === undefined) unset.push(UNKNOWN_PREFIX + k);
      else set[UNKNOWN_PREFIX + k] = clone(v);
      continue;
    }
    const p = place(col, v);
    row[col.column] = p.column;
    if (p.extra) set[col.column] = p.extra.value;
    else unset.push(col.column);
  }
  const instruction: ExtraPatch = { $patch: true, set, unset };
  row.extra = instruction;
  return row;
}

function isUndefinedMarker(v: unknown): boolean {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
    && Object.keys(v).length === 1 && (v as Record<string, unknown>).$undefined === true;
}

/** A row (as PostgREST returns it) as a Schola record. */
export function rowToRecord<T extends BaseRecord>(spec: TableSpec, row: Row): T {
  const extra = (row.extra && typeof row.extra === 'object' && !Array.isArray(row.extra) ? row.extra : {}) as Record<string, unknown>;
  const has = (k: string) => Object.prototype.hasOwnProperty.call(extra, k);
  const out: Record<string, unknown> = { id: row.id };
  for (const [field, column] of [['createdAt', 'created_at'], ['updatedAt', 'updated_at']] as const) {
    if (has(column)) {
      if (!isUndefinedMarker(extra[column])) out[field] = clone(extra[column]);
    } else {
      out[field] = fromColumnValue('timestamptz', row[column]);
    }
  }
  out.version = fromColumnValue('int', row.version);
  for (const col of spec.columns) {
    if (has(col.column)) {
      const v = extra[col.column];
      if (!isUndefinedMarker(v)) out[col.field] = clone(v);
      continue;
    }
    const v = row[col.column];
    if (v === null || v === undefined) {
      if (col.nullable && !col.optional) out[col.field] = null;
      continue;
    }
    out[col.field] = clone(fromColumnValue(col.type, v));
  }
  for (const [k, v] of Object.entries(extra)) {
    if (k.startsWith(UNKNOWN_PREFIX)) out[k.slice(UNKNOWN_PREFIX.length)] = clone(v);
  }
  return out as unknown as T;
}

/** Whether an id can be stored in this table at all (uuid tables need a canonical uuid). */
export function validId(spec: TableSpec, id: unknown): id is string {
  return spec.idType === 'uuid' ? isUuid(id) : typeof id === 'string' && id === 'settings';
}
