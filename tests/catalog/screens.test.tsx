/** The catalog and cover screens, used as staff use them. */
import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { newCatalog, newSection, standardSections } from '../../src/core/catalog/sections';
import type { TextSection } from '../../src/core/catalog/types';
import type { Catalog, Settings } from '../../src/core/model';
import type { DataStore } from '../../src/core/store';
import { loadTypefaces } from '../../src/files/typefaces';
import CatalogPage from '../../src/pages/admin/Catalog';
import Cover from '../../src/pages/admin/Cover';
import Posters from '../../src/pages/admin/Posters';
import { renderPage } from '../publicity/helpers';
import { fall, hall, robin, settings as made, talk } from './records';

const saved = vi.hoisted(() => [] as { name: string; bytes: Uint8Array; type: string }[]);
vi.mock('../../src/ui/download', async original => ({
  ...await original<typeof import('../../src/ui/download')>(),
  useSaveFile: () => async (name: string, bytes: Uint8Array, type: string) => { saved.push({ name, bytes, type }); return 'downloading'; },
}));
beforeAll(() => loadTypefaces());
afterEach(() => { cleanup(); saved.length = 0; });

const settings: Partial<Settings> = { currentTermId: 't1' };
const offerings = [talk('o1'), talk('o2', { number: '202', title: 'Birds of the Valley', schedule: { kind: 'single', date: '2026-09-17', start: '10:00', end: '12:00' } }), talk('o3', { number: '101', title: 'Painting', kind: 'course' })];
const seed = async (store: DataStore) => {
  await store.collection('terms').putMany([fall]);
  await store.collection('presenters').putMany([robin]);
  await store.collection('venues').putMany([hall]);
  await store.collection('offerings').putMany(offerings);
};
const withCatalog = (over: Partial<Catalog> = {}) => async (store: DataStore) => {
  await seed(store);
  const welcome = { ...(newSection('text', [], { heading: 'Welcome', key: 'welcome' }) as TextSection), body: 'Hello everybody.' };
  await store.collection('catalogs').insert({ ...newCatalog(fall, [welcome, ...standardSections(made(), offerings)]), ...over });
};
const theCatalog = async (store: DataStore) => (await store.collection('catalogs').list())[0];
const pdf = (b: Uint8Array) => new TextDecoder('latin1').decode(b);

