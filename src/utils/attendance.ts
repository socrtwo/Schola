import type { AttendanceRecord } from '../data/sampleData';
import { genId, loadJSON, saveJSON } from './storage';

const KEY = 'schola:attendance';

export function listAttendance(courseId?: string): AttendanceRecord[] {
  const all = loadJSON<AttendanceRecord[]>(KEY, []);
  return courseId ? all.filter(r => r.courseId === courseId) : all;
}

export function findAttendance(courseId: string, sessionDate: string): AttendanceRecord | undefined {
  return listAttendance(courseId).find(r => r.sessionDate === sessionDate);
}

/** Saves (or corrects) the record for one course and date. Returns null if the browser refused to store it. */
export function saveAttendance(rec: Omit<AttendanceRecord, 'id' | 'recordedAt'>): AttendanceRecord | null {
  const full: AttendanceRecord = { ...rec, id: genId('att-'), recordedAt: Date.now() };
  const all = loadJSON<AttendanceRecord[]>(KEY, []);
  // Replace any existing record for same course/date
  const filtered = all.filter(r => !(r.courseId === rec.courseId && r.sessionDate === rec.sessionDate));
  filtered.push(full);
  if (!saveJSON(KEY, filtered)) return null;
  window.dispatchEvent(new Event('schola:attendance-updated'));
  return full;
}

export function deleteAttendance(id: string): void {
  const all = loadJSON<AttendanceRecord[]>(KEY, []);
  saveJSON(KEY, all.filter(r => r.id !== id));
  window.dispatchEvent(new Event('schola:attendance-updated'));
}
