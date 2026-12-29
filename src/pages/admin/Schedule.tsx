/**
 * Schedule (#/admin/schedule): every meeting of every offering, by week or by
 * month, with warnings when two offerings are booked into the same room at
 * the same time, and a print view. ?date=YYYY-MM-DD&view=month opens a given
 * week or month.
 */
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import { roomConflicts, type RoomConflict } from '../../core/conflicts';
import type { ID, Offering, Venue } from '../../core/model';
import { useAuth, useQuery, useSettings } from '../../core/react';
import { addDays, formatShortDate, formatTime, weekdayOf, type ScheduledSession } from '../../core/schedule';
import { fileSlug, isISODate, localISODate } from '../../core/text';
import { termsByTime } from '../../core/termOrder';
import { CheckboxField, Notice, PageHeader, SelectField, TableBox } from '../../ui';
import { CalendarButton, CalendarHelp } from '../../ui/CalendarButton';
import { offeringLabel } from './offerings/actions';
import { defaultTermId, seesOnlyOwnOfferings, TERM_ALL, visibleOfferings } from './offerings/shared';
import { addMonths, meetingsBetween, monthWeeks, visibleRange, type View } from './schedule/calendar';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function venueName(v: Venue | undefined): string {
  return v ? (v.room ? `${v.name}, ${v.room}` : v.name) : '';
}

function timeOf(o: Offering): string {
  if (o.schedule.kind === 'tba' || !o.schedule.start) return 'Time to be announced';
  return o.schedule.end ? `${formatTime(o.schedule.start)}–${formatTime(o.schedule.end)}` : formatTime(o.schedule.start);
}

function rangeTitle(view: View, anchor: string, from: string, to: string): string {
  if (view === 'month') {
    const [y, m] = anchor.split('-').map(Number);
    return `${MONTHS[m - 1]} ${y}`;
  }
  return `Week of ${formatShortDate(from)} to ${formatShortDate(to)}`;
}

