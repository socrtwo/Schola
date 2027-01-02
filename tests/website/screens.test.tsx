import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { zipSync } from 'fflate';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PublicLayout } from '../../src/app/PublicLayout';
import { SETTINGS_ID, type HomeContent } from '../../src/core/model';
import { createLocalPublicApi } from '../../src/core/registration';
import { homeContent } from '../../src/core/site';
import type { DataStore } from '../../src/core/store';
import Website from '../../src/pages/admin/Website';
import PublicCatalog from '../../src/pages/public/PublicCatalog';
import PublicRegister from '../../src/pages/public/PublicRegister';
import { renderWithSchool } from '../helpers/renderWithSchool';
import { seedSchool, settingsWith, TODAY, type Seeded } from '../registration/helpers';

// Making a picture smaller needs a real browser; npm run check:screens covers that.
vi.mock('../../src/files/pictures', async original => ({
  ...await original<typeof import('../../src/files/pictures')>(),
  preparePicture: async (blob: Blob) => {
    if (blob.size === 0) throw new Error('This file is not a picture.');
    return { blob: new Blob([blob], { type: 'image/jpeg' }), w: 40, h: 30 };
  },
}));

const api = (today = TODAY) => (s: DataStore) => createLocalPublicApi(s, { today: () => today });
let seeded: Seeded;
const seed = (home: Partial<HomeContent> = {}) => async (s: DataStore) => {
  const settings = settingsWith();
  seeded = await seedSchool(s, { ...settings, home: { ...homeContent(settings), ...home } });
};
const settingsOf = async (s: DataStore) => homeContent((await s.collection('settings').get(SETTINGS_ID))!);
/** With the frame of the website around it, which fetches the pictures and colors. */
const register = () => <Routes><Route element={<PublicLayout />}><Route path="/" element={<PublicRegister />} /></Route></Routes>;
const jpeg = (name: string, text = 'picture') => new File([text], name, { type: 'image/jpeg' });

beforeEach(() => {
  sessionStorage.clear();
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:picture'), revokeObjectURL: vi.fn() });
});
afterEach(cleanup);

