import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { resetStoreForTests } from '../src/store/db';
import { setStorageForTests } from '../src/store/kv';

// jsdom has no layout engine; charts only need the observer to exist.
if (!('ResizeObserver' in globalThis)) {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe(): void { /* no layout in tests */ }
    unobserve(): void { /* no layout in tests */ }
    disconnect(): void { /* no layout in tests */ }
  };
}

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
