/**
 * Import of data saved by Schola 1.x in this browser (localStorage keys
 * schola:registrations, schola:attendance, schola:check-batches, schola:contacts,
 * schola:reminder-log, schola:offering-overrides). The 1.x data is never changed.
 *
 * Rules:
 *  - The 1.x keys are only read. Nothing in them is changed or removed.
 *  - People are matched with samePerson() only (same name AND same email or
 *    phone). Two registrations with the same name but different contact
 *    details become two people; a "possible duplicate" note is added instead.
 *  - Every record gets a stableId derived from the 1.x data, so running the
 *    import again adds only what is new and never duplicates anything.
 *  - Anything that cannot be read or placed is skipped and explained in
 *    plain words in the report's warnings, never guessed at.
 *
 * Schola 1.x had a fixed catalog of eight sample offerings (with local edits
 * kept under schola:offering-overrides) and a built-in sample directory. The
 * catalog is copied below so this importer keeps working after the 1.x code
 * is removed; tests check that the copy matches tests/fixtures/v1SampleData.ts (the 1.x file, kept as a fixture).
 */
import { recordAudit } from '../core/audit';
import type { SignedInUser } from '../core/auth';
import { DEFAULT_OFFERING_KINDS, defaultSettings } from '../core/defaults';
import { stableId } from '../core/ids';
import { dollarsToCents } from '../core/money';
import type {
  Attendance, BaseRecord, CollectionName, DepositBatch, Enrollment, ID, ISODate, Message, Offering, OfferingKind,
  Payment, Person, Presenter, Registration, RecordTypes, SessionLog, Settings, Term, Venue,
} from '../core/model';
import { SETTINGS_ID } from '../core/model';
import { possibleDuplicate, samePerson } from '../core/people';
import { lastSessionDate } from '../core/schedule';
import type { DataStore } from '../core/store';
import { isISODate, localISODate, normalizeName, splitName } from '../core/text';

export interface LegacyImportReport {
  people: number;
  registrations: number;
  enrollments: number;
  payments: number;
  attendance: number;
  batches: number;
  /** Plain-language notes on anything that could not be brought over. */
  warnings: string[];
  /** Offerings (the 1.x catalog), meeting records and sent-reminder records added. */
  offerings: number;
  sessions: number;
  messages: number;
  /** Records skipped because an earlier import already added them. */
  alreadyImported: number;
}

export const LEGACY_KEYS = {
  registrations: 'schola:registrations',
  attendance: 'schola:attendance',
  batches: 'schola:check-batches',
  contacts: 'schola:contacts',
  reminderLog: 'schola:reminder-log',
  overrides: 'schola:offering-overrides',
} as const;

type ReadableStorage = Pick<Storage, 'getItem'>;

const NS = 'schola-v1-import';
const sid = (key: string): ID => stableId(NS, key);

// ── The Schola 1.x catalog and sample directory (copied from Schola 1.x; fixture: tests/fixtures/v1SampleData.ts) ──

export interface LegacyCourse {
  id: string; title: string; instructor: string; day: string; time: string; location: string; capacity: number;
  semester: string; category: string; fee: number; doorPrice: number; description: string; imageUrl?: string;
  format: 'course' | 'lecture' | 'workshop' | 'performance'; weeks: number; startDate: string;
}