describe('registration opens with the cover', () => {
  const cover = { pictureUrl: 'https://example.org/cover.jpg', pictureAlt: 'Cover of the fall catalog' };
  it('shows the cover, and then the first step', async () => {
    const user = userEvent.setup();
    await renderWithSchool(register(), { roles: null, seed: seed(cover), publicApi: api() });
    expect(await screen.findByRole('heading', { name: `Register for ${seeded.term.name}` })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Cover of the fall catalog' })).toHaveAttribute('src', 'https://example.org/cover.jpg');
    expect(screen.getByRole('link', { name: 'Look at the classes first' })).toHaveAttribute('href', '/classes');
    await user.click(screen.getByRole('button', { name: 'Begin registration' }));
    expect(screen.getByText(/^Step 1 of/)).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Cover of the fall catalog' })).toBeNull();
  });
  it('goes straight to the form when classes are chosen already, or without a picture', async () => {
    await renderWithSchool(register(), { roles: null, seed: seed(), publicApi: api() });
    expect(await screen.findByText(/^Step 1 of/)).toBeInTheDocument();
    cleanup();
    sessionStorage.setItem('schola:registration-basket', JSON.stringify([seeded.painting.id]));
    await renderWithSchool(register(), { roles: null, seed: async s => { await seed(cover)(s); sessionStorage.setItem('schola:registration-basket', JSON.stringify([seeded.painting.id])); }, publicApi: api() });
    expect(await screen.findByText(/^Step 1 of/)).toBeInTheDocument();
  });
});

describe('the list of classes', () => {
  it('has a picture for everything: the school\'s own, or a drawing', async () => {
    await renderWithSchool(<PublicCatalog />, { roles: null, publicApi: api(), seed: async s => {
      await seed()(s);
      await s.collection('offerings').update(seeded.painting.id, { imageUrl: 'https://example.org/paint.jpg' });
    } });
    const card = async (title: string) => (await screen.findByRole('heading', { name: title })).closest('article') as HTMLElement;
    expect((await card('Painting for Beginners')).querySelector('img[src="https://example.org/paint.jpg"]')).not.toBeNull();
    expect(within(await card('Painting for Beginners')).queryByTestId('illustration')).toBeNull();
    expect(within(await card('Local History Walks')).getByTestId('illustration')).toBeInTheDocument();
  });
  it('opens an offering from a link, adds up what is chosen', async () => {
    const user = userEvent.setup();
    await renderWithSchool(<PublicCatalog />, { roles: null, seed: async s => { await seed()(s); }, publicApi: api() });
    await user.click(await screen.findByRole('button', { name: /Add to my registration: Painting/ }));
    expect(screen.getByText('1 chosen').textContent).toBe('1 chosen · $85.00');
    cleanup();
    await renderWithSchool(<PublicCatalog />, { roles: null, seed: seed(), publicApi: api(), route: '/classes?show=nothing-like-it' });
    expect(await screen.findByRole('heading', { name: 'Painting for Beginners' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('Website › first page: the large picture and the colors', () => {
  it('keeps a picture from the device and the colors; the old file goes when it is taken off', async () => {
    const user = userEvent.setup();
    const { store, container } = await renderWithSchool(<Website />, { route: '/admin/website', seed: seed() });
    await screen.findByRole('heading', { name: /^Picture, colors/ });
    await user.upload(container.querySelector('input[aria-label="Large picture: choose a file"]') as HTMLInputElement, jpeg('cover.jpg'));
    await screen.findByAltText('The picture chosen');
    await user.click(screen.getByRole('radio', { name: 'Purple and lime' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText(/Say in a few words what the picture shows/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^What the picture shows/), 'Our cover');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect(await settingsOf(store)).toMatchObject({ colors: 'plum', pictureAlt: 'Our cover', pictureAttachmentId: expect.any(String) }));
    const [file] = await store.collection('attachments').list();
    expect(file).toMatchObject({ name: 'cover.jpg', purpose: 'image' });
    const site = await api()(store).site!();
    expect(site.home).toMatchObject({ colors: 'plum', picture: { key: file.blobKey, alt: 'Our cover' } });

    await user.click(await screen.findByRole('button', { name: 'Take it off' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await settingsOf(store)).pictureAttachmentId ?? null).toBeNull());
    await waitFor(async () => expect(await store.collection('attachments').count()).toBe(0));
  });
});

describe('many pictures at once', () => {
  const openIt = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole('tab', { name: 'Pictures' }));
    await user.click(await screen.findByRole('button', { name: 'Add many pictures at once' }));
    return screen.getByRole('dialog', { name: 'Add many pictures at once' });
  };
  it('puts the files of a ZIP beside the offerings with their numbers, and the cover on the website', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<Website />, { route: '/admin/website', seed: seed() });
    const dialog = await openIt(user);
    const bytes = new TextEncoder().encode('picture');
    const zip = new File([zipSync({ '101.jpg': bytes, 'cover.jpg': bytes, 'holiday.jpg': bytes, '__MACOSX/._101.jpg': bytes }) as BlobPart], 'pictures.zip', { type: 'application/zip' });
    await user.upload(within(dialog).getByLabelText('Choose pictures or a ZIP file'), zip);
    expect(await within(dialog).findByText('2 of 3 pictures have a place.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('101.jpg')).toHaveDisplayValue('101 Painting for Beginners');
    expect(within(dialog).getByLabelText('holiday.jpg')).toHaveDisplayValue('Leave it out');
    await user.click(within(dialog).getByRole('button', { name: 'Save 2 pictures' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await store.collection('offerings').get(seeded.painting.id))!.imageAttachmentId).toBeTruthy();
    expect((await store.collection('offerings').get(seeded.history.id))!.imageAttachmentId ?? null).toBeNull();
    expect((await settingsOf(store)).pictureAttachmentId).toBeTruthy();
    expect(await store.collection('attachments').count()).toBe(2);
    expect((await store.collection('audit').list()).some(a => a.summary === 'Added 2 pictures at once.')).toBe(true);
  });
  it('says which files it could not use, and never puts two in one place', async () => {
    const user = userEvent.setup();
    await renderWithSchool(<Website />, { route: '/admin/website', seed: seed() });
    const dialog = await openIt(user);
    await user.upload(within(dialog).getByLabelText('Choose pictures or a ZIP file'), [jpeg('101.jpg'), jpeg('101 again.jpg'), jpeg('102.jpg', '')]);
    expect(await within(dialog).findByText('102.jpg: This file is not a picture.')).toBeInTheDocument();
    expect(within(dialog).getByText('Two pictures for the same place')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Save 2 pictures' })).toBeDisabled();
    await user.selectOptions(within(dialog).getByLabelText('101 again.jpg'), 'Leave it out');
    expect(within(dialog).getByRole('button', { name: 'Save 1 picture' })).toBeEnabled();
  });
});
