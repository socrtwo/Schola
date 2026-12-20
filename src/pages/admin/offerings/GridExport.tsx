/** Download the offerings grid (the school's spreadsheet columns) as a CSV file Excel opens. */
import { useState } from 'react';
import { Download } from 'lucide-react';
import { recordAudit } from '../../../core/audit';
import type { Offering } from '../../../core/model';
import { offeringGridCsv, offeringGridFileName, offeringGridRows } from '../../../core/offeringGrid';
import { useAction, useAuth, useStore } from '../../../core/react';
import { Modal, Notice, useToast } from '../../../ui';
import { downloadText } from './download';

export function GridExportButton({ offerings, label, onDownload = downloadText }: {
  /** The offerings to put in the grid (what the list shows). */
  offerings: readonly Offering[];
  /** e.g. the term name, used in the file name. */
  label: string | null;
  /** Replaceable in tests. */
  onDownload?: (fileName: string, text: string) => void;
}) {
  const store = useStore();
  const { user } = useAuth();
  const run = useAction();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const download = async () => {
    setBusy(true);
    setProblem(null);
    const ids = offerings.map(o => o.id);
    const byOffering = { where: { offeringId: { in: ids } } };
    const out = await run(async () => {
      const [presenters, hosts, enrollments, sessions, attendance, expenses] = await Promise.all([
        store.collection('presenters').list(),
        store.collection('hosts').list(),
        store.collection('enrollments').list(byOffering),
        store.collection('sessions').list(byOffering),
        store.collection('attendance').list(byOffering),
        store.collection('expenses').list(byOffering),
      ]);
      const rows = offeringGridRows({ offerings, presenters, hosts, enrollments, sessions, attendance, expenses });
      const fileName = offeringGridFileName(label);
      onDownload(fileName, offeringGridCsv(rows));
      await recordAudit(store, user, { action: 'export', collection: 'offerings', summary: `Downloaded the offerings grid (${rows.length} offerings) as ${fileName}.` });
      return fileName;
    });
    setBusy(false);
    if (out.ok) {
      toast.info(`Downloaded ${out.value}. Look for it in your Downloads folder.`);
      setOpen(false);
    } else {
      setProblem(out.error ?? 'The file could not be made.');
    }
  };

  return (
    <>
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)} disabled={offerings.length === 0}>
        <Download className="w-5 h-5" aria-hidden="true" />Download grid for Excel
      </button>
      {open && (
        <Modal
          title="Download the offerings grid"
          onClose={() => setOpen(false)}
          dismissible={!busy}
          footer={
            <>
              <button type="button" className="btn-secondary" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
              <button type="button" className="btn-primary" onClick={download} disabled={busy}>
                {busy ? 'Preparing…' : `Download ${offerings.length} offering${offerings.length === 1 ? '' : 's'}`}
              </button>
            </>
          }
        >
          <div className="space-y-3 text-base text-gray-900">
            <p>
              This makes a spreadsheet file (CSV) of the offerings now listed, one row each: number, title, description,
              presenter and biography, host, picture link, cost, presenter&rsquo;s pay, number registered, enrollment
              maximum, number paying at the door, door price, total attending, and profit or loss.
            </p>
            <p>Excel, Numbers and Google Sheets open it. A true Excel (.xlsx) file will come with the reports module.</p>
            <Notice tone="info" title="How the figures are worked out">
              <ul className="list-disc pl-5 space-y-1">
                <li>Registered: people enrolled (not waitlisted or cancelled).</li>
                <li>Paying at the door: walk-ins recorded at each meeting, when there is a door price.</li>
                <li>Total attending: people marked present at each meeting plus walk-ins, added up over all meetings.</li>
                <li>
                  Profit or loss: registration fees + door admissions − presenter&rsquo;s fee − other costs − expenses
                  recorded against the offering. If the presenter&rsquo;s pay is also entered as an expense for this
                  offering, it is counted twice.
                </li>
              </ul>
            </Notice>
            {problem && <Notice tone="danger" title="The file was not made.">{problem}</Notice>}
          </div>
        </Modal>
      )}
    </>
  );
}
