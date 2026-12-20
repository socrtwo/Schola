import { describe, expect, it } from 'vitest';
import { ASSUMED_LENGTH_MINUTES, clockMinutes, conflictsFor, roomConflicts } from '../../src/core/conflicts';
import type { Offering, Schedule } from '../../src/core/model';
import { offering as offeringFactory } from '../helpers/factories';

const base = { createdAt: '', updatedAt: '', version: 1 };
const single = (date: string, start: string | null, end: string | null): Schedule => ({ kind: 'single', date, start, end });
const mk = (id: string, over: Partial<Offering> = {}): Offering =>
  ({ ...base, ...offeringFactory(), id, number: id, title: `Offering ${id}`, venueId: 'room-a', ...over } as Offering);

describe('roomConflicts', () => {
  it('finds two offerings in the same room at overlapping times', () => {
    const a = mk('101', { schedule: single('2026-09-08', '10:00', '12:00') });
    const b = mk('102', { schedule: single('2026-09-08', '11:00', '13:00') });
    const got = roomConflicts([b, a]);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ venueId: 'room-a', date: '2026-09-08', overlapStart: '11:00', overlapEnd: '12:00' });
    expect([got[0].first.id, got[0].second.id]).toEqual(['101', '102']);
  });

  it('ignores different rooms, different days, back-to-back meetings and TBA', () => {
    const a = mk('101', { schedule: single('2026-09-08', '10:00', '12:00') });
    expect(roomConflicts([a, mk('102', { venueId: 'room-b', schedule: single('2026-09-08', '10:00', '12:00') })])).toEqual([]);
    expect(roomConflicts([a, mk('103', { schedule: single('2026-09-09', '10:00', '12:00') })])).toEqual([]);
    expect(roomConflicts([a, mk('104', { schedule: single('2026-09-08', '12:00', '13:00') })])).toEqual([]);
    expect(roomConflicts([a, mk('105', { schedule: { kind: 'tba' } })])).toEqual([]);
    expect(roomConflicts([a, mk('106', { venueId: null, schedule: single('2026-09-08', '10:00', '12:00') })])).toEqual([]);
  });

  it('ignores meetings without a start time and assumes an hour when the end is missing', () => {
    const a = mk('101', { schedule: single('2026-09-08', '10:00', null) });
    expect(roomConflicts([a, mk('102', { schedule: single('2026-09-08', null, null) })])).toEqual([]);
    expect(ASSUMED_LENGTH_MINUTES).toBe(60);
    expect(roomConflicts([a, mk('103', { schedule: single('2026-09-08', '11:00', '12:00') })])).toEqual([]);
    const clash = roomConflicts([a, mk('104', { schedule: single('2026-09-08', '10:30', '12:00') })]);
    expect(clash.map(c => `${c.overlapStart}-${c.overlapEnd}`)).toEqual(['10:30-11:00']);
  });

  it('checks every meeting of repeating courses, within a date range', () => {
    const course = mk('150', {
      schedule: { kind: 'weekly', firstDate: '2026-09-08', everyNWeeks: 1, count: 6, until: null, skipDates: [], start: '10:00', end: '12:00' },
    });
    const lecture = mk('101', { schedule: { kind: 'dates', dates: ['2026-09-15', '2026-09-29', '2026-10-01'], start: '11:30', end: '12:30' } });
    expect(roomConflicts([course, lecture]).map(c => c.date)).toEqual(['2026-09-15', '2026-09-29']);
    expect(roomConflicts([course, lecture], { from: '2026-09-20', to: '2026-09-30' }).map(c => c.date)).toEqual(['2026-09-29']);
  });

  it('leaves out cancelled and archived offerings unless asked', () => {
    const a = mk('101', { schedule: single('2026-09-08', '10:00', '12:00') });
    const b = mk('102', { status: 'cancelled', schedule: single('2026-09-08', '10:00', '12:00') });
    const c = mk('103', { status: 'draft', schedule: single('2026-09-08', '11:00', '12:00') });
    expect(roomConflicts([a, b, c]).map(x => `${x.first.id}/${x.second.id}`)).toEqual(['101/103']);
    expect(roomConflicts([a, b], { statuses: ['published', 'cancelled'] })).toHaveLength(1);
  });

  it('reports every overlapping pair when three share a room', () => {
    const offs = ['101', '102', '103'].map(id => mk(id, { schedule: single('2026-09-08', '10:00', '11:00') }));
    expect(roomConflicts(offs).map(c => `${c.first.id}/${c.second.id}`)).toEqual(['101/102', '101/103', '102/103']);
  });

  it('conflictsFor checks one offering (even an unsaved draft) against the rest', () => {
    const others = [mk('101', { schedule: single('2026-09-08', '10:00', '12:00') }), mk('102', { schedule: single('2026-09-09', '10:00', '12:00') })];
    const candidate = mk('new', { status: 'cancelled', schedule: single('2026-09-08', '09:00', '10:30') });
    expect(conflictsFor(candidate, others).map(c => c.first.id === 'new' ? c.second.id : c.first.id)).toEqual(['101']);
  });

  it('reads clock times', () => {
    expect(clockMinutes('09:30')).toBe(570);
    expect(clockMinutes('24:00')).toBeNull();
    expect(clockMinutes(null)).toBeNull();
  });
});
