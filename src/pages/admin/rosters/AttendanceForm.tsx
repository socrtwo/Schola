import { useEffect, useId, useMemo, useState } from 'react';
import { CheckCheck, Eraser, Save } from 'lucide-react';
import type { Roster } from '../../../core/attendance';
import { recordAudit } from '../../../core/audit';
import type { Attendance, ID, ISODate, Offering, Person, SessionLog } from '../../../core/model';
import { personName } from '../../../core/people';
import { useAction, useAuth, useStore } from '../../../core/react';
import { formatShortDate, weekdayOf } from '../../../core/schedule';
import { Notice, TextAreaField, TextField, useToast } from '../../../ui';
import { offeringLabel } from '../reports/shared';
import { saveMeeting } from './saveAttendance';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const longDate = (d: ISODate) => `${WEEKDAYS[weekdayOf(d)]}, ${formatShortDate(d)}`;

interface Row {
  personId: ID;
  name: string;
  /** Shown under the name, e.g. why someone not enrolled is listed. */
  note?: string;
}

interface Draft {
  held: boolean;
  marks: Map<ID, boolean>;
  walkIns: string;
  notes: string;
}

interface Props {
  offering: Offering;
  date: ISODate;
  roster: Roster;
  /** This offering's session logs and attendance marks, as saved. */
  sessions: readonly SessionLog[];
  attendance: readonly Attendance[];
  /** Person records loaded for this offering (for people with a mark who are no longer enrolled). */
  people: ReadonlyMap<ID, Person>;
  onDirtyChange: (dirty: boolean) => void;
}

function latestByPerson(records: readonly Attendance[]): Map<ID, Attendance> {
  const out = new Map<ID, Attendance>();
  for (const a of records) {
    const prev = out.get(a.personId);
    if (!prev || a.updatedAt > prev.updatedAt) out.set(a.personId, a);
  }
  return out;
}

/**
 * The attendance checklist for one meeting: whether it took place, who came,
 * how many walked in without registering, and notes. Nothing is reported as
 * saved until the store has confirmed every write.
 */
