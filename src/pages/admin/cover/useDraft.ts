/** The cover while somebody works on it, with every step to undo. */
import { useCallback, useState } from 'react';
import { filesOf } from '../../../core/catalog/arrange';
import type { CoverDesign } from '../../../core/catalog/types';
import type { DataStore } from '../../../core/store';

export interface Draft {
  design: CoverDesign;
  /** The cover as it is kept, from which this one was begun. null = there was none. */
  before: CoverDesign | null;
  past: CoverDesign[];
  future: CoverDesign[];
  /** Which control made the last step: typing a word is one step, not one for each letter. */
  by: string | null;
  at: number;
}

interface Kept {
  drafts: Map<string, Draft>;
  /** Pictures uploaded for a cover and not saved with it yet. */
  uploaded: Map<string, Set<string>>;
}
/** Unsaved covers stay while the app is open, so that looking something up on another page loses nothing. */
const keptFor = new WeakMap<DataStore, Kept>();
function keptIn(store: DataStore): Kept {
  let k = keptFor.get(store);
  if (!k) { k = { drafts: new Map(), uploaded: new Map() }; keptFor.set(store, k); }
  return k;
}
const MOST = 100;
const PAUSE = 1500;

/** `id`: whose draft of which cover. */
export function useDraft(store: DataStore, id: string) {
  const { drafts: kept, uploaded } = keptIn(store);
  const [, redraw] = useState(0);
  const draft = kept.get(id) ?? null;
  const put = useCallback((next: Draft | null) => { if (next) kept.set(id, next); else kept.delete(id); redraw(n => n + 1); }, [kept, id]);
  return {
    draft,
    begin: useCallback((design: CoverDesign, before: CoverDesign | null) => put({ design, before, past: [], future: [], by: null, at: 0 }), [put]),
    /** `by`: steps of the same control that follow each other quickly count as one. */
    change: useCallback((make: (d: CoverDesign) => CoverDesign, by: string | null = null) => {
      const d = kept.get(id);
      if (!d) return;
      const design = make(d.design);
      if (design === d.design) return;
      const now = Date.now();
      const same = by !== null && by === d.by && now - d.at < PAUSE;
      put({ ...d, design, past: same ? d.past : [...d.past.slice(-MOST), d.design], future: [], by, at: now });
    }, [kept, uploaded, id, put]),
    undo: useCallback(() => { const d = kept.get(id); if (d?.past.length) put({ ...d, design: d.past[d.past.length - 1], past: d.past.slice(0, -1), future: [d.design, ...d.future], by: null }); }, [kept, uploaded, id, put]),
    redo: useCallback(() => { const d = kept.get(id); if (d?.future.length) put({ ...d, design: d.future[0], past: [...d.past, d.design], future: d.future.slice(1), by: null }); }, [kept, uploaded, id, put]),
    addFile: useCallback((file: string) => { uploaded.set(id, new Set([...(uploaded.get(id) ?? []), file])); }, [uploaded, id]),
    files: useCallback(() => [...(uploaded.get(id) ?? [])], [uploaded, id]),
    /** It has been saved: this is the cover now. Steps that show a picture which is `gone` cannot be taken back any more. */
    saved: useCallback((before: CoverDesign, gone: readonly string[]) => {
      uploaded.delete(id);
      const d = kept.get(id);
      if (!d) return;
      const whole = (x: CoverDesign) => { const files = filesOf(x); return !gone.some(f => files.has(f)); };
      const lastBad = d.past.map(whole).lastIndexOf(false);
      const firstBad = d.future.map(whole).indexOf(false);
      put({ ...d, before, past: d.past.slice(lastBad + 1), future: firstBad < 0 ? d.future : d.future.slice(0, firstBad), by: null });
    }, [kept, uploaded, id, put]),
    end: useCallback(() => { uploaded.delete(id); put(null); }, [kept, uploaded, id, put]),
  };
}
export type DraftTools = ReturnType<typeof useDraft>;
