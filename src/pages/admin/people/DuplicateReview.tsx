/**
 * Possible duplicates, for staff with people.merge to compare. Nothing is
 * merged unless staff choose the values to keep and confirm. "These are
 * different people" is remembered so the pair is not suggested again.
 */
import { useMemo, useState } from 'react';
import { ArrowLeft, Users } from 'lucide-react';
import {
  DUPLICATE_REASON_TEXT, MERGE_FIELDS, defaultCustomChoices, defaultMergeChoices, duplicateCandidates,
  markDifferentPeople, mergePeople, type MergeField,
} from '../../../core/merge';
import type { CustomFieldDef, Enrollment, ID, Person } from '../../../core/model';
import { useAction, useAuth, useCanSeeEmail, usePermission, useQuery, useSettings, useStore } from '../../../core/react';
import { formatDate, formatPhone } from '../../../core/text';
import { ConfirmDialog, EmptyState, Modal, Notice, PageHeader, TableBox, useToast } from '../../../ui';
import { customDisplay } from './CustomFields';
import { MEMBER_STATUS_LABELS, formatDateTime, personDetail, personName, plural, visibleCustomFields } from './shared';

interface Props {
  onBack: () => void;
  onOpenPerson: (id: string) => void;
}

interface Usage { registrations: number; enrollments: number; payments: number; attendance: number }

