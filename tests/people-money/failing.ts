/** A store that refuses one kind of write, for testing failure paths. */
import type { CollectionName } from '../../src/core/model';
import type { DataStore } from '../../src/core/store';

export function failing(
  inner: DataStore, name: CollectionName, method: 'insert' | 'update' | 'remove', error: Error,
): DataStore {
  const wrapper = Object.create(inner) as DataStore;
  return Object.assign(wrapper, {
    collection: (n: CollectionName) => {
      const c = inner.collection(n);
      if (n !== name) return c;
      return Object.assign(Object.create(c), { [method]: async () => { throw error; } });
    },
  });
}
