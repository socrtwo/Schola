/** What has changed in the program since the catalog was printed: for an insert, an email or the website. */
import type { Offering } from '../model';
import { formatPrice } from '../money';
import { compareOfferingNumbers } from '../registration';
import { printedOffering, type CatalogRecords } from './layout';
import type { PrintedCopy, PrintedOffering } from './types';

export interface CatalogChange {
  id: string;
  number: string;
  title: string;
  kind: 'new' | 'cancelled' | 'gone' | 'changed';
  /** Sentences, e.g. "Now Monday, March 2, 7:30 pm (was …)". */
  lines: string[];
}

const price = (c: number) => (c === 0 ? 'free' : formatPrice(c));

export function changesSince(printed: PrintedCopy, all: readonly Offering[], records: Pick<CatalogRecords, 'presenters' | 'venues'>): CatalogChange[] {
  const before = new Map(printed.offerings.map(o => [o.id, o]));
  const out: CatalogChange[] = [];
  for (const o of all) {
    const was = before.get(o.id);
    before.delete(o.id);
    if (o.status !== 'published') {
      if (was) out.push({ id: o.id, number: was.number, title: was.title, kind: o.status === 'cancelled' ? 'cancelled' : 'gone', lines: [o.status === 'cancelled' ? 'Cancelled.' : 'No longer offered.'] });
      continue;
    }
    const now = printedOffering(o, records);
    if (!was) { out.push({ id: o.id, number: now.number, title: now.title, kind: 'new', lines: ['New.', [now.when, now.where].filter(Boolean).join(', '), now.who].filter(Boolean) }); continue; }
    const lines: string[] = [];
    const compare = (field: Exclude<keyof PrintedOffering, 'id' | 'feeCents'>, label: string) => {
      const [a, b] = [was[field], now[field]];
      if (a !== b) lines.push(`${label}: ${b || 'not known yet'}${a ? ` (printed: ${a})` : ''}.`);
    };
    compare('number', 'Number'); compare('title', 'Title'); compare('when', 'When'); compare('where', 'Where'); compare('who', 'With');
    if (was.feeCents !== now.feeCents) lines.push(`Price: ${price(now.feeCents)} (printed: ${price(was.feeCents)}).`);
    if (lines.length) out.push({ id: o.id, number: now.number, title: now.title, kind: 'changed', lines });
  }
  for (const was of before.values()) out.push({ id: was.id, number: was.number, title: was.title, kind: 'gone', lines: ['No longer offered.'] });
  return out.sort((a, b) => compareOfferingNumbers(a.number, b.number));
}

/** For an email or a notice: plain text. */
export function changesAsText(changes: readonly CatalogChange[]): string {
  return changes.map(c => `${[c.number, c.title].filter(Boolean).join(' ')}\n${c.lines.map(l => `  ${l}`).join('\n')}`).join('\n\n');
}
