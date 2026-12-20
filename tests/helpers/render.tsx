import { render, type RenderResult } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { getStatus, initialize } from '../../src/store/db';
import { ToastProvider } from '../../src/ui';

interface Options {
  /** Hash-router path to start at, e.g. "/register?mode=paper". */
  route?: string;
  /** Which database to create first: the built-in demo data, an empty one, or none (first run). */
  dataset?: 'demo' | 'own' | 'none';
}

/**
 * Render a screen the way the application does: inside the router and the
 * message provider, on top of a freshly created database.
 */
export function renderScreen(ui: ReactElement, opts: Options = {}): RenderResult & { user: UserEvent } {
  const dataset = opts.dataset ?? 'demo';
  if (dataset !== 'none' && getStatus() === 'uninitialized') initialize(dataset);
  const user = userEvent.setup();
  const result = render(
    <MemoryRouter initialEntries={[opts.route ?? '/']}>
      <ToastProvider>{ui}</ToastProvider>
    </MemoryRouter>,
  );
  return { ...result, user };
}
