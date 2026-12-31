/** "Copy a whole term": what is copied, the numbers and dates it gets, and nothing at all when saving fails. */
import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DataStore } from '../../src/core/store';
import Offerings from '../../src/pages/admin/Offerings';
import { termCopies } from '../../src/pages/admin/offerings/copy';
import { offering, term } from '../helpers/factories';
import { renderAs } from './render';
import { seedProgram, type ProgramSeed } from './seed';

afterEach(cleanup);

async function seed(s: DataStore) {
  const d = await seedProgram(s);
  await s.collection('offerings').insert(offering({ termId: d.fall.id, number: '102', title: 'Called Off Talk', kind: 'lecture', status: 'cancelled' }));
  await s.collection('offerings').insert(offering({ termId: d.fall.id, number: '103', title: 'spring  garden talk', kind: 'lecture' }));
  return d;
}

async function openDialog(opts: { seed?: typeof seed } = {}) {
  const user = userEvent.setup();
  const out = await renderAs<ProgramSeed>(<Offerings />, { seed, ...opts });
  await screen.findByText(/offerings? in Fall 2026, by number/);
  await user.click(screen.getByRole('button', { name: 'Copy a whole term' }));
  return { ...out, user, dialog: within(screen.getByRole('dialog')) };
}

describe('Copy a whole term', () => {
  it('copies what ran as drafts, with new numbers and the same days of the week', async () => {
    const { store, seeded, user, dialog } = await openDialog();
    expect((dialog.getByLabelText('Copy from') as HTMLSelectElement).value).toBe(seeded.fall.id);
    expect((dialog.getByLabelText('To') as HTMLSelectElement).value).toBe(seeded.spring.id);
    const box = (name: RegExp) => dialog.getByRole('checkbox', { name }) as HTMLInputElement;
    expect([box(/Painting/).checked, box(/Birds/).checked, box(/Called Off/).checked, box(/garden talk/i).checked]).toEqual([true, true, false, false]);
    expect(dialog.getByText('Spring 2027 has one with this title already.')).toBeTruthy();
    const places = await store.collection('enrollments').list();
    await user.click(dialog.getByRole('button', { name: 'Copy 2 offerings' }));
    await screen.findByText(/offerings? in Spring 2027, by number/);
    const all = await store.collection('offerings').list();
    const copies = all.filter(o => o.termId === seeded.spring.id && o.id !== seeded.springTalk.id);
    expect(copies.map(o => [o.number, o.title, o.status]).sort()).toEqual([['200', 'Birds of the Valley', 'draft'], ['250', 'Painting for Beginners', 'draft']]);
    // Fall starts Tuesday, September 1; spring Tuesday, January 12: 19 weeks.
    expect(copies.find(o => o.number === '200')!.schedule).toMatchObject({ kind: 'single', date: '2027-01-21', start: '14:00' });
    expect(await store.collection('enrollments').list()).toEqual(places);
    expect((await store.collection('audit').list()).map(a => a.summary)).toContain('Copied 2 offerings from Fall 2026 to Spring 2027 as drafts.');
  });

  it('can leave the dates open, and copies nothing when one of them cannot be saved', async () => {
    const { store, user, dialog } = await openDialog();
    await user.selectOptions(dialog.getByLabelText('Meeting dates'), 'To be announced: set them later');
    const before = await store.collection('offerings').list();
    const real = store.collection.bind(store);
    let n = 0;
    const spy = vi.spyOn(store, 'collection').mockImplementation(((name: 'offerings') => {
      const c = real(name);
      if (name !== 'offerings') return c;
      return new Proxy(c, { get: (t, k) => (k === 'insert' ? async (r: never) => { if (++n === 2) throw new Error('The disk is full.'); return t.insert(r); } : typeof (t as never)[k] === 'function' ? ((t as never)[k] as () => void).bind(t) : (t as never)[k]) });
    }) as never);
    await user.click(dialog.getByRole('button', { name: 'Copy 2 offerings' }));
    await screen.findByText('Nothing was copied.');
    spy.mockRestore();
    expect((await store.collection('offerings').list()).map(o => o.id).sort()).toEqual(before.map(o => o.id).sort());
    await user.click(dialog.getByRole('button', { name: 'Copy 2 offerings' }));
    await waitFor(async () => expect((await store.collection('offerings').list()).length).toBe(before.length + 2));
    expect((await store.collection('offerings').list()).filter(o => o.title === 'Painting for Beginners').map(o => o.schedule.kind)).toContain('tba');
  });

  it('does not propose an earlier term when there is no later one', async () => {
    const { seeded, user, dialog } = await openDialog();
    await user.selectOptions(dialog.getByLabelText('Copy from'), 'Spring 2027');
    expect((dialog.getByLabelText('To') as HTMLSelectElement).value).toBe('');
    expect(dialog.getByText('No term comes after Spring 2027 yet.')).toBeTruthy();
    expect(dialog.queryByRole('button', { name: /^Copy \d/ })).toBeNull();
    await user.selectOptions(dialog.getByLabelText('To'), seeded.fall.id);
    expect(dialog.getByText('Move them 19 weeks earlier')).toBeTruthy();
  });

  it('repeats the numbers with the characters changed that somebody chooses', async () => {
    const { store, seeded, user, dialog } = await openDialog();
    expect(dialog.getByRole('checkbox', { name: /Painting/ })).toHaveAccessibleDescription('Becomes number 250.');
    expect(dialog.getByRole('checkbox', { name: /Birds/ })).toHaveAccessibleDescription('Becomes number 200.');
    await user.selectOptions(dialog.getByLabelText('Numbers'), 'Keep them, change some characters');
    // Fall is term 1 and spring term 2, so the first character is marked and becomes 2.
    expect(dialog.getByRole('button', { name: 'Character 1: 1' })).toHaveAttribute('aria-pressed', 'true');
    expect(dialog.getByLabelText('Character 1 (now “1”) becomes')).toHaveValue('2');
    expect(dialog.getByRole('checkbox', { name: /Birds/ })).toHaveAccessibleDescription('Number 201 is taken in Spring 2027.');
    expect(dialog.getByText('1 number does not work like this.')).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Copy 2 offerings' })).toBeDisabled();

    const first = dialog.getByLabelText('Character 1 (now “1”) becomes');
    await user.clear(first);
    await user.type(first, 'S');
    await user.click(dialog.getByRole('button', { name: '+ at the end' }));
    await user.type(dialog.getByLabelText('Add at the end'), '-27');
    expect(dialog.getByRole('checkbox', { name: /Birds/ })).toHaveAccessibleDescription('Becomes number S01-27.');
    await user.click(dialog.getByRole('button', { name: 'Copy 2 offerings' }));
    await screen.findByText(/offerings? in Spring 2027, by number/);
    const copies = (await store.collection('offerings').list()).filter(o => o.termId === seeded.spring.id && o.id !== seeded.springTalk.id);
    expect(copies.map(o => [o.number, o.title]).sort()).toEqual([['S01-27', 'Birds of the Valley'], ['S50-27', 'Painting for Beginners']]);
  });

  it('knows the seasons, and leaves numbers without one as they are', async () => {
    const numbered = async (s: DataStore) => {
      const d = await seed(s);
      await s.collection('terms').update(d.spring.id, { name: 'Winter 2027', code: '2' });
      const [cancelled] = (await s.collection('offerings').list()).filter(o => o.title === 'Called Off Talk');
      for (const [id, number] of [[d.painting.id, '150-Fall 26'], [d.birds.id, '101-Fall 26'], [cancelled.id, '102-fall 26']]) await s.collection('offerings').update(id, { number });
      return d;
    };
    const { user, dialog } = await openDialog({ seed: numbered });
    await user.selectOptions(dialog.getByLabelText('Numbers'), 'Keep them, change some characters');
    expect(dialog.getByLabelText('Characters 5 to 8 (now “Fall”) become')).toHaveValue('Winter');
    expect(dialog.getByLabelText('Characters 10 and 11 (now “26”) become')).toHaveValue('27');
    const garden = dialog.getByRole('checkbox', { name: /garden talk/ });
    await user.click(garden);
    expect(dialog.getByRole('checkbox', { name: /Birds/ })).toHaveAccessibleDescription('Becomes number 101-Winter 27.');
    expect(garden).toHaveAccessibleDescription('Has something else in that place and keeps number 103. Winter 2027 has one with this title already.');
    const word = dialog.getByLabelText('Characters 5 to 8 (now “Fall”) become');
    await user.clear(word);
    await user.type(word, 'Wntr');
    expect(dialog.getByRole('checkbox', { name: /Painting/ })).toHaveAccessibleDescription('Becomes number 150-Wntr 27.');
  });

  it('does not give one number to two offerings', async () => {
    const { user, dialog } = await openDialog();
    await user.selectOptions(dialog.getByLabelText('Numbers'), 'Keep them, change some characters');
    await user.click(dialog.getByRole('button', { name: 'Character 1: 1' }));
    expect(dialog.getByRole('checkbox', { name: /Birds/ })).toHaveAccessibleDescription('Keeps number 101.');
    await user.click(dialog.getByRole('button', { name: 'Character 2: 0' }));
    await user.click(dialog.getByRole('button', { name: 'Character 3: 1' }));
    const two = dialog.getByLabelText('Characters 2 and 3 (now “01”) become');
    await user.clear(two);
    await user.type(two, '50');
    expect(dialog.getByRole('checkbox', { name: /Birds/ })).toHaveAccessibleDescription('Number 150 would be given twice.');
    expect(dialog.getByRole('button', { name: 'Copy 2 offerings' })).toBeDisabled();
    await user.click(dialog.getByRole('checkbox', { name: /Birds/ }));
    expect(dialog.getByRole('button', { name: 'Copy 1 offering' })).toBeEnabled();
  });

  it('counts on from the numbers given just before', () => {
    const series = [{ id: 's', version: 1, createdAt: '', updatedAt: '', name: 'All', pattern: '{term.seq}{n:00}', start: 1, end: 99, kinds: ['lecture' as const], perTerm: true, active: true }];
    const target = { id: 't2', version: 1, createdAt: '', updatedAt: '', name: 'Next', code: 'N', sequence: 5, startDate: null, endDate: null, registrationOpens: null, registrationCloses: null, status: 'planning' as const };
    const os = ['A', 'B', 'C'].map((title, i) => ({ ...offering({ termId: 't1', number: `10${i}`, title, kind: 'lecture' }), id: title, version: 1, createdAt: '', updatedAt: '' }));
    expect(termCopies(os, target as never, series as never, os, null).map(c => [c.number, c.schedule.kind])).toEqual([['501', 'tba'], ['502', 'tba'], ['503', 'tba']]);
    // A textbook stays without meetings.
    const book = { ...os[0], schedule: { kind: 'tba' as const, never: true } };
    for (const weeks of [null, 20]) expect(termCopies([book], target as never, series as never, os, weeks)[0].schedule).toEqual({ kind: 'tba', never: true });
  });

  it('goes to the next term in time, also when its number is lower, and gives the numbers of that season', async () => {
    const { store, user, dialog } = await openDialog({
      seed: async s => {
        const d = await seed(s);
        const next = await s.collection('terms').insert(term({ name: 'Fall 2027', code: 'FA27', sequence: d.fall.sequence, startDate: '2027-09-13', endDate: '2027-12-17', status: 'planning' }));
        await s.collection('terms').update(d.spring.id, { status: 'archived' });
        return { ...d, next };
      },
    });
    expect((dialog.getByLabelText('To') as HTMLSelectElement).selectedOptions[0].textContent).toBe('Fall 2027');
    await user.selectOptions(dialog.getByLabelText('Numbers'), 'Keep them, change some characters');
    expect(dialog.getByRole('checkbox', { name: /Birds/ })).toHaveAccessibleDescription('Keeps number 101.');
    await user.click(dialog.getByRole('button', { name: /^Copy \d offerings$/ }));
    await screen.findByText(/offerings? in Fall 2027, by number/);
    const terms = await store.collection('terms').list();
    const later = terms.find(t => t.name === 'Fall 2027')!;
    const copies = (await store.collection('offerings').list()).filter(o => o.termId === later.id);
    expect(copies.map(o => o.number).sort()).toEqual(expect.arrayContaining(['101', '150']));
  });

  it('is not offered to those who may not add offerings', async () => {
    await renderAs<ProgramSeed>(<Offerings />, { seed, roles: ['catalog-editor'] });
    await screen.findByText(/offerings? in Fall 2026, by number/);
    expect(screen.queryByRole('button', { name: 'Copy a whole term' })).toBeNull();
  });
});
