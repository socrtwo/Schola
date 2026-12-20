import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { CheckBatch } from '../domain/types';
import { useDb } from '../store/hooks';
import { Notice, PageHeader } from '../ui';
import BatchDetail from './batches/BatchDetail';
import BatchList from './batches/BatchList';
import NewBatchForm from './batches/NewBatchForm';

/** Name of the address-bar parameter that says which batch is open (`/batches?batch=<id>`). */
const BATCH_PARAM = 'batch';

/**
 * Deposits: group the checks and cash on the ledger into deposit batches,
 * print the report that goes to the treasurer with the money, and record the
 * bank's figure against each batch.
 *
 * The page is either the list (what is waiting, plus every batch) or one
 * batch. Which batch is open is kept in the address, so the browser's Back
 * button returns to the list and other pages can link straight to a batch.
 */
export default function CheckBatches() {
  const db = useDb();
  const [params, setParams] = useSearchParams();
  const listHeading = useRef<HTMLHeadingElement>(null);
  const [focusList, setFocusList] = useState(0);

  const openId = params.get(BATCH_PARAM);
  // The router applies a change of address a moment after it is asked for. `leftId` is the batch
  // the person has just asked to leave, so the list shows (and can take the keyboard) at once.
  const [leftId, setLeftId] = useState<string | null>(null);
  const found = openId ? db.batches.find(b => b.id === openId) : undefined;
  const batch = openId !== leftId ? found : undefined;

  useEffect(() => {
    if (leftId !== null && openId !== leftId) setLeftId(null);
  }, [openId, leftId]);
  useEffect(() => {
    if (focusList > 0) listHeading.current?.focus();
  }, [focusList]);

  const open = (b: CheckBatch) => {
    setLeftId(null);
    setParams({ [BATCH_PARAM]: b.id });
  };
  const backToList = () => {
    setLeftId(openId);
    setParams({});
    setFocusList(n => n + 1);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Deposits"
        description="Group the checks and cash that go to the bank together into a deposit batch, print its report for the treasurer, and record the bank's figure once the deposit has been made."
      />

      {batch ? (
        <BatchDetail key={batch.id} db={db} batch={batch} onBack={backToList} />
      ) : (
        <>
          {openId && openId !== leftId && (
            <Notice
              tone="warning"
              title="That deposit batch is no longer here"
              action={<button type="button" className="btn-secondary" onClick={backToList}>Show all deposits</button>}
            >
              It may have been deleted, here or in another window. Deleting a batch never removes payments:
              they go back to the list of checks and cash waiting to be deposited.
            </Notice>
          )}

          <section className="card print:hidden" aria-labelledby="deposit-steps-heading">
            <h2 id="deposit-steps-heading" className="text-base font-semibold text-gray-900">How a deposit works</h2>
            <ol className="mt-1 list-decimal pl-6 text-base text-gray-800 space-y-0.5">
              <li>Tick the checks and cash that are going to the bank together, and create a batch.</li>
              <li>Print the batch's deposit report and hand it to the treasurer with the checks and cash.</li>
              <li>After the deposit, the treasurer opens the batch and records the amount on the bank's receipt.</li>
            </ol>
          </section>

          <NewBatchForm db={db} onCreated={open} />
          <BatchList db={db} onOpen={open} headingRef={listHeading} />
        </>
      )}
    </div>
  );
}
