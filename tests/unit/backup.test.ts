import { beforeEach, describe, expect, it } from 'vitest';
import { StorageError } from '../../src/domain/errors';
import { ledgerTotals, reconcile } from '../../src/reports/finance';
import {
  bytesToBase64, getAttachmentData, listAttachments, putAttachment, saveAttachment,
} from '../../src/store/attachments';
import {
  buildBackup, eraseEverything, exportBackup, mergeDb, parseBackup, readSafetySnapshot, recordBackupMade,
  restoreBackup, startOver, undoLastReplace,
} from '../../src/store/backup';
import { getDb, getStatus, initialize, mutate, resetStoreForTests, storageKey } from '../../src/store/db';
import { buildDemoDb } from '../../src/store/demo';
import { enroll } from '../../src/store/enrollments';
import { setStorageForTests } from '../../src/store/kv';
import { LEGACY_KEYS } from '../../src/store/migrate';
import { saveSession } from '../../src/store/attendance';
import { createBatch } from '../../src/store/batches';
import { addContact, logReminder, updateSettings } from '../../src/store/misc';
import { submitRegistration } from '../../src/store/registrations';
import { blankDb, course, student } from '../helpers/fixtures';
import { FlakyStorage } from '../helpers/storage';

/** A database that exercises every collection. */
function populate() {
  initialize('own');
  return mutate(db => {
    updateSettings(db, { orgName: 'Test School', helpPhone: '(555) 555-0100' });
    const c = course(db, { title: 'Watercolor' });
    const r = submitRegistration(db, {
      mode: 'paper', person: { firstName: 'Ada', lastName: 'Byron', email: 'ada@example.org' },
      courseIds: [c.id], paymentMethod: 'check', checkNumber: '42', amountEnclosedCents: 8500,
    });
    saveSession(db, { courseId: c.id, sessionDate: '2025-09-02', presentStudentIds: [r.student.id], doorCount: 1, doorRevenueCents: 1000, donationsCents: 250 });
    createBatch(db, { preparedBy: 'Registrar', paymentIds: [r.payments[0].id] });
    addContact(db, { name: 'Walk In', email: 'walkin@example.org' });
    logReminder(db, { weekStart: '2025-09-01', courseIds: [c.id], recipientCount: 2, channel: 'email' });
    return { courseId: c.id, studentId: r.student.id };
  });
}

