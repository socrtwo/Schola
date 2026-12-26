/**
 * Lists kept inside the settings record (website pages, positions, funds,
 * budget lines…). Each change is made to the list as it is now, not as it was
 * when the screen opened, so two people working on different entries never
 * undo each other's work; the same entry changed twice is a conflict.
 */
import { ConflictError } from './errors';
import type { ID } from './model';

type Item = { id: ID };

/** Adds the item, or replaces the one with its id. `before` = the entry the person started from (null when new). */
export function putItem<T extends Item>(list: readonly T[], item: T, before: T | null): T[] {
  const now = list.find(x => x.id === item.id);
  if (!before) return [...list, item];
  if (!now || JSON.stringify(now) !== JSON.stringify(before)) throw new ConflictError('settings', item.id);
  return list.map(x => (x.id === item.id ? item : x));
}

export function removeItem<T extends Item>(list: readonly T[], id: ID): T[] {
  return list.filter(x => x.id !== id);
}

/** Moves an ordered item one place up (-1) or down (1) and numbers the list 1, 2, 3 … */
export function moveItem<T extends Item & { order: number }>(sorted: readonly T[], id: ID, by: -1 | 1): T[] {
  const next = [...sorted];
  const from = next.findIndex(x => x.id === id);
  const to = from + by;
  if (from >= 0 && to >= 0 && to < next.length) next.splice(to, 0, ...next.splice(from, 1));
  return next.map((x, i) => ({ ...x, order: i + 1 }));
}

/** The order number for a new last item. */
export function nextOrder(list: readonly { order: number }[]): number {
  return list.reduce((n, x) => Math.max(n, x.order), 0) + 1;
}
