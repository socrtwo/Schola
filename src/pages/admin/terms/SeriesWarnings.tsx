import type { NumberingSeries, Offering, Term } from '../../../core/model';
import { validatePattern } from '../../../core/numbering';
import { numbersAlreadyUsed, seriesOverlaps, type SeriesDraft } from '../../../core/termTemplates';

const MAX_LISTED = 8;

function list(numbers: string[]): string {
  const shown = numbers.slice(0, MAX_LISTED).join(', ');
  return numbers.length > MAX_LISTED ? `${shown} and ${numbers.length - MAX_LISTED} more` : shown;
}

/**
 * Warnings for a series in one term: numbers in its range that offerings
 * already use (new numbers skip them), and other series that can give the
 * same numbers to the same kind of offering.
 */
export function SeriesWarnings({ series, allSeries, term, offerings }: {
  series: SeriesDraft & { id?: string };
  allSeries: readonly NumberingSeries[];
  term: Term | null;
  offerings: readonly Offering[];
}) {
  if (validatePattern(series.pattern)) return null;
  if (!Number.isInteger(series.start) || (series.end !== null && !(Number.isInteger(series.end) && series.end >= series.start))) return null;
  const used = numbersAlreadyUsed(series, term, offerings);
  const overlaps = series.active ? seriesOverlaps(series, allSeries, term) : [];
  if (!used.length && !overlaps.length) return null;
  const where = series.perTerm && term ? `in ${term.name}` : 'already';
  return (
    <div className="border border-amber-400 bg-amber-50 text-amber-950 rounded-xl px-4 py-3 text-base space-y-1">
      {used.length > 0 && (
        <p>
          Numbers used {where} by other offerings: <strong>{list(used)}</strong>. New numbers from this series skip them.
        </p>
      )}
      {overlaps.map(o => (
        <p key={o.name}>
          The series &ldquo;{o.name}&rdquo; can give the same numbers (for example <strong>{o.example}</strong>) to the same kind of
          offering. Change the range or the kinds so that numbers cannot clash.
        </p>
      ))}
    </div>
  );
}
