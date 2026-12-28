/** Calendar files: read back line by line, as a calendar program does. */
import { describe, expect, it } from 'vitest';
import { calendarFile, meetingCount, schoolTime, type CalendarOffering } from '../../src/core/calendar';

const NOW = new Date('2026-12-28T15:00:00.000Z');
const weekly: CalendarOffering = {
  id: 'o1', number: '101', title: 'Rocks, rivers; and “more”', place: 'Birch Hall, Room 2', presenters: ['Ana Example', 'Bo Example'],
  schedule: { kind: 'weekly', firstDate: '2027-03-01', weekdays: [1], count: 4, until: null, skipDates: ['2027-03-08'], start: '10:00', end: '11:30' } as never,
};
const single = (over: object = {}): CalendarOffering => ({ id: 'o2', number: '102', title: 'Concert', schedule: { kind: 'single', date: '2027-01-15', start: '19:00', end: null, ...over } as never });
const options = { name: 'Example School', timeZone: 'America/New_York', now: NOW };

/** Unfolds the lines and lists each entry's properties. */
function read(file: string): Record<string, string>[] {
  return file.replace(/\r\n /g, '').split('BEGIN:VEVENT\r\n').slice(1).map(e => Object.fromEntries(
    e.split('END:VEVENT')[0].trim().split('\r\n').map(l => { const i = l.indexOf(':'); return [l.slice(0, i), l.slice(i + 1)]; })));
}

describe('a calendar file', () => {
  it('has one entry for each meeting, in universal time on both sides of the change of the clocks', () => {
    const events = read(calendarFile([weekly], options));
    // The clocks go forward on March 14, 2027.
    expect(events.map(e => e.DTSTART)).toEqual(['20270301T150000Z', '20270315T140000Z', '20270322T140000Z', '20270329T140000Z']);
    expect(events[0].DTEND).toBe('20270301T163000Z');
    expect(new Set(events.map(e => e.UID)).size).toBe(4);
    expect(events[0]).toMatchObject({ SUMMARY: 'Rocks\\, rivers\\; and “more”', LOCATION: 'Birch Hall\\, Room 2', DESCRIPTION: 'With Ana Example and Bo Example\\nMeeting 1 of 4', DTSTAMP: '20261228T150000Z' });
  });

  it('leaves out meetings that are over or called off', () => {
    const opts = { ...options, from: '2027-03-15', calledOff: new Set(['o1|2027-03-22']) };
    expect(read(calendarFile([weekly], opts)).map(e => e.DTSTART.slice(0, 8))).toEqual(['20270315', '20270329']);
    expect(meetingCount([weekly], opts)).toBe(2);
    expect(meetingCount([{ ...weekly, schedule: { kind: 'tba' } }], {})).toBe(0);
  });

  it('writes a day without a time as a whole day, and says when the end is a guess', () => {
    expect(read(calendarFile([single({ start: null })], options))[0]).toMatchObject({ 'DTSTART;VALUE=DATE': '20270115', 'DTEND;VALUE=DATE': '20270116' });
    const late = read(calendarFile([single({ start: '23:30' })], options))[0];
    expect([late.DTSTART, late.DTEND]).toEqual(['20270116T043000Z', '20270116T053000Z']);
    expect(late.DESCRIPTION).toContain('one hour is assumed');
  });

  it('keeps the clock time when the time zone is not known', () => {
    for (const timeZone of [undefined, null, 'Nowhere/Land']) expect(read(calendarFile([single()], { ...options, timeZone }))[0].DTSTART).toBe('20270115T190000');
    expect(schoolTime('2027-07-01', 9 * 60, 'America/Los_Angeles')?.toISOString()).toBe('2027-07-01T16:00:00.000Z');
  });

  it('ends its lines as the format asks and keeps them within 75 bytes, without breaking a letter', () => {
    const file = calendarFile([{ ...single(), title: 'Éé — ü'.repeat(40) }], options);
    expect(file.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(file.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(file.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    for (const l of file.split('\r\n')) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(read(file)[0].SUMMARY).toBe('Éé — ü'.repeat(40));
  });
});