export const LEGACY_COURSES: readonly LegacyCourse[] = [
  { id: 'GD-01', title: 'Great Decisions 2025', instructor: 'Dr. A. Rowan', day: 'Tuesday', time: '6:00 PM – 8:00 PM', location: 'Main Campus, Arts Hall Rm 201', capacity: 16, semester: 'Fall 2025', category: 'Current Events', fee: 75, doorPrice: 15, format: 'course', weeks: 8, startDate: '2025-09-02',
    description: 'A guided weekly discussion of eight urgent issues in U.S. foreign policy. Each session opens with a short briefing, then an open seminar. Bring your curiosity — no prior background required.',
    imageUrl: 'https://images.unsplash.com/photo-1529107386315-e1a2ed48a620?w=1200&q=70' },
  { id: 'WM-02', title: 'Writing Memoirs & Life Stories', instructor: 'Prof. B. Holly', day: 'Wednesday', time: '10:00 AM – 12:00 PM', location: 'Main Campus, Arts Hall Rm 105', capacity: 15, semester: 'Fall 2025', category: 'Writing', fee: 85, doorPrice: 15, format: 'workshop', weeks: 10, startDate: '2025-09-03',
    description: 'Turn the stories you carry into pages you can share. Weekly prompts, gentle in-class reading, and one-on-one feedback from our instructor help you shape a polished memoir chapter by the end of term.',
    imageUrl: 'https://images.unsplash.com/photo-1455390582262-044cdead277a?w=1200&q=70' },
  { id: 'HS-03', title: 'Regional History & Culture', instructor: 'Dr. C. Sycamore', day: 'Thursday', time: '1:00 PM – 3:00 PM', location: 'Library Conference Room', capacity: 12, semester: 'Fall 2025', category: 'History', fee: 65, doorPrice: 12, format: 'lecture', weeks: 8, startDate: '2025-09-04',
    description: 'An illustrated lecture series on the people, places, and turning points that shaped our region — from early settlement to the twentieth century. Short film clips and archival photographs accompany each talk.',
    imageUrl: 'https://images.unsplash.com/photo-1461360370896-922624d12aa1?w=1200&q=70' },
  { id: 'AR-04', title: 'Watercolor Painting for Beginners', instructor: 'Ms. D. Willow', day: 'Monday', time: '9:00 AM – 11:30 AM', location: 'Arts Studio A', capacity: 10, semester: 'Fall 2025', category: 'Arts', fee: 120, doorPrice: 25, format: 'workshop', weeks: 8, startDate: '2025-09-01',
    description: 'A hands-on studio course for first-time painters. Learn brush control, simple color theory, and wet-on-wet techniques. All materials supplied on the first day; take home a finished piece each week.',
    imageUrl: 'https://images.unsplash.com/photo-1502691876148-a84978e59af8?w=1200&q=70' },
  { id: 'MU-05', title: 'Music Appreciation & History', instructor: 'Prof. E. Maple', day: 'Friday', time: '2:00 PM – 4:00 PM', location: 'Music Hall, Rm 3', capacity: 14, semester: 'Fall 2025', category: 'Music', fee: 70, doorPrice: 12, format: 'performance', weeks: 10, startDate: '2025-09-05',
    description: 'A friendly tour through four centuries of Western classical music, with live student performances and recorded excerpts at each session. Guest ensembles join us twice during the term.',
    imageUrl: 'https://images.unsplash.com/photo-1465847899084-d164df4dedc6?w=1200&q=70' },
  { id: 'TK-06', title: 'Technology for Everyday Life', instructor: 'Mr. F. Pine', day: 'Tuesday', time: '10:00 AM – 12:00 PM', location: 'Computer Lab', capacity: 8, semester: 'Fall 2025', category: 'Technology', fee: 90, doorPrice: 15, format: 'course', weeks: 6, startDate: '2025-09-02',
    description: 'Confidence with the devices you already own. Smartphones, tablets, email, video calls, and safe shopping online — at a comfortable pace, with patient guidance and plenty of time for questions.',
    imageUrl: 'https://images.unsplash.com/photo-1522199755839-a2bacb67c546?w=1200&q=70' },
  { id: 'FN-07', title: 'Personal Finance & Retirement', instructor: 'Ms. G. Aspen', day: 'Wednesday', time: '2:00 PM – 4:00 PM', location: 'Room 210', capacity: 12, semester: 'Fall 2025', category: 'Finance', fee: 60, doorPrice: 10, format: 'lecture', weeks: 6, startDate: '2025-09-03',
    description: 'Plain-language lectures on the questions that matter most in retirement: Social Security timing, drawdown strategies, estate basics, and avoiding common scams. No product pitches — education only.',
    imageUrl: 'https://images.unsplash.com/photo-1554224155-6726b3ff858f?w=1200&q=70' },
  { id: 'HT-08', title: 'Health & Wellness: Body & Mind', instructor: 'Dr. H. Birchwood', day: 'Thursday', time: '9:00 AM – 10:30 AM', location: 'Wellness Center', capacity: 12, semester: 'Fall 2025', category: 'Health', fee: 55, doorPrice: 10, format: 'workshop', weeks: 8, startDate: '2025-09-04',
    description: 'Gentle movement, balance work, and weekly conversations on sleep, nutrition, and stress. Suitable for all mobility levels — chairs provided and every exercise has a seated option.',
    imageUrl: 'https://images.unsplash.com/photo-1544367567-0f2fcb009e0b?w=1200&q=70' },
];

/**
 * The 1.x built-in sample directory (fictional): only what is needed to read
 * 1.x attendance marks ("s-<id>" keys). These sample people are not imported.
 */
