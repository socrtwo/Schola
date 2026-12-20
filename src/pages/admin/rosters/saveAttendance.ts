import { attendanceChanges } from '../../../core/attendance';
import type { Attendance, ID, ISODate, SessionLog } from '../../../core/model';
import type { DataStore } from '../../../core/store';

export interface MeetingInput {
  offeringId: ID;
  date: ISODate;
  held: boolean;
  walkInCount: number;
  notes: string;
  /** person id → present. Ignored when the meeting was not held. */
  marks: ReadonlyMap<ID, boolean>;
  recordedByUserId: ID | null;
}

export interface MeetingSaved {
  log: SessionLog;
  present: number;
  absent: number;
  written: number;
}

/**
 * Saves one meeting: its SessionLog (held or not, walk-ins, notes) and, when
 * it was held, the Attendance marks. Only records that change are written;
 * versions are checked so someone else's change is never overwritten. Runs
 * in a transaction where the storage mode has them; otherwise a failure part
 * way through can leave some marks saved, and saving again finishes the job.
 */
export async function saveMeeting(
  store: DataStore, input: MeetingInput, existingLog: SessionLog | undefined, existingMarks: readonly Attendance[],
): Promise<MeetingSaved> {
  const work = async (s: DataStore): Promise<MeetingSaved> => {
    const patch = {
      held: input.held,
      walkInCount: input.held ? input.walkInCount : 0,
      notes: input.notes,
      recordedByUserId: input.recordedByUserId,
    };
    const log = existingLog
      ? await s.collection('sessions').update(existingLog.id, patch, { expectedVersion: existingLog.version })
      : await s.collection('sessions').insert({ offeringId: input.offeringId, date: input.date, ...patch });
    let written = 1;
    if (input.held) {
      const changes = attendanceChanges(input.offeringId, input.date, input.marks, existingMarks);
      for (const rec of changes.inserts) { await s.collection('attendance').insert(rec); written += 1; }
      for (const u of changes.updates) {
        await s.collection('attendance').update(u.id, { present: u.present }, { expectedVersion: u.expectedVersion });
        written += 1;
      }
    }
    const values = [...input.marks.values()];
    return {
      log,
      present: input.held ? values.filter(Boolean).length : 0,
      absent: input.held ? values.filter(v => !v).length : 0,
      written,
    };
  };
  return store.transaction ? store.transaction(work) : work(store);
}
