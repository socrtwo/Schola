import { useEffect, useRef, useState } from 'react';
import { describeError } from '../../../core/errors';
import type { CollectionName, RecordTypes } from '../../../core/model';
import { useStore } from '../../../core/react';
import type { Query } from '../../../core/store';

/**
 * Like useQuery, but `loading` stays true until the records for the *current*
 * query have arrived (useQuery keeps showing the previous query's records
 * while a changed query loads). Used where one query depends on another's
 * results, so a half-loaded class list is never shown as if it were complete.
 */
export function useKeyedQuery<K extends CollectionName>(name: K, query: Query<RecordTypes[K]>) {
  const store = useStore();
  const key = JSON.stringify(query);
  const [state, setState] = useState<{ key: string | null; data: RecordTypes[K][]; error: string | null }>(
    { key: null, data: [], error: null },
  );
  const seq = useRef(0);
  useEffect(() => {
    const load = () => {
      const mine = ++seq.current;
      store.collection(name).list(JSON.parse(key) as Query<RecordTypes[K]>).then(
        data => { if (mine === seq.current) setState({ key, data, error: null }); },
        err => { if (mine === seq.current) setState(s => ({ key, data: s.data, error: describeError(err) })); },
      );
    };
    load();
    return store.subscribe(name, load);
  }, [store, name, key]);
  return { data: state.data, loading: state.key !== key, error: state.error };
}