export const LEGACY_DIRECTORY: readonly { id: number; name: string; email: string; phone: string; courses: string[] }[] = [
  { id: 1, name: 'Margaret Yates', email: 'myates@example.com', phone: '(555) 555-0101', courses: ['WM-02', 'AR-04', 'MU-05'] },
  { id: 2, name: 'Margaret Carver', email: 'mcarver@example.com', phone: '(555) 555-0102', courses: ['WM-02', 'FN-07'] },
  { id: 3, name: 'Eugene Irving', email: 'eirving@example.com', phone: '(555) 555-0103', courses: ['TK-06'] },
  { id: 4, name: 'Linda Mercer', email: 'lmercer@example.com', phone: '(555) 555-0104', courses: ['GD-01', 'WM-02', 'AR-04'] },
  { id: 5, name: 'Ralph Lockwood', email: 'rlockwood@example.com', phone: '(555) 555-0105', courses: ['WM-02', 'FN-07'] },
  { id: 6, name: 'Barbara Mercer', email: 'barbaramercer@example.com', phone: '(555) 555-0106', courses: ['MU-05'] },
  { id: 7, name: 'Elaine Underwood', email: 'eunderwood@example.com', phone: '(555) 555-0107', courses: ['HS-03', 'AR-04', 'TK-06'] },
  { id: 8, name: 'Karen Bellamy', email: 'kbellamy@example.com', phone: '(555) 555-0108', courses: ['WM-02', 'TK-06'] },
  { id: 9, name: 'Frank Underwood', email: 'funderwood@example.com', phone: '(555) 555-0109', courses: ['MU-05', 'FN-07'] },
  { id: 10, name: 'Paul Hollis', email: 'phollis@example.com', phone: '(555) 555-0110', courses: ['HS-03'] },
  { id: 11, name: 'Ralph Carver', email: 'rcarver@example.com', phone: '(555) 555-0111', courses: ['GD-01', 'TK-06'] },
  { id: 12, name: 'Gloria Irving', email: 'girving@example.com', phone: '(555) 555-0112', courses: ['WM-02', 'MU-05', 'HT-08'] },
  { id: 13, name: 'Betty Underwood', email: 'bunderwood@example.com', phone: '(555) 555-0113', courses: ['GD-01', 'MU-05'] },
  { id: 14, name: 'Walter Ashford', email: 'washford@example.com', phone: '(555) 555-0114', courses: ['GD-01', 'WM-02'] },
  { id: 15, name: 'James Rutledge', email: 'jrutledge@example.com', phone: '(555) 555-0115', courses: ['WM-02', 'FN-07'] },
  { id: 16, name: 'Betty Mercer', email: 'bettymercer@example.com', phone: '(555) 555-0116', courses: ['GD-01'] },
  { id: 17, name: 'Janet Hollis', email: 'jhollis@example.com', phone: '(555) 555-0117', courses: ['GD-01', 'MU-05', 'TK-06'] },
  { id: 18, name: 'Helen Vernon', email: 'hvernon@example.com', phone: '(555) 555-0118', courses: ['WM-02', 'HT-08'] },
  { id: 19, name: 'Raymond Granger', email: 'rgranger@example.com', phone: '(555) 555-0119', courses: ['GD-01', 'TK-06'] },
  { id: 20, name: 'Patricia Mercer', email: 'pmercer@example.com', phone: '(555) 555-0120', courses: ['WM-02', 'FN-07'] },
  { id: 21, name: 'Harold Hollis', email: 'hhollis@example.com', phone: '(555) 555-0121', courses: ['GD-01', 'HT-08'] },
  { id: 22, name: 'Susan Newland', email: 'snewland@example.com', phone: '(555) 555-0122', courses: ['FN-07'] },
  { id: 23, name: 'Harold Jamison', email: 'hjamison@example.com', phone: '(555) 555-0123', courses: ['AR-04'] },
  { id: 24, name: 'Janet Yates', email: 'jyates@example.com', phone: '(555) 555-0124', courses: ['GD-01', 'HS-03'] },
  { id: 25, name: 'Susan Carver', email: 'scarver@example.com', phone: '(555) 555-0125', courses: ['GD-01', 'MU-05'] },
  { id: 26, name: 'Joan Vernon', email: 'jvernon@example.com', phone: '(555) 555-0126', courses: ['FN-07'] },
  { id: 27, name: 'Betty Ogden', email: 'bogden@example.com', phone: '(555) 555-0127', courses: ['GD-01', 'WM-02'] },
  { id: 28, name: 'Marilyn Irving', email: 'mirving@example.com', phone: '(555) 555-0128', courses: ['MU-05', 'HT-08'] },
  { id: 29, name: 'Gloria Jamison', email: 'gjamison@example.com', phone: '(555) 555-0129', courses: ['MU-05'] },
  { id: 30, name: 'Ruth Granger', email: 'ruthgranger@example.com', phone: '(555) 555-0130', courses: ['GD-01', 'MU-05'] },
  { id: 31, name: 'Ruth Eastman', email: 'reastman@example.com', phone: '(555) 555-0131', courses: ['WM-02'] },
  { id: 32, name: 'Gloria Bellamy', email: 'gbellamy@example.com', phone: '(555) 555-0132', courses: ['GD-01', 'HS-03'] },
];

// ── Reading the 1.x keys (read only) ───────────────────────────────────────

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function defaultStorage(): ReadableStorage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function readKey(storage: ReadableStorage | null, key: string): { found: boolean; value: unknown; unreadable: boolean } {
  let text: string | null = null;
  try {
    text = storage?.getItem(key) ?? null;
  } catch {
    return { found: false, value: undefined, unreadable: false };
  }
  if (text === null || text === '') return { found: false, value: undefined, unreadable: false };
  try {
    return { found: true, value: JSON.parse(text), unreadable: false };
  } catch {
    return { found: true, value: undefined, unreadable: true };
  }
}

/** True when Schola 1.x left records on this device that can be imported. */
export function hasLegacyV1Data(storage: ReadableStorage | null = defaultStorage()): boolean {
  for (const key of [LEGACY_KEYS.registrations, LEGACY_KEYS.attendance, LEGACY_KEYS.batches, LEGACY_KEYS.contacts, LEGACY_KEYS.reminderLog]) {
    const r = readKey(storage, key);
    if (r.unreadable || (Array.isArray(r.value) && r.value.length > 0)) return true;
  }
  const o = readKey(storage, LEGACY_KEYS.overrides);
  return o.unreadable || (isObj(o.value) && Object.keys(o.value).length > 0);
}

// ── Helpers ─────────────────────────────────────────────────────────────────

/** "6:00 PM – 8:00 PM" → { start: '18:00', end: '20:00' }. */
export function parseTimeRange(text: string): { start: string | null; end: string | null } {
  const times = [...text.matchAll(/(\d{1,2}):(\d{2})\s*([AaPp])\.?[Mm]\.?/g)].map(m => {
    let h = Number(m[1]) % 12;
    if (m[3].toLowerCase() === 'p') h += 12;
    return `${String(h).padStart(2, '0')}:${m[2]}`;
  });
  return { start: times[0] ?? null, end: times[1] ?? null };
}

function codeFrom(id: ID): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const hex = id.replace(/-/g, '');
  let s = '';
  for (let i = 0; i < 6; i++) s += alphabet[parseInt(hex.slice(i * 2, i * 2 + 2), 16) % alphabet.length];
  return `${s.slice(0, 3)}-${s.slice(3)}`;
}

