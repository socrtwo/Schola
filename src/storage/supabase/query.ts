/**
 * Schola queries (src/core/store.ts) as PostgREST requests, with exactly the
 * results applyQuery() in src/core/query.ts gives:
 *  - equality with null matches null and missing fields;
 *  - `ne` matches records where the field is missing or null too;
 *  - ranges never match null or missing values;
 *  - strings compare by code point (the text columns use the "C" collation);
 *  - in ascending order nulls come first, in descending order last.
 *
 * Conditions the database cannot answer exactly (fields kept in jsonb, fields
 * the model does not know, values that do not fit the column) are left to
 * applyQuery() on the rows fetched. The server's filter is always a superset
 * of the answer: the store applies the whole query again to what comes back,
 * and only lets the server order and page the results when no record involved
 * keeps a value for those fields in `extra` (see mapping.ts).
 */
import type { Condition, Query } from '../../core/store';
import type { ColumnSpec, TableSpec } from './fields';
import { fitsColumn, isCanonicalTimestamp } from './mapping';
import { isISODate } from '../../core/text';

export interface OrderTerm {
  column: string;
  ascending: boolean;
  nullsFirst: boolean;
}

export interface QueryPlan {
  /** One PostgREST logic term per condition the server can narrow down, e.g. `sequence.eq.2`. */
  terms: string[];
  /** Columns whose conditions or order the server answers; rows with `extra` values for them need care. */
  columns: string[];
  /** Some condition must be checked on the client only (the server's terms are still a superset). */
  clientOnly: boolean;
  /** No row can match (e.g. `{ in: [] }`). */
  empty: boolean;
  /** The order the server can apply, or null if it cannot (a jsonb or unknown field). */
  order: OrderTerm[] | null;
}

type Spec = Pick<TableSpec, 'columns' | 'idType'>;

