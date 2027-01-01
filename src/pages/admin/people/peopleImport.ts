/**
 * Importing people from a CSV file, in two steps: planPeopleImport works out
 * what the file would do (nothing is saved), applyPeopleImport saves it all or
 * nothing.
 *
 * Identity rule (docs/ARCHITECTURE.md): a row is someone already here only
 * when samePerson() says so (same name AND the same email or phone), or when
 * it has the same name and the same student ID. Anything else becomes a new
 * person, but one student ID never ends up on two people. Rows that only look like someone (same name, or
 * same email/phone with another name) are added as new people and flagged for
 * the "Possible duplicates" review. Nothing is ever merged here.
 */
import Papa from 'papaparse';
import type { SignedInUser } from '../../../core/auth';
import { recordAudit } from '../../../core/audit';
import { runAllOrNothing } from '../../../core/merge';
import type {
  CustomFieldDef, CustomValue, MemberStatus, NewRecord, Person, RecordPatch,
} from '../../../core/model';
import { personName, possibleDuplicate, samePerson } from '../../../core/people';
import type { DataStore } from '../../../core/store';
import { isISODate, isRealDate, isValidEmail, normalizeName, splitName } from '../../../core/text';

type Column =
  | 'firstName' | 'lastName' | 'name' | 'studentNumber' | 'email' | 'phone' | 'cellPhone' | 'building' | 'unit' | 'street' | 'city' | 'state' | 'zip' | 'birthDate'
  | 'memberStatus' | 'memberSince' | 'emergencyContactName' | 'emergencyContactPhone' | 'accessibilityNeeds'
  | 'howHeard' | 'notes' | 'prefEmail' | 'prefNews' | 'prefSms' | 'prefMail';

/** Column names accepted for each field (compared lower-case, without punctuation). */
const HEADERS: Record<Column, string[]> = {
  firstName: ['first name', 'firstname', 'first', 'given name'],
  lastName: ['last name', 'lastname', 'last', 'surname', 'family name'],
  name: ['name', 'full name', 'student name', 'student'],
  studentNumber: ['student id', 'student number', 'student no', 'resident id', 'id number'],
  email: ['email', 'email address', 'e mail'],
  phone: ['phone', 'phone number', 'telephone', 'home phone'],
  cellPhone: ['cell phone', 'cell', 'mobile', 'mobile phone', 'cell number', 'cell phone number'],
  building: ['building', 'building name'],
  unit: ['unit', 'unit number', 'apartment', 'apt', 'unit no'],
  street: ['street', 'address', 'street address', 'address 1', 'address1'],
  city: ['city', 'town'],
  state: ['state', 'province'],
  zip: ['zip', 'zip code', 'zipcode', 'postal code'],
  birthDate: ['birth date', 'birthdate', 'date of birth', 'dob', 'birthday'],
  memberStatus: ['member status', 'membership', 'member'],
  memberSince: ['member since'],
  emergencyContactName: ['emergency contact', 'emergency contact name'],
  emergencyContactPhone: ['emergency contact phone', 'emergency phone'],
  accessibilityNeeds: ['accessibility needs', 'accessibility'],
  howHeard: ['how heard', 'how they heard', 'heard about us', 'how they heard about us'],
  notes: ['notes', 'note', 'comments'],
  prefEmail: ['contact by email', 'ok to email'],
  prefNews: ['weekly email', 'newsletter'],
  prefSms: ['contact by text', 'ok to text'],
  prefMail: ['contact by mail', 'ok to mail'],
};

const norm = (h: string) => normalizeName(h.replace(/[_\-.:]/g, ' ').replace(/\s+/g, ' '));

export interface ImportProblem {
  /** Line in the file (the header is line 1). */
  line: number;
  message: string;
}

export interface NewPersonRow {
  line: number;
  record: NewRecord<Person>;
  /** Looks like someone already here or earlier in the file; listed for review, not merged. */
  possibleDuplicate: boolean;
}