function termCode(name: string): string {
  const m = /^(fall|autumn|spring|summer|winter)\s+(\d{4})$/i.exec(name.trim());
  if (!m) return 'V1';
  return `${m[1][0].toUpperCase()}${m[2].slice(2)}`;
}

const toTimestamp = (ms: number, fallback: string): string => (ms > 0 ? new Date(ms).toISOString() : fallback);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function mergeKinds(existing: readonly OfferingKind[], wanted: readonly OfferingKind[]): OfferingKind[] {
  const out = existing.map(k => ({ ...k }));
  for (const k of wanted) if (!out.some(x => x.key === k.key)) out.push({ ...k });
  return out;
}

function mergeCategories(existing: readonly string[], wanted: Iterable<string>): string[] {
  const out = [...existing];
  const lower = new Set(existing.map(c => c.trim().toLowerCase()));
  for (const c of wanted) if (c && !lower.has(c.toLowerCase())) { out.push(c); lower.add(c.toLowerCase()); }
  return out;
}

// ── The import ──────────────────────────────────────────────────────────────

export interface LegacyImportOptions {
  /** Where the 1.x data is read from (default: this browser's localStorage). */
  storage?: ReadableStorage | null;
  /** Who is importing, for the audit trail. */
  user?: SignedInUser | null;
  /** The day of the import (default: today on this device). */
  today?: ISODate;
}

type Pending = { [K in CollectionName]?: RecordTypes[K][] };

