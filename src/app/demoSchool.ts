/** The made-up school of the demonstration (…/?demo): the demonstration data under a neutral name, with its catalog's cover. */
import type { DataStore } from '../core/store';
import { SETTINGS_ID } from '../core/model';
import { storeFile } from '../core/pictures';
import { homeContent } from '../core/site';
import { loadDemoData } from '../storage/demo';

const SCHOOL = { name: 'Lakeside School of Continuing Education', shortName: 'Lakeside School' };

export async function fillDemo(store: DataStore): Promise<void> {
  await loadDemoData(store, { school: SCHOOL });
  const settings = (await store.collection('settings').get(SETTINGS_ID))!;
  const home = { ...homeContent(settings), showTerm: true };
  let cover = {};
  try {
    const [catalogs, offerings, terms] = await Promise.all([store.collection('catalogs').list(), store.collection('offerings').list(), store.collection('terms').list()]);
    const termId = settings.currentTermId ?? null;
    const catalog = catalogs.find(c => c.termId === termId) ?? catalogs[0];
    const { coverPicture } = await import('../pages/admin/website/coverPicture');
    const blob = await coverPicture(store, catalog, {
      settings, term: terms.find(t => t.id === catalog.termId) ?? null, registerUrl: 'https://example.org',
      offerings: offerings.filter(o => o.termId === catalog.termId && o.status === 'published'),
    });
    const file = await storeFile(store, blob, { name: 'cover.jpg', purpose: 'image' });
    cover = { pictureAttachmentId: file.id, pictureAlt: `Cover of the ${catalog.name}` };
  } catch { /* Without its cover the demonstration still shows everything else. */ }
  await store.collection('settings').update(SETTINGS_ID, { home: { ...home, ...cover } }, { expectedVersion: settings.version });
}
