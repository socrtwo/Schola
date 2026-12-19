import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { resetStoreForTests } from '../src/store/db';
import { setStorageForTests } from '../src/store/kv';

beforeEach(() => {
  setStorageForTests(null);
  localStorage.clear();
  resetStoreForTests();
  // A brand-new IndexedDB for every test, so attachments never leak between tests.
  globalThis.indexedDB = new IDBFactory();
});

afterEach(() => {
  cleanup();
});
