/**
 * Pieces shared by the Rosters, Posters, Weekly email and Reports screens:
 * choosing a term, tables with a CSV button, and honest export messages.
 */
import { useCallback, type ReactNode } from 'react';
import { Download } from 'lucide-react';
import type { Cents, ID, ISODate, Offering, Settings, Term } from '../../../core/model';
import { formatCents } from '../../../core/money';
import { formatShortDate, weekContaining } from '../../../core/schedule';
import { usePermission, useStore } from '../../../core/react';
import { SelectField, useToast } from '../../../ui';
import { downloadCsv, type Cell } from './csv';

/** The term picker's value for "offerings that belong to no term". */
export const TERM_NONE = '__none__';

/** Newest term first. */
export function sortTerms(terms: readonly Term[]): Term[] {
  return [...terms].sort((a, b) => b.sequence - a.sequence || (b.startDate ?? '').localeCompare(a.startDate ?? '') || a.name.localeCompare(b.name));
}

/**
 * The term to open first: the current term from Settings, else the term that
 * contains today, else the newest one; "no term" when the school has none.
 */
export function defaultTermKey(terms: readonly Term[], settings: Settings | null, today: ISODate): string {
  if (settings?.currentTermId && terms.some(t => t.id === settings.currentTermId)) return settings.currentTermId;
  const sorted = sortTerms(terms);
  const containing = sorted.find(t => t.startDate && t.endDate && t.startDate <= today && today <= t.endDate);
  return containing?.id ?? sorted[0]?.id ?? TERM_NONE;
}

export function offeringInTerm(o: Pick<Offering, 'termId'>, termKey: string): boolean {
  return termKey === TERM_NONE ? o.termId === null : o.termId === termKey;
}

export function termName(terms: readonly Term[], termKey: string): string {
  return termKey === TERM_NONE ? 'Offerings without a term' : terms.find(t => t.id === termKey)?.name ?? 'Unknown term';
}

/** Term picker. Lists "Offerings without a term" only when there are such offerings (or no terms at all). */
export function TermSelect({ terms, value, onChange, showNone, label = 'Term', help }: {
  terms: readonly Term[]; value: string; onChange: (key: string) => void; showNone: boolean; label?: string; help?: ReactNode;
}) {
  const sorted = sortTerms(terms);
  return (
    <SelectField label={label} help={help} value={value} onChange={e => onChange(e.target.value)}>
      {sorted.map(t => (
        <option key={t.id} value={t.id}>{t.name}{t.status === 'archived' ? ' (archived)' : ''}</option>
      ))}
      {(showNone || sorted.length === 0) && <option value={TERM_NONE}>Offerings without a term</option>}
    </SelectField>
  );
}

/** "101 · Painting for Beginners" (just the title when there is no number). */
export function offeringLabel(o: Pick<Offering, 'number' | 'title'>): string {
  return o.number?.trim() ? `${o.number.trim()} · ${o.title}` : o.title;
}

/** Offerings in catalog-number order, then by title. */
export function byNumber(a: Offering, b: Offering): number {
  return a.number.localeCompare(b.number, undefined, { numeric: true }) || a.title.localeCompare(b.title);
}

export function Money({ cents }: { cents: Cents }) {
  return <span className="tabular-nums whitespace-nowrap">{formatCents(cents)}</span>;
}

/** "Sep 6 to Sep 12, 2026" for the week containing a date. */
export function weekWords(date: ISODate, weekStartsOn: 0 | 1): string {
  const w = weekContaining(date, weekStartsOn);
  return `${formatShortDate(w.start)} to ${formatShortDate(w.end)}`;
}

/** Starts a CSV download and says truthfully whether the file was made. */
export function useCsvExport(): (fileName: string, rows: readonly (readonly Cell[])[]) => boolean {
  const toast = useToast();
  return useCallback((fileName: string, rows: readonly (readonly Cell[])[]) => {
    const name = fileName.endsWith('.csv') ? fileName : `${fileName}.csv`;
    if (downloadCsv(name, rows)) {
      toast.success(`Downloaded ${name}. Look for it with your downloaded files.`);
      return true;
    }
    toast.error('The spreadsheet file could not be made on this device. Try again, or use Print instead.');
    return false;
  }, [toast]);
}

export function ExportButton({ onClick, label = 'Download (CSV)', describedBy }: { onClick: () => void; label?: string; describedBy?: string }) {
  return (
    <button type="button" className="btn-secondary" onClick={onClick} aria-describedby={describedBy}>
      <Download className="w-5 h-5" aria-hidden="true" />{label}
    </button>
  );
}

/** A titled card holding one table. */
export function TableCard({ title, description, actions, children, id }: {
  title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode; id?: string;
}) {
  return (
    <section className="card p-0 overflow-hidden print:shadow-none print:border-0" aria-labelledby={id}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 md:px-6 py-4 border-b border-gray-200">
        <div>
          <h2 id={id} className="text-lg font-semibold text-gray-900">{title}</h2>
          {description && <div className="text-base text-gray-700 mt-0.5 max-w-3xl">{description}</div>}
        </div>
        {actions && <div className="flex flex-wrap gap-2 print:hidden">{actions}</div>}
      </div>
      <div className="overflow-x-auto">{children}</div>
    </section>
  );
}

/** Table cell classes in the large type the staff screens use. */
export const TH = 'text-left text-sm font-semibold text-gray-800 uppercase tracking-wide px-4 py-3';
export const TH_NUM = `${TH} text-right`;
export const TD = 'px-4 py-3 text-base text-gray-900 align-top';
export const TD_NUM = `${TD} text-right tabular-nums whitespace-nowrap`;

/** Shown when a list could not be read from the store. */
export function LoadError({ what, error }: { what: string; error: string }) {
  return (
    <div role="alert" className="border rounded-xl px-4 py-3 text-base bg-red-50 border-red-400 text-red-950">
      <p className="font-semibold">Could not load {what}.</p>
      <p>{error} Reload the page to try again.</p>
    </div>
  );
}

export const idsOf = (rows: readonly { id: ID }[]): ID[] => rows.map(r => r.id);

/**
 * May sums of money be shown? With reports.finance alone, a server that
 * enforces permissions leaves the single payments and expenses out, and every
 * sum would come to zero, which would be wrong rather than empty.
 */
export function useCanSumMoney(): boolean {
  const { capabilities } = useStore();
  const finance = usePermission('reports.finance');
  const payments = usePermission('payments.view');
  const expenses = usePermission('expenses.view');
  return payments && expenses ? true : finance && !capabilities.enforcesPermissions;
}
