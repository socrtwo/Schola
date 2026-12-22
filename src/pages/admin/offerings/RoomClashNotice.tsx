import { conflictsFor } from '../../../core/conflicts';
import type { Offering } from '../../../core/model';
import { formatShortDate, formatTime } from '../../../core/schedule';
import { Notice } from '../../../ui';
import { offeringLabel } from './actions';

/** Warns when another offering uses the same venue at the same time; it never stops a save. */
export function RoomClashNotice({ candidate, offerings, advice }: {
  /** The offering as it would be saved, or null while its dates are incomplete. */
  candidate: Offering | null;
  offerings: readonly Offering[];
  /** What the person can do about it. */
  advice: string;
}) {
  const clashes = candidate && candidate.venueId ? conflictsFor(candidate, offerings) : [];
  if (!candidate || clashes.length === 0) return null;
  return (
    <Notice tone="warning" title="Room clash: another offering uses this venue at the same time.">
      <ul className="list-disc pl-5">
        {clashes.slice(0, 5).map(c => {
          const other = c.first.id === candidate.id ? c.second : c.first;
          return (
            <li key={`${c.date}-${other.id}`}>
              {formatShortDate(c.date)}, {formatTime(c.overlapStart)}–{formatTime(c.overlapEnd)}: {offeringLabel(other)}
            </li>
          );
        })}
      </ul>
      {clashes.length > 5 && <p>…and {clashes.length - 5} more.</p>}
      <p className="mt-1">{advice}</p>
    </Notice>
  );
}
