/**
 * Duplicate people: finding pairs worth a look, recording "these are
 * different people", and merging two records into one.
 *
 * Merging is always a deliberate staff action (people.merge). Nothing here
 * runs on its own, and a name match alone never makes two records one.
 *
 * A merge:
 *  - moves the other record's registrations, enrollments, payments and
 *    attendance to the record that is kept (the survivor);
 *  - writes the field values staff chose onto the survivor;
 *  - sets mergedIntoId on the other record, which is kept (hidden), never deleted;
 *  - refuses when both people hold a place in the same offering, unless staff
 *    said which place to cancel;
 *  - runs in store.transaction when the store has one, otherwise undoes every
 *    write already made if a later one fails.
 * Message records do not name people in the data model, so there is nothing
 * to move for them.
 */
import type { SignedInUser } from './auth';
import { recordAudit } from './audit';
import { ConflictError, DomainError, NotFoundError, PermissionError } from './errors';
import type {
  Attendance, BaseRecord, CollectionName, CustomValue, ID, NewRecord, Person, RecordPatch, RecordTypes,
} from './model';
import { personName, phoneKeys, possibleDuplicate, samePerson } from './people';
import type { Collection, DataStore } from './store';
import { normalizeEmail, normalizeName } from './text';

// ─────────────────────────────────────────────────────────────────────────────
// Running several writes as one
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Writes made through Ops are undone (in reverse order) if the work fails and
 * the store has no transactions. Undo puts back the exact earlier record
 * (same version) with putMany. Where the signed-in account may not use
 * putMany (online, only administrators may), an undone update writes the
 * earlier values back with an ordinary update instead.
 */
export interface Ops {
  store: DataStore;
  insert<K extends CollectionName>(name: K, record: NewRecord<RecordTypes[K]>): Promise<RecordTypes[K]>;
  update<K extends CollectionName>(name: K, id: ID, patch: RecordPatch<RecordTypes[K]>, expectedVersion?: number): Promise<RecordTypes[K]>;
  remove<K extends CollectionName>(name: K, id: ID): Promise<void>;
}

type UndoStep = () => Promise<void>;

/**
 * Run `work` so that either all of its writes are kept or none are: inside
 * store.transaction when available, otherwise with an undo log. If undoing
 * also fails, a DomainError with code 'partial-save' says so plainly.
 */
export async function runAllOrNothing<R>(store: DataStore, work: (ops: Ops) => Promise<R>): Promise<R> {
  if (store.transaction) {
    return store.transaction(tx => work(makeOps(tx, null)));
  }
  const undo: UndoStep[] = [];
  try {
    return await work(makeOps(store, undo));
  } catch (err) {
    const failures: unknown[] = [];
    for (const step of undo.reverse()) {
      try { await step(); } catch (e) { failures.push(e); }
    }
    if (failures.length > 0) {
      throw new DomainError(
        'partial-save',
        'The change stopped part way and Schola could not put everything back as it was. '
        + 'Some records may be only partly changed. Make a backup now, then check the records involved.',
        { cause: err, failures },
      );
    }
    throw err;
  }
}

/**
 * Undo one update. putMany puts back the exact earlier record, but online it
 * is for administrators only (it is how backups are restored). For anyone
 * else, the fields the update changed get their earlier values back through
 * an ordinary update, which their role allows; it stops, and the failure is
 * reported, if someone else has changed the record in the meantime.
 */
async function putBack<T extends BaseRecord>(
  col: Collection<T>, before: T, after: T, patch: Record<string, unknown>,
): Promise<void> {
  try {
    await col.putMany([before]);
  } catch (err) {
    if (!(err instanceof PermissionError)) throw err;
    const earlier: Record<string, unknown> = {};
    for (const key of Object.keys(patch)) earlier[key] = (before as unknown as Record<string, unknown>)[key];
    await col.update(before.id, earlier as RecordPatch<T>, { expectedVersion: after.version });
  }
}

