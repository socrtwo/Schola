/** "Copy to another term": a new draft offering, renumbered with that term's series. */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { recordAudit } from '../../../core/audit';
import type { NumberingSeries, Offering, Term } from '../../../core/model';
import { numberTaken } from '../../../core/numbering';
import { useAuth, useStore } from '../../../core/react';
import { firstSessionDate, formatShortDate } from '../../../core/schedule';
import { compareTerms, termsByTime } from '../../../core/termOrder';
import { Modal, Notice, SelectField, TextField, useSave } from '../../../ui';
import { offeringLabel } from './actions';
import { copiedOffering, numberInTerm, shiftSchedule, weeksBetweenTerms, type DatesChoice } from './copy';

export function CopyDialog({ offering, terms, series, offerings, onClose, onCopied }: {
  offering: Offering;
  terms: readonly Term[];
  series: readonly NumberingSeries[];
  offerings: readonly Offering[];
  onClose: () => void;
  onCopied?: (copy: Offering) => void;
}) {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const groupId = useId();
  const sourceTerm = terms.find(t => t.id === offering.termId) ?? null;
  const targets = useMemo(
    () => termsByTime(terms.filter(t => t.id !== offering.termId && t.status !== 'archived')),
    [terms, offering.termId],
  );
  const firstChoice = targets.find(t => !sourceTerm || compareTerms(t, sourceTerm) > 0) ?? targets[0];
  const [targetId, setTargetId] = useState(firstChoice?.id ?? '');
  const target = targets.find(t => t.id === targetId) ?? null;
  const proposed = target ? numberInTerm(offering, target, series, offerings) : '';
  const [number, setNumber] = useState(proposed);
  const lastProposed = useRef(proposed);
  useEffect(() => {
    const previous = lastProposed.current;
    setNumber(n => (n === previous ? proposed : n));
    lastProposed.current = proposed;
  }, [proposed]);

  const weeks = weeksBetweenTerms(sourceTerm, target);
  const canShift = weeks !== null && offering.schedule.kind !== 'tba';
  const [dates, setDates] = useState<DatesChoice>(canShift ? 'shift' : offering.schedule.kind === 'tba' ? 'keep' : 'tba');
  const choice: DatesChoice = dates === 'shift' && !canShift ? 'tba' : dates;
  const schedule = choice === 'shift' && weeks !== null ? shiftSchedule(offering.schedule, weeks)
    : choice === 'tba' ? { kind: 'tba' as const } : offering.schedule;
  const newFirst = firstSessionDate(schedule);

  const [problem, setProblem] = useState<string | null>(null);
  const [numberError, setNumberError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!target) return;
    const n = number.trim();
    if (n && numberTaken(n, target.id, offerings)) {
      setNumberError(`Number ${n} is already used in ${target.name}. Choose another number.`);
      return;
    }
    setNumberError(null);
    setSaving(true);
    setProblem(null);
    const out = await save(async () => {
      const copy = await store.collection('offerings').insert(copiedOffering(offering, target.id, n, schedule));
      await recordAudit(store, user, {
        action: 'create', collection: 'offerings', recordId: copy.id,
        summary: `Copied offering ${offeringLabel(offering)}${sourceTerm ? ` from ${sourceTerm.name}` : ''} to ${target.name}${n ? ` as ${n}` : ''}.`,
      });
      return copy;
    }, copy => `Copied to ${target.name} as ${offeringLabel(copy)}. It is a draft until you publish it.`);
    setSaving(false);
    if (out.ok && out.value) { onCopied?.(out.value); onClose(); return; }
    setProblem(out.error ?? 'Nothing was saved.');
  };

  return (
    <Modal
      title={`Copy ${offeringLabel(offering)} to another term`}
      onClose={onClose}
      dismissible={!saving}
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
          {target && <button type="button" className="btn-primary" onClick={submit} disabled={saving}>{saving ? 'Copying…' : 'Make the copy'}</button>}
        </>
      }
    >
      {targets.length === 0 ? (
        <Notice tone="info" title="There is no other term to copy it to.">
          Add the next term first on <Link to="/admin/terms" className="underline font-semibold">Terms &amp; numbering</Link>, then come back.
        </Notice>
      ) : (
        <div className="space-y-4">
          <SelectField label="Copy to which term" value={targetId} onChange={e => setTargetId(e.target.value)}>
            {targets.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </SelectField>
          <TextField
            label="Number in the new term"
            optional
            help="Suggested from that term's numbering series. You can change it."
            value={number}
            onChange={e => { setNumber(e.target.value); setNumberError(null); }}
            error={numberError}
            autoComplete="off"
          />
          <div role="radiogroup" aria-labelledby={`${groupId}-dates`} className="space-y-1">
            <p id={`${groupId}-dates`} className="field-label">Meeting dates</p>
            {canShift && (
              <label className="flex items-center gap-3 min-h-[44px] text-base cursor-pointer">
                <input type="radio" name={groupId} className="checkbox rounded-full" checked={choice === 'shift'} onChange={() => setDates('shift')} />
                Move them {Math.abs(weeks!)} week{Math.abs(weeks!) === 1 ? '' : 's'} {weeks! >= 0 ? 'later' : 'earlier'}, to match the new term
              </label>
            )}
            <label className="flex items-center gap-3 min-h-[44px] text-base cursor-pointer">
              <input type="radio" name={groupId} className="checkbox rounded-full" checked={choice === 'keep'} onChange={() => setDates('keep')} />
              Keep the same dates
            </label>
            <label className="flex items-center gap-3 min-h-[44px] text-base cursor-pointer">
              <input type="radio" name={groupId} className="checkbox rounded-full" checked={choice === 'tba'} onChange={() => setDates('tba')} />
              Dates to be announced (set them later)
            </label>
            <p className="text-base text-gray-800">
              {newFirst ? `The copy will first meet on ${formatShortDate(newFirst)}.` : 'The copy will have no dates yet.'}
              {choice === 'shift' && (offering.schedule.kind === 'weekly' || offering.schedule.kind === 'monthly') && offering.schedule.skipDates.length > 0
                && ' Dates to skip are not copied: add the new term’s holidays.'}
            </p>
          </div>
          <Notice tone="info">
            The copy starts as a draft. Enrollments, payments, attendance and expenses are never copied.
          </Notice>
          {problem && <Notice tone="danger" title="Nothing was copied.">{problem}</Notice>}
        </div>
      )}
    </Modal>
  );
}