describe('backup file', () => {
  it('round-trips every kind of record exactly', async () => {
    const ids = populate();
    await putAttachment({ id: 'file-1', courseId: ids.courseId, name: 'syllabus.txt', type: 'text/plain', size: 5, createdAt: 1 },
      new TextEncoder().encode('hello').buffer as ArrayBuffer);
    const before = JSON.parse(JSON.stringify(getDb()));
    const { text, fileName, backup } = await exportBackup();
    expect(fileName).toMatch(/^schola-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
    expect(backup.counts).toMatchObject({ students: 1, courses: 1, enrollments: 1, payments: 3, registrations: 1, attendance: 1, batches: 1, contacts: 1, reminderLog: 1, attachments: 1 });

    await eraseEverything();
    expect(getStatus()).toBe('uninitialized');
    expect(await listAttachments()).toEqual([]);

    const parsed = parseBackup(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.preview.checksum).toBe('ok');
    expect(parsed.preview.ledgerTotalCents).toBe(8500 + 1000 + 250);
    expect(parsed.preview.warnings).toEqual([]);

    const result = await restoreBackup(parsed.backup, 'replace');
    expect(result).toMatchObject({ mode: 'replace', attachmentsRestored: 1, attachmentsFailed: 0 });
    const after = JSON.parse(JSON.stringify(getDb()));
    after.meta.lastChangeAt = before.meta.lastChangeAt;
    expect(after).toEqual(before);
    expect(new TextDecoder().decode(new Uint8Array((await getAttachmentData('file-1'))!))).toBe('hello');
    expect(reconcile(getDb()).ok).toBe(true);
  });

  it('survives being reopened after a restore', async () => {
    populate();
    const { text } = await exportBackup();
    localStorage.clear();
    resetStoreForTests();
    const parsed = parseBackup(text);
    if (!parsed.ok) throw new Error(parsed.error);
    await restoreBackup(parsed.backup, 'replace');
    resetStoreForTests();
    expect(getStatus()).toBe('ready');
    expect(getDb().settings.orgName).toBe('Test School');
    expect(ledgerTotals(getDb()).totalCents).toBe(9750);
  });

  it('detects a file that was changed after it was made', async () => {
    populate();
    const { text } = await exportBackup();
    const tampered = text.replace('"amountCents":8500', '"amountCents":850000');
    expect(tampered).not.toBe(text);
    const parsed = parseBackup(tampered);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.preview.checksum).toBe('mismatch');
      expect(parsed.preview.warnings[0]).toMatch(/changed since the backup was made/);
    }
  });

  it('accepts a re-formatted (pretty-printed) copy of the same data', async () => {
    populate();
    const { text } = await exportBackup();
    const parsed = parseBackup(JSON.stringify(JSON.parse(text), null, 2));
    expect(parsed.ok && parsed.preview.checksum).toBe('ok');
  });

  it('rejects files that are not usable, with a reason', async () => {
    populate();
    const { text, backup } = await exportBackup();
    const errorOf = (t: string) => { const r = parseBackup(t); return r.ok ? 'ok' : r.error; };
    expect(errorOf(text.slice(0, text.length / 2))).toMatch(/not readable|cut short/);
    expect(errorOf('{"hello":"world"}')).toMatch(/not a Schola backup/);
    expect(errorOf('First Name,Last Name\nA,B')).toMatch(/not a Schola backup/);
    expect(errorOf(JSON.stringify({ ...backup, schemaVersion: 99 }))).toMatch(/newer version/);
    const broken = JSON.parse(text);
    broken.data.payments[0].amountCents = 'eighty-five';
    delete broken.data.students;
    const r = parseBackup(JSON.stringify(broken));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems!.join(' ')).toMatch(/students/);
    const broken2 = JSON.parse(text);
    broken2.data.payments[0].amountCents = 12.5;
    const r2 = parseBackup(JSON.stringify(broken2));
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.problems!.join(' ')).toMatch(/payments/);
  });

  it('warns about dangling references instead of loading them silently', () => {
    const db = buildDemoDb('test');
    db.payments[0].studentId = 'stu-missing';
    const parsed = parseBackup(JSON.stringify(buildBackup(db, [], 'test')));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.preview.warnings.join(' ')).toMatch(/no longer in the directory/);
  });

  it('records when a backup was made without counting it as a data change', () => {
    populate();
    const changed = getDb().meta.lastChangeAt;
    recordBackupMade(changed! + 5000);
    expect(getDb().meta.lastBackupAt).toBe(changed! + 5000);
    expect(getDb().meta.lastChangeAt).toBe(changed);
  });
});

describe('restore protects existing data', () => {
  it('keeps a copy of what was replaced, and can undo', async () => {
    populate();
    const original = JSON.parse(JSON.stringify(getDb()));
    const other = buildBackup(buildDemoDb('test'), [], 'test');
    const result = await restoreBackup(other, 'replace');
    expect(result.undoAvailable).toBe(true);
    expect(getDb().students.length).toBe(32);
    expect(readSafetySnapshot()!.db.settings.orgName).toBe('Test School');

    undoLastReplace();
    const back = JSON.parse(JSON.stringify(getDb()));
    back.meta.lastChangeAt = original.meta.lastChangeAt;
    expect(back).toEqual(original);
    expect(readSafetySnapshot()).toBeNull();
  });

  it('leaves existing data untouched when the device refuses the restore', async () => {
    const s = new FlakyStorage();
    setStorageForTests(s);
    populate();
    const stored = { ...s.snapshot() };
    const big = buildBackup(buildDemoDb('test'), [], 'test');
    s.quotaChars = Object.entries(stored).reduce((n, [k, v]) => n + k.length + v.length, 0) + 200;

    await expect(restoreBackup(big, 'replace')).rejects.toBeInstanceOf(StorageError);
    for (const key of ['students', 'payments', 'courses', 'registrations', 'meta'] as const) {
      expect(s.getItem(storageKey(key)), key).toBe(stored[storageKey(key)]);
    }
    expect(getDb().settings.orgName).toBe('Test School');
    expect(getDb().students).toHaveLength(1);
  });

  it('starting over keeps an undo copy', () => {
    populate();
    expect(startOver('own').undoAvailable).toBe(true);
    expect(getDb().students).toHaveLength(0);
    expect(getDb().meta.dataset).toBe('own');
    undoLastReplace();
    expect(getDb().students).toHaveLength(1);
    startOver('demo');
    expect(getDb().meta.dataset).toBe('demo');
    expect(ledgerTotals(getDb()).totalCents).toBe(228000);
  });

  it('erasing removes everything, including data from earlier versions', async () => {
    populate();
    localStorage.setItem(LEGACY_KEYS.registrations, '[]');
    localStorage.setItem('unrelated-app', 'keep me');
    startOver('own');
    await saveAttachment('c', new File(['x'], 'x.txt'));
    await eraseEverything();
    expect(Object.keys(localStorage)).toEqual(['unrelated-app']);
    expect(await listAttachments()).toEqual([]);
    expect(getStatus()).toBe('uninitialized');
  });
});