export async function importLegacyV1(store: DataStore, opts: LegacyImportOptions = {}): Promise<LegacyImportReport> {
  const storage = opts.storage === undefined ? defaultStorage() : opts.storage;
  const today = opts.today ?? localISODate();
  const nowStamp = new Date().toISOString();
  const warnings: string[] = [];
  const pending: Pending = {};
  const add = <K extends CollectionName>(name: K, rec: RecordTypes[K]) => {
    ((pending[name] ??= []) as RecordTypes[K][]).push(rec);
  };
  const base = (id: ID, at: string) => ({ id, createdAt: at, updatedAt: at, version: 1 });

  const unreadable: string[] = [];
  const list = (key: string, label: string): Obj[] => {
    const r = readKey(storage, key);
    if (r.unreadable || (r.found && !Array.isArray(r.value))) { unreadable.push(label); return []; }
    return Array.isArray(r.value) ? r.value.filter(isObj) : [];
  };
  const regRows = list(LEGACY_KEYS.registrations, 'registrations');
  const attRows = list(LEGACY_KEYS.attendance, 'attendance records');
  const batchRows = list(LEGACY_KEYS.batches, 'check batches');
  const contactRows = list(LEGACY_KEYS.contacts, 'walk-in contacts');
  const logRows = list(LEGACY_KEYS.reminderLog, 'sent reminders');
  const overridesRead = readKey(storage, LEGACY_KEYS.overrides);
  if (overridesRead.unreadable) unreadable.push('offering changes');
  const overrides = isObj(overridesRead.value) ? overridesRead.value : {};

  // What the store already has (to match people and avoid duplicates).
  const existingPeople = (await store.collection('people').list()).filter(p => !p.mergedIntoId);
  const existingEnrollments = await store.collection('enrollments').list();
  const existingTerms = await store.collection('terms').list();

  // ── Term(s), presenters, venues and the 1.x catalog ──
  const courses = LEGACY_COURSES.map(c => {
    const o = isObj(overrides[c.id]) ? overrides[c.id] as Obj : {};
    return {
      ...c,
      description: typeof o.description === 'string' ? o.description : c.description,
      imageUrl: typeof o.imageUrl === 'string' ? (o.imageUrl.trim() || undefined) : c.imageUrl,
      doorPrice: typeof o.doorPrice === 'number' && o.doorPrice >= 0 ? o.doorPrice : c.doorPrice,
      startDate: isISODate(o.startDate) ? o.startDate : c.startDate,
      weeks: typeof o.weeks === 'number' && Number.isInteger(o.weeks) && o.weeks >= 1 ? o.weeks : c.weeks,
    };
  });
  const setupStamp = `${courses.reduce((m, c) => (c.startDate < m ? c.startDate : m), courses[0].startDate)}T12:00:00.000Z`;
  const offeringById = new Map<string, Offering>();
  const termIds = new Map<string, ID>();
  let nextSeq = existingTerms.reduce((m, t) => Math.max(m, t.sequence), 0) + 1;
  for (const semester of [...new Set(courses.map(c => c.semester))]) {
    const id = sid(`term:${semester}`);
    termIds.set(semester, id);
    const existing = existingTerms.find(t => t.id === id);
    if (existing) continue;
    const mine = courses.filter(c => c.semester === semester);
    const start = mine.reduce((m, c) => (c.startDate < m ? c.startDate : m), mine[0].startDate);
    const ends = mine.map(c => lastSessionDate({ kind: 'weekly', firstDate: c.startDate, everyNWeeks: 1, count: c.weeks, until: null, skipDates: [], start: null, end: null })!);
    const end = ends.reduce((m, d) => (d > m ? d : m), ends[0]);
    const term: Term = {
      ...base(id, setupStamp), name: semester, code: termCode(semester), sequence: nextSeq++, startDate: start, endDate: end,
      registrationOpens: null, registrationCloses: null, status: end < today ? 'closed' : 'open',
      notes: 'Imported from Schola 1.x.',
    };
    add('terms', term);
  }
  for (const name of [...new Set(courses.map(c => c.instructor))]) {
    const p: Presenter = {
      ...base(sid(`presenter:${name}`), setupStamp), name, bio: '', defaultFeeCents: 0, taxFormOnFile: false, active: true,
      notes: 'Imported from Schola 1.x.', custom: {},
    };
    add('presenters', p);
  }
  for (const name of [...new Set(courses.map(c => c.location))]) {
    const v: Venue = { ...base(sid(`venue:${name}`), setupStamp), name, capacity: null, active: true };
    add('venues', v);
  }
  courses.forEach((c, i) => {
    const time = parseTimeRange(c.time);
    const o: Offering = {
      ...base(sid(`offering:${c.id}`), setupStamp), termId: termIds.get(c.semester)!, number: c.id, title: c.title,
      description: c.description, kind: c.format, category: c.category, status: 'published',
      presenterIds: [sid(`presenter:${c.instructor}`)], hostId: null, venueId: sid(`venue:${c.location}`),
      schedule: { kind: 'weekly', firstDate: c.startDate, everyNWeeks: 1, count: c.weeks, until: null, skipDates: [], start: time.start, end: time.end },
      capacity: c.capacity, feeCents: dollarsToCents(c.fee), memberFeeCents: null, doorPriceCents: dollarsToCents(c.doorPrice),
      presenterFeeCents: 0, otherCostCents: 0, ...(c.imageUrl ? { imageUrl: c.imageUrl } : {}), catalogOrder: i + 1, custom: {},
    };
    offeringById.set(c.id, o);
    add('offerings', o);
  });

  // ── People and registrations ──
  const people: Person[] = [...existingPeople];
  const enrolledKeys = new Map<string, ID>(); // personId|offeringId → enrollment id (non-cancelled)
  for (const e of existingEnrollments) if (e.status !== 'cancelled') enrolledKeys.set(`${e.personId}|${e.offeringId}`, e.id);
  const regKeyByLegacyId = new Map<string, string>();
  const personByRegKey = new Map<string, ID>();
  const regInfo: { key: string; raw: Obj; personId: ID; courseIds: string[]; recordedAt: number }[] = [];
  const paymentByRegKey = new Map<string, Payment>();
  let skippedNoName = 0;
  let unknownCourses = 0;
  let alreadyEnrolled = 0;

  const seenRegIds = new Set<string>();
  const sortedRegs = regRows.map((raw, index) => ({ raw, index }))
    .sort((a, b) => num(a.raw.recordedAt) - num(b.raw.recordedAt) || a.index - b.index);
  for (const { raw, index } of sortedRegs) {
    const name = str(raw.studentName).replace(/\s+/g, ' ');
    if (!name) { skippedNoName++; continue; }
    const legacyId = str(raw.id);
    let key = legacyId || `no-id:${num(raw.recordedAt)}:${normalizeName(name)}:${index}`;
    if (seenRegIds.has(key)) key = `${key}#${index}`;
    seenRegIds.add(key);
    if (legacyId && !regKeyByLegacyId.has(legacyId)) regKeyByLegacyId.set(legacyId, key);

    const recordedAt = num(raw.recordedAt);
    const at = toTimestamp(recordedAt, nowStamp);
    const { firstName, lastName } = splitName(name);
    const email = str(raw.email);
    const phone = str(raw.phone);
    const identity = { firstName, lastName, email, phone };
    let person = people.find(p => samePerson(p, identity));
    if (!person) {
      const dob = str(raw.dob);
      person = {
        ...base(sid(`person:${key}`), at), firstName, lastName,
        ...(email ? { email } : {}), ...(phone ? { phone } : {}),
        ...(str(raw.street) ? { street: str(raw.street) } : {}), ...(str(raw.city) ? { city: str(raw.city) } : {}),
        ...(str(raw.state) ? { state: str(raw.state) } : {}), ...(str(raw.zip) ? { zip: str(raw.zip) } : {}),
        birthDate: isISODate(dob) ? dob : null, memberStatus: 'non-member', memberSince: null,
        contactPrefs: { email: !!email, sms: false, mail: !!str(raw.street) }, notes: 'Imported from Schola 1.x.',
        mergedIntoId: null, custom: {},
      };
      people.push(person);
      add('people', person);
    }
    personByRegKey.set(key, person.id);

    const regId = sid(`registration:${key}`);
    const courseIds = [...new Set(Array.isArray(raw.courseIds) ? raw.courseIds.filter((x): x is string => typeof x === 'string') : [])];
    const known = courseIds.filter(cid => offeringById.has(cid));
    unknownCourses += courseIds.length - known.length;
    let total = 0;
    for (const cid of known) {
      const o = offeringById.get(cid)!;
      const enrollmentId = sid(`enrollment:${key}:${cid}`);
      const holder = enrolledKeys.get(`${person.id}|${o.id}`);
      if (holder && holder !== enrollmentId) { alreadyEnrolled++; continue; }
      enrolledKeys.set(`${person.id}|${o.id}`, enrollmentId);
      total += o.feeCents;
      const e: Enrollment = {
        ...base(enrollmentId, at), registrationId: regId, personId: person.id, offeringId: o.id, priceCents: o.feeCents,
        status: 'enrolled', waitlistPosition: null, custom: {},
      };
      add('enrollments', e);
    }
    const sent = raw.confirmationSent === true;
    const regCourse = known.length === 1 ? offeringById.get(known[0])! : null;
    const r: Registration = {
      ...base(regId, at), personId: person.id,
      termId: (known.length ? offeringById.get(known[0])!.termId : null) ?? termIds.get(LEGACY_COURSES[0].semester) ?? null,
      source: raw.mode === 'paper' ? 'paper' : 'online', status: 'confirmed', confirmationCode: codeFrom(regId),
      submittedAt: at, enteredByUserId: null, totalCents: total,
      confirmation: { emailedAt: sent ? at : null, textedAt: null, mailedAt: null, printedAt: null },
      notes: `Imported from Schola 1.x${sent ? ' (confirmation was marked as sent there; the date it was sent was not recorded)' : ''}.`,
      custom: {},
    };
    add('registrations', r);
    regInfo.push({ key, raw, personId: person.id, courseIds: known, recordedAt });

    const amount = Math.max(0, dollarsToCents(num(raw.amountEnclosed)));
    if (amount > 0) {
      const m = str(raw.paymentMethod);
      const method: Payment['method'] = m === 'cash' || m === 'check' || m === 'card' ? m : 'other';
      const p: Payment = {
        ...base(sid(`payment:${key}`), at), personId: person.id, registrationId: regId, offeringId: regCourse?.id ?? null,
        termId: r.termId, kind: 'registration', method, amountCents: amount, receivedOn: localISODate(new Date(recordedAt || Date.now())),
        ...(method === 'check' && str(raw.checkNumber) ? { checkNumber: str(raw.checkNumber) } : {}),
        batchId: null, recordedByUserId: null, notes: 'Imported from Schola 1.x.',
      };
      paymentByRegKey.set(key, p);
      add('payments', p);
    }
  }

  // ── Check batches ──
  let batchLinesSkipped = 0;
  const seenBatch = new Set<string>();
  batchRows.forEach((raw, index) => {
    let key = str(raw.id) || `no-id:${num(raw.preparedAt)}:${index}`;
    if (seenBatch.has(key)) key = `${key}#${index}`;
    seenBatch.add(key);
    const id = sid(`batch:${key}`);
    const at = toTimestamp(num(raw.preparedAt), nowStamp);
    const b: DepositBatch = {
      ...base(id, at), label: str(raw.label) || 'Batch', preparedByName: str(raw.preparedBy), preparedAt: at, depositedOn: null,
      notes: [str(raw.notes), 'Imported from Schola 1.x.'].filter(Boolean).join(' '),
    };
    add('batches', b);
    const regIds = Array.isArray(raw.registrationIds) ? raw.registrationIds.filter((x): x is string => typeof x === 'string') : [];
    for (const legacyRegId of regIds) {
      const p = paymentByRegKey.get(regKeyByLegacyId.get(legacyRegId) ?? legacyRegId);
      if (!p || p.batchId) { batchLinesSkipped++; continue; }
      p.batchId = id;
    }
  });

  // ── Attendance ──
  // Roster keys as Schola 1.x made them (rosterFor in 1.x's src/utils/enrollment.ts): directory
  // members "s-<id>"; registrants "r-<name>", or "r-<name>~<registration id>" for a
  // second, different person with the same name.
  const rosterKeys = (courseId: string): Map<string, ID | null> => {
    const keys = new Map<string, ID | null>();
    type Member = { key: string; name: string; email: string; phone: string; personId: ID | null };
    const members: Member[] = [];
    for (const s of LEGACY_DIRECTORY.filter(d => d.courses.includes(courseId))) {
      members.push({ key: `s-${s.id}`, name: s.name, email: s.email, phone: s.phone, personId: null });
      keys.set(`s-${s.id}`, null);
    }
    const asIdentity = (m: { name: string; email: string; phone: string }) => ({ ...splitName(m.name), email: m.email, phone: m.phone });
    const used = new Set(keys.keys());
    for (const info of [...regInfo].sort((a, b) => a.recordedAt - b.recordedAt)) {
      if (!info.courseIds.includes(courseId)) continue;
      const name = str(info.raw.studentName).replace(/\s+/g, ' ');
      const details = { name, email: str(info.raw.email), phone: str(info.raw.phone) };
      const same = members.find(m => samePerson(asIdentity(m), asIdentity(details)));
      if (same) {
        // 1.x showed this registrant under the matching directory member (or an earlier
        // registrant): the same person, so that row's marks belong to them.
        if (same.personId === null) {
          same.personId = info.personId;
          keys.set(same.key, info.personId);
        }
        continue;
      }
      let k = `r-${normalizeName(name)}`;
      if (used.has(k)) k = `r-${normalizeName(name)}~${str(info.raw.id)}`;
      used.add(k);
      keys.set(k, info.personId);
      members.push({ key: k, ...details, personId: info.personId });
    }
    return keys;
  };

  const latest = new Map<string, Obj>();
  let attendanceSkipped = 0;
  for (const raw of attRows) {
    const cid = str(raw.courseId);
    if (!offeringById.has(cid) || !isISODate(raw.sessionDate)) { attendanceSkipped++; continue; }
    const k = `${cid}|${raw.sessionDate}`;
    const prev = latest.get(k);
    if (!prev || num(raw.recordedAt) >= num(prev.recordedAt)) latest.set(k, raw);
  }
  let marksUnresolved = 0;
  let countsOnly = 0;
  const rosterCache = new Map<string, Map<string, ID | null>>();
  for (const raw of latest.values()) {
    const cid = str(raw.courseId);
    const date = raw.sessionDate as string;
    const o = offeringById.get(cid)!;
    const at = toTimestamp(num(raw.recordedAt), `${date}T12:00:00.000Z`);
    const doorCount = Math.max(0, Math.round(num(raw.doorCount)));
    const notes: string[] = [];
    if (str(raw.notes)) notes.push(str(raw.notes));
    const keys = Array.isArray(raw.presentKeys) ? raw.presentKeys.filter((x): x is string => typeof x === 'string') : null;
    if (!keys) {
      countsOnly++;
      notes.push(`Schola 1.x recorded ${Math.max(0, Math.round(num(raw.registeredPresent)))} of ${Math.max(0, Math.round(num(raw.registeredEnrolled)))} registered people present, without their names.`);
    } else {
      if (!rosterCache.has(cid)) rosterCache.set(cid, rosterKeys(cid));
      const roster = rosterCache.get(cid)!;
      const present = new Set<ID>();
      for (const k of keys) {
        const pid = roster.get(k);
        if (pid) present.add(pid); else marksUnresolved++;
      }
      // Registrants on the 1.x roster at the time who were not ticked were marked absent.
      const onRoster = new Set<ID>();
      for (const info of regInfo) {
        if (info.courseIds.includes(cid) && info.recordedAt <= num(raw.recordedAt)) onRoster.add(info.personId);
      }
      for (const pid of new Set([...present, ...onRoster])) {
        const a: Attendance = { ...base(sid(`attendance:${cid}:${date}:${pid}`), at), offeringId: o.id, date, personId: pid, present: present.has(pid) };
        add('attendance', a);
      }
    }
    const s: SessionLog = {
      ...base(sid(`session:${cid}:${date}`), at), offeringId: o.id, date, held: true, walkInCount: doorCount,
      ...(notes.length ? { notes: notes.join(' ') } : {}), recordedByUserId: null,
    };
    add('sessions', s);
    const door = Math.max(0, dollarsToCents(num(raw.doorRevenue)));
    if (door > 0) {
      const p: Payment = {
        ...base(sid(`payment:door:${cid}:${date}`), at), personId: null, registrationId: null, offeringId: o.id, termId: o.termId,
        kind: 'door', method: 'other', amountCents: door, receivedOn: date, batchId: null, recordedByUserId: null,
        notes: `Door money recorded with attendance in Schola 1.x (${plural(doorCount, 'walk-in')}); how it was paid was not recorded.`,
      };
      add('payments', p);
    }
    const donations = Math.max(0, dollarsToCents(num(raw.donations)));
    if (donations > 0) {
      const p: Payment = {
        ...base(sid(`payment:donation:${cid}:${date}`), at), personId: null, registrationId: null, offeringId: o.id, termId: o.termId,
        kind: 'donation', method: 'other', amountCents: donations, receivedOn: date, batchId: null, recordedByUserId: null,
        notes: 'Donations recorded with attendance in Schola 1.x; how they were paid was not recorded.',
      };
      add('payments', p);
    }
  }

  // ── Walk-in contacts → people (only when not already known) ──
  let contactsSkipped = 0;
  let contactsKnown = 0;
  contactRows.forEach((raw, index) => {
    const name = str(raw.name).replace(/\s+/g, ' ');
    if (!name) { contactsSkipped++; return; }
    const { firstName, lastName } = splitName(name);
    const email = str(raw.email);
    const phone = str(raw.phone);
    const identity = { firstName, lastName, email, phone };
    if (people.some(p => samePerson(p, identity))) { contactsKnown++; return; }
    const key = str(raw.id) || `no-id:${normalizeName(name)}:${index}`;
    const p: Person = {
      ...base(sid(`contact:${key}`), nowStamp), firstName, lastName, ...(email ? { email } : {}), ...(phone ? { phone } : {}),
      birthDate: null, memberStatus: 'prospect', memberSince: null, contactPrefs: { email: !!email, sms: !!phone, mail: false },
      howHeard: 'Walk-in contact list in Schola 1.x',
      notes: [str(raw.notes), 'Imported from the Schola 1.x walk-in contact list.'].filter(Boolean).join(' '),
      mergedIntoId: null, custom: {},
    };
    people.push(p);
    add('people', p);
  });

  // ── Sent reminders → messages ──
  logRows.forEach((raw, index) => {
    const key = str(raw.id) || `no-id:${num(raw.sentAt)}:${index}`;
    const channel = raw.channel === 'sms' ? 'sms' : 'email';
    const at = toTimestamp(num(raw.sentAt), nowStamp);
    const ids = Array.isArray(raw.courseIds) ? raw.courseIds.filter((x): x is string => typeof x === 'string' && offeringById.has(x)) : [];
    const m: Message = {
      ...base(sid(`message:${key}`), at), channel, purpose: 'weekly',
      subject: `Weekly reminder${str(raw.weekStart) ? ` for the week of ${str(raw.weekStart)}` : ''}${raw.channel === 'both' ? ' (email and text)' : ''}`,
      recipientCount: Math.max(0, Math.round(num(raw.recipientCount))), termId: termIds.get(LEGACY_COURSES[0].semester) ?? null,
      offeringIds: ids.map(c => offeringById.get(c)!.id), status: 'handed-off', sentAt: at, sentByUserId: null,
    };
    add('messages', m);
  });

  // ── Keep only what is new, then write it all at once ──
  let alreadyImported = 0;
  const toWrite: Pending = {};
  for (const [name, rows] of Object.entries(pending) as [CollectionName, BaseRecord[]][]) {
    const have = new Set((await store.collection(name).list()).map(r => r.id));
    const fresh = rows.filter(r => !have.has(r.id));
    alreadyImported += rows.length - fresh.length;
    if (fresh.length) (toWrite as Record<string, BaseRecord[]>)[name] = fresh;
  }

  // People added now who share a name, email or phone with someone else (kept apart, flagged).
  const written = (toWrite.people ?? []) as Person[];
  const writtenIds = new Set(written.map(p => p.id));
  const everyone = [...existingPeople, ...written];
  let sameNamePairs = 0;
  for (let i = 0; i < everyone.length; i++) {
    for (let j = i + 1; j < everyone.length; j++) {
      const a = everyone[i];
      const b = everyone[j];
      if (a.id === b.id || (!writtenIds.has(a.id) && !writtenIds.has(b.id))) continue;
      if (possibleDuplicate(a, b)) sameNamePairs++;
    }
  }
  const noContactPeople = written.filter(p => !p.email && !p.phone).length;
  const n = (name: CollectionName) => toWrite[name]?.length ?? 0;
  const termId = termIds.get(LEGACY_COURSES[0].semester) ?? null;
  const categories = new Set(courses.map(c => c.category));
  const anythingNew = Object.keys(toWrite).length > 0;

  if (anythingNew) {
    const work = async (tx: DataStore) => {
      const current = await tx.collection('settings').get(SETTINGS_ID);
      if (current) {
        await tx.collection('settings').update(SETTINGS_ID, {
          offeringKinds: mergeKinds(current.offeringKinds, DEFAULT_OFFERING_KINDS),
          categories: mergeCategories(current.categories, categories),
          currentTermId: current.currentTermId ?? termId,
        }, { expectedVersion: current.version });
      } else {
        const s: Settings = { ...defaultSettings(nowStamp), currentTermId: termId };
        s.categories = mergeCategories(s.categories, categories);
        await tx.collection('settings').putMany([s]);
      }
      for (const name of Object.keys(toWrite) as CollectionName[]) {
        await tx.collection(name).putMany(toWrite[name] as never);
      }
    };
    if (store.transaction) await store.transaction(work);
    else await work(store);
  }

  // ── Plain-language notes ──
  if (unreadable.length) warnings.push(`Some Schola 1.x lists could not be read and were skipped: ${unreadable.join(', ')}.`);
  if (skippedNoName) warnings.push(`${plural(skippedNoName, 'registration')} had no name on ${skippedNoName === 1 ? 'it' : 'them'} and ${skippedNoName === 1 ? 'was' : 'were'} skipped.`);
  if (unknownCourses) warnings.push(`${plural(unknownCourses, 'class choice')} named an offering that no longer exists and ${unknownCourses === 1 ? 'was' : 'were'} skipped.`);
  if (alreadyEnrolled) warnings.push(`${plural(alreadyEnrolled, 'class choice')} repeated an enrollment the same person already had, so ${alreadyEnrolled === 1 ? 'it was' : 'they were'} not added twice.`);
  if (noContactPeople) warnings.push(`${plural(noContactPeople, 'person', 'people')} had no email or phone number, so ${noContactPeople === 1 ? 'they were' : 'they were each'} added as a new person: Schola cannot tell whether they are someone already in People. Check People for possible duplicates.`);
  if (sameNamePairs) warnings.push(`${plural(sameNamePairs, 'pair')} of people share a name (or an email or phone) but not enough to be sure they are the same person, so they were kept apart. Review them under People → possible duplicates; merging is your decision.`);
  if (batchLinesSkipped) warnings.push(`${plural(batchLinesSkipped, 'check')} listed in a batch could not be matched to a payment and ${batchLinesSkipped === 1 ? 'was' : 'were'} left out of the batch.`);
  if (attendanceSkipped) warnings.push(`${plural(attendanceSkipped, 'attendance record')} named an unknown offering or date and ${attendanceSkipped === 1 ? 'was' : 'were'} skipped.`);
  if (countsOnly) warnings.push(`${plural(countsOnly, 'attendance record')} from an older Schola 1.x had only head counts, not names; the counts are kept in the meeting notes.`);
  if (marksUnresolved) warnings.push(`${plural(marksUnresolved, 'attendance mark')} belonged to people in the built-in sample directory of Schola 1.x (not real registrations) or could not be matched, and ${marksUnresolved === 1 ? 'was' : 'were'} not brought over.`);
  if (contactsSkipped) warnings.push(`${plural(contactsSkipped, 'walk-in contact')} had no name and ${contactsSkipped === 1 ? 'was' : 'were'} skipped.`);
  if (contactsKnown) warnings.push(`${plural(contactsKnown, 'walk-in contact')} matched someone already in People and ${contactsKnown === 1 ? 'was' : 'were'} not added again.`);
  if (!anythingNew && alreadyImported > 0) warnings.push('Everything from Schola 1.x had already been imported. Nothing new was added.');

  const report: LegacyImportReport = {
    people: n('people'), registrations: n('registrations'), enrollments: n('enrollments'), payments: n('payments'),
    attendance: n('attendance'), batches: n('batches'), warnings, offerings: n('offerings'), sessions: n('sessions'),
    messages: n('messages'), alreadyImported,
  };

  if (anythingNew) {
    await recordAudit(store, opts.user ?? null, {
      action: 'import',
      summary: `Imported data saved by Schola 1.x on this device: ${plural(report.people, 'person', 'people')}, ` +
        `${plural(report.registrations, 'registration')}, ${plural(report.payments, 'payment')}, ` +
        `${plural(report.attendance, 'attendance mark')}, ${plural(report.batches, 'batch', 'batches')}.`,
    });
  }
  return report;
}

