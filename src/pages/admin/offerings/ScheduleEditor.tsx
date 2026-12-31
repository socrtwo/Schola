/**
 * Editor for every kind of Schedule, with a live preview of the meeting dates
 * and the plain-language sentence the catalog will print.
 */
import { useId, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { holidaysAmong } from '../../../core/holidays';
import type { DayOff } from '../../../core/model';
import { describeSchedule, formatShortDate, sessionDates, weekdayOf } from '../../../core/schedule';
import { isISODate } from '../../../core/text';
import { Notice, SelectField, TextField } from '../../../ui';
import {
  ORDINAL_LABELS, SCHEDULE_KIND_LABELS, scheduleFromDraft, type Ordinal, type ScheduleDraft, type ScheduleErrors,
  type ScheduleKind,
} from './scheduleDraft';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ORDINAL_WORDS = ['first', 'second', 'third', 'fourth', 'fifth'];
const PREVIEW_LIMIT = 40;

/** "Tue, Sep 8, 2026" */
export function dayAndDate(d: string): string {
  return `${SHORT_WEEKDAYS[weekdayOf(d)]}, ${formatShortDate(d)}`;
}

/** "Sep 15, 2026 is the third Tuesday of September (and the last)." */
function whichWeekday(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const nth = ORDINAL_WORDS[Math.ceil(d / 7) - 1];
  const last = d + 7 > daysInMonth;
  return `${formatShortDate(date)} is the ${nth}${last ? ' (and last)' : ''} ${WEEKDAYS[weekdayOf(date)]} of ${MONTHS[m - 1]}.`;
}

function DateList({ label, help, dates, onChange, error, addLabel }: {
  label: string;
  help: string;
  dates: string[];
  onChange: (dates: string[]) => void;
  error?: string;
  addLabel: string;
}) {
  const [pending, setPending] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const listId = useId();
  const add = () => {
    if (!isISODate(pending)) { setProblem('Choose a date first, then press the add button.'); return; }
    setProblem(null);
    onChange([...new Set([...dates, pending])].sort());
    setPending('');
  };
  return (
    <div>
      <div className="flex flex-wrap items-end gap-3">
        <TextField
          className="min-w-[min(100%,12rem)]"
          label={label}
          help={help}
          optional
          type="date"
          value={pending}
          onChange={e => { setPending(e.target.value); setProblem(null); }}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
          error={problem ?? error ?? null}
        />
        <button type="button" className="btn-secondary mb-[2px]" onClick={add}>
          <Plus className="w-5 h-5" aria-hidden="true" />{addLabel}
        </button>
      </div>
      {dates.length > 0 && (
        <ul id={listId} className="mt-3 flex flex-wrap gap-2" aria-label={label}>
          {dates.map(d => (
            <li key={d} className="inline-flex items-center gap-1 rounded-lg border border-gray-400 bg-gray-50 pl-3">
              <span className="text-base">{dayAndDate(d)}</span>
              <button
                type="button"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-gray-700 hover:bg-gray-200"
                aria-label={`Remove ${formatShortDate(d)}`}
                onClick={() => onChange(dates.filter(x => x !== d))}
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ScheduleEditor({ draft, onChange, errors, daysOff }: {
  draft: ScheduleDraft;
  onChange: (next: ScheduleDraft) => void;
  /** Shown after the person tried to save. */
  errors: ScheduleErrors;
  /** The school's own days without classes. */
  daysOff?: readonly DayOff[];
}) {
  const groupId = useId();
  const set = <K extends keyof ScheduleDraft>(key: K, value: ScheduleDraft[K]) => onChange({ ...draft, [key]: value });
  const { schedule } = scheduleFromDraft(draft);
  const dates = schedule ? sessionDates(schedule) : [];
  const holidays = holidaysAmong(dates, daysOff);
  const repeating = draft.kind === 'weekly' || draft.kind === 'monthly';
  const weekday = isISODate(draft.firstDate) ? WEEKDAYS[weekdayOf(draft.firstDate)] : 'weekday';

  return (
    <fieldset className="border border-gray-300 rounded-xl p-4 space-y-4">
      <legend className="px-1 text-base font-semibold text-gray-900">When it meets</legend>

      <div role="radiogroup" aria-labelledby={`${groupId}-kind`}>
        <p id={`${groupId}-kind`} className="field-label">How often</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
          {(Object.keys(SCHEDULE_KIND_LABELS) as ScheduleKind[]).map(k => (
            <label key={k} className="flex items-center gap-3 min-h-[44px] px-2 rounded-lg hover:bg-gray-50 cursor-pointer text-base">
              <input
                type="radio"
                name={`${groupId}-kind`}
                className="checkbox rounded-full"
                checked={draft.kind === k}
                onChange={() => set('kind', k)}
              />
              {SCHEDULE_KIND_LABELS[k]}
            </label>
          ))}
        </div>
      </div>

      {draft.kind === 'single' && (
        <TextField label="Date" type="date" value={draft.date} onChange={e => set('date', e.target.value)} error={errors.date} className="max-w-xs" />
      )}

      {repeating && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <TextField
            label="First meeting"
            help="The date of the first meeting."
            type="date"
            value={draft.firstDate}
            onChange={e => set('firstDate', e.target.value)}
            error={errors.firstDate}
          />
          {draft.kind === 'weekly' ? (
            <TextField
              label="Repeat every how many weeks"
              help="1 = every week, 2 = every other week."
              inputMode="numeric"
              autoComplete="off"
              value={draft.everyNWeeks}
              onChange={e => set('everyNWeeks', e.target.value)}
              error={errors.everyNWeeks}
            />
          ) : (
            <SelectField
              label="Which week of the month"
              help={isISODate(draft.firstDate) ? whichWeekday(draft.firstDate) : 'The weekday comes from the first meeting.'}
              value={draft.ordinal}
              onChange={e => set('ordinal', e.target.value as Ordinal)}
            >
              {(Object.keys(ORDINAL_LABELS) as Ordinal[]).map(o => (
                <option key={o} value={o}>{ORDINAL_LABELS[o]} {weekday} of the month</option>
              ))}
            </SelectField>
          )}
        </div>
      )}

      {repeating && (
        <div role="radiogroup" aria-labelledby={`${groupId}-end`} className="space-y-2">
          <p id={`${groupId}-end`} className="field-label">When it stops</p>
          <label className="flex items-center gap-3 min-h-[44px] text-base cursor-pointer">
            <input type="radio" name={`${groupId}-end`} className="checkbox rounded-full" checked={draft.endMode === 'count'} onChange={() => set('endMode', 'count')} />
            After a number of meetings
          </label>
          {draft.endMode === 'count' && (
            <TextField
              className="ml-9 max-w-xs"
              label="Number of meetings"
              help="Skipped dates do not count: the series runs longer instead."
              inputMode="numeric"
              autoComplete="off"
              value={draft.count}
              onChange={e => set('count', e.target.value)}
              error={errors.count}
            />
          )}
          <label className="flex items-center gap-3 min-h-[44px] text-base cursor-pointer">
            <input type="radio" name={`${groupId}-end`} className="checkbox rounded-full" checked={draft.endMode === 'until'} onChange={() => set('endMode', 'until')} />
            On a date
          </label>
          {draft.endMode === 'until' && (
            <TextField
              className="ml-9 max-w-xs"
              label="Last possible date"
              type="date"
              value={draft.until}
              onChange={e => set('until', e.target.value)}
              error={errors.until}
            />
          )}
        </div>
      )}

      {repeating && (
        <DateList
          label="Dates to skip"
          help="Holidays or other days it does not meet."
          addLabel="Add date to skip"
          dates={draft.skipDates}
          onChange={d => set('skipDates', d)}
        />
      )}

      {draft.kind === 'dates' && (
        <DateList
          label="Meeting dates"
          help="Add each date it meets."
          addLabel="Add this date"
          dates={draft.dates}
          onChange={d => set('dates', d)}
          error={errors.dates}
        />
      )}

      {draft.kind !== 'tba' && draft.kind !== 'none' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <TextField label="Start time" optional type="time" value={draft.start} onChange={e => set('start', e.target.value)} error={errors.start} />
          <TextField label="End time" optional type="time" value={draft.end} onChange={e => set('end', e.target.value)} error={errors.end} />
        </div>
      )}

      {holidays.length > 0 && (
        <Notice tone="warning" title={holidays.length === 1 ? 'One meeting falls on a holiday.' : `${holidays.length} meetings fall on holidays.`}>
          <ul className="space-y-1">
            {holidays.map(h => (
              <li key={h.date} className="flex flex-wrap items-center gap-x-3">
                <span>{dayAndDate(h.date)}: <strong>{h.name}</strong></span>
                {repeating && <button type="button" className="btn-ghost" onClick={() => set('skipDates', [...new Set([...draft.skipDates, h.date])].sort())}>Skip this date</button>}
                {draft.kind === 'dates' && <button type="button" className="btn-ghost" onClick={() => set('dates', draft.dates.filter(d => d !== h.date))}>Take this date out</button>}
              </li>
            ))}
          </ul>
        </Notice>
      )}

      <div className="rounded-xl bg-blue-50 border border-blue-200 p-4" aria-live="polite" data-testid="schedule-preview">
        <p className="text-base font-semibold text-gray-900">Preview</p>
        {schedule ? (
          <>
            <p className="text-base text-gray-900 mt-1">{describeSchedule(schedule)}</p>
            {dates.length > 0 && (
              <>
                <p className="text-base text-gray-800 mt-2">{dates.length === 1 ? 'Meets on:' : `Meets on these ${dates.length} dates:`}</p>
                <ol className="mt-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 text-base text-gray-900 list-decimal list-inside">
                  {dates.slice(0, PREVIEW_LIMIT).map(d => <li key={d}>{dayAndDate(d)}</li>)}
                </ol>
                {dates.length > PREVIEW_LIMIT && <p className="text-base text-gray-800 mt-1">…and {dates.length - PREVIEW_LIMIT} more.</p>}
              </>
            )}
          </>
        ) : (
          <p className="text-base text-gray-800 mt-1">Fill in the boxes above to see the meeting dates.</p>
        )}
      </div>
    </fieldset>
  );
}
