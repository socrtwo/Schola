import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import Papa from 'papaparse';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuditEntry } from '../../src/core/model';
import type { DataStore } from '../../src/core/store';
import AuditLog from '../../src/pages/admin/AuditLog';
import {
  auditCollections, auditCsv, auditPeople, filterAudit, NO_FILTERS, pageOf, userKey,
} from '../../src/pages/admin/audit/filter';
import { renderWithSchool } from '../helpers/renderWithSchool';

afterEach(cleanup);

let n = 0;
function entry(over: Partial<AuditEntry>): AuditEntry {
  n += 1;
  return {
    id: `a${n}`, createdAt: '2026-12-01T12:00:00.000Z', updatedAt: '2026-12-01T12:00:00.000Z', version: 1,
    at: '2026-12-01T12:00:00.000Z', userId: 'u1', userName: 'Robin Admin', action: 'update',
    collection: 'people', summary: 'Changed a phone number.', ...over,
  };
}

const sample: AuditEntry[] = [
  entry({ at: '2026-11-03T15:00:00.000Z', action: 'create', collection: 'people', summary: 'Added Pat Sample.' }),
  entry({ at: '2026-11-20T15:00:00.000Z', action: 'delete', collection: 'payments', summary: 'Deleted a payment.', userId: 'u2', userName: 'Bea Sample' }),
  entry({ at: '2026-12-05T15:00:00.000Z', action: 'update', collection: 'users', summary: 'Changed roles for Bea Sample.' }),
  entry({ at: '2026-12-10T15:00:00.000Z', action: 'settings', collection: 'users', userId: null, userName: undefined, summary: 'Removed the sign-in lock on this device.' }),
];

describe('audit trail filters', () => {
  it('lists newest first', () => {
    expect(filterAudit(sample, NO_FILTERS).map(e => e.summary)[0]).toBe('Removed the sign-in lock on this device.');
  });

  it('filters by action, area, person and date range', () => {
    expect(filterAudit(sample, { ...NO_FILTERS, action: 'delete' }).map(e => e.summary)).toEqual(['Deleted a payment.']);
    expect(filterAudit(sample, { ...NO_FILTERS, collection: 'users' })).toHaveLength(2);
    expect(filterAudit(sample, { ...NO_FILTERS, user: 'id:u2' }).map(e => e.userName)).toEqual(['Bea Sample']);
    expect(filterAudit(sample, { ...NO_FILTERS, user: 'nobody' })).toHaveLength(1);
    expect(filterAudit(sample, { ...NO_FILTERS, from: '2026-11-15', to: '2026-12-06' }).map(e => e.action)).toEqual(['update', 'delete']);
    expect(filterAudit(sample, { ...NO_FILTERS, from: '2026-12-11' })).toHaveLength(0);
    expect(filterAudit(sample, { ...NO_FILTERS, collection: 'users', action: 'update', user: 'id:u1' })).toHaveLength(1);
  });

  it('offers the people and areas that appear in the trail', () => {
    expect(auditPeople(sample).map(p => p.label)).toEqual(['Bea Sample', 'Nobody signed in', 'Robin Admin']);
    expect(auditCollections(sample)).toEqual(['payments', 'people', 'users']); // by label: Payments, People, User accounts
    expect(userKey({ userId: null, userName: 'Someone' })).toBe('name:Someone');
  });

  it('pages through long lists', () => {
    const items = Array.from({ length: 120 }, (_, i) => i);
    expect(pageOf(items, 1, 50)).toMatchObject({ page: 1, pages: 3, first: 1, last: 50, total: 120 });
    expect(pageOf(items, 3, 50)).toMatchObject({ first: 101, last: 120 });
    expect(pageOf(items, 9, 50).page).toBe(3);
    expect(pageOf([], 1, 50)).toMatchObject({ page: 1, pages: 1, first: 0, last: 0 });
  });

  it('exports CSV with a header and spreadsheet formulas made harmless', () => {
    const csv = auditCsv([entry({ summary: '=HYPERLINK("http://example.org")' })]);
    const rows = Papa.parse<string[]>(csv).data;
    expect(rows[0]).toEqual(['Date and time (UTC)', 'Day', 'Who', 'Action', 'Area', 'Record id', 'Details']);
    expect(rows[1][2]).toBe('Robin Admin');
    expect(rows[1][3]).toBe('Changed');
    expect(rows[1][6].startsWith("'=")).toBe(true);
  });
});

describe('Audit trail screen', () => {
  const seed = async (store: DataStore) => {
    const many: AuditEntry[] = [];
    for (let i = 0; i < 64; i++) {
      many.push(entry({ at: new Date(Date.UTC(2026, 10, 1, 12, i)).toISOString(), summary: `Changed record ${i}.` }));
    }
    many.push(entry({ at: '2026-12-15T12:00:00.000Z', action: 'delete', collection: 'payments', summary: 'Deleted the duplicate payment.' }));
    await store.collection('audit').putMany(many);
  };

  it('shows newest first, pages through, and filters', async () => {
    await renderWithSchool(<AuditLog />, { roles: ['admin'], seed });
    expect(await screen.findByText('Showing 1–50 of 65 entries', {}, { timeout: 3000 })).toBeTruthy();
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows).toHaveLength(51);
    expect(within(rows[1]).getByText('Deleted the duplicate payment.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Older/ }));
    expect(screen.getByText('Showing 51–65 of 65 entries')).toBeTruthy();
    expect(screen.getByText('Page 2 of 2')).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/What happened/), { target: { value: 'delete' } });
    expect(screen.getByText('Showing 1–1 of 1 entry')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/What happened/), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText(/^From/), { target: { value: '2026-12-31' } });
    expect(screen.getByText('No entries match these filters')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]);
    expect(screen.getByText('Showing 1–50 of 65 entries')).toBeTruthy();
  });

  it('downloads the filtered entries as CSV and notes the export in the trail', async () => {
    const created: Blob[] = [];
    const createObjectURL = vi.fn((b: Blob) => { created.push(b); return 'blob:schola-test'; });
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const { store } = await renderWithSchool(<AuditLog />, { roles: ['admin'], seed });
    await screen.findByText('Showing 1–50 of 65 entries', {}, { timeout: 3000 });
    fireEvent.change(screen.getByLabelText(/What happened/), { target: { value: 'delete' } });
    fireEvent.click(screen.getByRole('button', { name: /Download as CSV/ }));
    expect(await screen.findByText(/Your browser is saving schola-audit-trail-/)).toBeTruthy();
    expect(click).toHaveBeenCalled();
    const text = await created[0].text();
    expect(text).toContain('Deleted the duplicate payment.');
    expect(text).not.toContain('Changed record 3.');
    await waitFor(async () => {
      const all = await store.collection('audit').list();
      expect(all.some(a => a.action === 'export' && /Downloaded 1 audit trail entry/.test(a.summary))).toBe(true);
    });
  });

  it('says when nothing has been recorded yet', async () => {
    await renderWithSchool(<AuditLog />, { roles: ['admin'] });
    expect(await screen.findByText('Nothing has been recorded yet', {}, { timeout: 3000 })).toBeTruthy();
  });
});
