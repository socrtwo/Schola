import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '../../src/core/roles';
import type { DataStore } from '../../src/core/store';
import Schedule from '../../src/pages/admin/Schedule';
import { offering } from '../helpers/factories';
import { captureDownloads } from '../publicity/helpers';
import { renderAs } from './render';
import { seedProgram, type ProgramSeed } from './seed';

afterEach(() => { cleanup(); vi.useRealTimers(); });

async function withClash(s: DataStore): Promise<ProgramSeed> {
  const seed = await seedProgram(s);
  await s.collection('offerings').insert(offering({
    termId: seed.fall.id, number: '102', title: 'Poetry Morning', kind: 'lecture', venueId: seed.roomA.id,
    schedule: { kind: 'single', date: '2026-09-15', start: '11:00', end: '12:30' },
  }));
  await s.collection('offerings').insert(offering({
    termId: seed.fall.id, number: '103', title: 'Draft Talk', kind: 'lecture', status: 'draft',
    schedule: { kind: 'single', date: '2026-09-09', start: '09:00', end: '10:00' },
  }));
  return seed;
}

async function open(route: string, roles: Role[] = ['program-chair'], user?: (s: ProgramSeed) => { presenterId: string }) {
  const out = await renderAs<ProgramSeed>(<Schedule />, { roles, seed: withClash, route, user });
  await screen.findByRole('heading', { level: 2, name: /Week of|2026|2027/ });
  return out;
}

const day = (name: string) => screen.getByRole('heading', { level: 3, name: new RegExp(`^${name}`) }).closest('li') as HTMLElement;

describe('Schedule', () => {
  it('shows a week of meetings, including each meeting of a course', async () => {
    await open('/?date=2026-09-08');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Week of Sep 6, 2026 to Sep 12, 2026');
    expect(within(day('Tuesday, Sep 8, 2026')).getByText('150 “Painting for Beginners”')).toBeTruthy();
    expect(within(day('Tuesday, Sep 8, 2026')).getByText('10:00 AM–12:00 PM')).toBeTruthy();
    expect(within(day('Tuesday, Sep 8, 2026')).getByText('Community Hall, Room A')).toBeTruthy();
    expect(within(day('Thursday, Sep 10, 2026')).getByText('101 “Birds of the Valley”')).toBeTruthy();
    expect(within(day('Monday, Sep 7, 2026')).getByText('No meetings.')).toBeTruthy();
    expect(screen.queryByText(/Draft Talk/)).toBeNull();
  });

  it('warns about a room clash in the week shown', async () => {
    const user = userEvent.setup();
    await open('/?date=2026-09-08');
    expect(screen.queryByText(/One room clash/)).toBeNull();
    await user.click(screen.getByRole('button', { name: /Next week/ }));
    const alert = screen.getByText(/One room clash/).closest('[role="alert"]') as HTMLElement;
    expect(alert.textContent).toContain('One room clash');
    expect(alert.textContent).toContain('Tuesday, Sep 15, 2026, 11:00 AM–12:00 PM, Community Hall, Room A: 150 “Painting for Beginners” and 102 “Poetry Morning”');
    expect(within(day('Tuesday, Sep 15, 2026')).getAllByText('Room clash')).toHaveLength(2);
  });

  it('shows drafts only when asked', async () => {
    const user = userEvent.setup();
    await open('/?date=2026-09-08');
    await user.click(screen.getByLabelText('Include drafts'));
    expect(within(day('Wednesday, Sep 9, 2026')).getByText(/Draft Talk/)).toBeTruthy();
    expect(within(day('Wednesday, Sep 9, 2026')).getByText('(draft)')).toBeTruthy();
  });

  it('shows a month and moves between months', async () => {
    const user = userEvent.setup();
    await open('/?date=2026-09-08&view=month');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('September 2026');
    const table = screen.getByRole('table');
    expect(within(table).getAllByText(/Painting for Beginners/)).toHaveLength(4); // Sep 8, 15, 22, 29
    expect(within(table).getByText(/Birds of the Valley/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Next month/ }));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('October 2026');
    // Oct 6 and Oct 13 in October; Sep 29 is also in the first row of the October grid.
    expect(within(screen.getByRole('table')).getAllByText(/Painting for Beginners/)).toHaveLength(3);
    await user.click(screen.getByRole('radio', { name: 'Week' }));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toMatch(/^Week of Oct 4, 2026/);
  });

  it('filters by term and jumps to the term\'s first week', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 20, 12, 0));
    const user = userEvent.setup();
    await open('/?date=2026-09-08');
    await user.selectOptions(screen.getByLabelText('Term'), 'Spring 2027');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Week of Jan 10, 2027 to Jan 16, 2027');
    expect(screen.getByText('No meetings this week (drafts are not shown).')).toBeTruthy();
  });

  it('shows a presenter only their own meetings', async () => {
    await open('/?date=2026-09-08', ['presenter'], s => ({ presenterId: s.lee.id }));
    expect(screen.getByText('101 “Birds of the Valley”')).toBeTruthy();
    expect(screen.queryByText('150 “Painting for Beginners”')).toBeNull();
  });

  it('prints', async () => {
    const user = userEvent.setup();
    const print = vi.fn();
    window.print = print;
    await open('/?date=2026-09-08');
    await user.click(screen.getByRole('button', { name: 'Print' }));
    expect(print).toHaveBeenCalled();
  });
});

describe('the schedule as a calendar file', () => {
  it('holds every published meeting to come, with its place, but none that was called off', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-09T12:00:00'));
    const captured = captureDownloads();
    try {
      const { store, seeded } = await open('/?date=2026-09-08');
      await store.collection('sessions').insert({ offeringId: seeded.painting.id, date: '2026-09-15', held: false, walkInCount: 0 } as never);
      await screen.findByRole('button', { name: 'Calendar file' });
      const read = async () => {
        captured.files.length = 0;
        await userEvent.setup().click(screen.getByRole('button', { name: 'Calendar file' }));
        await waitFor(() => expect(captured.files).toHaveLength(1));
        return (await captured.files[0].text()).replace(/\r\n /g, '');
      };
      let file = '';
      await waitFor(async () => { file = await read(); expect(file).not.toMatch(/DTSTART:20260915T1[04]0000Z?\r\n[^]*?SUMMARY:Painting/); });
      expect(captured.files[0].name).toBe('schedule-Fall-2026.ics');
      expect(file).toContain('SUMMARY:Birds of the Valley');
      expect(file).toContain('SUMMARY:Poetry Morning');
      expect(file).toContain('LOCATION:Community Hall\\, Room A');
      expect(file).not.toContain('Draft Talk');
      // Six Tuesdays from September 8: one is over, one was called off.
      expect(file.match(/SUMMARY:Painting for Beginners/g)).toHaveLength(4);
    } finally { captured.restore(); }
  });
});
