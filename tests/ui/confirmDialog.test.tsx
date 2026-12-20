import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from '../../src/ui';

describe('ConfirmDialog', () => {
  it('acts once on a double click while the action is still running', async () => {
    let finish: () => void = () => {};
    const onConfirm = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    render(
      <ConfirmDialog title="Archive this term?" confirmLabel="Archive" onConfirm={onConfirm} onCancel={() => {}}>
        It will be hidden from the lists.
      </ConfirmDialog>,
    );
    const button = screen.getByRole('button', { name: 'Archive' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Working…' }).hasAttribute('disabled')).toBe(true);
    finish();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Archive' }).hasAttribute('disabled')).toBe(false));
  });
});