export interface MatchedRow {
  line: number;
  person: Person;
  /** Details that were blank on the record and the file fills in. Empty = nothing to change. */
  fill: RecordPatch<Person>;
}

export interface PeopleImportPlan {
  rows: number;
  toAdd: NewPersonRow[];
  matched: MatchedRow[];
  problems: ImportProblem[];
  /** Columns that were not recognised (ignored). */
  ignoredColumns: string[];
}

function parseDate(raw: string): string | null | 'bad' {
  const s = raw.trim();
  if (!s) return null;
  if (isISODate(s)) return s;
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (m) {
    const [mo, d, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (isRealDate(y, mo, d)) return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  return 'bad';
}

function parseStatus(raw: string): MemberStatus | 'bad' | null {
  const s = norm(raw);
  if (!s) return null;
  if (['member', 'yes', 'y', 'true', 'current'].includes(s)) return 'member';
  if (['non member', 'nonmember', 'not a member', 'no', 'n', 'false'].includes(s)) return 'non-member';
  if (['honorary', 'honorary member'].includes(s)) return 'honorary';
  if (['prospect', 'prospective', 'prospective member'].includes(s)) return 'prospect';
  return 'bad';
}

function parseYesNo(raw: string): boolean | null {
  const s = norm(raw);
  if (['yes', 'y', 'true', '1', 'x'].includes(s)) return true;
  if (['no', 'n', 'false', '0'].includes(s)) return false;
  return null;
}

function parseCustom(def: CustomFieldDef, raw: string): CustomValue | 'bad' {
  const s = raw.trim();
  if (!s) return null;
  switch (def.type) {
    case 'number': { const n = Number(s.replace(/,/g, '')); return Number.isFinite(n) ? n : 'bad'; }
    case 'yesno': { const b = parseYesNo(s); return b === null ? 'bad' : b; }
    case 'date': { const d = parseDate(s); return d === 'bad' ? 'bad' : d; }
    case 'choice': return def.options && !def.options.includes(s) ? 'bad' : s;
    default: return s;
  }
}

const isBlank = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

/**
 * Work out what importing `csvText` would do. `existing` is every person
 * record (merged ones are ignored). Nothing is saved.
 */
export function planPeopleImport(csvText: string, existing: readonly Person[], customFields: readonly CustomFieldDef[] = []): PeopleImportPlan {
  const parsed = Papa.parse<Record<string, string>>(csvText.replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: 'greedy' });
  const headers = parsed.meta.fields ?? [];
  const byHeader = new Map<string, Column | { custom: CustomFieldDef }>();
  const ignored: string[] = [];
  const personFields = customFields.filter(f => f.entity === 'person');
  for (const h of headers) {
    const n = norm(h);
    const col = (Object.keys(HEADERS) as Column[]).find(c => HEADERS[c].includes(n));
    const custom = personFields.find(f => norm(f.label) === n || norm(f.key) === n);
    if (col) byHeader.set(h, col);
    else if (custom) byHeader.set(h, { custom });
    else if (n) ignored.push(h);
  }

  const live = existing.filter(p => !p.mergedIntoId);
  const problems: ImportProblem[] = [];
  const toAdd: NewPersonRow[] = [];
  const matched: MatchedRow[] = [];
  const matchedIds = new Map<string, number>();

  parsed.data.forEach((row, i) => {
    const line = i + 2;
    const get = (c: Column): string => {
      for (const [h, target] of byHeader) if (target === c) return String(row[h] ?? '').trim();
      return '';
    };
    let firstName = get('firstName');
    let lastName = get('lastName');
    if (!firstName && !lastName && get('name')) ({ firstName, lastName } = splitName(get('name')));
    if (!firstName || !lastName) {
      problems.push({ line, message: 'No first and last name, so the row was skipped. Add the name in the file and import again.' });
      return;
    }
    const rowProblems: string[] = [];
    const email = get('email');
    if (email && !isValidEmail(email)) rowProblems.push(`the email “${email}” is not a valid address`);
    const birth = parseDate(get('birthDate'));
    if (birth === 'bad') rowProblems.push(`the birth date “${get('birthDate')}” is not a date (use 1950-03-14 or 3/14/1950)`);
    const since = parseDate(get('memberSince'));
    if (since === 'bad') rowProblems.push(`the member-since date “${get('memberSince')}” is not a date`);
    const status = parseStatus(get('memberStatus'));
    if (status === 'bad') rowProblems.push(`the membership “${get('memberStatus')}” is not one of member, not a member, honorary or prospect`);
    const custom: Record<string, CustomValue> = {};
    for (const [h, target] of byHeader) {
      if (typeof target === 'string') continue;
      const v = parseCustom(target.custom, String(row[h] ?? ''));
      if (v === 'bad') rowProblems.push(`“${row[h]}” is not a valid value for ${target.custom.label}`);
      else if (v !== null) custom[target.custom.key] = v;
    }
    if (rowProblems.length > 0) {
      problems.push({ line, message: `Skipped: ${rowProblems.join('; ')}. Fix it in the file and import again.` });
      return;
    }

    const pref = (c: Column, fallback: boolean) => parseYesNo(get(c)) ?? fallback;
    const record: NewRecord<Person> = {
      firstName, lastName,
      studentNumber: get('studentNumber') || undefined,
      email: email || undefined,
      phone: get('phone') || undefined,
      cellPhone: get('cellPhone') || undefined,
      building: get('building') || undefined,
      unit: get('unit') || undefined,
      street: get('street') || undefined,
      city: get('city') || undefined,
      state: get('state') || undefined,
      zip: get('zip') || undefined,
      birthDate: birth as string | null,
      memberStatus: (status as MemberStatus | null) ?? 'non-member',
      memberSince: since as string | null,
      emergencyContactName: get('emergencyContactName') || undefined,
      emergencyContactPhone: get('emergencyContactPhone') || undefined,
      accessibilityNeeds: get('accessibilityNeeds') || undefined,
      contactPrefs: { email: pref('prefEmail', !!email), sms: pref('prefSms', false), mail: pref('prefMail', true), ...(parseYesNo(get('prefNews')) === false && pref('prefEmail', !!email) ? { weekly: false } : {}) },
      howHeard: get('howHeard') || undefined,
      notes: get('notes') || undefined,
      mergedIntoId: null,
      custom,
    };
    for (const k of Object.keys(record) as (keyof typeof record)[]) if (record[k] === undefined) delete record[k];

    const number = normalizeName(record.studentNumber ?? '');
    const sameNumber = (p: Pick<Person, 'studentNumber'>) => !!number && normalizeName(p.studentNumber ?? '') === number;
    const sameName = (p: Pick<Person, 'firstName' | 'lastName'>) => normalizeName(personName(p)) === normalizeName(personName(record));
    const other = live.find(p => sameNumber(p) && !sameName(p));
    if (other) {
      problems.push({ line, message: `Skipped: the student ID ${record.studentNumber} belongs to ${personName(other)}. Correct the ID or the name in the file and import again.` });
      return;
    }

    // Someone already here: the same name with the same email, phone or student ID.
    const isSame = (p: Pick<Person, 'firstName' | 'lastName' | 'email' | 'phone' | 'cellPhone' | 'studentNumber'>) => samePerson(p, record) || (sameNumber(p) && sameName(p));
    const same = live.filter(isSame);
    if (same.length > 1) {
      problems.push({
        line,
        message: `Skipped: ${personName(record)} matches ${same.length} people already here, who may be duplicates of each other. Review “Possible duplicates” first, then import again.`,
      });
      return;
    }
    if (same.length === 1) {
      const person = same[0];
      if (number && person.studentNumber?.trim() && !sameNumber(person)) {
        problems.push({ line, message: `Skipped: ${personName(person)} has the student ID ${person.studentNumber} here and ${record.studentNumber} in the file. Find out which one is right first.` });
        return;
      }
      const earlier = matchedIds.get(person.id);
      if (earlier !== undefined) {
        problems.push({ line, message: `Skipped: the same person as line ${earlier} (${personName(record)}), already in the directory.` });
        return;
      }
      matchedIds.set(person.id, line);
      matched.push({ line, person, fill: blanksFilled(person, record) });
      return;
    }
    const inFile = toAdd.find(r => isSame(r.record));
    if (inFile) {
      problems.push({ line, message: `Skipped: the same person as line ${inFile.line} (${personName(record)}); added once.` });
      return;
    }
    const numberInFile = toAdd.find(r => sameNumber(r.record));
    if (numberInFile) {
      problems.push({ line, message: `Skipped: line ${numberInFile.line} has the same student ID (${record.studentNumber}) for ${personName(numberInFile.record)}.` });
      return;
    }
    const looksLike = live.some(p => possibleDuplicate(p, record)) || toAdd.some(r => possibleDuplicate(r.record, record));
    toAdd.push({ line, record, possibleDuplicate: looksLike });
  });

  return { rows: parsed.data.length, toAdd, matched, problems, ignoredColumns: ignored };
}

const FILLABLE: (keyof Person)[] = [
  'studentNumber', 'email', 'phone', 'cellPhone', 'building', 'unit', 'street', 'city', 'state', 'zip', 'birthDate', 'memberSince', 'emergencyContactName',
  'emergencyContactPhone', 'accessibilityNeeds', 'howHeard', 'notes',
];

/** Details blank on the record that the file supplies. Nothing recorded is overwritten. */
function blanksFilled(p: Person, r: NewRecord<Person>): RecordPatch<Person> {
  const patch: Record<string, unknown> = {};
  for (const k of FILLABLE) {
    const v = (r as unknown as Record<string, unknown>)[k];
    if (isBlank(p[k]) && !isBlank(v)) patch[k] = v;
  }
  const custom = { ...(p.custom ?? {}) };
  let customChanged = false;
  for (const [k, v] of Object.entries(r.custom)) {
    if (isBlank(custom[k]) && !isBlank(v)) { custom[k] = v; customChanged = true; }
  }
  if (customChanged) patch.custom = custom;
  return patch as RecordPatch<Person>;
}

export interface PeopleImportResult {
  added: number;
  updated: number;
  flagged: number;
}

/**
 * Save an import plan: everything or nothing. A record changed by someone
 * else since the preview stops the import (ConflictError) and nothing is kept.
 *
 * Every write is an ordinary insert or update, which people.edit allows (the
 * registrar's role), never a restore-style write that only administrators may
 * make. Online (no transactions), a failure part way removes the people
 * already added and writes back the details already filled in, the same way.
 */
export async function applyPeopleImport(
  store: DataStore, user: SignedInUser | null, plan: PeopleImportPlan, fileName: string,
): Promise<PeopleImportResult> {
  const updates = plan.matched.filter(m => Object.keys(m.fill).length > 0);
  await runAllOrNothing(store, async ops => {
    for (const row of plan.toAdd) await ops.insert('people', row.record);
    for (const m of updates) await ops.update('people', m.person.id, m.fill, m.person.version);
  });
  const result = { added: plan.toAdd.length, updated: updates.length, flagged: plan.toAdd.filter(r => r.possibleDuplicate).length };
  await recordAudit(store, user, {
    action: 'import', collection: 'people',
    summary: `Imported people from “${fileName}”: ${result.added} added, ${result.updated} existing records given missing details, `
      + `${plan.problems.length} row(s) skipped, ${result.flagged} new record(s) flagged as possible duplicates.`,
  });
  return result;
}
