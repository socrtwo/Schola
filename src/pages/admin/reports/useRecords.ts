/** Loading exactly the records a report needs, and what this person may see in reports. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { describeError } from '../../../core/errors';
import type { RecordTypes } from '../../../core/model';
import { useAuth, useSettings, useStore } from '../../../core/react';
import { COLLECTION_NAMES, viewerOf } from '../../../core/reports/access';
import type { ReportCollection, ReportRecords } from '../../../core/reports/context';
import { fieldCatalog, subjectOf, type FieldCatalog } from '../../../core/reports/subjects';
import type { SubjectKey } from '../../../core/reports/types';
import { localISODate } from '../../../core/text';

type Loaded = { rows: readonly RecordTypes[ReportCollection][] | null; error: string | null };

/**
 * All records of the named collections, kept up to date. A collection that is
 * asked for later is added to the others, which are not read again.
 */
export function useRecords(names: readonly ReportCollection[]) {
  const store = useStore();
  const [state, setState] = useState<Partial<Record<ReportCollection, Loaded>>>({});
  const live = useRef(new Map<ReportCollection, () => void>());
  const key = [...names].sort().join(',');

  useEffect(() => {
    const stops = live.current;
    setState({});
    return () => { stops.forEach(stop => stop()); stops.clear(); };
  }, [store]);

  useEffect(() => {
    for (const name of key ? key.split(',') as ReportCollection[] : []) {
      if (live.current.has(name)) continue;
      let latest = 0;
      let stopped = false;
      const put = (mine: number, make: (old: Loaded | undefined) => Loaded) => { if (!stopped && mine === latest) setState(s => ({ ...s, [name]: make(s[name]) })); };
      const load = () => {
        const mine = ++latest;
        store.collection(name).list().then(
          rows => put(mine, () => ({ rows, error: null })),
          err => put(mine, old => ({ rows: old?.rows ?? null, error: describeError(err) })),
        );
      };
      const unsubscribe = store.subscribe(name, load);
      live.current.set(name, () => { stopped = true; unsubscribe(); });
      load();
    }
  }, [store, key]);

  return useMemo(() => {
    const wanted = key ? key.split(',') as ReportCollection[] : [];
    const failed = wanted.find(n => state[n]?.error);
    return {
      records: Object.fromEntries(wanted.filter(n => state[n]?.rows).map(n => [n, state[n]!.rows])) as ReportRecords,
      loading: wanted.some(n => !state[n]),
      error: failed ? { what: COLLECTION_NAMES[failed], message: state[failed]!.error! } : null,
    };
  }, [state, key]);
}

/** What the signed-in person may report on, with the fields of each subject. */
export function useReporting() {
  const { capabilities } = useStore();
  const { user } = useAuth();
  const settings = useSettings();
  const viewer = useMemo(() => viewerOf(user?.roles ?? [], capabilities.enforcesPermissions), [user, capabilities.enforcesPermissions]);
  const catalogOf = useMemo(() => {
    const made = new Map<SubjectKey, FieldCatalog>();
    return (key: SubjectKey) => {
      if (!made.has(key)) made.set(key, fieldCatalog(key, settings.data, viewer));
      return made.get(key)!;
    };
  }, [settings.data, viewer]);
  return { settings, viewer, catalogOf, reads: (s: SubjectKey) => viewer.reads(subjectOf(s).collection), today: localISODate() };
}
export type Reporting = ReturnType<typeof useReporting>;
