import { useId } from 'react';
import { Check } from 'lucide-react';
import { localISODate } from '../../domain/text';
import { TextField } from '../../ui';

export interface Dates { from: string; to: string }

/** First and last day of this and last month, and of this and last year, in the device's own time zone. */
export function quickRanges(today: Date = new Date()): { month: Dates; lastMonth: Dates; year: Dates; lastYear: Dates } {
  const y = today.getFullYear();
  const m = today.getMonth();
  const span = (first: Date, last: Date): Dates => ({ from: localISODate(first), to: localISODate(last) });
  return {
    // Day 0 of a month is the last day of the month before it.
    month: span(new Date(y, m, 1), new Date(y, m + 1, 0)),
    lastMonth: span(new Date(y, m - 1, 1), new Date(y, m, 0)),
    year: span(new Date(y, 0, 1), new Date(y, 11, 31)),
    lastYear: span(new Date(y - 1, 0, 1), new Date(y - 1, 11, 31)),
  };
}

/**
 * Which dates the money reports cover: quick choices, or any "from" and "to"
 * date. Leaving both dates empty means every date.
 *
 * The two date boxes do not limit each other. If the "to" date ends up before
 * the "from" date the dates are kept exactly as entered and `problem` explains
 * what is wrong; they are never swapped behind the person's back.
 */
export function DateRangeControl({ value, onChange, problem }: {
  value: Dates;
  onChange: (next: Dates) => void;
  /** Set when the dates cannot be used as they are (the "to" date is before the "from" date). */
  problem?: string | null;
}) {
  const headingId = useId();
  const quick = quickRanges();
  const same = (a: Dates, b: Dates) => a.from === b.from && a.to === b.to;
  const choices: { label: string; dates: Dates }[] = [
    { label: 'All dates', dates: { from: '', to: '' } },
    { label: 'This month', dates: quick.month },
    { label: 'Last month', dates: quick.lastMonth },
    { label: 'This year', dates: quick.year },
    { label: 'Last year', dates: quick.lastYear },
  ];

  return (
    <div role="group" aria-labelledby={headingId} className="card py-4 print:hidden">
      <p id={headingId} className="field-label">Dates covered</p>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="flex flex-wrap gap-2">
          {choices.map(c => {
            const pressed = same(value, c.dates);
            return (
              <button key={c.label} type="button" aria-pressed={pressed} onClick={() => onChange(c.dates)}
                className={`btn-secondary ${pressed ? 'bg-blue-50 border-blue-800 border-2 text-blue-950' : ''}`}>
                {pressed && <Check className="w-5 h-5" aria-hidden="true" />}{c.label}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-start gap-3">
          <TextField label="From" optional type="date" className="w-48 max-w-full" value={value.from}
            onChange={e => onChange({ ...value, from: e.target.value })} />
          <TextField label="To" optional type="date" className="w-48 max-w-full" value={value.to}
            error={problem} onChange={e => onChange({ ...value, to: e.target.value })} />
        </div>
      </div>
    </div>
  );
}
