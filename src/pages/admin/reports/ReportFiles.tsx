/** The buttons that turn a report into a PDF, Excel or CSV file. */
import { useState } from 'react';
import { FileSpreadsheet, FileText, Table } from 'lucide-react';
import { recordAudit } from '../../../core/audit';
import { useAuth, useStore } from '../../../core/react';
import { reportRows } from '../../../core/reports/rows';
import type { ReportDoc } from '../../../core/reports/types';
import { fileSlug, localISODate } from '../../../core/text';
import { useToast } from '../../../ui';
import { CSV_TYPE, EXCEL_TYPE, PDF_TYPE, useSaveFile, type FileContent } from '../../../ui/download';
import { toCsv } from './csv';

type Kind = 'pdf' | 'xlsx' | 'csv';
// The parts that write PDF and Excel files are large: they are loaded when somebody wants one.
const KINDS: Record<Kind, { word: string; type: string; make: (doc: ReportDoc) => Promise<FileContent> }> = {
  pdf: { word: 'PDF', type: PDF_TYPE, make: async doc => (await import('../../../files/pdf')).reportPdf(doc) },
  xlsx: { word: 'Excel', type: EXCEL_TYPE, make: async doc => (await import('../../../files/xlsx')).reportXlsx(doc) },
  csv: { word: 'CSV', type: CSV_TYPE, make: async doc => toCsv(reportRows(doc)) },
};

export function ReportFiles({ doc, disabled, kinds = ['pdf', 'xlsx', 'csv'], fileName }: {
  doc: ReportDoc | null; disabled?: boolean; kinds?: readonly Kind[];
  /** Without the ending; otherwise the title and today's date. */
  fileName?: string;
}) {
  const store = useStore();
  const { user } = useAuth();
  const toast = useToast();
  const saveFile = useSaveFile();
  const [busy, setBusy] = useState<Kind | null>(null);

  const make = async (kind: Kind) => {
    if (!doc || busy) return;
    setBusy(kind);
    const { word, type, make: write } = KINDS[kind];
    const failed = `The ${word} file could not be made. Nothing was saved. Reload the page and try again.`;
    try {
      // Lets the button say what is going on before a long report keeps the device busy.
      await new Promise(done => setTimeout(done, 20));
      if (await saveFile(`${fileName ?? `${fileSlug(doc.title, 'report')}-${localISODate()}`}.${kind}`, await write(doc), type, { failed })) {
        const lines = doc.sections.reduce((n, s) => n + s.table.rows.length, 0);
        await recordAudit(store, user, { action: 'export', summary: `Downloaded the report “${doc.title}” as ${kind === 'xlsx' ? 'an Excel' : `a ${word}`} file (${lines} ${lines === 1 ? 'line' : 'lines'}).` });
      }
    } catch {
      toast.error(failed);
    }
    setBusy(null);
  };

  const ICONS = { pdf: FileText, xlsx: FileSpreadsheet, csv: Table };
  return (
    <>
      {kinds.map(kind => {
        const Icon = ICONS[kind];
        return (
          <button key={kind} type="button" className={kind === 'pdf' ? 'btn-primary' : 'btn-secondary'} onClick={() => void make(kind)} disabled={!doc || disabled || busy !== null}>
            <Icon className="w-5 h-5" aria-hidden="true" />{busy === kind ? 'Preparing…' : `${KINDS[kind].word} file`}
          </button>
        );
      })}
    </>
  );
}
