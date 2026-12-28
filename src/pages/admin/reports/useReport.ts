/** Makes a report and keeps it current while records change. */
import { useMemo, useRef } from 'react';
import { describeError } from '../../../core/errors';
import { ReportContext } from '../../../core/reports/context';
import { leftOut, possibleParts, recordsForParts, runParts, withChoices, type ReadyReport } from '../../../core/reports/ready';
import type { Period, ReportDefinition, ReportDoc, TermChoice } from '../../../core/reports/types';
import { definitionProblems } from '../../../core/reports/run';
import { useRecords, type Reporting } from './useRecords';

export interface ReportSpec {
  title: string;
  parts: readonly ReportDefinition[];
  /** Its figures at the top and its notes. */
  ready?: ReadyReport | null;
  /** Instead of what the parts say. */
  terms?: TermChoice | null;
  period?: Omit<Period, 'field'> | null;
}

export interface MadeReport {
  /** While newer records are being read, this is still the last report that was made. */
  doc: ReportDoc | null;
  loading: boolean;
  error: { what: string; message: string } | null;
  /** What still has to be filled in, e.g. the dates of the period. */
  unfinished: string[];
  /** For lists of terms, choices and so on. */
  cx: ReportContext;
}

export function useReport({ title, parts, ready, terms = null, period = null }: ReportSpec, { settings, viewer, catalogOf, today }: Reporting): MadeReport {
  const mine = useMemo(() => possibleParts(parts, catalogOf, viewer), [parts, catalogOf, viewer]);
  const needed = useMemo(() => [...new Set(['terms' as const, ...recordsForParts(mine, catalogOf, viewer, ready?.figureNeeds)])].filter(viewer.reads), [mine, catalogOf, viewer, ready]);
  const { records, loading: reading, error } = useRecords(needed);
  const loading = reading || settings.loading;
  const cx = useMemo(() => new ReportContext(records, settings.data, viewer, today), [records, settings.data, viewer, today]);
  const last = useRef<ReportDoc | null>(null);

  const made = useMemo((): { doc: ReportDoc | null; failed: string | null; unfinished: string[] } => {
    if (loading || error || !mine.length) return { doc: null, failed: null, unfinished: [] };
    try {
      const chosen = withChoices(mine, terms, period, cx);
      const unfinished = [...new Set(chosen.flatMap(p => definitionProblems(p, catalogOf(p.subject))))];
      if (unfinished.length) return { doc: null, failed: null, unfinished };
      return {
        doc: runParts(title, chosen, catalogOf, cx, {
          figures: ready?.figures?.(cx, terms ?? { mode: 'current-previous' }),
          notes: [...ready?.notes?.(cx) ?? [], ...leftOut(parts, catalogOf, viewer)],
        }),
        failed: null, unfinished: [],
      };
    } catch (e) {
      return { doc: null, failed: describeError(e), unfinished: [] };
    }
  }, [loading, error, mine, terms, period, cx, title, catalogOf, ready, parts, viewer]);

  if (made.doc) last.current = made.doc;
  return {
    doc: made.doc ?? (loading && mine.length ? last.current : null),
    loading,
    error: error ?? (made.failed ? { what: 'this report', message: made.failed } : null),
    unfinished: made.unfinished,
    cx,
  };
}
