/** Changing an offering's status: draft → published → cancelled / archived (and back). */
import { useId, useState } from 'react';
import { ConflictError } from '../../../core/errors';
import type { Offering, OfferingStatus } from '../../../core/model';
import { useAuth, useStore } from '../../../core/react';
import { Modal, Notice, useSave } from '../../../ui';
import { changeStatus, offeringLabel } from './actions';
import { STATUS_ACTION, STATUS_NEXT, STATUS_SHORT } from './shared';

/** The warning shown before cancelling an offering that people are enrolled in. */
export function EnrolledWarning({ enrolled }: { enrolled: number }) {
  return (
    <Notice tone="warning" title={`${enrolled} ${enrolled === 1 ? 'person is' : 'people are'} enrolled; they will need to be told.`}>
      Schola does not send cancellation notices yet (that comes in a later version). Please let each person know
      yourself; their names and contact details are on the class roster.
    </Notice>
  );
}

export function StatusDialog({ offering, enrolled, onClose }: {
  offering: Offering;
  /** People with status 'enrolled' in this offering. */
  enrolled: number;
  onClose: () => void;
}) {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const groupId = useId();
  const choices = STATUS_NEXT[offering.status];
  const [next, setNext] = useState<OfferingStatus>(choices[0]);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);

  const submit = async () => {
    setSaving(true);
    setProblem(null);
    let isConflict = false;
    const out = await save(async () => {
      try {
        return await changeStatus(store, user, offering, next);
      } catch (e) {
        isConflict = e instanceof ConflictError;
        throw e;
      }
    }, `${offeringLabel(offering)} is now ${STATUS_SHORT[next].toLowerCase()}.`);
    setSaving(false);
    if (out.ok) { onClose(); return; }
    setConflict(isConflict);
    setProblem(out.error ?? 'Nothing was saved.');
  };

  const cancelling = next === 'cancelled' && enrolled > 0;
  return (
    <Modal
      title={`Change the status of ${offeringLabel(offering)}`}
      onClose={onClose}
      dismissible={!saving}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Keep it as it is</button>
          <button type="button" className={next === 'cancelled' ? 'btn-danger' : 'btn-primary'} onClick={submit} disabled={saving}>
            {saving ? 'Saving…' : cancelling ? 'Yes, cancel the offering' : `Make it ${STATUS_SHORT[next].toLowerCase()}`}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-base text-gray-900">It is now <strong>{STATUS_SHORT[offering.status]}</strong>. Choose what happens next:</p>
        <div role="radiogroup" aria-label="New status" className="space-y-1">
          {choices.map(s => (
            <label key={s} className="flex items-center gap-3 min-h-[44px] px-2 rounded-lg hover:bg-gray-50 cursor-pointer text-base">
              <input type="radio" name={groupId} className="checkbox rounded-full" checked={next === s} onChange={() => setNext(s)} />
              {STATUS_ACTION[s]}
            </label>
          ))}
        </div>
        {cancelling && <EnrolledWarning enrolled={enrolled} />}
        {problem && (
          <Notice tone="danger" title="The status was not changed.">
            {problem}
            {conflict && ' Close this window; the list shows the latest version. Then try again.'}
          </Notice>
        )}
      </div>
    </Modal>
  );
}