function makeOps(store: DataStore, undo: UndoStep[] | null): Ops {
  return {
    store,
    async insert(name, record) {
      const created = await store.collection(name).insert(record as never);
      undo?.push(() => store.collection(name).remove(created.id));
      return created as never;
    },
    async update(name, id, patch, expectedVersion) {
      const col = store.collection(name);
      const before = undo ? await col.get(id) : null;
      if (undo && !before) throw new NotFoundError(name, id);
      const after = await col.update(id, patch as never, expectedVersion === undefined ? {} : { expectedVersion });
      if (undo && before) undo.push(() => putBack(col, before, after, patch as Record<string, unknown>));
      return after as never;
    },
    async remove(name, id) {
      const col = store.collection(name);
      const before = undo ? await col.get(id) : null;
      await col.remove(id);
      if (undo && before) undo.push(() => col.putMany([before as never]));
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Finding possible duplicates
// ─────────────────────────────────────────────────────────────────────────────

export type DuplicateReason = 'same-name-and-contact' | 'same-name' | 'same-email' | 'same-phone';

export interface DuplicatePair {
  /** The older record first. */
  a: Person;
  b: Person;
  reason: DuplicateReason;
}

export const DUPLICATE_REASON_TEXT: Record<DuplicateReason, string> = {
  'same-name-and-contact': 'Same name and the same email or phone. Very likely one person entered twice.',
  'same-name': 'Same name, but no email or phone in common. Could be two different people.',
  'same-email': 'Same email address, different names. Could be a couple sharing an address, or a misspelled name.',
  'same-phone': 'Same phone number, different names. Could be a household sharing a phone, or a misspelled name.',
};

/** True when staff have recorded that these two are different people. */
export function markedDifferent(a: Pick<Person, 'id' | 'notDuplicateOfIds'>, b: Pick<Person, 'id' | 'notDuplicateOfIds'>): boolean {
  return !!a.notDuplicateOfIds?.includes(b.id) || !!b.notDuplicateOfIds?.includes(a.id);
}

function reasonFor(a: Person, b: Person): DuplicateReason | null {
  if (samePerson(a, b)) return 'same-name-and-contact';
  if (!possibleDuplicate(a, b)) return null;
  if (normalizeName(personName(a)) === normalizeName(personName(b))) return 'same-name';
  const ea = normalizeEmail(a.email ?? '');
  if (ea && ea === normalizeEmail(b.email ?? '')) return 'same-email';
  return 'same-phone';
}

const olderFirst = (x: Person, y: Person) => x.createdAt.localeCompare(y.createdAt) || x.id.localeCompare(y.id);

/**
 * Pairs of people worth a human look, using samePerson/possibleDuplicate.
 * People are grouped by full name, email and phone first, so only records
 * that share one of those are ever compared (no all-against-all scan).
 * Merged records and pairs marked "different people" are left out.
 */
export function duplicateCandidates(people: readonly Person[]): DuplicatePair[] {
  const live = people.filter(p => !p.mergedIntoId);
  const buckets = new Map<string, Person[]>();
  const add = (key: string, p: Person) => {
    const list = buckets.get(key);
    if (list) list.push(p); else buckets.set(key, [p]);
  };
  for (const p of live) {
    const name = normalizeName(personName(p));
    if (name) add(`n:${name}`, p);
    const email = normalizeEmail(p.email ?? '');
    if (email) add(`e:${email}`, p);
    for (const phone of new Set(phoneKeys(p))) add(`p:${phone}`, p);
  }
  const seen = new Set<string>();
  const out: DuplicatePair[] = [];
  for (const group of buckets.values()) {
    if (group.length < 2) continue;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const [a, b] = [group[i], group[j]].sort(olderFirst);
        if (a.id === b.id) continue;
        const key = `${a.id}\u0000${b.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (markedDifferent(a, b)) continue;
        const reason = reasonFor(a, b);
        if (reason) out.push({ a, b, reason });
      }
    }
  }
  const rank: Record<DuplicateReason, number> = { 'same-name-and-contact': 0, 'same-name': 1, 'same-email': 2, 'same-phone': 3 };
  return out.sort((x, y) => rank[x.reason] - rank[y.reason]
    || normalizeName(x.a.lastName).localeCompare(normalizeName(y.a.lastName))
    || normalizeName(x.a.firstName).localeCompare(normalizeName(y.a.firstName)));
}

/**
 * Record that two people are different, so they are not suggested again.
 * Both records are updated (all or nothing); pass the versions the person saw.
 */
export async function markDifferentPeople(
  store: DataStore, user: SignedInUser | null,
  a: Pick<Person, 'id' | 'version'>, b: Pick<Person, 'id' | 'version'>,
): Promise<void> {
  if (a.id === b.id) throw new DomainError('same-record', 'That is the same record twice.');
  const [pa, pb] = await runAllOrNothing(store, async ops => {
    const col = ops.store.collection('people');
    const curA = await col.get(a.id);
    const curB = await col.get(b.id);
    if (!curA) throw new NotFoundError('people', a.id);
    if (!curB) throw new NotFoundError('people', b.id);
    const listA = [...new Set([...(curA.notDuplicateOfIds ?? []), b.id])];
    const listB = [...new Set([...(curB.notDuplicateOfIds ?? []), a.id])];
    const ua = await ops.update('people', a.id, { notDuplicateOfIds: listA }, a.version);
    const ub = await ops.update('people', b.id, { notDuplicateOfIds: listB }, b.version);
    return [ua, ub] as const;
  });
  await recordAudit(store, user, {
    action: 'update', collection: 'people', recordId: pa.id,
    summary: `Marked ${personName(pa)} and ${personName(pb)} as different people (not duplicates).`,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Merging
// ─────────────────────────────────────────────────────────────────────────────

/** Person fields staff can choose between when merging. */
export type MergeField =
  | 'firstName' | 'lastName' | 'studentNumber' | 'email' | 'phone' | 'cellPhone' | 'building' | 'unit' | 'street' | 'city' | 'state' | 'zip' | 'birthDate'
  | 'memberStatus' | 'memberSince' | 'emergencyContactName' | 'emergencyContactPhone'
  | 'accessibilityNeeds' | 'contactPrefs' | 'howHeard' | 'notes';

/** `contact`: shown only to staff with people.viewContact (email also with people.viewEmail). */
export const MERGE_FIELDS: readonly { key: MergeField; label: string; contact?: boolean }[] = [
  { key: 'firstName', label: 'First name' },
  { key: 'lastName', label: 'Last name' },
  { key: 'studentNumber', label: 'Student ID' },
  { key: 'email', label: 'Email', contact: true },
  { key: 'phone', label: 'Phone', contact: true },
  { key: 'cellPhone', label: 'Cell phone', contact: true },
  { key: 'building', label: 'Building', contact: true },
  { key: 'unit', label: 'Unit', contact: true },
  { key: 'street', label: 'Street address', contact: true },
  { key: 'city', label: 'City', contact: true },
  { key: 'state', label: 'State', contact: true },
  { key: 'zip', label: 'ZIP code', contact: true },
  { key: 'birthDate', label: 'Date of birth', contact: true },
  { key: 'memberStatus', label: 'Membership' },
  { key: 'memberSince', label: 'Member since' },
  { key: 'emergencyContactName', label: 'Emergency contact', contact: true },
  { key: 'emergencyContactPhone', label: 'Emergency contact phone', contact: true },
  { key: 'accessibilityNeeds', label: 'Accessibility needs', contact: true },
  { key: 'contactPrefs', label: 'How they like to be contacted' },
  { key: 'howHeard', label: 'How they heard about us' },
  { key: 'notes', label: 'Notes', contact: true },
];

export type Side = 'keep' | 'other';

function isBlank(v: unknown): boolean {
  return v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
}

/**
 * The value each field gets by default: the kept record's own, unless it is
 * blank and the other record has one.
 */
export function defaultMergeChoices(keep: Person, other: Person): Record<MergeField, Side> {
  const out = {} as Record<MergeField, Side>;
  for (const f of MERGE_FIELDS) out[f.key] = isBlank(keep[f.key]) && !isBlank(other[f.key]) ? 'other' : 'keep';
  return out;
}

export function defaultCustomChoices(keep: Person, other: Person): Record<string, Side> {
  const out: Record<string, Side> = {};
  for (const k of new Set([...Object.keys(keep.custom ?? {}), ...Object.keys(other.custom ?? {})])) {
    out[k] = isBlank(keep.custom?.[k]) && !isBlank(other.custom?.[k]) ? 'other' : 'keep';
  }
  return out;
}

export interface SharedOffering {
  offeringId: ID;
  keepEnrollmentId: ID;
  otherEnrollmentId: ID;
}

export interface MergePlan {
  registrations: number;
  enrollments: number;
  payments: number;
  attendance: number;
  /** Offerings where both people hold a place that is not cancelled. */
  shared: SharedOffering[];
  /** Earlier merges into the other record, re-pointed to the kept one. */
  previouslyMerged: number;
}

/** What a merge of `otherId` into `keepId` would move, without changing anything. */
export async function planMerge(store: DataStore, keepId: ID, otherId: ID): Promise<MergePlan> {
  const [regs, enrolls, pays, att, merged, keepEnrolls] = await Promise.all([
    store.collection('registrations').list({ where: { personId: otherId } }),
    store.collection('enrollments').list({ where: { personId: otherId } }),
    store.collection('payments').list({ where: { personId: otherId } }),
    store.collection('attendance').list({ where: { personId: otherId } }),
    store.collection('people').list({ where: { mergedIntoId: otherId } }),
    store.collection('enrollments').list({ where: { personId: keepId } }),
  ]);
  return {
    registrations: regs.length, enrollments: enrolls.length, payments: pays.length, attendance: att.length,
    shared: sharedOfferings(keepEnrolls, enrolls), previouslyMerged: merged.length,
  };
}

function sharedOfferings(keep: RecordTypes['enrollments'][], other: RecordTypes['enrollments'][]): SharedOffering[] {
  const active = (e: RecordTypes['enrollments']) => e.status !== 'cancelled';
  const keepBy = new Map(keep.filter(active).map(e => [e.offeringId, e]));
  const out: SharedOffering[] = [];
  for (const e of other.filter(active)) {
    const k = keepBy.get(e.offeringId);
    if (k) out.push({ offeringId: e.offeringId, keepEnrollmentId: k.id, otherEnrollmentId: e.id });
  }
  return out;
}

export interface MergeInput {
  /** The record that stays. */
  keepId: ID;
  /** The record merged into it (kept, hidden, with mergedIntoId set). */
  otherId: ID;
  /** Versions the person saw; a change since then stops the merge (ConflictError). */
  keepVersion?: number;
  otherVersion?: number;
  /** Which record's value each field takes. Default: defaultMergeChoices. */
  choices?: Partial<Record<MergeField, Side>>;
  /** Same, for custom field keys. Default: defaultCustomChoices. */
  customChoices?: Record<string, Side>;
  /**
   * Where both hold a place in the same offering: the enrollment ids staff
   * chose to cancel (one per shared offering). Without them the merge is refused.
   */
  cancelEnrollmentIds?: ID[];
}

export interface MergeResult {
  kept: Person;
  merged: Person;
  moved: { registrations: number; enrollments: number; payments: number; attendance: number };
  cancelledEnrollments: number;
}

/**
 * Merge `otherId` into `keepId`. All or nothing; adds an audit entry.
 * DomainError codes: 'same-record', 'already-merged', 'shared-offering'.
 */
export async function mergePeople(store: DataStore, user: SignedInUser | null, input: MergeInput): Promise<MergeResult> {
  const { keepId, otherId } = input;
  if (keepId === otherId) throw new DomainError('same-record', 'Choose two different records to merge.');

  const result = await runAllOrNothing(store, async ops => {
    const s = ops.store;
    const keep = await s.collection('people').get(keepId);
    const other = await s.collection('people').get(otherId);
    if (!keep) throw new NotFoundError('people', keepId);
    if (!other) throw new NotFoundError('people', otherId);
    if (input.keepVersion !== undefined && keep.version !== input.keepVersion) {
      throw new ConflictError('people', keepId, input.keepVersion, keep.version);
    }
    if (input.otherVersion !== undefined && other.version !== input.otherVersion) {
      throw new ConflictError('people', otherId, input.otherVersion, other.version);
    }
    if (keep.mergedIntoId || other.mergedIntoId) {
      throw new DomainError('already-merged', 'One of these records has already been merged into another. Reload the list and try again.');
    }

    // Places in the same offering: staff must say which one to cancel.
    const keepEnrolls = await s.collection('enrollments').list({ where: { personId: keepId } });
    const otherEnrolls = await s.collection('enrollments').list({ where: { personId: otherId } });
    const shared = sharedOfferings(keepEnrolls, otherEnrolls);
    const cancel = new Set(input.cancelEnrollmentIds ?? []);
    const unresolved = shared.filter(x => !cancel.has(x.keepEnrollmentId) && !cancel.has(x.otherEnrollmentId));
    const both = shared.filter(x => cancel.has(x.keepEnrollmentId) && cancel.has(x.otherEnrollmentId));
    if (unresolved.length > 0 || both.length > 0) {
      const titles = await offeringTitles(s, (unresolved.length ? unresolved : both).map(x => x.offeringId));
      throw new DomainError(
        'shared-offering',
        `Both records hold a place in ${titles}. Choose which place to keep before merging, so the seat and the fee are not counted twice.`,
        { shared },
      );
    }
    const sharedIds = new Set(shared.flatMap(x => [x.keepEnrollmentId, x.otherEnrollmentId]));
    let cancelled = 0;
    for (const id of cancel) {
      if (!sharedIds.has(id)) continue; // only places in shared offerings may be cancelled here
      await ops.update('enrollments', id, { status: 'cancelled', waitlistPosition: null });
      cancelled++;
    }

    // Move everything recorded under the other person.
    const moved = { registrations: 0, enrollments: 0, payments: 0, attendance: 0 };
    for (const r of await s.collection('registrations').list({ where: { personId: otherId } })) {
      await ops.update('registrations', r.id, { personId: keepId }); moved.registrations++;
    }
    for (const e of otherEnrolls) {
      await ops.update('enrollments', e.id, { personId: keepId }); moved.enrollments++;
    }
    for (const p of await s.collection('payments').list({ where: { personId: otherId } })) {
      await ops.update('payments', p.id, { personId: keepId }); moved.payments++;
    }
    const keepMarks = await s.collection('attendance').list({ where: { personId: keepId } });
    const markKey = (a: Attendance) => `${a.offeringId}\u0000${a.date}`;
    const keepByKey = new Map(keepMarks.map(a => [markKey(a), a]));
    for (const a of await s.collection('attendance').list({ where: { personId: otherId } })) {
      const mine = keepByKey.get(markKey(a));
      if (!mine) {
        await ops.update('attendance', a.id, { personId: keepId });
      } else {
        // One mark per person per meeting: present if either record says so.
        if (a.present && !mine.present) await ops.update('attendance', mine.id, { present: true });
        await ops.remove('attendance', a.id);
      }
      moved.attendance++;
    }

    // Earlier merges into the other record now point at the kept one.
    for (const p of await s.collection('people').list({ where: { mergedIntoId: otherId } })) {
      await ops.update('people', p.id, { mergedIntoId: keepId });
    }
    // "Different people" decisions about the other record now apply to the kept one.
    const allPeople = await s.collection('people').list();
    for (const p of allPeople) {
      if (p.id === keepId || p.id === otherId || !p.notDuplicateOfIds?.includes(otherId)) continue;
      const next = [...new Set(p.notDuplicateOfIds.map(id => (id === otherId ? keepId : id)))];
      await ops.update('people', p.id, { notDuplicateOfIds: next });
    }

    // The kept record takes the chosen values.
    const choices = { ...defaultMergeChoices(keep, other), ...input.choices };
    const patch: RecordPatch<Person> = {};
    for (const f of MERGE_FIELDS) {
      if (choices[f.key] === 'other') (patch as Record<string, unknown>)[f.key] = other[f.key];
    }
    const customChoices = { ...defaultCustomChoices(keep, other), ...input.customChoices };
    const custom: Record<string, CustomValue> = { ...(keep.custom ?? {}) };
    for (const [k, side] of Object.entries(customChoices)) {
      if (side === 'other' && other.custom && k in other.custom) custom[k] = other.custom[k];
    }
    patch.custom = custom;
    const notDup = [...new Set([...(keep.notDuplicateOfIds ?? []), ...(other.notDuplicateOfIds ?? [])])]
      .filter(id => id !== keepId && id !== otherId);
    patch.notDuplicateOfIds = notDup;
    // Whoever asked not to be found on the website stays out of the list.
    if (other.unlisted && !keep.unlisted) patch.unlisted = true;
    const kept = await ops.update('people', keepId, patch, keep.version);
    const merged = await ops.update('people', otherId, { mergedIntoId: keepId }, other.version);
    return { kept, merged, moved, cancelledEnrollments: cancelled };
  });

  const m = result.moved;
  await recordAudit(store, user, {
    action: 'update', collection: 'people', recordId: result.kept.id,
    summary: `Merged ${personName(result.merged)} (record ${result.merged.id}) into ${personName(result.kept)}: `
      + `moved ${m.registrations} registration(s), ${m.enrollments} enrollment(s), ${m.payments} payment(s), `
      + `${m.attendance} attendance mark(s)`
      + (result.cancelledEnrollments ? `; cancelled ${result.cancelledEnrollments} duplicate place(s)` : '') + '.',
  });
  return result;
}

async function offeringTitles(store: DataStore, ids: ID[]): Promise<string> {
  const names: string[] = [];
  for (const id of ids) {
    const o = await store.collection('offerings').get(id);
    names.push(o ? `“${o.title}”` : 'an offering');
  }
  return names.join(', ');
}

/** Follow mergedIntoId links to the record that is in use now. */
export function currentRecordId(people: ReadonlyMap<ID, Pick<Person, 'id' | 'mergedIntoId'>>, id: ID): ID {
  let cur = id;
  for (let i = 0; i < 20; i++) {
    const next = people.get(cur)?.mergedIntoId;
    if (!next) return cur;
    cur = next;
  }
  return cur;
}
