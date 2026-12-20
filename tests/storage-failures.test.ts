import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findAttendance, listAttendance, saveAttendance } from '../src/utils/attendance';
import { createBatch, listBatches } from '../src/utils/batches';
import { listRegistrations, saveRegistration } from '../src/utils/registrations';

const session = {
  courseId: 'test-course-1',
  sessionDate: '2026-12-01',
  registeredPresent: 2,
  registeredEnrolled: 3,
  doorCount: 1,
  doorRevenue: 10,
  donations: 5,
  presentKeys: ['s-1', 'r-pat example'],
};

function paperRegistration(name: string) {
  return saveRegistration({
    mode: 'paper', studentName: name, email: '', phone: '', courseIds: ['test-course-1'],
    expectedAmount: 85, amountEnclosed: 85, paymentMethod: 'check', checkNumber: '1001', confirmationSent: false,
  });
}

/** Make every later localStorage write fail, as a full or blocked device does. */
function refuseWrites() {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
  });
}

let storageErrors: number;
const onStorageError = () => { storageErrors += 1; };

beforeEach(() => {
  localStorage.clear();
  storageErrors = 0;
  window.addEventListener('schola:storage-error', onStorageError);
});
afterEach(() => window.removeEventListener('schola:storage-error', onStorageError));

describe('attendance', () => {
  it('keeps who was present, and saving the same class and date again corrects it rather than adding a second record', () => {
    expect(saveAttendance(session)).not.toBeNull();
    expect(saveAttendance({ ...session, registeredPresent: 1, presentKeys: ['s-1'] })).not.toBeNull();
    expect(listAttendance('test-course-1')).toHaveLength(1);
    expect(findAttendance('test-course-1', '2026-12-01')?.presentKeys).toEqual(['s-1']);
  });

  it('reports a refused save as a failure (so the screen does not say "Saved") and keeps the earlier record', () => {
    expect(saveAttendance(session)).not.toBeNull();
    refuseWrites();
    expect(saveAttendance({ ...session, presentKeys: [] })).toBeNull();
    expect(storageErrors).toBe(1);
    vi.restoreAllMocks();
    expect(findAttendance('test-course-1', '2026-12-01')?.presentKeys).toEqual(session.presentKeys);
  });
});

describe('deposit batches', () => {
  it('marks the chosen checks as batched when the batch is stored', () => {
    const r = paperRegistration('Pat Example')!;
    const batch = createBatch({ label: 'Test deposit', preparedBy: 'Treasurer', registrationIds: [r.id] });
    expect(batch).not.toBeNull();
    expect(listRegistrations().find(x => x.id === r.id)?.batchId).toBe(batch!.id);
  });

  it('changes nothing when the batch cannot be stored, so the checks stay in the "not yet deposited" list', () => {
    const r = paperRegistration('Pat Example')!;
    refuseWrites();
    expect(createBatch({ label: 'Test deposit', preparedBy: 'Treasurer', registrationIds: [r.id] })).toBeNull();
    expect(storageErrors).toBe(1);
    vi.restoreAllMocks();
    expect(listBatches()).toHaveLength(0);
    expect(listRegistrations().find(x => x.id === r.id)?.batchId).toBeUndefined();
  });
});

describe('registrations', () => {
  it('reports a refused save as a failure', () => {
    refuseWrites();
    expect(paperRegistration('Pat Example')).toBeNull();
    vi.restoreAllMocks();
    expect(listRegistrations()).toHaveLength(0);
  });
});
