/**
 * Every record id, and every reference to a record or a user, is a UUID in
 * the data Schola makes itself: the demonstration school, the Schola 1.x
 * import and the no-sign-in user. Online storage (Supabase) keeps ids in
 * UUID columns, so anything else could not be moved there. Fictional names only.
 */
import { describe, expect, it } from 'vitest';
import { recordAudit } from '../../src/core/audit';
import { OPEN_ACCESS_USER_ID, OpenAccessAuth } from '../../src/core/auth';
import type { BackupCollections } from '../../src/core/backup';
import { MemoryStore } from '../../src/core/memoryStore';
import { SETTINGS_ID } from '../../src/core/model';
import { createBackup } from '../../src/storage/backup';
import { buildDemoData } from '../../src/storage/demo';
import { LEGACY_KEYS, importLegacyV1 } from '../../src/storage/legacyV1';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** "collection.field = value" for every id or reference that is not a UUID. */
function nonUuidIds(collections: BackupCollections): string[] {
  const bad: string[] = [];
  for (const [name, rows] of Object.entries(collections)) {
    for (const r of (rows ?? []) as unknown as Record<string, unknown>[]) {
      for (const [k, v] of Object.entries(r)) {
        if (k === 'id' && name === 'settings' && v === SETTINGS_ID) continue;
        if (k === 'id' || /Id$/.test(k)) {
          if (v !== null && v !== undefined && !(typeof v === 'string' && UUID.test(v))) bad.push(`${name}.${k} = ${JSON.stringify(v)}`);
        } else if (/Ids$/.test(k) && Array.isArray(v)) {
          for (const x of v) if (!(typeof x === 'string' && UUID.test(x))) bad.push(`${name}.${k} has ${JSON.stringify(x)}`);
        }
      }
    }
  }
  return bad;
}

const t = (day: number) => Date.UTC(2025, 7, day, 12);

/** A small Schola 1.x browser store. */
function legacyStorage(): Map<string, string> {
  const data: Record<string, unknown> = {
    [LEGACY_KEYS.registrations]: [
      { id: 'reg-1', mode: 'online', studentName: 'Pat Example', email: 'pat.one@example.org', phone: '555-0101', courseIds: ['GD-01', 'WM-02'], expectedAmount: 160, amountEnclosed: 160, paymentMethod: 'card', recordedAt: t(1), confirmationSent: true },
      { id: 'reg-2', mode: 'paper', studentName: 'Sam Sample', email: 'sam@example.org', phone: '', courseIds: ['AR-04'], expectedAmount: 120, amountEnclosed: 120, paymentMethod: 'check', checkNumber: '1001', recordedAt: t(2), confirmationSent: false },
    ],
    [LEGACY_KEYS.batches]: [{ id: 'batch-1', label: 'August deposit', preparedBy: 'Jo Treasurer', preparedAt: t(10), registrationIds: ['reg-2'] }],
    [LEGACY_KEYS.attendance]: [
      { id: 'att-1', courseId: 'GD-01', sessionDate: '2025-09-02', registeredPresent: 1, registeredEnrolled: 1, doorCount: 2, doorRevenue: 30, donations: 5, presentKeys: ['r-pat example'], recordedAt: t(21) },
    ],
    [LEGACY_KEYS.contacts]: [{ id: 'con-1', name: 'Dana Walkin', email: 'dana@example.org', phone: '555-0150' }],
    [LEGACY_KEYS.reminderLog]: [{ id: 'rem-1', weekStart: '2025-08-31', courseIds: ['GD-01'], recipientCount: 12, sentAt: t(30), channel: 'both' }],
  };
  return new Map(Object.entries(data).map(([k, v]) => [k, JSON.stringify(v)]));
}

describe('ids are UUIDs', () => {
  it('the no-sign-in user has a fixed UUID', () => {
    expect(OPEN_ACCESS_USER_ID).toMatch(UUID);
    expect(new OpenAccessAuth().current().userId).toBe(OPEN_ACCESS_USER_ID);
  });

  it('in the demonstration school', () => {
    expect(nonUuidIds(buildDemoData({ today: '2026-12-20' }))).toEqual([]);
    expect(nonUuidIds(buildDemoData({ today: '2027-03-01' }))).toEqual([]);
  });

  it('in data brought over from Schola 1.x, and in audit entries by the no-sign-in user', async () => {
    const store = new MemoryStore();
    const map = legacyStorage();
    const report = await importLegacyV1(store, {
      storage: { getItem: (k: string) => map.get(k) ?? null }, user: new OpenAccessAuth().current(), today: '2026-12-20',
    });
    expect(report.people).toBeGreaterThan(0);
    await recordAudit(store, new OpenAccessAuth().current(), { action: 'import', summary: 'test entry' });
    const all = (await createBackup(store)).collections;
    expect(all.audit!.some(a => a.userId === OPEN_ACCESS_USER_ID)).toBe(true);
    expect(nonUuidIds(all)).toEqual([]);
  });
});
