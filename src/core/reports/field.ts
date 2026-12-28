/** What a report field is, and the small helpers the field lists are written with. */
import type { BaseRecord } from '../model';
import type { Permission } from '../roles';
import type { ReportCollection, ReportContext } from './context';
import type { CellValue, ValueType } from './types';

export interface Choice { value: string; label: string }

export interface FieldDef<T> {
  label: string;
  type: ValueType;
  get: (r: T, cx: ReportContext) => CellValue;
  /** Records it is worked out from, besides the ones the report already reads. */
  needs?: readonly ReportCollection[];
  /** Private: any one of these permissions is enough. */
  any?: readonly Permission[];
  /** For 'choice': what may be chosen, in the order it should be listed. `get` gives the short code. */
  choices?: (cx: ReportContext) => Choice[];
  /**
   * What makes two of these the same, when the text does not: two people of
   * the same name are two people, and stay two lines and two in a count.
   */
  same?: (r: T, cx: ReportContext) => string | null;
  /** Tells two apart whose text is the same, e.g. the student ID. */
  tell?: (r: T, cx: ReportContext) => string;
  /** Orders the values when their text or number does not. */
  order?: (r: T, cx: ReportContext) => string | number | null;
  /** Adding these up means something. */
  adds?: boolean;
  /** Only for counting how many different ones there are; the word is what is counted ("people"). */
  countOnly?: string;
  /** What an empty value means, when it means something ("No limit"). */
  blank?: string;
  /** Lines without anything are filled in between the first and the last (weeks). */
  fill?: boolean;
  help?: string;
}

type Spec<T> = Omit<FieldDef<T>, 'get'> & { get?: FieldDef<T>['get'] };
type OwnKeys<T extends BaseRecord> = Exclude<keyof T, keyof BaseRecord>;
/**
 * Every property of a record type must be listed: as a field, or with the
 * reason why it is not one. A property added to the model later does not
 * compile until somebody has decided. That is what "any field collected" rests on.
 */
export type OwnFields<T extends BaseRecord> = { [K in OwnKeys<T>]-?: Spec<T> | string };
export type FieldMap<T> = Record<string, FieldDef<T>>;

const plain = (v: unknown): CellValue => (typeof v === 'string' ? (v.trim() === '' ? null : v) : typeof v === 'number' || typeof v === 'boolean' ? v : null);

export function entity<T extends BaseRecord>(own: OwnFields<T>, more: FieldMap<T> = {}): FieldMap<T> {
  const out: FieldMap<T> = {};
  for (const [key, spec] of Object.entries(own) as [string, Spec<T> | string][]) {
    if (typeof spec === 'string') continue;
    out[key] = { ...spec, get: spec.get ?? (r => plain((r as Record<string, unknown>)[key])) };
  }
  Object.assign(out, more);
  out.createdAt = { label: 'Added to Schola on', type: 'moment', get: r => r.createdAt };
  out.updatedAt = { label: 'Last changed on', type: 'moment', get: r => r.updatedAt };
  return out;
}

export const words = (w: Readonly<Record<string, string>>): (() => Choice[]) => () => Object.entries(w).map(([value, label]) => ({ value, label }));
