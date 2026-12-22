import { describe, expect, it } from 'vitest';
import { collectionsChecksum } from '../../src/core/backup';
import { newId, stableId } from '../../src/core/ids';
import { MemoryStore } from '../../src/core/memoryStore';
import { COLLECTIONS } from '../../src/core/model';
import { possibleDuplicate, samePerson } from '../../src/core/people';
import { applyQuery } from '../../src/core/query';
import { can, canSeeEmail, CATALOG_DETAIL_FIELDS, CATALOG_OFFERING_FIELDS, PERMISSIONS, ROLE_INFO, ROLES, tidyRoles } from '../../src/core/roles';
import { runDataStoreConformance } from '../conformance/dataStore';

runDataStoreConformance('MemoryStore', async () => new MemoryStore());

describe('ids', () => {
  it('newId gives distinct v4 UUIDs', () => {
    const a = newId();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(newId()).not.toBe(a);
  });
  it('stableId is deterministic and namespaced', () => {
    expect(stableId('v1-person', 'x')).toBe(stableId('v1-person', 'x'));
    expect(stableId('v1-person', 'x')).not.toBe(stableId('v1-offering', 'x'));
  });
});

describe('roles', () => {
  it('every role lists only known permissions, admin has all', () => {
    for (const r of ROLES) for (const p of ROLE_INFO[r].permissions) expect(PERMISSIONS).toContain(p);
    for (const p of PERMISSIONS) expect(can(['admin'], p)).toBe(true);
  });
  it('the cover editor can edit the cover but not the catalog text', () => {
    expect(can(['cover-editor'], 'catalog.cover.edit')).toBe(true);
    expect(can(['cover-editor'], 'catalog.edit')).toBe(false);
  });
  it('publicity sees email addresses, and no other contact details', () => {
    expect(can(['publicity'], 'people.viewEmail')).toBe(true);
    expect(can(['publicity'], 'people.viewContact')).toBe(false);
    expect(canSeeEmail(['publicity'])).toBe(true);
    expect(canSeeEmail(['registrar'])).toBe(true);
    expect(canSeeEmail(['treasurer'])).toBe(false);
    expect(canSeeEmail(['executive'])).toBe(false);
  });
  it('registrars import people from a CSV file; restoring data stays with administrators', () => {
    expect(can(['registrar'], 'people.import')).toBe(true);
    expect(can(['assistant-registrar'], 'people.import')).toBe(false);
    expect(ROLES.filter(r => can([r], 'people.import'))).toEqual(['admin', 'registrar']);
    expect(ROLES.filter(r => can([r], 'data.import'))).toEqual(['admin']);
  });
  it('the catalog editor role can be held by any number of people and keeps presenter bios and pictures', () => {
    expect(can(['catalog-editor'], 'catalog.edit')).toBe(true);
    expect(can(['catalog-editor'], 'presenters.edit')).toBe(true);
    expect(can(['catalog-editor'], 'offerings.edit')).toBe(false);
  });
  it('a catalog editor may change prices, dates, sizes and numbers only with the add-on an administrator ticks', () => {
    expect(can(['catalog-editor'], 'catalog.details.edit')).toBe(false);
    expect(can(['catalog-editor', 'catalog-details'], 'catalog.details.edit')).toBe(true);
    expect(can(['catalog-editor', 'catalog-details'], 'offerings.edit')).toBe(false);
    expect(ROLES.filter(r => can([r], 'catalog.details.edit'))).toEqual(['admin', 'catalog-details']);
    expect(ROLE_INFO['catalog-details'].addOnTo).toBe('catalog-editor');
    for (const f of CATALOG_DETAIL_FIELDS) expect(CATALOG_OFFERING_FIELDS as readonly string[]).not.toContain(f);
  });
  it('tidyRoles keeps table order and drops an add-on whose main role is missing', () => {
    expect(tidyRoles(['catalog-details', 'catalog-editor', 'registrar'])).toEqual(['registrar', 'catalog-editor', 'catalog-details']);
    expect(tidyRoles(['catalog-details', 'registrar'])).toEqual(['registrar']);
    expect(tidyRoles(['catalog-details'])).toEqual([]);
  });
  it('permissions are the union of roles; executive is read-only', () => {
    expect(can(['publicity', 'treasurer'], 'batches.manage')).toBe(true);
    const writes = PERMISSIONS.filter(p => /\.(edit|record|enter|manage|send|merge|import)$/.test(p));
    for (const p of writes) expect(can(['executive'], p)).toBe(false);
  });
});

describe('people', () => {
  const ann = { firstName: 'Ann', lastName: 'Lee', email: 'ann@example.org', phone: '(555) 010-0001' };
  it('same name alone is not the same person', () => {
    expect(samePerson(ann, { ...ann, email: 'other@example.org', phone: '555-0199' })).toBe(false);
    expect(possibleDuplicate(ann, { ...ann, email: 'other@example.org', phone: '555-0199' })).toBe(true);
  });
  it('same name and email, or same name and phone, is the same person', () => {
    expect(samePerson(ann, { ...ann, email: 'ANN@example.org ', phone: '' })).toBe(true);
    expect(samePerson(ann, { ...ann, email: '', phone: '555-010-0001' })).toBe(true);
  });
  it('different names are never the same person', () => {
    expect(samePerson(ann, { ...ann, firstName: 'Anne' })).toBe(false);
  });
});

describe('query', () => {
  it('null sorts first ascending and last descending', () => {
    const rows = [{ v: 2 }, { v: null }, { v: 1 }];
    expect(applyQuery(rows, { orderBy: [{ field: 'v' }] }).map(r => r.v)).toEqual([null, 1, 2]);
    expect(applyQuery(rows, { orderBy: [{ field: 'v', dir: 'desc' }] }).map(r => r.v)).toEqual([2, 1, null]);
  });
});

describe('backup checksum', () => {
  it('ignores record order and key order', () => {
    const a = { id: 'a', x: 1, y: { p: 1, q: 2 } };
    const b = { id: 'b', x: 2, y: { q: 2, p: 1 } };
    const one = collectionsChecksum({ people: [a, b] as never });
    const two = collectionsChecksum({ people: [{ y: { q: 2, p: 1 }, x: 2, id: 'b' }, a] as never });
    expect(one).toBe(two);
    expect(collectionsChecksum({ people: [a] as never })).not.toBe(one);
  });
  it('lists collections in dependency order with settings first', () => {
    expect(COLLECTIONS[0]).toBe('settings');
    expect(new Set(COLLECTIONS).size).toBe(COLLECTIONS.length);
  });
});