describe('Catalog', () => {
  it('begins a catalog with the usual sections and says on which pages they are', async () => {
    const { store } = await renderPage(<CatalogPage />, { roles: ['catalog-editor'], seed, settings });
    await userEvent.click(await screen.findByRole('button', { name: 'Begin the catalog' }));
    const list = await screen.findByRole('list', { name: 'Sections' });
    expect(within(list).getAllByText('Events').length).toBeGreaterThan(0);
    expect(await within(list).findByText(/Offerings · Page 1$/)).toBeInTheDocument();
    expect((await theCatalog(store)).name).toBe('Fall 2026 catalog');
    expect((await store.collection('audit').list()).some(a => /Began the Fall 2026 catalog/.test(a.summary))).toBe(true);
  });

  it('changes a text, which then has to be read again', async () => {
    const { store } = await renderPage(<CatalogPage />, { roles: ['catalog-editor'], seed: withCatalog(), settings });
    await userEvent.click(await screen.findByRole('button', { name: 'I have read it: Welcome is in order' }));
    expect(await screen.findByText(/Read by Test User/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Edit\s*Welcome$/ }));
    const dialog = await screen.findByRole('dialog');
    const text = within(dialog).getByRole('textbox', { name: /^Text/ });
    await userEvent.clear(text);
    await userEvent.type(text, 'Good day.');
    await userEvent.click(within(dialog).getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect((await theCatalog(store)).sections[0]).toMatchObject({ body: 'Good day.', checked: null });
    expect(screen.queryByText(/Read by Test User/)).not.toBeInTheDocument();
  });

  it('adds, moves, leaves out and removes sections', async () => {
    const { store } = await renderPage(<CatalogPage />, { roles: ['catalog-editor'], seed: withCatalog(), settings });
    await userEvent.click(await screen.findByRole('button', { name: 'Move Welcome down' }));
    await waitFor(async () => expect((await theCatalog(store)).sections.map(s => s.key).indexOf('welcome')).toBe(1));
    await userEvent.click(screen.getByRole('button', { name: /^Do not print\s*Welcome$/ }));
    expect(await screen.findByRole('button', { name: /^Print\s*Welcome$/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove Welcome' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Yes, remove it' }));
    await waitFor(async () => expect((await theCatalog(store)).sections.some(s => s.key === 'welcome')).toBe(false));
  });

  it('lets an editor with limits change their parts only', async () => {
    const limited = async (store: DataStore) => {
      await withCatalog()(store);
      await store.collection('users').putMany([{
        id: 'test-user', email: 'staff@example.org', displayName: 'Test User', roles: ['catalog-editor'], presenterId: null, active: true, lastSignInAt: null,
        catalogLimits: { kinds: ['lecture'], sections: ['welcome'] }, createdAt: '2026-08-01T00:00:00.000Z', updatedAt: '2026-08-01T00:00:00.000Z', version: 1,
      }]);
    };
    await renderPage(<CatalogPage />, { roles: ['catalog-editor'], seed: limited, settings });
    expect(await screen.findByRole('button', { name: /^Edit\s*Welcome$/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit\s*Events/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Move|^Remove|^Do not print/ })).not.toBeInTheDocument();
    expect(screen.getAllByLabelText('Not yours to change').length).toBeGreaterThan(2);
    await userEvent.click(screen.getByRole('tab', { name: 'Print and finish' }));
    expect(await screen.findByRole('button', { name: 'Save the catalog as a PDF' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Finish the catalog' })).not.toBeInTheDocument();
  });

  it('makes the PDF, finishes the catalog, keeps the copy and shows what changed since', async () => {
    const { store } = await renderPage(<CatalogPage />, { roles: ['catalog-editor'], seed: withCatalog(), settings });
    await userEvent.click(await screen.findByRole('tab', { name: 'Print and finish' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Save the catalog as a PDF' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].name).toBe('Fall-2026-catalog.pdf');
    expect(pdf(saved[0].bytes).startsWith('%PDF-')).toBe(true);
    await userEvent.click(await screen.findByRole('button', { name: 'Finish the catalog' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Finish it' }));
    expect(await screen.findByRole('heading', { name: 'This catalog is finished' })).toBeInTheDocument();
    const c = await theCatalog(store);
    expect(c.status).toBe('final');
    expect(c.printed!.offerings.map(o => o.number).sort()).toEqual(['101', '201', '202']);
    expect(screen.getByText(/the finished copy still says what is planned/)).toBeInTheDocument();
    const o = (await store.collection('offerings').get('o1'))!;
    await store.collection('offerings').update('o1', { status: 'cancelled' }, { expectedVersion: o.version });
    expect(await screen.findByRole('heading', { name: 'Changed since it was finished (1)' })).toBeInTheDocument();
    expect(screen.getByText('Cancelled.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Sections' }));
    expect(screen.queryByRole('button', { name: /^Edit/ })).not.toBeInTheDocument();
  });
});

describe('Catalog cover', () => {
  it('makes a cover by hand: adds words, moves them with the keys, undoes and saves', async () => {
    const { store } = await renderPage(<Cover />, { roles: ['cover-editor'], seed, settings });
    await userEvent.click(await screen.findByRole('button', { name: 'Begin with the plain cover' }));
    expect(screen.getByText('Not saved yet.')).toBeInTheDocument();
    const adding = screen.getByRole('region', { name: 'Add something' });
    await userEvent.click(within(adding).getByRole('button', { name: 'Text' }));
    const words = screen.getByLabelText(/^Words/);
    await userEvent.clear(words);
    await userEvent.type(words, 'Come and learn');
    expect(screen.getByRole('button', { name: 'Text: Come and learn' })).toBeInTheDocument();
    expect(await theCatalog(store)).toBeUndefined();
    await userEvent.click(screen.getByRole('button', { name: 'Save the cover' }));
    expect(await screen.findByText('The cover is saved.')).toBeInTheDocument();
    const cover = (await theCatalog(store)).cover!;
    expect(cover.front.items.some(i => i.kind === 'text' && i.text === 'Come and learn')).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Remove it' }));
    expect(screen.queryByRole('button', { name: 'Text: Come and learn' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('button', { name: 'Text: Come and learn' })).toBeInTheDocument();
  });

  it('gives the whole cover new colors in one step', async () => {
    const { store } = await renderPage(<Cover />, { roles: ['cover-editor'], seed, settings });
    await userEvent.click(await screen.findByRole('button', { name: 'Begin with the plain cover' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save the cover' }));
    await screen.findByText('The cover is saved.');
    const before = (await theCatalog(store)).cover!;
    await userEvent.click(within(screen.getByRole('region', { name: 'New colors for the whole cover' })).getByRole('button', { name: 'Forest' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save the cover' }));
    await waitFor(async () => expect((await theCatalog(store)).cover).not.toEqual(before));
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save the cover' }));
    await waitFor(async () => expect((await theCatalog(store)).cover).toEqual(before));
  });

  it('says so, and keeps both apart, when somebody else changed the cover meanwhile', async () => {
    const { store } = await renderPage(<Cover />, { roles: ['cover-editor'], seed, settings });
    await userEvent.click(await screen.findByRole('button', { name: 'Begin with the plain cover' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save the cover' }));
    await screen.findByText('The cover is saved.');
    await userEvent.click(within(screen.getByRole('region', { name: 'Add something' })).getByRole('button', { name: 'Circle' }));
    const c = await theCatalog(store);
    await store.collection('catalogs').update(c.id, { cover: { front: { background: '#eeeeee', items: [] }, back: null } }, { expectedVersion: c.version });
    await userEvent.click(screen.getByRole('button', { name: 'Save the cover' }));
    expect(await screen.findByText(/Somebody else has changed this cover in the meantime. Nothing was saved/)).toBeInTheDocument();
    expect((await theCatalog(store)).cover!.front.items).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Keep mine instead of theirs' }));
    await waitFor(async () => expect((await theCatalog(store)).cover!.front.items.some(i => i.kind === 'shape' && i.shape === 'ellipse')).toBe(true));
  });

  it('proposes covers with the wizard', async () => {
    await renderPage(<Cover />, { roles: ['cover-editor'], seed, settings });
    await userEvent.click(await screen.findByRole('button', { name: 'Begin with the cover wizard' }));
    const dialog = await screen.findByRole('dialog', { name: 'Cover wizard' });
    await userEvent.click(within(dialog).getByRole('radio', { name: /Letters only/ }));
    for (let i = 0; i < 3; i += 1) await userEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    await userEvent.click((await within(dialog).findAllByRole('button', { name: /Cover \d/ }))[1]);
    expect(await screen.findByText('Not saved yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back cover' })).toBeInTheDocument();
  });
});

describe('Posters as files', () => {
  it('saves one PDF with a page for each poster, or a PDF for each in a zip file', async () => {
    await renderPage(<Posters />, { roles: ['publicity'], seed, settings });
    await userEvent.selectOptions(await screen.findByLabelText('Posters for'), 'term');
    await userEvent.click(await screen.findByRole('button', { name: 'Save all as one PDF' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].name).toBe('Posters-for-Fall-2026.pdf');
    expect(pdf(saved[0].bytes).match(/\/Type \/Page\b/g)).toHaveLength(2);
    await userEvent.click(await screen.findByRole('button', { name: 'A PDF for each, in one zip file' }));
    await waitFor(() => expect(saved).toHaveLength(2));
    const { unzipSync } = await import('fflate');
    expect(Object.keys(unzipSync(saved[1].bytes)).sort()).toEqual(['201-History-of-the-Canal.pdf', '202-Birds-of-the-Valley.pdf']);
  });
});
