/**
 * Dashboard tiles. Each tile loads only what it shows, and the dashboard
 * renders a tile only for people allowed to see its figures.
 */
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, Armchair, ScrollText, Users, Wallet } from 'lucide-react';
import type { ID, Offering } from '../../../core/model';
import { formatCents } from '../../../core/money';
import { useQuery } from '../../../core/react';
import { formatShortDate, formatTime, sessionsBetween, weekContaining, weekdayOf } from '../../../core/schedule';
import { Stat } from '../../../ui';
import { offeringLabel } from '../offerings/actions';
import { moneyReceived, seatStats } from './stats';

const LINK = 'inline-flex items-center gap-1.5 min-h-[44px] font-semibold text-blue-800 underline underline-offset-2 hover:text-blue-950 rounded';
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function GoLink({ to, children }: { to: string; children: string }) {
  return <Link to={to} className={LINK}>{children}<ArrowRight className="w-4 h-4" aria-hidden="true" /></Link>;
}

function Unavailable({ label, error }: { label: string; error: string }) {
  return <Stat label={label} value="—" hint={<span role="alert">Could not be loaded: {error}</span>} />;
}

/** Registrations in the term (not counting cancelled ones). */
export function RegistrationsTile({ termId }: { termId: ID | null }) {
  const q = useQuery('registrations', termId ? { where: { termId } } : undefined);
  if (q.error) return <Unavailable label="Registrations" error={q.error} />;
  const n = q.data.filter(r => r.status !== 'cancelled').length;
  return (
    <Stat label="Registrations" value={q.loading ? '…' : n} icon={<ScrollText className="w-6 h-6" />}
      hint={<GoLink to="/admin/registrations">See registrations</GoLink>} />
  );
}

/** Seats filled vs seats available, and offerings that are full or have a waiting list. */
export function SeatsTiles({ offerings }: { offerings: readonly Offering[] }) {
  const ids = offerings.map(o => o.id);
  const q = useQuery('enrollments', { where: { offeringId: { in: ids } } });
  if (q.error) return <Unavailable label="Seats filled" error={q.error} />;
  const s = seatStats(offerings, q.data);
  const pct = s.capacity > 0 ? Math.round((s.filled / s.capacity) * 100) : null;
  return (
    <>
      <Stat
        label="Seats filled"
        icon={<Armchair className="w-6 h-6" />}
        value={q.loading ? '…' : s.capacity > 0 ? `${s.filled} of ${s.capacity}` : s.enrolledNoLimit}
        hint={q.loading ? undefined : (
          <>
            {pct !== null && <span className="block">{pct}% of the places in offerings with a limit.</span>}
            {s.enrolledNoLimit > 0 && s.capacity > 0 && <span className="block">Plus {s.enrolledNoLimit} in offerings with no limit.</span>}
            {s.capacity === 0 && <span className="block">People enrolled (no offering has a limit).</span>}
          </>
        )}
      />
      <Stat
        label="Full offerings"
        icon={<Users className="w-6 h-6" />}
        value={q.loading ? '…' : s.full}
        hint={q.loading ? undefined : (
          <>
            <span className="block">
              {s.withWaitlist === 0 ? 'Nobody is on a waiting list.'
                : `${s.withWaitlist} offering${s.withWaitlist === 1 ? ' has' : 's have'} a waiting list (${s.waitlisted} ${s.waitlisted === 1 ? 'person' : 'people'}).`}
            </span>
            <GoLink to="/admin/offerings">See offerings</GoLink>
          </>
        )}
      />
    </>
  );
}

/** This week's meetings, including each meeting of repeating courses. */
export function WeekTile({ offerings, today, weekStartsOn }: { offerings: readonly Offering[]; today: string; weekStartsOn: 0 | 1 }) {
  const week = weekContaining(today, weekStartsOn);
  const meetings = sessionsBetween(offerings, week.start, week.end);
  const shown = meetings.slice(0, 6);
  return (
    <section className="card sm:col-span-2" aria-labelledby="dash-week">
      <div className="flex items-start gap-4">
        <div className="shrink-0 rounded-xl bg-blue-50 text-blue-800 p-3" aria-hidden="true"><CalendarDays className="w-6 h-6" /></div>
        <div className="min-w-0 flex-1">
          <h2 id="dash-week" className="text-base font-medium text-gray-700">This week&rsquo;s meetings</h2>
          <p className="text-2xl font-bold text-gray-900 tabular-nums">{meetings.length}</p>
          <p className="text-base text-gray-700">{formatShortDate(week.start)} to {formatShortDate(week.end)}</p>
          {shown.length > 0 && (
            <ul className="mt-2 space-y-1 text-base text-gray-900">
              {shown.map(m => {
                const s = m.offering.schedule;
                const time = s.kind !== 'tba' && s.start ? `, ${formatTime(s.start)}` : '';
                return <li key={`${m.offering.id}-${m.date}`}>{WEEKDAYS[weekdayOf(m.date)]} {formatShortDate(m.date).replace(/, \d{4}$/, '')}{time}: {offeringLabel(m.offering)}</li>;
              })}
            </ul>
          )}
          {meetings.length > shown.length && <p className="text-base text-gray-800">…and {meetings.length - shown.length} more.</p>}
          <GoLink to={`/admin/schedule?date=${today}`}>Open the schedule</GoLink>
        </div>
      </div>
    </section>
  );
}

/** Money received in the term (refunds subtracted). Shown only with payments.view. */
export function MoneyTile({ termId }: { termId: ID | null }) {
  const q = useQuery('payments', termId ? { where: { termId } } : undefined);
  if (q.error) return <Unavailable label="Money received" error={q.error} />;
  return (
    <Stat label="Money received" icon={<Wallet className="w-6 h-6" />} value={q.loading ? '…' : formatCents(moneyReceived(q.data))}
      hint={<GoLink to="/admin/payments">See payments</GoLink>} />
  );
}
