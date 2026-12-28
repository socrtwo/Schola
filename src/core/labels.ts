/** Address labels and name tags: the sheets, and what is written on them. */
import type { Person } from './model';
import { personName, personSortKey } from './people';
import { normalizeName } from './text';

/** Measures in inches, on a US Letter sheet. */
export interface LabelSheet { name: string; across: number; down: number; width: number; height: number; left: number; top: number; stepX: number; stepY: number }

/** 30 to a sheet, 1 by 2⅝ inches: Avery 5160 and the many sheets made like it. */
export const ADDRESS_SHEET: LabelSheet = { name: 'Avery 5160', across: 3, down: 10, width: 2.625, height: 1, left: 0.1875, top: 0.5, stepX: 2.75, stepY: 1 };
/** 8 to a sheet, 2⅓ by 3⅜ inches: Avery 5395. */
export const NAME_TAG_SHEET: LabelSheet = { name: 'Avery 5395', across: 2, down: 4, width: 3.375, height: 7 / 3, left: 0.6875, top: 7 / 12, stepX: 3.75, stepY: 2.5 };

const clean = (...parts: (string | undefined)[]) => parts.map(p => p?.trim()).filter(Boolean).join(' ');

/** Without the name; empty when there is nowhere to send a letter. */
export function addressLines(p: Pick<Person, 'building' | 'unit' | 'street' | 'city' | 'state' | 'zip'>): string[] {
  const city = [p.city?.trim(), clean(p.state, p.zip)].filter(Boolean).join(', ');
  const lines = [clean(p.building, p.unit), clean(p.street), city].filter(Boolean);
  // A town alone, or a unit without its building, reaches nobody.
  return p.building?.trim() || p.street?.trim() ? lines : [];
}

const NAMES = 3;

export interface AddressLabels {
  labels: string[][];
  /** People without an address, who are on no label. */
  without: Person[];
}

export function addressLabels(people: readonly Person[], onePerAddress: boolean): AddressLabels {
  const sorted = [...people].sort((a, b) => personSortKey(a).localeCompare(personSortKey(b)));
  const without = sorted.filter(p => !addressLines(p).length);
  const homes = new Map<string, Person[]>();
  for (const p of sorted) {
    const lines = addressLines(p);
    if (!lines.length) continue;
    // A building without the unit is where many people live, not one home.
    const sameHome = onePerAddress && (!p.building?.trim() || !!p.unit?.trim());
    const key = sameHome ? normalizeName(lines.join('|')) : p.id;
    homes.set(key, [...homes.get(key) ?? [], p]);
  }
  const labels = [...homes.values()].map(home => {
    const names = home.map(personName);
    const shown = names.length <= 2 ? [names.join(' and ')] : names.length <= NAMES ? [names.slice(0, 2).join(', '), `and ${names[2]}`] : [`${names[0]}, ${names[1]}`, `and ${names.length - 2} others`];
    return [...shown, ...addressLines(home[0])];
  });
  return { labels, without };
}

export const sheetsNeeded = (labels: number, sheet: LabelSheet, skip = 0): number => Math.ceil((labels + skip) / (sheet.across * sheet.down));
