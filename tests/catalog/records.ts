/** A small made-up term for the catalog's tests. */
import type { CatalogRecords } from '../../src/core/catalog/layout';
import { defaultSettings } from '../../src/core/defaults';
import type { Offering, Presenter, Settings, Term, Venue } from '../../src/core/model';
import { offering, presenter, term } from '../helpers/factories';

export const full = <T extends object>(id: string, r: T) => ({ ...r, id, createdAt: '2026-08-01T00:00:00.000Z', updatedAt: '2026-08-01T00:00:00.000Z', version: 1 });

export const fall = full('t1', term()) as Term;
export const robin = full('p1', presenter()) as Presenter;
export const hall = full('v1', { name: 'Main Library', room: 'Room 2', street: '1 Main St', city: 'Springfield', state: 'IL', zip: '', directions: 'Take the stairs on the left.', active: true, custom: {} }) as unknown as Venue;

export const settings = (over: Partial<Settings> = {}): Settings => {
  const s = defaultSettings();
  return { ...s, org: { ...s.org, name: 'Example Lifelong Learning', phone: '5555550100', email: 'office@example.org', website: 'https://www.example.org/' }, ...over };
};
export const talk = (id: string, over: Partial<Offering> = {}): Offering => full(id, offering({
  termId: 't1', number: '201', title: 'History of the Canal', description: 'Barges, locks and the towns they built.', kind: 'lecture', presenterIds: ['p1'], venueId: 'v1',
  schedule: { kind: 'single', date: '2026-09-10', start: '10:00', end: '12:00' }, feeCents: 1500, ...over,
})) as Offering;
export const course = (id: string, over: Partial<Offering> = {}): Offering => full(id, offering({ termId: 't1', number: '101', presenterIds: ['p1'], venueId: 'v1', ...over })) as Offering;

export const recordsOf = (offerings: Offering[], s: Settings = settings()): CatalogRecords => ({
  settings: s, term: fall, offerings, presenters: new Map([['p1', robin]]), venues: new Map([['v1', hall]]), hosts: new Map(),
} as CatalogRecords);
