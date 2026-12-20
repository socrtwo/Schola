/** Read-only view of an offering, for people who may look but not change it. */
import type { Host, Offering, Presenter, Settings, Term, Venue } from '../../../core/model';
import { formatCents } from '../../../core/money';
import { describeSchedule, sessionDates } from '../../../core/schedule';
import { Modal } from '../../../ui';
import { offeringLabel } from './actions';
import { dayAndDate } from './ScheduleEditor';
import { kindLabel, STATUS_SHORT } from './shared';

export function OfferingDetails({ offering: o, settings, terms, presenters, hosts, venues, enrolled, onClose }: {
  offering: Offering;
  settings: Settings | null;
  terms: readonly Term[];
  presenters: readonly Presenter[];
  hosts: readonly Host[];
  venues: readonly Venue[];
  enrolled: number | null;
  onClose: () => void;
}) {
  const venue = venues.find(v => v.id === o.venueId);
  const rows: [string, string][] = [
    ['Term', terms.find(t => t.id === o.termId)?.name ?? 'Not in a term'],
    ['Kind', kindLabel(o.kind, settings?.offeringKinds)],
    ['Category', o.category || '—'],
    ['Status', STATUS_SHORT[o.status]],
    ['Presenters', o.presenterIds.map(id => presenters.find(p => p.id === id)?.name).filter(Boolean).join(', ') || '—'],
    ['Host', hosts.find(h => h.id === o.hostId)?.name ?? '—'],
    ['Venue', venue ? `${venue.name}${venue.room ? `, ${venue.room}` : ''}` : '—'],
    ['When', describeSchedule(o.schedule)],
    ['Enrolled', `${enrolled ?? '—'}${o.capacity === null ? ' (no limit)' : ` of ${o.capacity}`}`],
    ['Fee', formatCents(o.feeCents) + (o.memberFeeCents !== null ? `, members ${formatCents(o.memberFeeCents)}` : '')],
    ['At the door', o.doorPriceCents === null ? 'No door admission' : formatCents(o.doorPriceCents)],
  ];
  if (o.locationNote) rows.splice(7, 0, ['Where to go', o.locationNote]);
  const dates = sessionDates(o.schedule);
  return (
    <Modal title={offeringLabel(o)} onClose={onClose} size="lg" footer={<button type="button" className="btn-primary" onClick={onClose}>Close</button>}>
      <div className="space-y-4 text-base">
        {o.subtitle && <p className="text-lg text-gray-900">{o.subtitle}</p>}
        <dl className="grid grid-cols-1 sm:grid-cols-[12rem_1fr] gap-x-4 gap-y-2">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="font-semibold text-gray-900">{k}</dt>
              <dd className="text-gray-900">{v}</dd>
            </div>
          ))}
        </dl>
        {o.description && <p className="whitespace-pre-line text-gray-900">{o.description}</p>}
        {dates.length > 1 && (
          <div>
            <p className="font-semibold text-gray-900">Meeting dates</p>
            <ol className="list-decimal list-inside grid grid-cols-1 sm:grid-cols-2 gap-x-4">
              {dates.map(d => <li key={d}>{dayAndDate(d)}</li>)}
            </ol>
          </div>
        )}
      </div>
    </Modal>
  );
}
