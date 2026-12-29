import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { SETTINGS_ID } from '../../src/core/model';
import type { DataStore } from '../../src/core/store';
import { localISODate } from '../../src/core/text';
import Terms from '../../src/pages/admin/Terms';
import { offering, term } from '../helpers/factories';
import { renderWithSchool } from '../helpers/renderWithSchool';

afterEach(cleanup);

/** Fall 2026 (term 1) and an offering numbered 152 in it. */
async function seed(store: DataStore) {
  const fall = await store.collection('terms').insert(term({ name: 'Fall 2026', code: 'FA26', sequence: 1, startDate: '2026-09-14', endDate: '2026-12-18' }));
  await store.collection('settings').update(SETTINGS_ID, { currentTermId: fall.id });
  await store.collection('offerings').insert(offering({ termId: fall.id, number: '152' }));
}

describe('Terms & numbering page', () => {
  it('adds the next term from the template', async () => {
    const { store } = await renderWithSchool(<Terms />, { route: '/admin/terms', seed });
    const user = userEvent.setup();
    expect(await screen.findByRole('button', { name: 'Edit Fall 2026' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Add next term' }));
    const dialog = screen.getByRole('dialog', { name: 'Add the next term: Spring 2027' });
    expect((within(dialog).getByLabelText('Name') as HTMLInputElement).value).toBe('Spring 2027');
    expect((within(dialog).getByLabelText('Term number') as HTMLInputElement).value).toBe('2');
    expect((within(dialog).getByLabelText(/First day/) as HTMLInputElement).value).toBe('2027-01-18');
    await user.click(within(dialog).getByRole('button', { name: 'Save term' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const terms = await store.collection('terms').list({ orderBy: [{ field: 'sequence' }] });
    expect(terms.map(t => [t.name, t.code, t.sequence, t.status])).toEqual([['Fall 2026', 'FA26', 1, 'open'], ['Spring 2027', 'SP27', 2, 'planning']]);
    expect((await store.collection('audit').list()).map(a => a.summary)).toEqual(['Added the term Spring 2027']);
  });

  it('gives a new term the number its season had before, and lists the terms by date', async () => {
    const { store } = await renderWithSchool(<Terms />, {
      route: '/admin/terms',
      seed: async s => {
        await s.collection('terms').insert(term({ name: 'Spring 2027', code: 'SP27', sequence: 2, startDate: '2027-02-01', endDate: '2027-05-07', status: 'planning' }));
        await seed(s);
      },
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add a term' }));
    const dialog = within(screen.getByRole('dialog'));
    const number = () => dialog.getByLabelText('Term number') as HTMLInputElement;
    expect(number().value).toBe('3');
    await user.type(dialog.getByLabelText('Name'), 'Spring 2028');
    expect(number().value).toBe('2');
    // A number that was typed stays, whatever the name becomes.
    await user.clear(number());
    await user.type(number(), '7');
    await user.type(dialog.getByLabelText('Name'), ' evening');
    expect(number().value).toBe('7');
    await user.clear(number());
    await user.type(number(), '2');
    await user.type(dialog.getByLabelText('Short code'), 'SP28');
    fireEvent.change(dialog.getByLabelText(/First day/), { target: { value: '2028-01-31' } });
    await user.click(dialog.getByRole('button', { name: 'Save term' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await store.collection('terms').list()).filter(t => t.sequence === 2)).toHaveLength(2);
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Edit (Fall|Spring)/ }).map(b => b.textContent!.trim()))
      .toEqual(['Edit Fall 2026', 'Edit Spring 2027', 'Edit Spring 2028 evening']));
  });

  it('checks a new term before saving', async () => {
    const { store } = await renderWithSchool(<Terms />, { route: '/admin/terms', seed });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add a term' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Name'), 'fall 2026');
    await user.type(within(dialog).getByLabelText('Short code'), 'X1');
    fireEvent.change(within(dialog).getByLabelText(/First day/), { target: { value: '2027-02-01' } });
    fireEvent.change(within(dialog).getByLabelText(/Last day/), { target: { value: '2027-01-01' } });
    await user.click(within(dialog).getByRole('button', { name: 'Save term' }));
    expect(within(dialog).getAllByText('Another term already has this name.').length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText('The last day must be on or after the first day.').length).toBeGreaterThan(0);
    expect(await store.collection('terms').count()).toBe(1);
  });

  it('edits a term with the version it read; on a conflict keeps the input and offers to reload', async () => {
    const { store } = await renderWithSchool(<Terms />, { route: '/admin/terms', seed });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit Fall 2026' }));
    const dialog = screen.getByRole('dialog');
    const name = within(dialog).getByLabelText('Name') as HTMLInputElement;
    await user.clear(name);
    await user.type(name, 'Autumn 2026');
    const [fall] = await store.collection('terms').list();
    await store.collection('terms').update(fall.id, { notes: 'Changed elsewhere' });
    await user.click(within(dialog).getByRole('button', { name: 'Save term' }));
    expect(await within(dialog).findByText('Someone else changed this term')).toBeTruthy();
    expect(name.value).toBe('Autumn 2026');
    expect((await store.collection('terms').get(fall.id))!.name).toBe('Fall 2026');

    await user.click(within(dialog).getByRole('button', { name: /Reload the term/ }));
    await waitFor(() => expect((within(dialog).getByLabelText(/Notes/) as HTMLTextAreaElement).value).toBe('Changed elsewhere'));
    const fresh = within(dialog).getByLabelText('Name') as HTMLInputElement;
    expect(fresh.value).toBe('Fall 2026');
    await user.clear(fresh);
    await user.type(fresh, 'Autumn 2026');
    await user.click(within(dialog).getByRole('button', { name: 'Save term' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const saved = (await store.collection('terms').get(fall.id))!;
    expect([saved.name, saved.notes, saved.version]).toEqual(['Autumn 2026', 'Changed elsewhere', 3]);
  });

  it('archives a term and brings it back; sets the current term', async () => {
    const { store } = await renderWithSchool(<Terms />, {
      route: '/admin/terms',
      seed: async s => {
        await seed(s);
        await s.collection('terms').insert(term({ name: 'Spring 2027', code: 'SP27', sequence: 2, startDate: '2027-01-18', endDate: '2027-05-07', status: 'planning' }));
      },
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Make current: Spring 2027' }));
    await waitFor(async () => {
      const s = (await store.collection('settings').get(SETTINGS_ID))!;
      const spring = (await store.collection('terms').list()).find(t => t.name === 'Spring 2027')!;
      expect(s.currentTermId).toBe(spring.id);
    });

    await user.click(screen.getByRole('button', { name: 'Archive Fall 2026' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Archive the term' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Edit Fall 2026' })).toBeNull());
    expect((await store.collection('terms').list()).find(t => t.name === 'Fall 2026')!.status).toBe('archived');
    await user.click(screen.getByRole('button', { name: 'Show archived terms (1)' }));
    await user.click(screen.getByRole('button', { name: 'Bring back Fall 2026' }));
    // A term that has already ended comes back as closed; one still ahead comes back as planning.
    const expected = '2026-12-18' < localISODate() ? 'closed' : 'planning';
    await waitFor(async () => expect((await store.collection('terms').list()).find(t => t.name === 'Fall 2026')!.status).toBe(expected));
    const audit = (await store.collection('audit').list()).map(a => a.summary);
    expect(audit).toEqual(['Made Spring 2027 the current term', 'Archived the term Fall 2026', 'Brought back the term Fall 2026']);
  });

  it('adds a numbering series with a live preview and warnings about numbers already used', async () => {
    const { store } = await renderWithSchool(<Terms />, { route: '/admin/terms', seed });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add a series' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Name of the series'), 'Courses');
    const pattern = within(dialog).getByLabelText('Pattern') as HTMLInputElement;
    await user.clear(pattern);
    await user.type(pattern, '{{bogus}');
    expect(within(dialog).getAllByText(/Unknown part "\{bogus\}"/).length).toBeGreaterThan(0);
    await user.clear(pattern);
    await user.type(pattern, '{{term.seq}{{n:00}');
    const first = within(dialog).getByLabelText('First number');
    await user.clear(first);
    await user.type(first, '50');
    await user.type(within(dialog).getByLabelText(/Last number/), '60');
    expect(within(dialog).getByText((_, el) => el?.tagName === 'P' && /In Fall 2026: first number 150, last number 160/.test(el.textContent ?? ''))).toBeTruthy();
    expect(within(dialog).getByText(/Numbers used in Fall 2026 by other offerings/).textContent).toMatch(/152/);
    await user.click(within(dialog).getByLabelText('Course (meets several times)'));
    await user.click(within(dialog).getByRole('button', { name: 'Save series' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const [s] = await store.collection('series').list();
    expect([s.name, s.pattern, s.start, s.end, s.kinds, s.perTerm, s.active]).toEqual(['Courses', '{term.seq}{n:00}', 50, 60, ['course'], true, true]);
    expect((await store.collection('audit').list()).map(a => a.summary)).toEqual(['Added the numbering series "Courses" ({term.seq}{n:00})']);

    // The list shows the same preview and warning, and an overlapping series is flagged.
    expect(screen.getAllByText(/Numbers used in Fall 2026 by other offerings/).length).toBe(1);
    await user.click(screen.getByRole('button', { name: 'Add a series' }));
    const second = screen.getByRole('dialog');
    await user.type(within(second).getByLabelText('Name of the series'), 'Everything');
    const p2 = within(second).getByLabelText('Pattern') as HTMLInputElement;
    await user.clear(p2);
    await user.type(p2, '{{term.seq}{{n:00}');
    const f2 = within(second).getByLabelText('First number');
    await user.clear(f2);
    await user.type(f2, '0');
    expect(within(second).getByText(/The series .Courses. can give the same numbers/).textContent).toMatch(/150/);
  });

  it('edits and removes a series', async () => {
    const { store } = await renderWithSchool(<Terms />, {
      route: '/admin/terms',
      seed: async s => {
        await seed(s);
        await s.collection('series').insert({ name: 'All offerings', pattern: '{n}', start: 1, end: null, kinds: [], perTerm: false, active: true });
      },
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit All offerings' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByLabelText('In use'));
    await user.click(within(dialog).getByRole('button', { name: 'Save series' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const [s] = await store.collection('series').list();
    expect([s.active, s.version]).toEqual([false, 2]);
    expect(screen.getByText('Not in use')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Remove All offerings' }));
    // A double click removes the series once and shows no error.
    const confirm = within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove the series' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(async () => expect(await store.collection('series').count()).toBe(0));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryAllByRole('alert').map(el => el.textContent).join('')).toBe('');
    const removed = (await store.collection('audit').list()).filter(a => a.summary === 'Removed the numbering series "All offerings"');
    expect(removed).toHaveLength(1);
  });

  it('a school without terms is not offered "Add next term"', async () => {
    await renderWithSchool(<Terms />, {
      route: '/admin/terms',
      seed: async s => { await s.collection('settings').update(SETTINGS_ID, { termSystem: 'none' }); },
    });
    await screen.findByText(/does not group offerings into terms/);
    expect((screen.getByRole('button', { name: 'Add next term' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('is closed to accounts without terms.edit', async () => {
    await renderWithSchool(<Terms />, { route: '/admin/terms', roles: ['treasurer'] });
    expect(await screen.findByText('Not available to your account')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add a term' })).toBeNull();
  });
});