export function DuplicateReview({ onBack, onOpenPerson }: Props) {
  const canMerge = usePermission('people.merge');
  const showContact = usePermission('people.viewContact');
  const showEmail = useCanSeeEmail();
  const people = useQuery('people');
  const regs = useQuery('registrations');
  const enrolls = useQuery('enrollments');
  const payments = useQuery('payments');
  const marks = useQuery('attendance');
  const offerings = useQuery('offerings');
  const [openKey, setOpenKey] = useState<string | null>(null);

  const pairs = useMemo(() => duplicateCandidates(people.data), [people.data]);
  const usage = useMemo(() => {
    const u = new Map<ID, Usage>();
    const get = (id: ID | null) => {
      if (!id) return null;
      let x = u.get(id);
      if (!x) { x = { registrations: 0, enrollments: 0, payments: 0, attendance: 0 }; u.set(id, x); }
      return x;
    };
    for (const r of regs.data) { const x = get(r.personId); if (x) x.registrations++; }
    for (const e of enrolls.data) { const x = get(e.personId); if (x) x.enrollments++; }
    for (const p of payments.data) { const x = get(p.personId); if (x) x.payments++; }
    for (const a of marks.data) { const x = get(a.personId); if (x) x.attendance++; }
    return u;
  }, [regs.data, enrolls.data, payments.data, marks.data]);
  const offeringTitle = (id: ID) => offerings.data.find(o => o.id === id)?.title ?? 'an offering';
  const pairKey = (a: Person, b: Person) => `${a.id}|${b.id}`;
  const open = openKey ? pairs.find(p => pairKey(p.a, p.b) === openKey) : undefined;

  const back = (
    <button type="button" className="btn-ghost min-h-[44px] text-base -ml-3" onClick={onBack}>
      <ArrowLeft className="w-5 h-5" aria-hidden="true" />All people
    </button>
  );

  if (!canMerge) {
    return (
      <div className="space-y-4">
        {back}
        <Notice tone="warning" title="Not available">Your account is not allowed to review or merge duplicate records.</Notice>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {back}
      <PageHeader
        title="Possible duplicates"
        description="Each pair below might be one person entered twice, or two different people (a couple, a parent and child, or simply a common name). Compare them and merge only if you are sure. If they are different people, say so and the pair will not be suggested again."
      />
      {people.error && <Notice tone="danger" title="The list could not be loaded">{people.error}</Notice>}
      {people.loading ? (
        <p role="status" className="text-base text-gray-700">Loading…</p>
      ) : pairs.length === 0 ? (
        <EmptyState icon={<Users className="w-10 h-10" />} title="No possible duplicates">
          No two people share a name, an email address or a phone number (apart from pairs already marked as different people).
        </EmptyState>
      ) : (
        <ul className="space-y-4" aria-label="Pairs to compare">
          {pairs.map(pair => (
            <li key={pairKey(pair.a, pair.b)} className="card space-y-2">
              <h2 className="text-lg font-semibold text-gray-900">{personName(pair.a)} and {personName(pair.b)}</h2>
              <p className="text-base text-gray-800">{DUPLICATE_REASON_TEXT[pair.reason]}</p>
              <ul className="divide-y divide-gray-200">
                {[pair.a, pair.b].map((p, i) => (
                  <li key={p.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-base text-gray-900">
                      <span className="font-semibold">Record {i === 0 ? 'A' : 'B'}:</span> {personDetail(p, showContact, showEmail)}
                    </span>
                    <button
                      type="button"
                      className="btn-ghost min-h-[44px] text-base"
                      onClick={() => onOpenPerson(p.id)}
                      aria-label={`Open record ${i === 0 ? 'A' : 'B'} for ${personName(p)}`}
                    >
                      Open record {i === 0 ? 'A' : 'B'}
                    </button>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setOpenKey(pairKey(pair.a, pair.b))}
                aria-label={`Compare ${personName(pair.a)} and ${personName(pair.b)}`}
              >
                Compare
              </button>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <CompareDialog
          key={openKey}
          a={open.a}
          b={open.b}
          usage={usage}
          enrollments={enrolls.data}
          offeringTitle={offeringTitle}
          onClose={() => setOpenKey(null)}
        />
      )}
    </div>
  );
}

function shown(p: Person, key: MergeField): string {
  const v = p[key];
  if (v === undefined || v === null || v === '') return '';
  if (key === 'phone' || key === 'cellPhone' || key === 'emergencyContactPhone') return formatPhone(String(v));
  if (key === 'birthDate' || key === 'memberSince') return formatDate(String(v));
  if (key === 'memberStatus') return MEMBER_STATUS_LABELS[p.memberStatus] ?? String(v);
  if (key === 'contactPrefs') {
    const c = p.contactPrefs;
    return [c?.email && (c.weekly === false ? 'email (no news)' : 'email'), c?.sms && 'text', c?.mail && 'mail'].filter(Boolean).join(', ') || 'none';
  }
  return String(v);
}

interface SharedPlace { offeringId: ID; aEnrollment: Enrollment; bEnrollment: Enrollment }

function CompareDialog({ a, b, usage, enrollments, offeringTitle, onClose }: {
  a: Person; b: Person; usage: Map<ID, Usage>; enrollments: Enrollment[]; offeringTitle: (id: ID) => string; onClose: () => void;
}) {
  const store = useStore();
  const { user } = useAuth();
  const toast = useToast();
  const run = useAction();
  const showContact = usePermission('people.viewContact');
  const showEmail = useCanSeeEmail();
  const { data: settings } = useSettings();
  const customDefs: CustomFieldDef[] = visibleCustomFields(settings, 'person', showContact);
  // Email addresses only for people.viewEmail; other contact details need people.viewContact.
  const fields = MERGE_FIELDS.filter(f => showContact || !f.contact || (f.key === 'email' && showEmail));

  const [keepId, setKeepId] = useState<ID>(a.id);
  // Which record's value each field takes, by record id (independent of which record is kept).
  const [choice, setChoice] = useState<Record<string, ID>>(() => {
    const d = defaultMergeChoices(a, b);
    const c = defaultCustomChoices(a, b);
    return {
      ...Object.fromEntries(Object.entries(d).map(([k, side]) => [k, side === 'keep' ? a.id : b.id])),
      ...Object.fromEntries(Object.entries(c).map(([k, side]) => [`custom.${k}`, side === 'keep' ? a.id : b.id])),
    };
  });
  const shared: SharedPlace[] = useMemo(() => {
    const active = (e: Enrollment) => e.status !== 'cancelled';
    const mine = new Map(enrollments.filter(e => e.personId === a.id && active(e)).map(e => [e.offeringId, e]));
    return enrollments.filter(e => e.personId === b.id && active(e) && mine.has(e.offeringId))
      .map(e => ({ offeringId: e.offeringId, aEnrollment: mine.get(e.offeringId)!, bEnrollment: e }));
  }, [enrollments, a.id, b.id]);
  const [placeKept, setPlaceKept] = useState<Record<ID, ID>>({});
  const [confirm, setConfirm] = useState<'merge' | 'different' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const keep = keepId === a.id ? a : b;
  const other = keepId === a.id ? b : a;
  const label = (p: Person) => (p.id === a.id ? 'Record A' : 'Record B');
  const unresolved = shared.filter(s => !placeKept[s.offeringId]);

  const pick = (key: string, id: ID) => setChoice(c => ({ ...c, [key]: id }));

  const doMerge = async () => {
    setConfirm(null);
    setBusy(true);
    setFailure(null);
    const side = (id: ID | undefined) => (id === keep.id ? 'keep' : 'other') as 'keep' | 'other';
    const choices: Partial<Record<MergeField, 'keep' | 'other'>> = {};
    for (const f of MERGE_FIELDS) choices[f.key] = side(choice[f.key]);
    const customChoices: Record<string, 'keep' | 'other'> = {};
    for (const [k, id] of Object.entries(choice)) if (k.startsWith('custom.')) customChoices[k.slice(7)] = side(id);
    const cancelEnrollmentIds = shared.map(s => (placeKept[s.offeringId] === a.id ? s.bEnrollment.id : s.aEnrollment.id));
    const out = await run(() => mergePeople(store, user, {
      keepId: keep.id, otherId: other.id, keepVersion: keep.version, otherVersion: other.version,
      choices, customChoices, cancelEnrollmentIds,
    }));
    setBusy(false);
    if (out.ok && out.value) {
      toast.success(`Merged. One record remains for ${personName(out.value.kept)}.`);
      onClose();
    } else {
      setFailure(out.error ?? 'Nothing was changed.');
    }
  };

  const doDifferent = async () => {
    setConfirm(null);
    setBusy(true);
    setFailure(null);
    const out = await run(() => markDifferentPeople(store, user, a, b));
    setBusy(false);
    if (out.ok) {
      toast.success(`Noted: ${personName(a)} and ${personName(b)} are different people. They will not be suggested again.`);
      onClose();
    } else {
      setFailure(out.error ?? 'Nothing was saved.');
    }
  };

  const radio = 'h-6 w-6 shrink-0 cursor-pointer accent-blue-700';
  // A row offers a choice only where the two values differ.
  const valueCell = (key: string, p: Person, text: string, same: boolean) => (
    <td className="table-cell text-base align-top">
      {same ? (
        <span>{text || <span className="text-gray-700">Blank</span>}</span>
      ) : (
        <label className="flex items-start gap-3 min-h-[44px] cursor-pointer">
          <input type="radio" className={radio} name={`choice-${key}`} checked={choice[key] === p.id} onChange={() => pick(key, p.id)} />
          <span>{text || <span className="text-gray-700">Blank</span>}<span className="sr-only">{` (${label(p)})`}</span></span>
        </label>
      )}
    </td>
  );

  return (
    <>
      <Modal
        title={`Compare ${personName(a)} and ${personName(b)}`}
        onClose={onClose}
        size="xl"
        dismissible={!busy}
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Close without changes</button>
            <button type="button" className="btn-secondary" onClick={() => setConfirm('different')} disabled={busy}>These are different people</button>
            <button type="button" className="btn-primary" onClick={() => setConfirm('merge')} disabled={busy || unresolved.length > 0}>Merge…</button>
          </>
        }
      >
        <div className="space-y-5">
          {failure && <Notice tone="danger" title="Nothing was changed">{failure}</Notice>}
          <p className="text-base text-gray-800">
            Where the two records differ, choose the value to keep. Details that agree are shown once.
          </p>
          <TableBox className="border border-gray-200 rounded-lg">
            <table className="w-full min-w-[36rem]">
              <caption className="sr-only">The two records side by side</caption>
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th scope="col" className="table-header">Detail</th>
                  <th scope="col" className="table-header">Record A (added {formatDateTime(a.createdAt)})</th>
                  <th scope="col" className="table-header">Record B (added {formatDateTime(b.createdAt)})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {fields.map(f => {
                  const ta = shown(a, f.key);
                  const tb = shown(b, f.key);
                  const same = ta.trim().toLowerCase() === tb.trim().toLowerCase();
                  return (
                    <tr key={f.key}>
                      <th scope="row" className="table-cell text-base text-left font-semibold align-top">{f.label}</th>
                      {valueCell(f.key, a, ta, same)}
                      {valueCell(f.key, b, tb, same)}
                    </tr>
                  );
                })}
                {customDefs.map(def => {
                  const ta = customDisplay(def, a.custom?.[def.key]);
                  const tb = customDisplay(def, b.custom?.[def.key]);
                  const same = ta === tb;
                  return (
                    <tr key={def.key}>
                      <th scope="row" className="table-cell text-base text-left font-semibold align-top">{def.label}</th>
                      {valueCell(`custom.${def.key}`, a, ta, same)}
                      {valueCell(`custom.${def.key}`, b, tb, same)}
                    </tr>
                  );
                })}
                {(['registrations', 'enrollments', 'payments', 'attendance'] as const).map(k => (
                  <tr key={k}>
                    <th scope="row" className="table-cell text-base text-left font-semibold">
                      {{ registrations: 'Registrations', enrollments: 'Places in offerings', payments: 'Payments', attendance: 'Attendance marks' }[k]}
                    </th>
                    <td className="table-cell text-base tabular-nums">{usage.get(a.id)?.[k] ?? 0}</td>
                    <td className="table-cell text-base tabular-nums">{usage.get(b.id)?.[k] ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableBox>

          <fieldset>
            <legend className="field-label">If this is the same person, which record should stay in use?</legend>
            <p className="field-help">The other record is kept for history but hidden, and everything recorded under it moves to this one.</p>
            {[a, b].map(p => (
              <label key={p.id} className="flex min-h-[44px] items-center gap-3 text-base text-gray-900 cursor-pointer">
                <input type="radio" name="keep-record" className={radio} checked={keepId === p.id} onChange={() => setKeepId(p.id)} />
                <span>Keep {label(p)} ({personDetail(p, showContact, showEmail)})</span>
              </label>
            ))}
          </fieldset>

          {shared.length > 0 && (
            <fieldset className="space-y-3">
              <legend className="field-label">Both records hold a place in the same offering</legend>
              <p className="field-help">
                Choose which place to keep in each; the other place is cancelled so the seat is not counted twice. The fee
                charged for the cancelled place stays on its registration: adjust it or refund it on the Payments screen if needed.
              </p>
              {shared.map(s => (
                <div key={s.offeringId} role="radiogroup" aria-label={`Place to keep in ${offeringTitle(s.offeringId)}`} className="space-y-1">
                  <p className="text-base font-semibold text-gray-900">{offeringTitle(s.offeringId)}</p>
                  {[a, b].map(p => (
                    <label key={p.id} className="flex min-h-[44px] items-center gap-3 text-base text-gray-900 cursor-pointer">
                      <input
                        type="radio"
                        className={radio}
                        name={`place-${s.offeringId}`}
                        checked={placeKept[s.offeringId] === p.id}
                        onChange={() => setPlaceKept(x => ({ ...x, [s.offeringId]: p.id }))}
                      />
                      <span>Keep the place of {label(p)}</span>
                    </label>
                  ))}
                </div>
              ))}
              {unresolved.length > 0 && (
                <p className="field-error" role="alert">
                  Choose which place to keep in {unresolved.map(s => offeringTitle(s.offeringId)).join(', ')} before merging.
                </p>
              )}
            </fieldset>
          )}
        </div>
      </Modal>

      {confirm === 'merge' && (
        <ConfirmDialog
          title="Merge these two records?"
          confirmLabel="Merge records"
          destructive
          onCancel={() => setConfirm(null)}
          onConfirm={() => { void doMerge(); }}
        >
          <p>
            <strong>Keep:</strong> {label(keep)}, {personName(keep)}.<br />
            <strong>Hide:</strong> {label(other)}, {personName(other)}.
          </p>
          <p>
            {plural(usage.get(other.id)?.registrations ?? 0, 'registration')}, {plural(usage.get(other.id)?.enrollments ?? 0, 'place')} in
            offerings, {plural(usage.get(other.id)?.payments ?? 0, 'payment')} and {plural(usage.get(other.id)?.attendance ?? 0, 'attendance mark')} move
            to {label(keep)}, which takes the values you chose.
          </p>
          {shared.length > 0 && <p>{plural(shared.length, 'duplicate place is', 'duplicate places are')} cancelled.</p>}
          <p>Only do this if you are sure they are the same person.</p>
        </ConfirmDialog>
      )}
      {confirm === 'different' && (
        <ConfirmDialog
          title="Mark as different people?"
          confirmLabel="They are different people"
          onCancel={() => setConfirm(null)}
          onConfirm={() => { void doDifferent(); }}
        >
          <p>Both records stay as they are, and this pair will not be suggested as a possible duplicate again.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
