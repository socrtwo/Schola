/**
 * Reference implementation of Query semantics, used by the in-memory and
 * browser stores and by tests. SQL-based connectors translate the same
 * semantics into SQL and must agree with this file (the conformance suite
 * checks it):
 *  - equality uses ===; conditions on array or object fields are not
 *    supported (query scalar fields only, filter the rest in code);
 *  - null in a condition matches null or undefined;
 *  - strings compare by code point (no locale collation); numbers numerically;
 *  - in orderBy, null/undefined sort first in 'asc' and last in 'desc'.
 */
import type { Condition, Query, Where } from './store';

function isRangeCondition(c: unknown): c is { gte?: unknown; lte?: unknown } {
  return typeof c === 'object' && c !== null && !Array.isArray(c) && ('gte' in c || 'lte' in c)
    && Object.keys(c).every(k => k === 'gte' || k === 'lte');
}

function isInCondition(c: unknown): c is { in: unknown[] } {
  return typeof c === 'object' && c !== null && !Array.isArray(c) && Object.keys(c).length === 1
    && 'in' in c && Array.isArray((c as { in: unknown }).in);
}

function isNeCondition(c: unknown): c is { ne: unknown } {
  return typeof c === 'object' && c !== null && !Array.isArray(c) && Object.keys(c).length === 1 && 'ne' in c;
}

function same(a: unknown, b: unknown): boolean {
  if (b === null) return a === null || a === undefined;
  return a === b;
}

export function compareValues(a: unknown, b: unknown): number {
  const an = a === null || a === undefined;
  const bn = b === null || b === undefined;
  if (an || bn) return an && bn ? 0 : an ? -1 : 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  const as = String(a);
  const bs = String(b);
  return as < bs ? -1 : as > bs ? 1 : 0;
}

export function matchesCondition(value: unknown, cond: Condition<unknown>): boolean {
  if (isInCondition(cond)) return cond.in.some(v => same(value, v));
  if (isNeCondition(cond)) return !same(value, cond.ne);
  if (isRangeCondition(cond)) {
    if (value === null || value === undefined) return false;
    if (cond.gte !== undefined && compareValues(value, cond.gte) < 0) return false;
    if (cond.lte !== undefined && compareValues(value, cond.lte) > 0) return false;
    return true;
  }
  return same(value, cond);
}

export function matchesWhere<T>(record: T, where: Where<T> | undefined): boolean {
  if (!where) return true;
  for (const key of Object.keys(where) as (keyof T)[]) {
    const cond = where[key];
    if (cond === undefined) continue;
    if (!matchesCondition(record[key], cond as Condition<unknown>)) return false;
  }
  return true;
}

export function applyQuery<T>(records: readonly T[], query: Query<T> = {}): T[] {
  let out = records.filter(r => matchesWhere(r, query.where));
  if (query.orderBy?.length) {
    const order = query.orderBy;
    out = [...out].sort((a, b) => {
      for (const o of order) {
        const c = compareValues(a[o.field], b[o.field]);
        if (c !== 0) return o.dir === 'desc' ? -c : c;
      }
      return 0;
    });
  }
  const start = Math.max(0, query.offset ?? 0);
  const end = query.limit === undefined ? undefined : start + Math.max(0, query.limit);
  return out.slice(start, end);
}