describe('merge', () => {
  it('adds what is new and never changes what is already here', () => {
    const office = blankDb();
    const c = course(office, { title: 'Shared class', capacity: 2 });
    const ann = student(office, 'Ann', 'Office', { email: 'ann@example.org' });
    enroll(office, ann.id, c.id);

    // A second device started from a copy of the office data and took a registration.
    const kiosk = JSON.parse(JSON.stringify(office)) as typeof office;
    kiosk.students[0].phone = 'changed on kiosk';
    const r = submitRegistration(kiosk, {
      mode: 'paper', person: { firstName: 'Ben', lastName: 'Kiosk' }, courseIds: [c.id],
      paymentMethod: 'cash', amountEnclosedCents: 8500,
    });
    saveSession(kiosk, { courseId: c.id, sessionDate: '2025-09-02', presentStudentIds: [r.student.id], doorCount: 1, doorRevenueCents: 500, donationsCents: 0 });

    const merged = mergeDb(office, kiosk);
    expect(merged.added).toMatchObject({ students: 1, enrollments: 1, payments: 2, registrations: 1, attendance: 1 });
    expect(merged.skipped).toMatchObject({ students: 1, courses: 1, enrollments: 1 });
    expect(merged.db.students.find(s => s.id === ann.id)!.phone).toBe('');
    expect(ledgerTotals(merged.db).totalCents).toBe(9000);
    expect(reconcile(merged.db).ok).toBe(true);

    // Merging the same file again adds nothing.
    const again = mergeDb(merged.db, kiosk);
    expect(Object.values(again.added).every(n => n === 0)).toBe(true);
    expect(ledgerTotals(again.db).totalCents).toBe(9000);
    // The original value is not modified.
    expect(office.students).toHaveLength(1);
  });

  it('does not double-enroll or double-count door money for the same session', () => {
    const a = blankDb();
    const c = course(a);
    const s = student(a, 'Same', 'Person');
    const b = JSON.parse(JSON.stringify(a)) as typeof a;
    enroll(a, s.id, c.id);
    enroll(b, s.id, c.id); // same pair, different enrollment id
    saveSession(a, { courseId: c.id, sessionDate: '2025-09-02', presentStudentIds: [], doorCount: 1, doorRevenueCents: 1000, donationsCents: 0 });
    saveSession(b, { courseId: c.id, sessionDate: '2025-09-02', presentStudentIds: [], doorCount: 2, doorRevenueCents: 2000, donationsCents: 0 });
    const merged = mergeDb(a, b);
    expect(merged.db.enrollments.filter(e => e.status === 'enrolled')).toHaveLength(1);
    expect(merged.db.attendance).toHaveLength(1);
    expect(ledgerTotals(merged.db).totalCents).toBe(1000);
  });

  it('keeps demonstration records out of real data, and reports over-full classes', () => {
    const own = blankDb();
    const demo = buildDemoDb('test');
    const merged = mergeDb(own, demo);
    expect(merged.db.students).toHaveLength(0);
    expect(merged.warnings.join(' ')).toMatch(/demonstration record/);

    const a = blankDb();
    const c = course(a, { capacity: 1 });
    const b = JSON.parse(JSON.stringify(a)) as typeof a;
    enroll(a, student(a, 'One', 'Here').id, c.id);
    enroll(b, student(b, 'Two', 'There').id, c.id);
    expect(mergeDb(a, b).warnings.join(' ')).toMatch(/2 people enrolled for 1 places/);
  });
});

describe('attachments', () => {
  beforeEach(() => { initialize('own'); });

  it('stores, lists and returns file contents', async () => {
    const meta = await saveAttachment('course-1', new File(['syllabus text'], 'syllabus.txt', { type: 'text/plain' }));
    expect(meta).toMatchObject({ courseId: 'course-1', name: 'syllabus.txt', type: 'text/plain', size: 13 });
    expect(await listAttachments('course-1')).toHaveLength(1);
    expect(await listAttachments('course-2')).toHaveLength(0);
    expect(new TextDecoder().decode(new Uint8Array((await getAttachmentData(meta.id))!))).toBe('syllabus text');
  });

  it('encodes binary data for backup without corrupting it', () => {
    const bytes = new Uint8Array(70000).map((_, i) => (i * 31) % 256);
    const encoded = bytesToBase64(bytes.buffer as ArrayBuffer);
    expect(Buffer.from(encoded, 'base64').equals(Buffer.from(bytes))).toBe(true);
  });
});