export default function Schedule() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const settingsQ = useSettings();
  const termsQ = useQuery('terms');
  const offeringsQ = useQuery('offerings');
  const venuesQ = useQuery('venues');
  const presentersQ = useQuery('presenters');
  const offQ = useQuery('sessions', { where: { held: false } });
  const settings = settingsQ.data;
  const weekStartsOn = settings?.weekStartsOn ?? 0;
  const today = localISODate();

  const startDate = params.get('date');
  const [anchor, setAnchor] = useState(startDate && isISODate(startDate) ? startDate : today);
  const [view, setView] = useState<View>(params.get('view') === 'month' ? 'month' : 'week');
  const [termChoice, setTermChoice] = useState<string | null>(null);
  const [includeDrafts, setIncludeDrafts] = useState(false);

  const terms = useMemo(() => termsByTime(termsQ.data), [termsQ.data]);
  const termValue = termChoice ?? defaultTermId(settings, terms) ?? TERM_ALL;
  const presenterNames = useMemo(() => new Map(presentersQ.data.map(p => [p.id, p.name])), [presentersQ.data]);
  const calledOff = useMemo(() => new Set(offQ.data.map(s => `${s.offeringId}|${s.date}`)), [offQ.data]);
  const venues = useMemo(() => new Map<ID, Venue>(venuesQ.data.map(v => [v.id, v])), [venuesQ.data]);

  const offerings = useMemo(
    () => visibleOfferings(offeringsQ.data, user).filter(o => termValue === TERM_ALL || o.termId === termValue),
    [offeringsQ.data, user, termValue],
  );
  const { from, to } = visibleRange(view, anchor, weekStartsOn);
  const meetings = useMemo(() => meetingsBetween(offerings, from, to, includeDrafts), [offerings, from, to, includeDrafts]);
  const conflicts = useMemo(
    () => roomConflicts(offerings, { from, to, statuses: includeDrafts ? ['published', 'draft'] : ['published'] }),
    [offerings, from, to, includeDrafts],
  );
  const clashing = useMemo(() => {
    const s = new Set<string>();
    for (const c of conflicts) { s.add(`${c.date}|${c.first.id}`); s.add(`${c.date}|${c.second.id}`); }
    return s;
  }, [conflicts]);
  const byDay = useMemo(() => {
    const m = new Map<string, ScheduledSession[]>();
    for (const s of meetings) { const list = m.get(s.date); if (list) list.push(s); else m.set(s.date, [s]); }
    return m;
  }, [meetings]);

  const chooseTerm = (id: string) => {
    setTermChoice(id);
    const t = terms.find(x => x.id === id);
    if (t?.startDate && (today < t.startDate || (t.endDate && today > t.endDate))) setAnchor(t.startDate);
  };
  const step = (n: number) => setAnchor(a => (view === 'week' ? addDays(a, 7 * n) : addMonths(a, n)));
  const title = rangeTitle(view, anchor, from, to);
  const unit = view === 'week' ? 'week' : 'month';
  const termName = termValue === TERM_ALL ? 'All terms' : terms.find(t => t.id === termValue)?.name ?? '';
  // For the calendar on somebody's own phone: every meeting to come, not only those on the screen.
  const forFile = useMemo(() => offerings.filter(o => o.status === 'published' || (includeDrafts && o.status === 'draft')).map(o => ({
    id: o.id, number: o.number, title: o.status === 'draft' ? `${o.title} (draft)` : o.title, schedule: o.schedule,
    place: (o.venueId && venueName(venues.get(o.venueId))) || o.locationNote, presenters: o.presenterIds.map(id => presenterNames.get(id) ?? '').filter(Boolean),
  })), [offerings, includeDrafts, venues, presenterNames]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Schedule"
        description="Every meeting of every offering, by week or by month. Room clashes are shown in red."
        actions={(
          <>
            <CalendarButton label="Calendar file" offerings={forFile} name={[settings?.org.name, termName].filter(Boolean).join(': ')} fileName={`schedule-${fileSlug(termName, 'all')}`}
              timeZone={settings?.timezone} calledOff={calledOff} from={today} />
            <button type="button" className="btn-secondary" onClick={() => window.print()}><Printer className="w-5 h-5" aria-hidden="true" />Print</button>
          </>
        )}
      />
      <div className="hidden print:block">
        <h1 className="text-2xl font-bold">{settings?.org.name ? `${settings.org.name}: ` : ''}Schedule</h1>
        <p className="text-lg">{title} · {termName}</p>
      </div>

      {seesOnlyOwnOfferings(user) && <Notice>You are seeing only the offerings you present.</Notice>}

      <div className="card grid grid-cols-1 sm:grid-cols-3 gap-4 items-end print:hidden">
        <SelectField label="Term" value={termValue} onChange={e => chooseTerm(e.target.value)}>
          {terms.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          <option value={TERM_ALL}>All terms</option>
        </SelectField>
        <div role="radiogroup" aria-label="Show" className="flex gap-2">
          {(['week', 'month'] as const).map(v => (
            <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)}
              className={view === v ? 'btn-primary flex-1' : 'btn-secondary flex-1'}>
              {v === 'week' ? 'Week' : 'Month'}
            </button>
          ))}
        </div>
        <div className="pb-2">
          <CheckboxField label="Include drafts" checked={includeDrafts} onChange={e => setIncludeDrafts(e.target.checked)} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <button type="button" className="btn-secondary" onClick={() => step(-1)}><ChevronLeft className="w-5 h-5" aria-hidden="true" />Previous {unit}</button>
        <button type="button" className="btn-secondary" onClick={() => setAnchor(today)}>This {unit}</button>
        <button type="button" className="btn-secondary" onClick={() => step(1)}>Next {unit}<ChevronRight className="w-5 h-5" aria-hidden="true" /></button>
      </div>
      <CalendarHelp className="text-base print:hidden" />
      <h2 className="text-xl font-bold text-gray-900 print:hidden" aria-live="polite">{title}</h2>

      {offeringsQ.error && <Notice tone="danger" title="The offerings could not be loaded.">{offeringsQ.error}</Notice>}

      {conflicts.length > 0 && <ConflictList conflicts={conflicts} venues={venues} />}

      {offeringsQ.loading ? (
        <p role="status" className="text-base">Loading the schedule…</p>
      ) : view === 'week' ? (
        <WeekView from={from} byDay={byDay} venues={venues} clashing={clashing} today={today} />
      ) : (
        <MonthView anchor={anchor} weekStartsOn={weekStartsOn} byDay={byDay} clashing={clashing} today={today} />
      )}
      {!offeringsQ.loading && meetings.length === 0 && (
        <p className="text-base text-gray-800">No meetings this {unit}{includeDrafts ? '' : ' (drafts are not shown)'}.</p>
      )}
    </div>
  );
}

