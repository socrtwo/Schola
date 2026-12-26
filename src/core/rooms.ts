/** Room setups: what each meeting's room needs, for the people who prepare it. */
import type { ISODate, ISOTime, Offering, RoomLayout, RoomSetup, SessionLog, Venue } from './model';
import { sessionsBetween } from './schedule';

export const LAYOUT_LABELS: Record<RoomLayout, string> = {
  rows: 'Rows of chairs', classroom: 'Chairs at tables, facing front', tables: 'Round tables', 'u-shape': 'Tables in a U',
  circle: 'Circle of chairs', open: 'Open floor', other: 'Other (see instructions)',
};
export const SETUP_STATUS_LABELS: Record<RoomSetup['status'], string> = {
  planned: 'Written down', asked: 'Housekeeping asked', confirmed: 'Confirmed',
};
/** Offered as tick-boxes; anything else can be typed. */
export const COMMON_EQUIPMENT = ['Projector and screen', 'Microphone', 'Sound system', 'Laptop', 'Hearing loop', 'Piano', 'Lectern', 'Whiteboard'] as const;

export function describeSetup(s: RoomSetup | null | undefined): string {
  if (!s) return '';
  return [
    LAYOUT_LABELS[s.layout] ?? s.layout, s.chairs !== null && `${s.chairs} ${s.chairs === 1 ? 'chair' : 'chairs'}`, s.tables !== null && `${s.tables} ${s.tables === 1 ? 'table' : 'tables'}`, ...s.equipment, s.instructions,
  ].filter(Boolean).join('; ');
}

export interface RoomUse { offering: Offering; date: ISODate; start: ISOTime | null; end: ISOTime | null; venueName: string; setup: RoomSetup | null; calledOff: boolean }

/** Every meeting of the published offerings between two days, with what its room needs. */
export function roomUses(
  offerings: readonly Offering[], venues: readonly Venue[], sessions: readonly Pick<SessionLog, 'offeringId' | 'date' | 'held'>[], from: ISODate, to: ISODate,
): RoomUse[] {
  const off = new Set(sessions.filter(s => !s.held).map(s => `${s.offeringId}|${s.date}`));
  const names = new Map(venues.map(v => [v.id, [v.name, v.room].filter(Boolean).join(', ')]));
  return sessionsBetween(offerings, from, to).map(({ offering: o, date }) => ({
    offering: o, date,
    start: 'start' in o.schedule ? o.schedule.start : null, end: 'end' in o.schedule ? o.schedule.end : null,
    venueName: (o.venueId && names.get(o.venueId)) || o.locationNote || 'No room chosen', setup: o.setup ?? null, calledOff: off.has(`${o.id}|${date}`),
  }));
}