export function AttendanceForm({ offering, date, roster, sessions, attendance, people, onDirtyChange }: Props) {
  const store = useStore();
  const { user } = useAuth();
  const run = useAction();
  const toast = useToast();
  const groupId = useId();

  const log = sessions.find(s => s.offeringId === offering.id && s.date === date);
  const saved = useMemo(
    () => latestByPerson(attendance.filter(a => a.offeringId === offering.id && a.date === date)),
    [attendance, offering.id, date],
  );

  const rows: Row[] = useMemo(() => {
    const enrolled = new Set(roster.enrolled.map(r => r.personId));
    const out: Row[] = roster.enrolled.map(r => ({ personId: r.personId, name: r.lastFirst }));
    for (const personId of saved.keys()) {
      if (enrolled.has(personId)) continue;
      const p = people.get(personId);
      out.push({
        personId,
        name: p ? personName(p) || '(no name on file)' : '(person record not found)',
        note: 'No longer enrolled in this offering, but has a mark saved for this meeting.',
      });
    }
    return out;
  }, [roster.enrolled, saved, people]);

  const fromStore = (): Draft => ({
    held: log ? log.held : true,
    marks: new Map(rows.map(r => [r.personId, saved.get(r.personId)?.present ?? false])),
    walkIns: String(log?.walkInCount ?? 0),
    notes: log?.notes ?? '',
  });

  const storedSignature = JSON.stringify([log?.id, log?.version, [...saved.values()].map(a => [a.id, a.version]), rows.map(r => r.personId)]);
  const [draft, setDraft] = useState<Draft>(fromStore);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [walkInError, setWalkInError] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [lastSaved, setLastSaved] = useState<string | null>(null);

  // Follow what is stored until the person starts changing things.
  useEffect(() => {
    if (!dirty) setDraft(fromStore());
  }, [storedSignature]);

  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);

  const change = (next: Partial<Draft>) => {
    setDraft(d => ({ ...d, ...next }));
    setDirty(true);
    setLastSaved(null);
    setFailure(null);
  };
  const setMark = (personId: ID, present: boolean) => change({ marks: new Map(draft.marks).set(personId, present) });
  const setAll = (present: boolean) => change({ marks: new Map(rows.map(r => [r.personId, present])) });

  const presentCount = rows.filter(r => draft.marks.get(r.personId)).length;
  const when = longDate(date);

  const save = async () => {
    setFailure(null);
    setLastSaved(null);
    const walkIns = draft.held ? draft.walkIns.trim() : '0';
    if (!/^\d{1,4}$/.test(walkIns)) {
      setWalkInError('Enter the number of walk-ins as a whole number, such as 0 or 3.');
      return;
    }
    setWalkInError(null);
    setSaving(true);
    const marks = new Map(rows.map(r => [r.personId, draft.marks.get(r.personId) ?? false]));
    const outcome = await run(() => saveMeeting(store, {
      offeringId: offering.id, date, held: draft.held, walkInCount: Number(walkIns), notes: draft.notes.trim(),
      marks, recordedByUserId: user?.userId ?? null,
    }, log, attendance.filter(a => a.offeringId === offering.id && a.date === date)));
    setSaving(false);
    if (!outcome.ok || !outcome.value) {
      setFailure(outcome.error ?? 'Something went wrong. Nothing was saved.');
      return;
    }
    const r = outcome.value;
    const summary = draft.held
      ? `${r.present} present, ${r.absent} absent, ${Number(walkIns)} walk-in${Number(walkIns) === 1 ? '' : 's'}`
      : 'recorded as not held';
    const audited = await recordAudit(store, user, {
      action: log ? 'update' : 'create',
      collection: 'sessions',
      recordId: r.log.id,
      summary: `Attendance for ${offeringLabel(offering)} on ${formatShortDate(date)}: ${summary}.`,
    });
    setDirty(false);
    const message = draft.held ? `Attendance saved for ${when}: ${summary}.` : `Saved: the meeting on ${when} is recorded as not held.`;
    setLastSaved(message);
    toast.success(message);
    if (!audited) toast.info('Attendance was saved, but the note in the audit trail could not be written.');
  };

  return (
    <section className="card space-y-5" aria-labelledby={`${groupId}-heading`}>
      <div>
        <h2 id={`${groupId}-heading`} className="text-xl font-semibold text-gray-900">Take attendance: {when}</h2>
        <p className="text-base text-gray-800 mt-1">
          {log || saved.size > 0
            ? 'Attendance for this meeting has been saved before. Change anything that is wrong and save again.'
            : 'Nothing has been saved for this meeting yet.'}
        </p>
      </div>

      <fieldset>
        <legend className="field-label">Did this meeting take place?</legend>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <label className="inline-flex items-center gap-3 min-h-[44px] text-base cursor-pointer">
            <input type="radio" className="checkbox rounded-full" name={`${groupId}-held`} checked={draft.held} onChange={() => change({ held: true })} />
            Yes, it took place
          </label>
          <label className="inline-flex items-center gap-3 min-h-[44px] text-base cursor-pointer">
            <input type="radio" className="checkbox rounded-full" name={`${groupId}-held`} checked={!draft.held} onChange={() => change({ held: false })} />
            No, it was cancelled
          </label>
        </div>
      </fieldset>

      {!draft.held ? (
        <Notice tone="info">
          Attendance is not taken for a cancelled meeting, and it is not counted in attendance rates.
          {saved.size > 0 && ' Ticks saved earlier for this meeting are kept but not counted.'}
        </Notice>
      ) : rows.length === 0 ? (
        <Notice tone="info">Nobody is enrolled, so there is nobody to tick. You can still record walk-ins below.</Notice>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p id={`${groupId}-who`} className="field-label mb-0">Who came? Tick each person who is here.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-secondary" onClick={() => setAll(true)}>
                <CheckCheck className="w-5 h-5" aria-hidden="true" />Mark everyone present
              </button>
              <button type="button" className="btn-secondary" onClick={() => setAll(false)}>
                <Eraser className="w-5 h-5" aria-hidden="true" />Clear all ticks
              </button>
            </div>
          </div>
          <ul role="group" aria-labelledby={`${groupId}-who`} className="border border-gray-300 rounded-xl divide-y divide-gray-200 overflow-hidden">
            {rows.map((r, i) => {
              const checked = draft.marks.get(r.personId) ?? false;
              return (
                <li key={r.personId}>
                  <label className={`flex items-start gap-3 px-4 py-3 min-h-[52px] cursor-pointer ${checked ? 'bg-green-50' : 'bg-white hover:bg-gray-50'}`}>
                    <input
                      type="checkbox"
                      className="checkbox mt-0.5"
                      checked={checked}
                      onChange={e => setMark(r.personId, e.target.checked)}
                      aria-describedby={r.note ? `${groupId}-note-${i}` : undefined}
                    />
                    <span className="flex-1 min-w-0">
                      <span className="block text-lg font-semibold text-gray-900 break-words">{r.name}</span>
                      {r.note && <span id={`${groupId}-note-${i}`} className="block text-base text-amber-900">{r.note}</span>}
                    </span>
                    <span aria-hidden="true" className={`shrink-0 text-base font-semibold ${checked ? 'text-green-800' : 'text-gray-700'}`}>
                      {checked ? 'Present' : 'Absent'}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          <p className="text-base text-gray-900" aria-live="polite">{presentCount} of {rows.length} ticked as present.</p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {draft.held && (
          <TextField
            label="Walk-ins"
            help="People who came without registering. Record any door money on the Payments screen."
            inputMode="numeric"
            value={draft.walkIns}
            onChange={e => change({ walkIns: e.target.value })}
            error={walkInError}
            autoComplete="off"
          />
        )}
        <TextAreaField
          label="Notes about this meeting"
          optional
          value={draft.notes}
          onChange={e => change({ notes: e.target.value })}
        />
      </div>

      {failure && (
        <div role="alert" className="border rounded-xl px-4 py-3 text-base bg-red-50 border-red-400 text-red-950">
          <p className="font-semibold">Attendance was not saved.</p>
          <p>{failure}</p>
          <p className="mt-1">
            Your ticks are still on the screen. Press “Save attendance” to try again.
            {!store.transaction && ' If part of it was saved before the problem, saving again finishes the rest.'}
          </p>
        </div>
      )}
      {lastSaved && <p role="status" className="text-base font-semibold text-green-900">{lastSaved}</p>}
      {dirty && !failure && <p className="text-base text-amber-900">You have changes that are not saved yet.</p>}

      <div>
        <button type="button" className="btn-primary text-lg sm:px-6" onClick={() => { void save(); }} disabled={saving}>
          <Save className="w-5 h-5" aria-hidden="true" />{saving ? 'Saving…' : 'Save attendance'}
        </button>
      </div>
    </section>
  );
}