function ConflictList({ conflicts, venues }: { conflicts: RoomConflict[]; venues: Map<ID, Venue> }) {
  return (
    <div role="alert" className="border-2 border-red-500 bg-red-50 text-red-950 rounded-xl px-4 py-3 text-base">
      <p className="font-semibold flex items-center gap-2">
        <AlertTriangle className="w-5 h-5" aria-hidden="true" />
        {conflicts.length === 1 ? 'One room clash' : `${conflicts.length} room clashes`}: two offerings in the same room at the same time
      </p>
      <ul className="list-disc pl-6 mt-1 space-y-1">
        {conflicts.map(c => (
          <li key={`${c.date}-${c.first.id}-${c.second.id}`}>
            {WEEKDAYS[weekdayOf(c.date)]}, {formatShortDate(c.date)}, {formatTime(c.overlapStart)}–{formatTime(c.overlapEnd)},
            {' '}{venueName(venues.get(c.venueId)) || 'the same venue'}: {offeringLabel(c.first)} and {offeringLabel(c.second)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Meeting({ s, venues, clash }: { s: ScheduledSession; venues?: Map<ID, Venue>; clash: boolean }) {
  const o = s.offering;
  const where = venues ? venueName(venues.get(o.venueId ?? '')) || o.locationNote || '' : '';
  return (
    <li className={`rounded-lg border px-3 py-2 ${clash ? 'border-red-500 bg-red-50' : 'border-gray-300 bg-white'}`}>
      <p className="text-base font-semibold text-gray-900">{timeOf(o)}</p>
      <p className="text-base text-gray-900">{offeringLabel(o)}{o.status === 'draft' && <span className="text-gray-700"> (draft)</span>}</p>
      {where && <p className="text-base text-gray-800">{where}</p>}
      {clash && <p className="text-base font-semibold text-red-800">Room clash</p>}
    </li>
  );
}

function WeekView({ from, byDay, venues, clashing, today }: {
  from: string; byDay: Map<string, ScheduledSession[]>; venues: Map<ID, Venue>; clashing: Set<string>; today: string;
}) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  return (
    <ol className="space-y-3" aria-label="Days of the week">
      {days.map(d => {
        const list = byDay.get(d) ?? [];
        return (
          <li key={d} className={`card break-inside-avoid ${d === today ? 'ring-2 ring-blue-600' : ''}`}>
            <h3 className="text-lg font-bold text-gray-900">
              {WEEKDAYS[weekdayOf(d)]}, {formatShortDate(d)}{d === today && <span className="font-normal text-blue-800"> (today)</span>}
            </h3>
            {list.length === 0 ? (
              <p className="text-base text-gray-700">No meetings.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {list.map(s => <Meeting key={`${s.offering.id}-${d}`} s={s} venues={venues} clash={clashing.has(`${d}|${s.offering.id}`)} />)}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function MonthView({ anchor, weekStartsOn, byDay, clashing, today }: {
  anchor: string; weekStartsOn: 0 | 1; byDay: Map<string, ScheduledSession[]>; clashing: Set<string>; today: string;
}) {
  const weeks = monthWeeks(anchor, weekStartsOn);
  const month = anchor.slice(0, 7);
  const heads = Array.from({ length: 7 }, (_, i) => WEEKDAYS[(i + weekStartsOn) % 7]);
  return (
    <TableBox className="card p-0" data-calendar data-nothing={byDay.size === 0 ? '' : undefined}>
      <table className="w-full table-fixed min-w-[54rem] border-collapse">
        <caption className="sr-only">Meetings by day</caption>
        <thead>
          <tr>{heads.map(h => <th key={h} scope="col" className="text-left text-base font-semibold text-gray-800 px-2 py-2 border-b border-gray-300">{h}</th>)}</tr>
        </thead>
        <tbody>
          {weeks.map(week => (
            <tr key={week[0]}>
              {week.map(d => {
                const list = byDay.get(d) ?? [];
                const other = d.slice(0, 7) !== month;
                return (
                  <td key={d} data-empty={list.length === 0 ? '' : undefined} className={`align-top border border-gray-200 p-1 h-28 ${other ? 'bg-gray-50' : ''} ${d === today ? 'outline outline-2 outline-blue-600' : ''}`}>
                    <p className={`text-base font-semibold ${other ? 'text-gray-600' : 'text-gray-900'}`}>
                      <span className="sr-only">{formatShortDate(d)}</span><span aria-hidden="true">{Number(d.slice(8))}</span>
                    </p>
                    {list.length > 0 && (
                      <ul className="space-y-1">
                        {list.map(s => {
                          const clash = clashing.has(`${d}|${s.offering.id}`);
                          const start = s.offering.schedule.kind !== 'tba' && s.offering.schedule.start ? formatTime(s.offering.schedule.start) : '';
                          return (
                            <li key={s.offering.id} className={`text-base leading-snug rounded px-1 ${clash ? 'bg-red-100 text-red-950 font-semibold' : 'text-gray-900'}`}>
                              {start && <span className="tabular-nums">{start} </span>}{offeringLabel(s.offering)}
                              {clash && <span className="sr-only"> (room clash)</span>}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </TableBox>
  );
}