/** A value as it appears inside a PostgREST logic tree: strings always quoted. */
export function literal(v: unknown): string {
  if (typeof v === 'string') return `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  return String(v);
}

function isRange(c: unknown): c is { gte?: unknown; lte?: unknown } {
  return typeof c === 'object' && c !== null && !Array.isArray(c) && ('gte' in c || 'lte' in c)
    && Object.keys(c).every(k => k === 'gte' || k === 'lte');
}
function isIn(c: unknown): c is { in: unknown[] } {
  return typeof c === 'object' && c !== null && !Array.isArray(c) && Object.keys(c).length === 1
    && 'in' in c && Array.isArray((c as { in: unknown }).in);
}
function isNe(c: unknown): c is { ne: unknown } {
  return typeof c === 'object' && c !== null && !Array.isArray(c) && Object.keys(c).length === 1 && 'ne' in c;
}

/**
 * A range bound as the server compares it, or null if it cannot be compared
 * exactly. Date-only bounds on a timestamp column follow string comparison:
 * "2026-05-01T09:00:00.000Z" >= "2026-05-01" and is not <= "2026-05-01".
 */
function rangeBound(col: ColumnSpec, op: 'gte' | 'lte', v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (col.type === 'timestamptz' && !isCanonicalTimestamp(v)) {
    if (!isISODate(v)) return null;
    return op === 'gte' ? `${col.column}.gte.${literal(`${v}T00:00:00.000Z`)}` : `${col.column}.lt.${literal(`${v}T00:00:00.000Z`)}`;
  }
  if (!fitsColumn(col.type, v)) return null;
  return `${col.column}.${op}.${literal(v)}`;
}

function conditionTerm(col: ColumnSpec, cond: Condition<unknown>): { term: string | null; exact: boolean; empty?: boolean } {
  if (col.type === 'jsonb') return { term: null, exact: false };
  if (isIn(cond)) {
    if (cond.in.length === 0) return { term: null, exact: true, empty: true };
    const values = cond.in.filter(v => v !== null && v !== undefined);
    if (!values.every(v => fitsColumn(col.type, v))) return { term: null, exact: false };
    const parts: string[] = [];
    if (values.length) parts.push(`${col.column}.in.(${values.map(literal).join(',')})`);
    if (values.length < cond.in.length) parts.push(`${col.column}.is.null`);
    return { term: parts.length === 1 ? parts[0] : `or(${parts.join(',')})`, exact: true };
  }
  if (isNe(cond)) {
    const v = cond.ne;
    if (v === null || v === undefined) return { term: `${col.column}.not.is.null`, exact: true };
    if (!fitsColumn(col.type, v)) return { term: null, exact: false };
    return { term: `or(${col.column}.neq.${literal(v)},${col.column}.is.null)`, exact: true };
  }
  if (isRange(cond)) {
    const parts: string[] = [];
    for (const op of ['gte', 'lte'] as const) {
      if (cond[op] === undefined) continue;
      const b = rangeBound(col, op, cond[op]);
      if (b === null) return { term: null, exact: false };
      parts.push(b);
    }
    if (!parts.length) return { term: `${col.column}.not.is.null`, exact: true };
    // Records keeping a value for this field in `extra` may match too; the store checks them.
    const range = parts.length === 1 ? parts[0] : `and(${parts.join(',')})`;
    return { term: `or(${range},extra->${col.column}.not.is.null)`, exact: true };
  }
  const v = cond as unknown;
  if (v === null) return { term: `${col.column}.is.null`, exact: true };
  if (!fitsColumn(col.type, v)) return { term: null, exact: false };
  return { term: `${col.column}.eq.${literal(v)}`, exact: true };
}

export function planQuery<T>(spec: Spec, query: Query<T> = {}): QueryPlan {
  const byField = new Map(spec.columns.map(c => [c.field, c]));
  const plan: QueryPlan = { terms: [], columns: [], clientOnly: false, empty: false, order: [] };
  const where = (query.where ?? {}) as Record<string, Condition<unknown> | undefined>;
  for (const [field, cond] of Object.entries(where)) {
    if (cond === undefined) continue;
    const col = byField.get(field);
    if (field === 'id' || field === 'createdAt' || field === 'updatedAt' || field === 'version') {
      const base = baseColumn(field, spec.idType);
      const t = conditionTerm(base, cond);
      if (t.empty) plan.empty = true;
      if (t.term) plan.terms.push(t.term);
      if (!t.exact) plan.clientOnly = true;
      plan.columns.push(base.column);
      continue;
    }
    if (!col) {
      plan.clientOnly = true;
      continue;
    }
    const t = conditionTerm(col, cond);
    if (t.empty) plan.empty = true;
    if (t.term) plan.terms.push(t.term);
    if (!t.exact) plan.clientOnly = true;
    plan.columns.push(col.column);
  }
  for (const o of query.orderBy ?? []) {
    const isBase = o.field === 'id' || o.field === 'createdAt' || o.field === 'updatedAt' || o.field === 'version';
    const col = isBase ? baseColumn(o.field, spec.idType) : byField.get(o.field);
    if (!col || col.type === 'jsonb') {
      plan.order = null;
      break;
    }
    const ascending = o.dir !== 'desc';
    plan.order!.push({ column: col.column, ascending, nullsFirst: ascending });
    plan.columns.push(col.column);
  }
  plan.columns = [...new Set(plan.columns)];
  return plan;
}

function baseColumn(field: string, idType: TableSpec['idType']): ColumnSpec {
  switch (field) {
    case 'id': return { field, column: 'id', type: idType, optional: false, nullable: false };
    case 'version': return { field, column: 'version', type: 'int', optional: false, nullable: false };
    case 'createdAt': return { field, column: 'created_at', type: 'timestamptz', optional: false, nullable: false };
    default: return { field, column: 'updated_at', type: 'timestamptz', optional: false, nullable: false };
  }
}

/** All the plan's terms as one `or` filter value (a single and-group), or null when there are none. */
export function combinedFilter(plan: Pick<QueryPlan, 'terms'>): string | null {
  return plan.terms.length ? `and(${plan.terms.join(',')})` : null;
}

/** A filter matching rows that keep a value in `extra` for any of these columns. */
export function overrideFilter(columns: readonly string[]): string | null {
  const cols = columns.filter(c => !['id', 'version', 'extra'].includes(c));
  return cols.length ? cols.map(c => `extra->${c}.not.is.null`).join(',') : null;
}
